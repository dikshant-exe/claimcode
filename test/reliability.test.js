const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {createApp,netKey}=require('../server');
async function start(t,o){const s=createApp(o);await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  return async(p,b,ip='1.1.1.1')=>{const r=await fetch(`http://127.0.0.1:${s.address().port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-for':ip},body:JSON.stringify(b)});return{status:r.status,...await r.json()}}}
const items=[{kind:'text',text:'x'}];
/** Makes the first prepare() of a matching statement fail, like a disk error would. */
function failOnce(t,start_){const real=DatabaseSync.prototype.prepare;let armed=false;
  t.mock.method(DatabaseSync.prototype,'prepare',function(sql){if(armed&&sql.startsWith(start_)){armed=false;throw Error('disk error')}return real.call(this,sql)});
  t.mock.method(console,'error',()=>{});return()=>{armed=true}}
test('IPv6 addresses are grouped by /64, IPv4 is kept',()=>{
  assert.equal(netKey('2001:db8:1:2::1'),netKey('2001:0db8:0001:0002:ffff:ffff:ffff:ffff'));
  assert.notEqual(netKey('2001:db8:1:2::1'),netKey('2001:db8:1:3::1'));
  assert.equal(netKey('::1'),'0:0:0:0::/64');assert.equal(netKey('::ffff:9.8.7.6'),'9.8.7.6');assert.equal(netKey('9.8.7.6'),'9.8.7.6');assert.equal(netKey('unknown'),'unknown')});
test('rotating IPv6 addresses does not reset the guessing limit',async t=>{const api=await start(t,{trustProxy:true});let r;
  for(let i=1;i<=11;i++)r=await api('retrieve',{code:'WRONG'},'2001:db8::'+i.toString(16));assert.equal(r.status,429)});
test('a download cap per address leaves slots for others and spares open-once shares',async t=>{
  const api=await start(t,{trustProxy:true,addrDownloads:0});const c=await api('shares',{items,once:true});
  assert.equal((await api('retrieve',c)).status,503);
  assert.equal((await api('status',{shares:[c]})).active[0],true)});
test('download slots are returned after each retrieval',async t=>{const api=await start(t,{addrDownloads:1,maxDownloads:1});const c=await api('shares',{items});
  for(let i=0;i<4;i++)assert.equal((await api('retrieve',c)).status,200)});
test('failed cleanup does not serve expired shares or break live ones',async t=>{let time=0;const arm=failOnce(t,'DELETE FROM shares WHERE expires');
  const api=await start(t,{now:()=>time});const short=await api('shares',{items,minutes:10}),long=await api('shares',{items});
  time=600001;arm();assert.equal((await api('retrieve',short)).status,404);arm();assert.equal((await api('retrieve',long)).status,200)});
test('if deleting an open-once share fails, nothing is sent and it survives',async t=>{const arm=failOnce(t,'DELETE FROM shares WHERE id=?');
  const api=await start(t);const c=await api('shares',{items,once:true});arm();
  const r=await api('retrieve',c);assert.equal(r.status,500);assert.equal(r.items,undefined);
  assert.equal((await api('retrieve',c)).status,200)});
test('SIGTERM stops the server cleanly',{skip:process.platform==='win32'},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cc-'));
  const child=spawn(process.execPath,[path.join(__dirname,'../server.js')],{env:{...process.env,PORT:'0',DB_PATH:path.join(dir,'c.db')}});
  await new Promise(r=>child.stdout.once('data',r));child.kill('SIGTERM');
  assert.equal(await new Promise(r=>child.once('exit',code=>r(code))),0)});
test('storage checks and cleanup use indexes, not the stored content',async t=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cc-')),'c.db');await start(t,{db:file});const d=new DatabaseSync(file);t.after(()=>d.close());
  const plan=sql=>d.prepare('EXPLAIN QUERY PLAN '+sql).all().map(r=>r.detail).join();
  const used='SELECT COALESCE(SUM(LENGTH(CAST(items AS BLOB))),0) n, COUNT(*) c FROM shares';
  assert.match(plan(used),/COVERING INDEX shares_usage/);assert.match(plan(used+" WHERE src='a'"),/SEARCH shares USING COVERING INDEX shares_usage/);
  assert.match(plan('DELETE FROM shares WHERE expires<=1'),/INDEX shares_expiry/)});
test('share creation is limited to 20 per 10 minutes per network',async t=>{let time=0;const api=await start(t,{now:()=>time});
  for(let i=0;i<20;i++)assert.equal((await api('shares',{items})).status,201);
  assert.equal((await api('shares',{items})).status,429);time=600001;assert.equal((await api('shares',{items})).status,201)});
test('rate limits survive a restart and store no addresses',async t=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cc-')),'c.db');let api=await start(t,{db:file,trustProxy:true});
  const c=await api('shares',{items,password:'right1'},'9.9.9.9');
  for(let i=0;i<10;i++)await api('retrieve',{code:'WRONG'},'7.7.7.7');
  for(let i=0;i<20;i++)await api('retrieve',{code:c.code,password:'wrong1'},'10.0.0.'+i);
  api=await start(t,{db:file,trustProxy:true});
  assert.equal((await api('retrieve',{code:'WRONG'},'7.7.7.7')).status,429);
  assert.equal((await api('retrieve',{code:c.code,password:'right1'},'8.8.8.8')).status,429);
  const d=new DatabaseSync(file);t.after(()=>d.close());const keys=d.prepare('SELECT k FROM limits').all();
  assert.ok(keys.length);assert.ok(keys.every(r=>/^[0-9a-f]{64}$/.test(String(r.k))))});
test('rate limit counters expire and are removed',async t=>{let time=0;const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cc-')),'c.db'),api=await start(t,{db:file,now:()=>time});
  for(let i=0;i<10;i++)await api('retrieve',{code:'WRONG'});assert.equal((await api('retrieve',{code:'WRONG'})).status,429);
  time=60001;assert.equal((await api('retrieve',{code:'WRONG'})).status,404);
  time=1e7;await api('status',{shares:[]});const d=new DatabaseSync(file);t.after(()=>d.close());assert.equal(d.prepare('SELECT COUNT(*) c FROM limits').get().c,1)});
