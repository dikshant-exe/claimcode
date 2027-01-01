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

const make=(n=1)=>({items:[{kind:'text',text:'x'.repeat(n)}],minutes:10080});
/** A server whose clock the test moves, so the ten-minute create limit does not get in the way. */
async function capped(options){
  let time=Date.now();const server=createApp({trustProxy:true,now:()=>time,...options});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const create=async(ip,size)=>{time+=600001;const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/shares',
    {method:'POST',headers:{'content-type':'application/json','x-forwarded-for':ip},body:JSON.stringify(make(size))});await r.arrayBuffer();return r.status};
  return{create,server};
}
test('one network cannot take every share slot with tiny shares',async t=>{
  const{create,server}=await capped({maxShares:20,perAddrShares:3});t.after(()=>server.close());
  for(let i=0;i<3;i++)assert.equal(await create('198.51.100.7'),201);
  assert.equal(await create('198.51.100.7'),429);
  assert.equal(await create('203.0.113.9'),201);
});
test('one IPv6 /48 cannot fill the store by changing /64, in bytes or in number',async t=>{
  for(const[options,size,fits]of[[{quota:10000,perAddr:500},440,4],[{maxShares:50,perAddrShares:2},1,8]]){
    const{create,server}=await capped(options);t.after(()=>server.close());
    const got=[];for(let i=0;i<fits+2;i++)got.push(await create(`2001:db8:1:${i.toString(16)}::1`,size));
    assert.deepEqual(got,[...Array(fits).fill(201),429,429]);
    assert.equal(await create('2001:db8:2::1',size),201,'another /48 is not affected');
    assert.equal(await create('203.0.113.9',size),201);
  }
});

// Building a JavaScript value costs memory for every bracket and comma, so a 14 MB body made of them used up
// the 1 GB the service is given. A real request has a few hundred at most.
test('a body made of very many parts is refused before it is parsed',async t=>{const{api}=await start(t);
  for(const junk of[Array(3000).fill([]),Array(3000).fill({}),Array(3000).fill(''),Array.from({length:3000},()=>0),JSON.parse('['.repeat(3000)+']'.repeat(3000))])
    assert.equal((await api('shares',{...text(),unused:junk})).status,400)});
test('brackets, commas and quotes inside text are not counted as parts',async t=>{const{api}=await start(t);
  const awkward=['[{,"'.repeat(5000),'\\'.repeat(999),'\\"[,'.repeat(3000),'é]",{'.repeat(3000),'ends with a backslash \\'];
  const items=Array.from({length:30},(_,i)=>({kind:'text',text:awkward[i%awkward.length],as:'code'}));
  const made=await api('shares',{items,minutes:60,once:false,maxViews:5,password:'[,{"'.repeat(20),key:'a'.repeat(32)});
  assert.equal(made.status,201);
  assert.deepEqual((await api('retrieve',{code:made.code,password:'[,{"'.repeat(20)})).items,items)});
