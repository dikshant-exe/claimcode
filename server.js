const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),zlib=require('node:zlib');
const {DatabaseSync}=require('node:sqlite');
const ledger=require('./ledger');
const{createGuard,wideNet}=require('./guard');
const A='23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LIMIT=14e6, MAXFILES=10e6;
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const str=v=>typeof v==='string'?v:'';
const TYPES=['text','number','phone','email','url','code'];
const norm=c=>str(c).toUpperCase().replace(/[^A-Z0-9]/g,'');
const code=()=>Array.from({length:10},()=>A[crypto.randomInt(A.length)]).join('');
const hashPw=(p,s)=>crypto.scryptSync(p,s,32);
// New share passwords: exactly six ASCII letters and digits with at least one of each, held as upper case.
// A share in pwrule may be all letters or all digits: some were made before both were required.
// public/app.js has the same patterns. They are tested before upper-casing, because toUpperCase turns some other
// characters (such as the long s) into A to Z.
const NEW_PASSWORD=/^(?=.*[A-Za-z])(?=.*[0-9])[A-Za-z0-9]{6}$/;
const PASSWORD=/^[A-Za-z0-9]{6}$/;
const BAD_PASSWORD='A password must be exactly 6 characters, using both letters (A–Z) and numbers (0–9).';
const BAD_TYPED='This password is exactly 6 letters or numbers.';
// With a data key, a copy of the database is useless without that key: lookups are keyed hashes and content is AES-256-GCM.
// This is encryption at rest, not end to end: the running server still sees what it is sent.
const parseKey=v=>{if(!v)return null;const k=/^[0-9a-f]{64}$/i.test(v)?Buffer.from(v,'hex'):Buffer.from(v,'base64');
  if(k.length!==32)throw Error('DATA_KEY must be 32 bytes, as 64 hex characters or base64.');return k};
const mac=(key,text)=>crypto.createHmac('sha256',key).update(text).digest();
/** The ids a code may be stored under: one per data key, newest first, then the plain hash of shares made without a key. */
const codeIds=(c,...keys)=>[...keys.filter(Boolean).map(k=>mac(k,'id:'+c).toString('hex')),sha(c)];
/** The current data key, then any older ones still needed to open shares made with them. */
const keyRing=(current,previous='')=>[parseKey(current),...str(previous).split(',').map(v=>parseKey(v.trim()))].filter(Boolean);
const seal=(json,key,c,id)=>{const iv=crypto.randomBytes(12),x=crypto.createCipheriv('aes-256-gcm',mac(key,'items:'+c),iv);x.setAAD(Buffer.from(id));
  const body=Buffer.concat([x.update(json,'utf8'),x.final()]);return Buffer.concat([iv,x.getAuthTag(),body])};
const unseal=(stored,key,c,id)=>{if(typeof stored==='string')return stored;const b=Buffer.from(stored),x=crypto.createDecipheriv('aes-256-gcm',mac(key,'items:'+c),b.subarray(0,12));
  x.setAAD(Buffer.from(id));x.setAuthTag(b.subarray(12,28));return Buffer.concat([x.update(b.subarray(28)),x.final()]).toString('utf8')};
// Limits apply per network. One IPv6 customer usually holds a whole /64, so count that as one.
const netKey=ip=>{const v4=ip.replace(/^::ffff:(?=\d+\.)/i,'');if(!net.isIPv6(v4))return v4;
  const[head,tail]=v4.split('%')[0].split('::'),a=head?head.split(':'):[],b=tail?tail.split(':'):[];
  const all=tail===undefined?a:[...a,...Array(Math.max(0,8-a.length-b.length)).fill('0'),...b];
  return all.slice(0,4).map(g=>parseInt(g,16).toString(16)).join(':')+'::/64'};
// JSON.parse builds a value for every bracket, comma and string, so one 14 MB body made of them took up to 2 GB
// of memory. A real request has a few hundred. Counted on the bytes, before anything is built.
const MAXPARTS=2000;
function tooManyParts(b){let n=0;
  for(let i=0;i<b.length;i++){const c=b[i];
    // '"' opens a string: jump to the quote that closes it, which is one after an even number of backslashes.
    if(c===34){for(;;){i=b.indexOf(34,i+1);if(i<0)return false;let s=i;while(b[s-1]===92)s--;if((i-s)%2===0)break}}
    else if(c!==44&&c!==91&&c!==123)continue;
    if(++n>MAXPARTS)return true}
  return false}
/** Holds the lock that keeps `admin.js restore` away for as long as this server is open. */
function createApp(options={}){
  const file=options.db??':memory:';
  const running=file===':memory:'?null:ledger.runningLock(file,false);
  if(file!==':memory:'&&!running)throw Error('Configuration: a restore of this database is in progress. Start the server when it has finished.');
  let server;try{server=buildApp(options)}catch(e){running?.close();throw e}
  server.on('close',()=>running?.close());
  return server;
}
function buildApp({db:file=':memory:',now=Date.now,trustProxy=false,quota=500e6,perAddr=50e6,maxShares=1000,publicUrl='',dataKey='',maxUploads=4,maxInflight=40e6,maxDownloads=8,addrDownloads=4,uploadMs=30000,previousDataKeys='',downloadMs=600000,minFree=100e6,statsMs=0,ledger:ledgerPath='',sweepMs=60000,downloadBudget=2e9,smallSlots=0,perAddrShares=100,challenge=true,guard:tuning={}}={}){
  const key=parseKey(dataKey),ring=keyRing(dataKey,previousDataKeys),secure=/^https:/i.test(publicUrl||'');
  const db=new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=2000');
  // Serving from a damaged file (a bad disk, a backup copied beside a leftover journal) does more harm than not starting.
  let intact='';try{intact=/** @type {any} */(db.prepare('PRAGMA quick_check(1)').get()).quick_check}catch(e){if(e.errcode!==11&&e.errcode!==26){db.close();throw e}}
  if(intact!=='ok'){db.close();throw Error('Configuration: the database is damaged. Restore a backup (scripts/admin.js restore) or move it aside; see docs/BACKUP_AND_RECOVERY.md.')}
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
  // Shares whose password follows the six-character rule. A share that is not listed was made before the rule,
  // and its password is compared exactly as typed.
  db.exec('CREATE TABLE IF NOT EXISTS pwrule(id TEXT PRIMARY KEY)');
  // Applied before the first request, so a restored database cannot serve what was revoked or used up since.
  const journal=file===':memory:'?null:ledgerPath||file+'.ledger';
  ledger.tables(db);
  const heldBecause=journal?ledger.reconcile(db,journal):'';
  const held=()=>/** @type {any} */(db.prepare('SELECT COUNT(*) c FROM held').get()).c;
  const isHeld=id=>!!db.prepare('SELECT 1 FROM held WHERE id=?').get(id);
  // Addresses are few enough to try them all, so with a data key their hashes are keyed with it.
  const tag=(label,v)=>key?mac(key,label+v).toString('hex'):sha(v);
  const addressIds=ip=>[...ring.map(k=>mac(k,'src:'+ip).toString('hex')),sha(ip)];
  const used_=k=>/** @type {any} */(db.prepare('SELECT n FROM limits WHERE k=? AND until>=?').get(tag('limit:',k),now()))?.n||0;
  // all(), not get(): get() hands back the row even when saving it then fails, and the attempt would go uncounted.
  const bump=(k,win,by=1)=>/** @type {any} */(db.prepare('INSERT INTO limits VALUES(?1,?4,?3) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN until<?2 THEN ?4 ELSE n+?4 END,until=CASE WHEN until<?2 THEN ?3 ELSE until END RETURNING n').all(tag('limit:',k),now(),now()+win,by))[0].n;
  const log=(level,event,fields)=>(level==='info'?console.log:console.error)(JSON.stringify({time:new Date(now()).toISOString(),level,event,...fields}));
  const guard=createGuard({bump,used:used_,now,log,challenge,...tuning});
  let inflight=0,downloads=0,small=0;const uploading=new Map(),fetching=new Map();
  // Answers to recent creations, so a retry after a lost reply gets the same share. Memory only, never written to disk.
  const replies=new Map(),KEEP=600000;
  const fresh=()=>({requests:0,ok:0,refused:0,limited:0,busy:0,full:0,failed:0,aborted:0,cleanup_failures:0,slowest_ms:0});
  let counts=fresh();
  const failed=e=>{counts.cleanup_failures++;log('error','cleanup_failed',{error:e.message})};
  if(heldBecause)log('error','restore_hold',{reason:heldBecause,shares_held:held()});
  // Totals only: nothing here identifies a person or a share.
  const snapshot=()=>{
    const r=/** @type {any} */(db.prepare('SELECT COUNT(*) shares, COALESCE(SUM(LENGTH(CAST(items AS BLOB))),0) bytes FROM shares').get()),free=freeBytes();
    const alerts=[...(r.bytes>=quota*.8||r.shares>=maxShares*.8?['storage_above_80_percent']:[]),...(free!==null&&free<minFree?['disk_low']:[]),...(counts.failed?['request_failures']:[]),...(counts.cleanup_failures?['cleanup_failures']:[]),...(held()?['shares_held']:[]),
      ...(unready()?['not_ready']:[]),...(counts.limited>100?['many_requests_limited']:[]),...(counts.busy>20?['server_busy']:[]),...(process.memoryUsage.rss()>800e6?['memory_high']:[])];
    const guessing=guard.take();
    return{...counts,...guessing.counts,shares:r.shares,stored_bytes:r.bytes,free_disk_bytes:free,alerts:[...alerts,...guessing.alerts]};
  };
  const freeBytes=()=>{if(file===':memory:')return null;try{
    // The ledger may be on its own volume, and revoking needs room there too.
    return Math.min(...[file,...(journal?[ledger.canonical(journal)]:[])].map(p=>{const f=fs.statfsSync(path.dirname(path.resolve(p)));return f.bavail*f.bsize}))}catch{return null}};
  const report=statsMs?setInterval(()=>{try{const s=snapshot();counts=fresh();log(s.alerts.length?'warn':'info','stats',s)}catch(e){log('error','stats_failed',{error:e.message})}},statsMs):null;
  report?.unref();
  // Ready means able to take a new share: the database accepts a write and the disk has room.
  // The reason is for the log only: the address answers yes or no.
  const unready=()=>{
    try{db.exec('BEGIN IMMEDIATE');db.exec('ROLLBACK')}catch(e){return'database: '+e.message}
    if(journal)try{ledger.check(db,journal);if(!fs.statSync(journal).isFile())return'ledger: not a file';fs.accessSync(journal,fs.constants.W_OK)}catch(e){return'ledger: '+e.message}
    const free=freeBytes();return free===null||free>=minFree?'':'disk_low'};
  let wasReady=true;
  /** Says once when the service stops being able to take shares, and once when it can again. */
  const watch=()=>{try{const why=unready();if(!why!==wasReady){wasReady=!why;log(why?'error':'info',why?'not_ready':'ready_again',why?{reason:why}:{})}}catch(e){failed(e)}};
  const ROUTES=['/api/shares','/api/retrieve','/api/revoke','/api/status'];
  const sweep=()=>{try{if(db.prepare('DELETE FROM shares WHERE expires<=?').run(now()).changes)db.exec('DELETE FROM views WHERE id NOT IN (SELECT id FROM shares);DELETE FROM pwrule WHERE id NOT IN (SELECT id FROM shares);DELETE FROM held WHERE id NOT IN (SELECT id FROM shares)')}catch(e){failed(e)}
    try{db.prepare('DELETE FROM limits WHERE until<?').run(now())}catch(e){failed(e)}};
  // Rewriting the ledger is left to the timer, and only once it has doubled, so requests never wait on it.
  let compacted=0;
  const tidy=()=>{try{if(journal&&fs.statSync(journal).size>Math.max(1e6,2*compacted)){ledger.prune(db,journal,now());compacted=fs.statSync(journal).size}}catch(e){failed(e)}};
  const timer=setInterval(()=>{sweep();tidy();watch()},sweepMs);timer.unref();
  const send=(res,status,body,type='application/json')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':res.getHeader('Cache-Control')||'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Robots-Tag':type.startsWith('text/html')&&status===200?'all':'noindex','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; media-src data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=()',...(secure?{'Strict-Transport-Security':'max-age=31536000'}:{})});res.end(type==='application/json'?JSON.stringify(body):body)};
  const read=(req,limit)=>new Promise((ok,no)=>{const c=[];let n=0;const t=setTimeout(()=>fail(408),uploadMs);
    const fail=e=>{clearTimeout(t);req.removeAllListeners('data');req.resume();no(e)};
    req.on('data',d=>{n+=d.length;if(n>limit)fail(413);else c.push(d)});
    req.on('end',()=>{clearTimeout(t);try{const raw=Buffer.concat(c);if(tooManyParts(raw))return no(400);ok(JSON.parse(raw.toString()))}catch{no(400)}});
    req.on('error',()=>fail(400));req.on('close',()=>{if(!req.complete)fail(400)})});
  // The rest of a refused upload is read and thrown away before answering: closing on a sender mid-body
  // resets the connection, and they never learn why. Nothing is kept, and requestTimeout bounds the wait.
  const busy=(res,msg)=>{const answer=()=>{if(res.destroyed)return;res.setHeader('Retry-After','10');send(res,503,{error:msg})};
    if(res.req.complete)return answer();res.req.once('end',answer);res.req.resume()};
  const files=Object.fromEntries([['index.html','text/html; charset=utf-8'],['app.js','text/javascript'],['pow.js','text/javascript'],['theme.js','text/javascript'],['zip.js','text/javascript'],['detect.js','text/javascript'],['library.js','text/javascript'],['commands.js','text/javascript'],['vendor/qrcode.js','text/javascript'],['style.css','text/css'],['favicon.svg','image/svg+xml'],['sw.js','text/javascript'],['manifest.webmanifest','application/manifest+json'],['icon-192.png','image/png'],['icon-512.png','image/png'],['icon-maskable.png','image/png'],['og.png','image/png'],['about.html','text/html; charset=utf-8'],['privacy.html','text/html; charset=utf-8'],['terms.html','text/html; charset=utf-8'],['features.html','text/html; charset=utf-8'],['help.html','text/html; charset=utf-8'],['settings.html','text/html; charset=utf-8'],['offline.html','text/html; charset=utf-8'],['nav.js','text/javascript'],['settings.js','text/javascript'],['fonts/instrument.woff2','font/woff2'],['fonts/martian.woff2','font/woff2']].map(([f,t])=>['/'+(f==='index.html'?'':f.replace(/\.html$/,'')),[f,t]]));
  // Canonical address, social image and sitemap need the public origin, which only the operator knows.
  const origin=publicUrl&&new URL(publicUrl).origin;
  const robots='User-agent: *\nDisallow: /api/\n'+(origin?'Sitemap: '+origin+'/sitemap.xml\n':'');
  const page=(f,t)=>{const body=fs.readFileSync(path.join(__dirname,'public',f));if(!origin||!t.startsWith('text/html'))return body;
    const url=origin+(f==='index.html'?'/':'/'+f.replace(/\.html$/,''));
    return body.toString().replace('</head>',`<link rel="canonical" href="${url}">\n<meta property="og:url" content="${url}">\n<meta property="og:image" content="${origin}/og.png">\n<meta name="twitter:card" content="summary_large_image">\n</head>`)};
  const assets=new Map();
  const server=http.createServer(async(req,res)=>{const requestId=crypto.randomUUID(),started=Date.now();
    // Only known routes are named in logs: any other address could carry something private.
    const route=ROUTES.includes(String(req.url))?String(req.url):'other';
    res.setHeader('X-Request-ID',requestId);
    res.once('close',()=>{const ms=Date.now()-started,s=res.statusCode;counts.requests++;counts.slowest_ms=Math.max(counts.slowest_ms,ms);
      counts[!res.writableFinished?'aborted':s===429?'limited':s===503?'busy':s===507?'full':s>=500?'failed':s>=400?'refused':'ok']++;
      if(res.writableFinished&&s>=500&&s!==503&&s!==507)log('error','request_failed',{id:requestId,route,status:s,ms})});
    try{
    const read_=req.method==='GET'||req.method==='HEAD',asked=String(req.url).split('?')[0];
    if(read_&&asked==='/healthz'){try{db.prepare('SELECT 1 FROM shares LIMIT 1').get()}catch{return send(res,503,{ok:false})}return send(res,200,{ok:true})}
    if(read_&&asked==='/readyz'){const ok=!unready();return send(res,ok?200:503,{ok})}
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
      // Small uploads (text) have their own places, so that a few slow large ones cannot keep everyone out.
      const light=smallSlots>0&&len<=65536;
      if(mine>=2||(light?small>=smallSlots:total-small>=maxUploads)||inflight+len>maxInflight)return busy(res,'The server is busy. Try again shortly.');
      uploading.set(ip,mine+1);inflight+=len;if(light)small++;
      try{b=await read(req,LIMIT)}finally{inflight-=len;if(light)small--;const left=(uploading.get(ip)||1)-1;if(left)uploading.set(ip,left);else uploading.delete(ip)}
    }else b=await read(req,4096);
    if(!b||typeof b!=='object')throw 400;sweep();
    if(req.url==='/api/shares'){
      const again=/^[0-9a-f]{32}$/.test(str(b.key))?sha(ip+'|'+b.key):null;
      for(const[k0,v]of replies){if(v.until>now()&&replies.size<=1000)break;replies.delete(k0)}
      if(again&&replies.has(again))return send(res,201,replies.get(again).out);
      if(bump('c'+ip,600000)>20)return send(res,429,{error:'Too many shares. Try again later.'});
      // One customer is often given thousands of IPv6 /64 blocks, so the whole /48 has a ceiling too.
      if(ip.endsWith('::/64')&&bump('C'+ip.split(':').slice(0,3).join(':'),600000)>100)return send(res,429,{error:'Too many shares. Try again later.'});
      // A wrong type must not silently create a share with less protection than was asked for.
      if((b.password!=null&&typeof b.password!=='string')||(b.once!=null&&typeof b.once!=='boolean'))return send(res,400,{error:'Invalid request.'});
      if(b.password&&!NEW_PASSWORD.test(b.password))return send(res,400,{error:BAD_PASSWORD});
      const items=b.items;let size=0;
      if(!Array.isArray(items)||!items.length||items.length>30)return send(res,400,{error:'Add 1 to 30 items.'});
      if(items.some(i=>i?.kind==='text'&&str(i.text).length>200000))return send(res,413,{error:'Each text item is limited to 200,000 characters.'});
      const clean=items.map(i=>{if(i?.kind==='text'&&typeof i.text==='string'&&i.text)return{kind:'text',text:i.text,...(TYPES.includes(i.as)?{as:i.as}:{})};
        if(i?.kind==='file'&&typeof i.data==='string'&&/^[A-Za-z0-9+/]*={0,2}$/.test(i.data)&&i.data.replace(/=+$/,'').length%4!==1){size+=Buffer.byteLength(i.data,'base64');return{kind:'file',name:Array.from(str(i.name)||'file').slice(0,120).join('').replace(/[\/\\\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^[._]*_|^\.+/,'_'),type:str(i.type).slice(0,80),data:i.data}}
        throw 400});
      if(size>MAXFILES)return send(res,413,{error:'Files are limited to 10 MB in total.'});
      const json=JSON.stringify(clean);
      const mins=[10,60,1440,10080].includes(b.minutes)?b.minutes:1440;
      const pw=b.password?b.password.toUpperCase():null,salt=pw?crypto.randomBytes(16):null;
      const views=b.maxViews===undefined||b.maxViews===null?0:b.maxViews;
      if(views!==0&&!(Number.isInteger(views)&&views>=1&&views<=100))return send(res,400,{error:'The open limit must be from 1 to 100.'});
      // Stop taking shares while there is still room: revoking, opening once and cleaning up all need to write.
      const free=freeBytes();if(free!==null&&free-Buffer.byteLength(json)<minFree)return send(res,507,{error:'The server is full. Try again later.'});
      const k=code(),id=codeIds(k,key)[0],owner=crypto.randomBytes(24).toString('hex'),expires=now()+mins*60000;
      // For IPv6 the /48 is stored in front of the /64, so that what one customer holds can be added up.
      const block=ip.endsWith('::/64')?ip.split(':').slice(0,3).join(':'):'',blocks=block?addressIds(block):[];
      const hash=pw?hashPw(pw,salt):null,src=(block?tag('src:',block)+'.':'')+tag('src:',ip),stored=key?seal(json,key,k,id):json,bytes=Buffer.byteLength(stored);
      const used='COALESCE(SUM(LENGTH(CAST(items AS BLOB))),0) n, COUNT(*) c';
      let full=null;db.exec('BEGIN IMMEDIATE');
      try{
        const all=/** @type {any} */(db.prepare('SELECT '+used+' FROM shares').get()),mine=addressIds(ip),ids=[...mine,...blocks.map((b,i)=>b+'.'+mine[i])],own=/** @type {any} */(db.prepare('SELECT '+used+' FROM shares WHERE src IN ('+ids.map(()=>'?').join()+')').get(...ids));
        const wide=block?/** @type {any} */(db.prepare('SELECT '+used+' FROM shares WHERE '+blocks.map(()=>'src LIKE ?').join(' OR ')).get(...blocks.map(b=>b+'.%'))):{n:0,c:0};
        if(all.c>=maxShares||all.n+bytes>quota)full=[507,'The server is full. Try again later.'];
        // A tenth of the store for one network, in bytes and in number; four tenths for one IPv6 /48.
        else if(own.n+bytes>perAddr||own.c>=perAddrShares||wide.n+bytes>4*perAddr||wide.c>=4*perAddrShares)full=[429,'You have too much stored. Revoke a share or wait for one to expire.'];
        else{db.prepare('INSERT INTO shares VALUES(?,?,?,?,?,?,?,?)').run(id,stored,expires,salt,hash,b.once?1:0,sha(owner),src);
          if(views&&!b.once)db.prepare('INSERT INTO views VALUES(?,?)').run(id,views);
          if(pw)db.prepare('INSERT INTO pwrule VALUES(?)').run(id)}
        db.exec('COMMIT');
      }catch(e){try{db.exec('ROLLBACK')}catch{/* SQLite already rolled back; keep the first error */}throw e}
      if(full)return send(res,full[0],{error:full[1]});
      const out={code:k,owner,expires};
      if(again)replies.set(again,{out,until:now()+KEEP});
      return send(res,201,out);
    }
    if(req.url==='/api/retrieve'){
      if(used_('r'+ip)>=10)return send(res,429,{error:'Too many attempts. Wait a minute.'});
      // After many failures, work is asked for before the code is looked at, so the answer says nothing about it.
      const c=norm(b.code),wide=wideNet(ip),need=guard.required(wide);
      if(need&&!guard.accept(b.proof,c,need))return send(res,429,{error:'Many wrong codes have been tried. Reload the page and try again.',challenge:guard.puzzle(c,need)});
      const found=db.prepare('SELECT * FROM shares WHERE id=? AND expires>?');let id='',used=key,r=/** @type {any} */(null);
      for(const[i,candidate]of codeIds(c,...ring).entries()){r=found.get(candidate,now());if(r){id=candidate;used=ring[i];break}}
      if(r&&isHeld(id))r=null;
      if(!r){bump('r'+ip,60000);guard.failed(wide,'code');return send(res,404,{error:'No clipboard found. Check the code; it may have expired.'})}
      if(r.pw&&used_('p'+id)>=20)return send(res,429,{error:'Too many password attempts. Try again in 15 minutes.'});
      // Failed guesses are limited above. Right ones also cost a slow hash, so every attempt is limited.
      if(r.pw&&b.password&&bump('h'+ip,60000)>30)return send(res,429,{error:'Too many requests. Wait a minute.'});
      const ruled=!!(r.pw&&db.prepare('SELECT 1 FROM pwrule WHERE id=?').get(id));
      // What to hash: for a listed share only a well-formed password, in upper case; otherwise the text as it was sent.
      const typed=typeof b.password!=='string'?null:!ruled?b.password.slice(0,100):PASSWORD.test(b.password)?b.password.toUpperCase():null;
      // A badly formed password counts against the same limits as a wrong one.
      if(r.pw&&!(typed!==null&&crypto.timingSafeEqual(hashPw(typed,r.salt),r.pw))){if(b.password){bump('r'+ip,60000);bump('p'+id,900000);guard.failed(wide,'password')}return send(res,401,{error:ruled&&b.password&&typed===null?BAD_TYPED:'Enter the correct password.',password:true,...(ruled?{sixCharacters:true}:{})})}
      // A receiver who has already left must not use up a one-time share or hold a download slot.
      if(res.destroyed)return;
      const mine=fetching.get(ip)||0;
      if(downloads>=maxDownloads||mine>=addrDownloads)return busy(res,'The server is busy. Try again shortly.');
      // Opening the same share again and again must not use unlimited bandwidth. Checked before anything is used up.
      if(used_('d'+ip)>=downloadBudget)return send(res,429,{error:'Too much downloaded from your network. Wait a few minutes.'});
      // Decrypted before anything is deleted, so a damaged row cannot use up a one-time share.
      const items=JSON.parse(unseal(r.items,used,c,id));
      downloads++;fetching.set(ip,mine+1);res.once('close',()=>{downloads--;const left=fetching.get(ip)-1;if(left)fetching.set(ip,left);else fetching.delete(ip)});res.setTimeout(60000,()=>res.destroy());
      // The idle timeout alone lets a reader who takes one byte at a time hold a download slot for ever.
      const deadline=setTimeout(()=>res.destroy(),downloadMs);res.once('close',()=>clearTimeout(deadline));
      // Counted, removed and written to the ledger in one transaction, so simultaneous requests cannot exceed a limit.
      let remaining=null,gone=false;
      ledger.invalidate(db,journal,()=>{
        // Checked again inside the transaction, in case another process removed it since it was read.
        if(!db.prepare('SELECT 1 FROM shares WHERE id=?').get(id)){gone=true;return[]}
        const v=r.once?null:/** @type {any} */(db.prepare('UPDATE views SET remaining=remaining-1 WHERE id=? RETURNING remaining').all(id)[0]);
        if(v)remaining=v.remaining;
        if(r.once||(v&&remaining<=0)){db.prepare('DELETE FROM shares WHERE id=?').run(id);db.prepare('DELETE FROM views WHERE id=?').run(id);return[{id,x:r.expires}]}
        return v?[{id,x:r.expires,left:remaining}]:[];
      });
      if(gone)return send(res,404,{error:r.once?'Already retrieved.':'No clipboard found. Check the code; it may have expired.'});
      bump('d'+ip,600000,r.items.length);
      return send(res,200,{items,expires:r.expires,once:!!r.once,...(remaining===null?{}:{remaining})});
    }
    if(req.url==='/api/status'){
      // Lets a sender see whether their own shares still exist. Needs the owner token; returns no content.
      if(bump('s'+ip,60000)>30)return send(res,429,{error:'Too many requests. Wait a minute.'});
      if(!Array.isArray(b.shares)||b.shares.length>30)return send(res,400,{error:'Invalid request.'});
      const find=db.prepare('SELECT 1 FROM shares WHERE id=? AND owner=? AND expires>?');
      // Revoked, used up and expired shares are all 'gone': nothing about an ended share is kept to tell them apart.
      const state=b.shares.map(x=>{const id=codeIds(norm(x?.code),...ring).find(id=>!!find.get(id,sha(str(x?.owner)),now()));
        return id===undefined?'gone':isHeld(id)?'held':'active'});
      // A held share may be served again, so it is neither true nor false: senders' pages record false as ended for good.
      return send(res,200,{active:state.map(s=>s==='held'?null:s==='active'),state});
    }
    if(req.url==='/api/revoke'){
      if(bump('v'+ip,60000)>60)return send(res,429,{error:'Too many requests. Wait a minute.'});
      let n=0;
      ledger.invalidate(db,journal,()=>codeIds(norm(b.code),...ring).flatMap(id=>{
        const x=/** @type {any} */(db.prepare('DELETE FROM shares WHERE id=? AND owner=? RETURNING expires').all(id,sha(str(b.owner)))[0])?.expires;
        if(x===undefined)return[];db.prepare('DELETE FROM views WHERE id=?').run(id);db.prepare('DELETE FROM held WHERE id=?').run(id);n++;return[{id,x}]}));
      return send(res,n?200:404,n?{ok:true}:{error:'Share not found.'});
    }
    send(res,404,{error:'Not found'});
  }catch(e){// SQLite result 13 is "database or disk is full".
    const s=typeof e==='number'?e:e?.errcode===13||e?.code==='ENOSPC'?507:500;
    if(e?.errcode===13)log('error','disk_full',{id:requestId,route});if(res.destroyed)return;if(s===408||s===413)res.setHeader('Connection','close');
    // A parse error quotes what it was reading, which could be someone's content.
    if(s===500)log('error','request_error',{id:requestId,route,error:e instanceof SyntaxError?'SyntaxError: a stored share could not be read':e.message});
    send(res,s,{error:s===413?'Too large.':s===400?'Invalid request.':s===408?'Upload took too long.':s===507?'The server is full. Try again later.':'Server error.'})}});
  server.requestTimeout=60000;server.headersTimeout=15000;server.maxConnections=200;
  server.on('close',()=>{clearInterval(timer);if(report)clearInterval(report);db.close()});
  return Object.assign(server,{snapshot});
}
/** Reads the environment, stopping on a value that would quietly weaken or break the service. Never repeats a secret. */
function readConfig(env){
  const port=Number(env.PORT||3000),host=env.HOST||undefined,warnings=[];
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('PORT must be a number from 0 to 65535.');
  if(!['','0','1'].includes(env.TRUST_PROXY||''))throw Error('TRUST_PROXY must be 1 or 0.');
  let url=null;if(env.PUBLIC_URL){try{url=new URL(env.PUBLIC_URL)}catch{/* reported below */}
    if(!url||!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('PUBLIC_URL must be an http or https address without a user name.')}
  keyRing(env.DATA_KEY,env.DATA_KEY_PREVIOUS);
  const minFreeMB=Number(env.MIN_FREE_MB||100);
  if(!(minFreeMB>=0))throw Error('MIN_FREE_MB must be 0 or more.');
  const downloadMB=Number(env.DOWNLOAD_MB_PER_10MIN||2000);
  if(!(downloadMB>0))throw Error('DOWNLOAD_MB_PER_10MIN must be more than 0.');
  if(!['','0','1'].includes(env.GUESS_CHALLENGE||''))throw Error('GUESS_CHALLENGE must be 1 or 0.');
  if(env.TRUST_PROXY==='1'&&!['127.0.0.1','::1','localhost'].includes(host||''))warnings.push('TRUST_PROXY=1 while listening beyond this machine: anyone who can reach the port can choose the address limits apply to.');
  if(url?.protocol==='https:'&&!env.DATA_KEY)warnings.push('DATA_KEY is not set: a copy of the database would be readable.');
  return{port,host,warnings,options:{db:env.DB_PATH||'clipboard.db',trustProxy:env.TRUST_PROXY==='1',publicUrl:env.PUBLIC_URL,minFree:minFreeMB*1e6,ledger:env.LEDGER_PATH,downloadBudget:downloadMB*1e6,smallSlots:16,challenge:env.GUESS_CHALLENGE!=='0',dataKey:env.DATA_KEY,previousDataKeys:env.DATA_KEY_PREVIOUS,statsMs:300000}};
}
module.exports={createApp,netKey,codeIds,keyRing,parseKey,norm,readConfig};
if(require.main===module){
  // The database and anything written beside it are for this user only.
  process.umask(0o077);
  let config;try{config=readConfig(process.env)}catch(e){console.error('Configuration: '+e.message);process.exit(1)}
  const{port,host,warnings,options}=config;
  for(const w of warnings)console.warn('Warning: '+w);
  let server;try{server=createApp(options)}catch(e){console.error(e.message);process.exit(1)}
  server.listen(port,host,()=>console.log('http://localhost:'+port));
  // Finish requests in flight on stop or restart, but never hang: 10 seconds at most.
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{server.close(()=>process.exit(0));server.closeIdleConnections();setTimeout(()=>process.exit(0),10000).unref()});
}
