// Limits and alerts against one network, or a few, using up the service.
const test=require('node:test'),assert=require('node:assert'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createApp,readConfig}=require('../server');
const tmp=()=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),'fl-')),'c.db');
const text=(n=10)=>({items:[{kind:'text',text:'a'.repeat(n)}]});
async function start(t,o={}){const s=createApp({db:tmp(),trustProxy:true,...o});await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  const port=s.address().port,api=async(p,b,ip='1.1.1.1')=>{const r=await fetch(`http://127.0.0.1:${port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-for':ip},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};
  return{s,port,api}}
/** An upload that sends one byte and then nothing. */
const stall=(port,ip,len)=>{const q=http.request({port,method:'POST',path:'/api/shares',headers:{'Content-Type':'application/json','Content-Length':len,'x-forwarded-for':ip}});q.on('error',()=>{});q.write('{');return q};
const wait=ms=>new Promise(r=>setTimeout(r,ms));

test('one network cannot download without end, others are unaffected, and nothing is used up by the refusal',async t=>{let at=Date.now();
  const{api}=await start(t,{downloadBudget:5000,now:()=>at});const c=await api('shares',text(3000)),once=await api('shares',{...text(),once:true});
  assert.equal((await api('retrieve',c,'2.2.2.2')).status,200);assert.equal((await api('retrieve',c,'2.2.2.2')).status,200);
  assert.equal((await api('retrieve',c,'2.2.2.2')).status,429);assert.equal((await api('retrieve',once,'2.2.2.2')).status,429);
  assert.equal((await api('retrieve',once,'3.3.3.3')).status,200,'the refused single open was not consumed');
  at+=600001;assert.equal((await api('retrieve',c,'2.2.2.2')).status,200)});

test('slow large uploads do not stop people sharing text',async t=>{const{port,api}=await start(t,{smallSlots:16,maxUploads:2});
  const held=[stall(port,'3.0.0.1',5e6),stall(port,'3.0.0.2',5e6)];await wait(100);
  assert.equal((await api('shares',text(100000))).status,503,'large places are full');
  assert.equal((await api('shares',text())).status,201,'small ones are not');held.forEach(q=>q.destroy())});

test('small uploads have a ceiling of their own',async t=>{const{port,api}=await start(t,{smallSlots:2});
  const held=[stall(port,'3.0.0.1',100),stall(port,'3.0.0.2',100)];await wait(100);
  assert.equal((await api('shares',text())).status,503);held.forEach(q=>q.destroy());await wait(100);assert.equal((await api('shares',text())).status,201)});

test('the server as installed has both protections',()=>{const o=readConfig({}).options;assert.equal(o.smallSlots,16);assert.equal(o.downloadBudget,2e9);
  assert.equal(readConfig({DOWNLOAD_MB_PER_10MIN:'50'}).options.downloadBudget,5e7)});

test('many IPv6 blocks of one customer share a ceiling on new shares',async t=>{const{api}=await start(t);
  for(let i=0;i<100;i++)assert.equal((await api('shares',text(),'2001:db8:1:'+i.toString(16)+'::1')).status,201,'share '+i);
  assert.equal((await api('shares',text(),'2001:db8:1:ffff::1')).status,429);
  assert.equal((await api('shares',text(),'2001:db8:2:1::1')).status,201);assert.equal((await api('shares',text(),'9.9.9.9')).status,201)});

test('losing and regaining readiness is logged once each, with the reason',async t=>{const lines=[];
  t.mock.method(console,'error',m=>lines.push(m));t.mock.method(console,'log',m=>lines.push(m));
  const db=tmp();const{s}=await start(t,{db,sweepMs:20,minFree:0});const events=()=>lines.map(l=>{try{return JSON.parse(l)}catch{return{}}}).filter(e=>/ready/.test(e.event));
  await wait(80);assert.equal(events().length,0);
  fs.renameSync(db+'.ledger',db+'.away');await wait(120);assert.deepEqual(events().map(e=>e.event),['not_ready']);assert.match(events()[0].reason,/^ledger: /);
  assert.ok(s.snapshot().alerts.includes('not_ready'));
  fs.renameSync(db+'.away',db+'.ledger');await wait(120);assert.deepEqual(events().map(e=>e.event),['not_ready','ready_again'])});

test('a flood of limited requests raises an alert',async t=>{const{s,api}=await start(t);
  for(let i=0;i<150;i++)await api('retrieve',{code:'nope'});assert.ok(s.snapshot().alerts.includes('many_requests_limited'))});
