const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),zlib=require('node:zlib');
const {DatabaseSync}=require('node:sqlite');
const A='23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LIMIT=14e6, MAXFILES=10e6;
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const str=v=>typeof v==='string'?v:'';
const TYPES=['text','number','phone','email','url','code'];
const norm=c=>str(c).toUpperCase().replace(/[^A-Z0-9]/g,'');
const code=()=>Array.from({length:10},()=>A[crypto.randomInt(A.length)]).join('');
const hashPw=(p,s)=>crypto.scryptSync(p,s,32);
// With a data key, a copy of the database is useless without that key: lookups are keyed hashes and content is AES-256-GCM.
// This is encryption at rest, not end to end: the running server still sees what it is sent.
const parseKey=v=>{if(!v)return null;const k=/^[0-9a-f]{64}$/i.test(v)?Buffer.from(v,'hex'):Buffer.from(v,'base64');
  if(k.length!==32)throw Error('DATA_KEY must be 32 bytes, as 64 hex characters or base64.');return k};
const mac=(key,text)=>crypto.createHmac('sha256',key).update(text).digest();
/** The ids a code may be stored under: the keyed one first, then the plain hash of shares made before the key was set. */
const codeIds=(c,key)=>key?[mac(key,'id:'+c).toString('hex'),sha(c)]:[sha(c)];
const seal=(json,key,c,id)=>{const iv=crypto.randomBytes(12),x=crypto.createCipheriv('aes-256-gcm',mac(key,'items:'+c),iv);x.setAAD(Buffer.from(id));
  const body=Buffer.concat([x.update(json,'utf8'),x.final()]);return Buffer.concat([iv,x.getAuthTag(),body])};
const unseal=(stored,key,c,id)=>{if(typeof stored==='string')return stored;const b=Buffer.from(stored),x=crypto.createDecipheriv('aes-256-gcm',mac(key,'items:'+c),b.subarray(0,12));
  x.setAAD(Buffer.from(id));x.setAuthTag(b.subarray(12,28));return Buffer.concat([x.update(b.subarray(28)),x.final()]).toString('utf8')};
// Limits apply per network. One IPv6 customer usually holds a whole /64, so count that as one.
const netKey=ip=>{const v4=ip.replace(/^::ffff:(?=\d+\.)/i,'');if(!net.isIPv6(v4))return v4;
  const[head,tail]=v4.split('%')[0].split('::'),a=head?head.split(':'):[],b=tail?tail.split(':'):[];
  const all=tail===undefined?a:[...a,...Array(Math.max(0,8-a.length-b.length)).fill('0'),...b];
  return all.slice(0,4).map(g=>parseInt(g,16).toString(16)).join(':')+'::/64'};
function createApp({db:file=':memory:',now=Date.now,trustProxy=false,quota=500e6,perAddr=50e6,maxShares=1000,publicUrl='',dataKey='',maxUploads=4,maxInflight=40e6,maxDownloads=8,addrDownloads=4,uploadMs=30000}={}){
  const key=parseKey(dataKey),secure=/^https:/i.test(publicUrl||'');
  const db=new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=2000');
  if(/** @type {any} */(db.prepare('PRAGMA auto_vacuum').get()).auto_vacuum!==1)db.exec('PRAGMA auto_vacuum=FULL;VACUUM');
  db.exec('CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY,items TEXT,expires INTEGER,salt BLOB,pw BLOB,once INTEGER,owner TEXT)');
  if(!db.prepare('PRAGMA table_info(shares)').all().some(c=>c.name==='src'))db.exec("ALTER TABLE shares ADD COLUMN src TEXT NOT NULL DEFAULT ''");
  // Without these, each new share reads all stored content while the server waits.
  // Indexes only: the table is unchanged, so an older version can still open the database.
  db.exec('CREATE INDEX IF NOT EXISTS shares_expiry ON shares(expires);CREATE INDEX IF NOT EXISTS shares_usage ON shares(src,LENGTH(CAST(items AS BLOB)))');
  db.exec('PRAGMA secure_delete=ON');
  // Rate limit counters live in the database so a restart does not reset them. Keys are hashed: no addresses are stored.
  // Optional open limits sit in their own table so an older version can still read the shares table.
  db.exec('CREATE TABLE IF NOT EXISTS views(id TEXT PRIMARY KEY,remaining INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS limits(k TEXT PRIMARY KEY,n INTEGER,until INTEGER)');
  const used_=k=>/** @type {any} */(db.prepare('SELECT n FROM limits WHERE k=? AND until>=?').get(sha(k),now()))?.n||0;
  const bump=(k,win)=>/** @type {any} */(db.prepare('INSERT INTO limits VALUES(?1,1,?3) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN until<?2 THEN 1 ELSE n+1 END,until=CASE WHEN until<?2 THEN ?3 ELSE until END RETURNING n').get(sha(k),now(),now()+win)).n;
  let inflight=0,downloads=0;const uploading=new Map(),fetching=new Map();
  // Answers to recent creations, so a retry after a lost reply gets the same share. Memory only, never written to disk.
  const replies=new Map(),KEEP=600000;
  const sweep=()=>{try{if(db.prepare('DELETE FROM shares WHERE expires<=?').run(now()).changes)db.exec('DELETE FROM views WHERE id NOT IN (SELECT id FROM shares)')}catch(e){console.error('cleanup failed:',e.message)}try{db.prepare('DELETE FROM limits WHERE until<?').run(now())}catch(e){console.error('cleanup failed:',e.message)}};
  const timer=setInterval(sweep,60000);timer.unref();
  const send=(res,status,body,type='application/json')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':res.getHeader('Cache-Control')||'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Robots-Tag':type.startsWith('text/html')&&status===200?'all':'noindex','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; media-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=()',...(secure?{'Strict-Transport-Security':'max-age=31536000'}:{})});res.end(type==='application/json'?JSON.stringify(body):body)};
  const read=(req,limit)=>new Promise((ok,no)=>{const c=[];let n=0;const t=setTimeout(()=>fail(408),uploadMs);
    const fail=e=>{clearTimeout(t);req.removeAllListeners('data');req.resume();no(e)};
    req.on('data',d=>{n+=d.length;if(n>limit)fail(413);else c.push(d)});
    req.on('end',()=>{clearTimeout(t);try{ok(JSON.parse(Buffer.concat(c).toString()))}catch{no(400)}});
    req.on('error',()=>fail(400));req.on('close',()=>{if(!req.complete)fail(400)})});
  // The rest of a refused upload is read and thrown away before answering: closing on a sender mid-body
  // resets the connection, and they never learn why. Nothing is kept, and requestTimeout bounds the wait.
  const busy=(res,msg)=>{const answer=()=>{if(res.destroyed)return;res.setHeader('Retry-After','10');send(res,503,{error:msg})};
    if(res.req.complete)return answer();res.req.once('end',answer);res.req.resume()};
  const files=Object.fromEntries([['index.html','text/html; charset=utf-8'],['app.js','text/javascript'],['theme.js','text/javascript'],['zip.js','text/javascript'],['detect.js','text/javascript'],['library.js','text/javascript'],['commands.js','text/javascript'],['vendor/qrcode.js','text/javascript'],['style.css','text/css'],['favicon.svg','image/svg+xml'],['sw.js','text/javascript'],['manifest.webmanifest','application/manifest+json'],['icon-192.png','image/png'],['icon-512.png','image/png'],['icon-maskable.png','image/png'],['og.png','image/png'],['about.html','text/html; charset=utf-8'],['privacy.html','text/html; charset=utf-8'],['terms.html','text/html; charset=utf-8'],['features.html','text/html; charset=utf-8'],['help.html','text/html; charset=utf-8'],['settings.html','text/html; charset=utf-8'],['offline.html','text/html; charset=utf-8'],['nav.js','text/javascript'],['settings.js','text/javascript'],['fonts/instrument.woff2','font/woff2'],['fonts/martian.woff2','font/woff2']].map(([f,t])=>['/'+(f==='index.html'?'':f.replace(/\.html$/,'')),[f,t]]));
  // Canonical address, social image and sitemap need the public origin, which only the operator knows.
  const origin=publicUrl&&new URL(publicUrl).origin;
  const robots='User-agent: *\nDisallow: /api/\n'+(origin?'Sitemap: '+origin+'/sitemap.xml\n':'');
  const page=(f,t)=>{const body=fs.readFileSync(path.join(__dirname,'public',f));if(!origin||!t.startsWith('text/html'))return body;
    const url=origin+(f==='index.html'?'/':'/'+f.replace(/\.html$/,''));
    return body.toString().replace('</head>',`<link rel="canonical" href="${url}">\n<meta property="og:url" content="${url}">\n<meta property="og:image" content="${origin}/og.png">\n<meta name="twitter:card" content="summary_large_image">\n</head>`)};
  const assets=new Map();
  const server=http.createServer(async(req,res)=>{try{
    const read_=req.method==='GET'||req.method==='HEAD',asked=String(req.url).split('?')[0];
    if(read_&&asked==='/healthz'){try{db.prepare('SELECT 1 FROM shares LIMIT 1').get()}catch{return send(res,503,{ok:false})}return send(res,200,{ok:true})}
    if(read_&&files[asked]){const[f,t]=files[asked];let a=assets.get(asked);
      if(!a){const body=Buffer.from(page(f,t));a={body,gz:/^(text|image\/svg|application\/manifest)/.test(t)&&body.length>1024?zlib.gzipSync(body,{level:9}):null,tag:sha(body).slice(0,20)};assets.set(asked,a)}
      const zip=a.gz&&/\bgzip\b/.test(String(req.headers['accept-encoding']||'')),etag='"'+a.tag+(zip?'-gz':'')+'"';
      res.setHeader('ETag',etag);res.setHeader('Cache-Control',t==='font/woff2'?'public, max-age=604800':'no-cache');if(a.gz)res.setHeader('Vary','Accept-Encoding');
      if(req.headers['if-none-match']===etag){res.writeHead(304);return res.end()}
      if(zip)res.setHeader('Content-Encoding','gzip');return send(res,200,zip?a.gz:a.body,t)}
    if((req.method==='GET'||req.method==='HEAD')&&req.url==='/robots.txt')return send(res,200,robots,'text/plain; charset=utf-8');
    if((req.method==='GET'||req.method==='HEAD')&&req.url==='/sitemap.xml'&&origin)return send(res,200,'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/features','/about','/help','/privacy','/terms'].map(p=>'<url><loc>'+origin+p+'</loc></url>').join('')+'</urlset>','application/xml')
    // A mistyped address in a browser gets a page with a way back, not raw JSON.
    if((req.method==='GET'||req.method==='HEAD')&&String(req.headers.accept).includes('text/html'))return send(res,404,fs.readFileSync(path.join(__dirname,'public','404.html')),'text/html; charset=utf-8');
    if(req.method!=='POST'||!/^application\/json/.test(req.headers['content-type']||''))return send(res,404,{error:'Not found'});
    const ip=netKey(String((trustProxy&&String(req.headers['x-forwarded-for']||'').split(',').pop()?.trim())||req.socket.remoteAddress));
    let b;
    if(req.url==='/api/shares'){
      const len=Number(req.headers['content-length']),mine=uploading.get(ip)||0;
      if(!Number.isInteger(len)){res.setHeader('Connection','close');return send(res,411,{error:'Length required.'})}
      if(len>LIMIT)throw 413;
      let total=0;for(const v of uploading.values())total+=v;
      if(mine>=2||total>=maxUploads||inflight+len>maxInflight)return busy(res,'The server is busy. Try again shortly.');
      uploading.set(ip,mine+1);inflight+=len;
      try{b=await read(req,LIMIT)}finally{inflight-=len;const left=(uploading.get(ip)||1)-1;if(left)uploading.set(ip,left);else uploading.delete(ip)}
    }else b=await read(req,4096);
    if(!b||typeof b!=='object')throw 400;sweep();
    if(req.url==='/api/shares'){
      const again=/^[0-9a-f]{32}$/.test(str(b.key))?sha(ip+'|'+b.key):null;
      for(const[k0,v]of replies){if(v.until>now()&&replies.size<=1000)break;replies.delete(k0)}
      if(again&&replies.has(again))return send(res,201,replies.get(again).out);
      if(bump('c'+ip,600000)>20)return send(res,429,{error:'Too many shares. Try again later.'});
      // A wrong type must not silently create a share with less protection than was asked for.
      if((b.password!=null&&typeof b.password!=='string')||(b.once!=null&&typeof b.once!=='boolean'))return send(res,400,{error:'Invalid request.'});
      const items=b.items;let size=0;
      if(!Array.isArray(items)||!items.length||items.length>30)return send(res,400,{error:'Add 1 to 30 items.'});
      if(items.some(i=>i?.kind==='text'&&str(i.text).length>200000))return send(res,413,{error:'Each text item is limited to 200,000 characters.'});
      const clean=items.map(i=>{if(i?.kind==='text'&&typeof i.text==='string'&&i.text)return{kind:'text',text:i.text,...(TYPES.includes(i.as)?{as:i.as}:{})};
        if(i?.kind==='file'&&typeof i.data==='string'&&/^[A-Za-z0-9+/]*={0,2}$/.test(i.data)&&i.data.replace(/=+$/,'').length%4!==1){size+=Buffer.byteLength(i.data,'base64');return{kind:'file',name:Array.from(str(i.name)||'file').slice(0,120).join('').replace(/[\/\\\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^[._]*_|^\.+/,'_'),type:str(i.type).slice(0,80),data:i.data}}
        throw 400});
      if(size>MAXFILES)return send(res,413,{error:'Files are limited to 10 MB in total.'});
      const json=JSON.stringify(clean);
      const mins=[10,60,1440,10080].includes(b.minutes)?b.minutes:1440;
      const pw=typeof b.password==='string'&&b.password?b.password.slice(0,100):null,salt=pw?crypto.randomBytes(16):null;
      const views=b.maxViews===undefined||b.maxViews===null?0:b.maxViews;
      if(views!==0&&!(Number.isInteger(views)&&views>=1&&views<=100))return send(res,400,{error:'The open limit must be from 1 to 100.'});
      const k=code(),id=codeIds(k,key)[0],owner=crypto.randomBytes(24).toString('hex'),expires=now()+mins*60000;
      const hash=pw?hashPw(pw,salt):null,src=sha(ip),stored=key?seal(json,key,k,id):json,bytes=Buffer.byteLength(stored);
      const used='COALESCE(SUM(LENGTH(CAST(items AS BLOB))),0) n, COUNT(*) c';
      let full=null;db.exec('BEGIN IMMEDIATE');
      try{
        const all=/** @type {any} */(db.prepare('SELECT '+used+' FROM shares').get()),own=/** @type {any} */(db.prepare('SELECT '+used+' FROM shares WHERE src=?').get(src));
        if(all.c>=maxShares||all.n+bytes>quota)full=[507,'The server is full. Try again later.'];
        else if(own.n+bytes>perAddr)full=[429,'You have too much stored. Revoke a share or wait for one to expire.'];
        else{db.prepare('INSERT INTO shares VALUES(?,?,?,?,?,?,?,?)').run(id,stored,expires,salt,hash,b.once?1:0,sha(owner),src);
          if(views&&!b.once)db.prepare('INSERT INTO views VALUES(?,?)').run(id,views)}
        db.exec('COMMIT');
      }catch(e){try{db.exec('ROLLBACK')}catch{/* SQLite already rolled back; keep the first error */}throw e}
      if(full)return send(res,full[0],{error:full[1]});
      const out={code:k,owner,expires};
      if(again)replies.set(again,{out,until:now()+KEEP});
      return send(res,201,out);
    }
    if(req.url==='/api/retrieve'){
      if(used_('r'+ip)>=10)return send(res,429,{error:'Too many attempts. Wait a minute.'});
      const c=norm(b.code),found=db.prepare('SELECT * FROM shares WHERE id=? AND expires>?');let id='',r=/** @type {any} */(null);
      for(const candidate of codeIds(c,key)){r=found.get(candidate,now());if(r){id=candidate;break}}
      if(!r){bump('r'+ip,60000);return send(res,404,{error:'No clipboard found. Check the code; it may have expired.'})}
      if(r.pw&&used_('p'+id)>=20)return send(res,429,{error:'Too many password attempts. Try again in 15 minutes.'});
      // Failed guesses are limited above. Right ones also cost a slow hash, so every attempt is limited.
      if(r.pw&&b.password&&bump('h'+ip,60000)>30)return send(res,429,{error:'Too many requests. Wait a minute.'});
      if(r.pw&&!(typeof b.password==='string'&&crypto.timingSafeEqual(hashPw(b.password.slice(0,100),r.salt),r.pw))){if(b.password){bump('r'+ip,60000);bump('p'+id,900000)}return send(res,401,{error:'Enter the correct password.',password:true})}
      // A receiver who has already left must not use up a one-time share or hold a download slot.
      if(res.destroyed)return;
      const mine=fetching.get(ip)||0;
      if(downloads>=maxDownloads||mine>=addrDownloads)return busy(res,'The server is busy. Try again shortly.');
      // Decrypted before anything is deleted, so a damaged row cannot use up a one-time share.
      const items=JSON.parse(unseal(r.items,key,c,id));
      downloads++;fetching.set(ip,mine+1);res.once('close',()=>{downloads--;const left=fetching.get(ip)-1;if(left)fetching.set(ip,left);else fetching.delete(ip)});res.setTimeout(60000,()=>res.destroy());
      if(r.once&&!db.prepare('DELETE FROM shares WHERE id=?').run(id).changes)return send(res,404,{error:'Already retrieved.'});
      // Counted and removed in one transaction, so simultaneous requests cannot exceed the limit.
      let remaining=null;db.exec('BEGIN IMMEDIATE');
      try{
        // Checked again inside the transaction, in case another process removed it since it was read.
        if(!r.once&&!db.prepare('SELECT 1 FROM shares WHERE id=?').get(id)){db.exec('COMMIT');return send(res,404,{error:'No clipboard found. Check the code; it may have expired.'})}
        const v=/** @type {any} */(db.prepare('UPDATE views SET remaining=remaining-1 WHERE id=? RETURNING remaining').get(id));
        if(v){remaining=v.remaining;if(remaining<=0){db.prepare('DELETE FROM shares WHERE id=?').run(id);db.prepare('DELETE FROM views WHERE id=?').run(id)}}
        db.exec('COMMIT');
      }catch(e){try{db.exec('ROLLBACK')}catch{/* already rolled back */}throw e}
      return send(res,200,{items,expires:r.expires,once:!!r.once,...(remaining===null?{}:{remaining})});
    }
    if(req.url==='/api/status'){
      // Lets a sender see whether their own shares still exist. Needs the owner token; returns no content.
      if(bump('s'+ip,60000)>30)return send(res,429,{error:'Too many requests. Wait a minute.'});
      if(!Array.isArray(b.shares)||b.shares.length>30)return send(res,400,{error:'Invalid request.'});
      const find=db.prepare('SELECT 1 FROM shares WHERE id=? AND owner=? AND expires>?');
      return send(res,200,{active:b.shares.map(x=>codeIds(norm(x?.code),key).some(id=>!!find.get(id,sha(str(x?.owner)),now())))});
    }
    if(req.url==='/api/revoke'){
      if(bump('v'+ip,60000)>60)return send(res,429,{error:'Too many requests. Wait a minute.'});
      let n=0;
      for(const id of codeIds(norm(b.code),key))if(db.prepare('DELETE FROM shares WHERE id=? AND owner=?').run(id,sha(str(b.owner))).changes){db.prepare('DELETE FROM views WHERE id=?').run(id);n++}
      return send(res,n?200:404,n?{ok:true}:{error:'Share not found.'});
    }
    send(res,404,{error:'Not found'});
  }catch(e){const s=typeof e==='number'?e:500;if(res.destroyed)return;if(s===408||s===413)res.setHeader('Connection','close');// A parse error quotes what it was reading, which could be someone's content.
    if(s===500)console.error(e instanceof SyntaxError?'SyntaxError: a stored share could not be read':e.message);send(res,s,{error:s===413?'Too large.':s===400?'Invalid request.':s===408?'Upload took too long.':'Server error.'})}});
  server.requestTimeout=60000;server.headersTimeout=15000;server.maxConnections=200;
  server.on('close',()=>{clearInterval(timer);db.close()});
  return server;
}
module.exports={createApp,netKey,codeIds,parseKey,norm};
if(require.main===module){
  const server=createApp({db:process.env.DB_PATH||'clipboard.db',trustProxy:process.env.TRUST_PROXY==='1',publicUrl:process.env.PUBLIC_URL,dataKey:process.env.DATA_KEY});
  server.listen(Number(process.env.PORT||3000),process.env.HOST||undefined,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
  // Finish requests in flight on stop or restart, but never hang: 10 seconds at most.
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{server.close(()=>process.exit(0));server.closeIdleConnections();setTimeout(()=>process.exit(0),10000).unref()});
}
