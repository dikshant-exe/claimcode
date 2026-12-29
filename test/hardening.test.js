const test=require('node:test'),assert=require('node:assert'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync,spawnSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {createApp,readConfig}=require('../server');
const K1='1'.repeat(64),K2='2'.repeat(64),ADMIN=path.join(__dirname,'../scripts/admin.js');
const items=[{kind:'text',text:'keep me private'}];
const tmp=()=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cc-')),'c.db');
async function start(t,o){const s=createApp({trustProxy:true,...o});await new Promise(r=>s.listen(0,r));
  let open=true;const stop=()=>new Promise(r=>{if(!open)return r();open=false;s.closeAllConnections();s.close(r)});t.after(stop);
  const url='http://127.0.0.1:'+s.address().port;
  const api=async(p,b,ip='1.1.1.1')=>{const r=await fetch(`${url}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-for':ip},body:JSON.stringify(b)});return{status:r.status,id:r.headers.get('x-request-id'),...await r.json()}};
  return{s,url,api,stop}}
const all=(file,sql)=>{const d=new DatabaseSync(file);try{return d.prepare(sql).all()}finally{d.close()}};

test('a rotated data key still opens, revokes and lists older shares; new shares use the new key',async t=>{const db=tmp();
  let a=await start(t,{db,dataKey:K1});const old=await a.api('shares',{items}),gone=await a.api('shares',{items});await a.stop();
  a=await start(t,{db,dataKey:K2,previousDataKeys:K1});const fresh=await a.api('shares',{items});
  assert.equal((await a.api('retrieve',old)).items[0].text,'keep me private');
  assert.deepEqual((await a.api('status',{shares:[old,fresh]})).active,[true,true]);
  assert.equal((await a.api('revoke',gone)).status,200);await a.stop();
  a=await start(t,{db,dataKey:K2});
  assert.equal((await a.api('retrieve',fresh)).status,200);assert.equal((await a.api('retrieve',old)).status,404)});

test('with a data key, stored address hashes cannot be rebuilt from the address alone',async t=>{const db=tmp(),a=await start(t,{db,dataKey:K1});
  await a.api('shares',{items},'203.0.113.9');await a.api('retrieve',{code:'WRONG'},'203.0.113.9');
  const plain=v=>crypto.createHash('sha256').update(v).digest('hex');
  assert.notEqual(all(db,'SELECT src FROM shares')[0].src,plain('203.0.113.9'));
  const keys=all(db,'SELECT k FROM limits').map(r=>r.k);
  for(const guess of['c203.0.113.9','r203.0.113.9'])assert.ok(!keys.includes(plain(guess)))});

test('setting or rotating a key does not reset the storage limit for a network',async t=>{const db=tmp(),big={items:[{kind:'text',text:'a'.repeat(1000)}]};
  let a=await start(t,{db,perAddr:1500});assert.equal((await a.api('shares',big)).status,201);await a.stop();
  a=await start(t,{db,perAddr:1500,dataKey:K1});assert.equal((await a.api('shares',big)).status,429);await a.stop();
  a=await start(t,{db,perAddr:1500,dataKey:K2,previousDataKeys:K1});assert.equal((await a.api('shares',big)).status,429)});

test('a reader who stops reading loses the download slot after a deadline',async t=>{const a=await start(t,{downloadMs:300,maxDownloads:1});
  const c=await a.api('shares',{items:[{kind:'file',name:'b',data:Buffer.alloc(8e6).toString('base64')}]});
  const q=http.request(a.url+'/api/retrieve',{method:'POST',headers:{'Content-Type':'application/json'}});q.on('error',()=>{});
  const res=await new Promise(r=>{q.on('response',r);q.end(JSON.stringify({code:c.code}))});res.pause();res.on('error',()=>{});t.after(()=>q.destroy());
  assert.equal((await a.api('retrieve',c,'2.2.2.2')).status,503);
  await new Promise(r=>setTimeout(r,600));assert.equal((await a.api('retrieve',c,'2.2.2.2')).status,200)});

test('two server processes on one database still allow exactly one open of a one-time share',async t=>{const db=tmp();
  const a=await start(t,{db}),b=await start(t,{db});
  for(let n=0;n<5;n++){const c=await a.api('shares',{items,once:true},'9.0.0.'+n);
    const r=await Promise.all(Array.from({length:8},(_,i)=>(i%2?a:b).api('retrieve',c,`8.${n}.0.${i}`)));
    assert.equal(r.filter(x=>x.status===200).length,1)}});

test('health and readiness: ready needs a writable database and free disk',async t=>{const db=tmp(),a=await start(t,{db,minFree:0});
  const get=async(s,p)=>(await fetch(s.url+p)).status;
  assert.equal(await get(a,'/healthz'),200);assert.equal(await get(a,'/readyz'),200);
  const lock=new DatabaseSync(db);lock.exec('BEGIN IMMEDIATE');assert.equal(await get(a,'/readyz'),503);lock.exec('ROLLBACK');lock.close();
  assert.equal(await get(a,'/readyz'),200);
  const full=await start(t,{db:tmp(),minFree:Number.MAX_SAFE_INTEGER});assert.equal(await get(full,'/readyz'),503);assert.equal(await get(full,'/healthz'),200)});

test('a failed request logs its id and route, never what was sent',async t=>{const lines=[];t.mock.method(console,'error',l=>lines.push(String(l)));
  const db=tmp(),a=await start(t,{db});const lock=new DatabaseSync(db);lock.exec('BEGIN EXCLUSIVE');
  const r=await a.api('shares',{items:[{kind:'text',text:'SECRET-CONTENT'}],password:'SECRET-PASSWORD'});lock.exec('ROLLBACK');lock.close();
  assert.equal(r.status,500);await new Promise(x=>setTimeout(x,20));
  const logged=lines.map(l=>JSON.parse(l));
  assert.ok(logged.some(l=>l.event==='request_failed'&&l.id===r.id&&l.route==='/api/shares'&&l.status===500));
  assert.doesNotMatch(lines.join(),/SECRET|1\.1\.1\.1/)});

test('a full disk or database is reported as a full server and leaves nothing behind',async t=>{const real=DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype,'prepare',function(sql){if(sql.startsWith('INSERT INTO shares'))throw Object.assign(Error('database or disk is full'),{errcode:13});return real.call(this,sql)});
  t.mock.method(console,'error',()=>{});const db=tmp(),a=await start(t,{db});
  assert.equal((await a.api('shares',{items})).status,507);assert.equal(all(db,'SELECT COUNT(*) n FROM shares')[0].n,0)});

test('totals count outcomes and warn when storage is nearly full',async t=>{const a=await start(t,{maxShares:1});
  await a.api('shares',{items});await a.api('retrieve',{code:'NOPE'});await a.api('shares',{items});await new Promise(r=>setTimeout(r,20));
  const s=a.s.snapshot();assert.equal(s.requests,3);assert.equal(s.ok,1);assert.equal(s.refused,1);assert.equal(s.full,1);assert.equal(s.shares,1);
  assert.deepEqual(s.alerts,['storage_above_80_percent'])});

test('an unsafe configuration is refused or warned about, without repeating secrets',()=>{
  for(const env of[{PORT:'abc'},{PORT:'70000'},{TRUST_PROXY:'yes'},{PUBLIC_URL:'claimcode'},{MIN_FREE_MB:'lots'},{MIN_FREE_MB:'-1'},{DOWNLOAD_MB_PER_10MIN:'0'},{DOWNLOAD_MB_PER_10MIN:'much'},{PUBLIC_URL:'https://u:hunter2@x.test'},{DATA_KEY:'hunter2'},{DATA_KEY:K1,DATA_KEY_PREVIOUS:'hunter2'}])
    assert.throws(()=>readConfig(env),e=>!e.message.includes('hunter2'),JSON.stringify(env));
  assert.equal(readConfig({HOST:'127.0.0.1',TRUST_PROXY:'1',PUBLIC_URL:'https://x.test',DATA_KEY:K1}).warnings.length,0);
  assert.equal(readConfig({TRUST_PROXY:'1',PUBLIC_URL:'https://x.test'}).warnings.length,2)});

test('a backup taken while the server runs restores and opens',async t=>{const db=tmp(),copy=db+'.backup',env={...process.env,DB_PATH:db,DATA_KEY:K1};
  let a=await start(t,{db,dataKey:K1});const kept=await a.api('shares',{items}),revoked=await a.api('shares',{items});
  const run=(...args)=>execFileSync(process.execPath,[ADMIN,...args],{env,stdio:['ignore','pipe','pipe']}).toString();
  run('backup',copy);assert.equal(fs.statSync(copy).mode&0o777,0o600);assert.match(run('verify',copy),/Intact\. 2 live/);
  assert.equal(spawnSync(process.execPath,[ADMIN,'backup',copy],{env}).status,1);
  await a.api('revoke',revoked);await a.stop();fs.copyFileSync(copy,db);
  a=await start(t,{db,dataKey:K1});
  assert.equal((await a.api('retrieve',kept)).items[0].text,'keep me private');assert.equal((await a.api('retrieve',revoked)).status,404)});

test('verify reports a damaged backup',()=>{const bad=tmp();fs.writeFileSync(bad,crypto.randomBytes(8192));
  const r=spawnSync(process.execPath,[ADMIN,'verify',bad]);assert.notEqual(r.status,0)});

test('operator actions are recorded without codes or content',async t=>{const db=tmp(),a=await start(t,{db});const c=await a.api('shares',{items});
  execFileSync(process.execPath,[ADMIN,'remove',c.code],{env:{...process.env,DB_PATH:db}});
  const log=fs.readFileSync(db+'.audit.log','utf8');assert.equal(JSON.parse(log).result,'removed');assert.ok(!log.includes(c.code)&&!log.includes('private'))});

test('the server creates its database for its own user only',{skip:process.platform==='win32'},async()=>{const db=tmp();
  const {spawn}=require('node:child_process'),child=spawn(process.execPath,[path.join(__dirname,'../server.js')],{env:{...process.env,PORT:'0',DB_PATH:db}});
  await new Promise(r=>child.stdout.once('data',r));child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));
  assert.equal(fs.statSync(db).mode&0o077,0)});

test('the vendored QR library is the reviewed copy',()=>{
  const hash=crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'../public/vendor/qrcode.js'))).digest('hex');
  assert.equal(hash,'18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780')});

test('plugins and embedding are blocked by the content security policy',async t=>{const a=await start(t,{});
  const csp=(await fetch(a.url+'/')).headers.get('content-security-policy');
  for(const rule of["default-src 'self'","object-src 'none'","frame-ancestors 'none'","base-uri 'none'"])assert.ok(csp.includes(rule),rule);
  assert.doesNotMatch(csp,/unsafe-/)});

test('an attempt that cannot be counted is not answered as if it had been',async t=>{t.mock.method(console,'error',()=>{});
  const db=tmp(),a=await start(t,{db});
  // An open read, as a backup holds, lets the insert run but stops it being committed.
  const reader=new DatabaseSync(db);reader.exec('BEGIN');reader.prepare('SELECT COUNT(*) FROM shares').get();
  const r=await a.api('retrieve',{code:'WRONG'});reader.exec('ROLLBACK');reader.close();
  assert.equal(r.status,500);assert.equal((await a.api('retrieve',{code:'WRONG'})).status,404)});
