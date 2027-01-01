// Core protections that scripts/verify-protections.mjs showed could be removed with every other test passing.
'use strict';
const test=require('node:test'),assert=require('node:assert'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createApp}=require('../server');
const tmp=()=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),'pr-')),'c.db');
const text=t=>({items:[{kind:'text',text:t}]});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function start(t,o={}){const s=createApp({db:tmp(),...o});await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  const port=s.address().port,api=async(p,b,headers={})=>{const r=await fetch(`http://127.0.0.1:${port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};
  return{s,port,api}}
/** A create request whose body is never finished. Resolves with the status if the server answers anyway. */
const unfinished=(port,headers)=>{let q;const status=new Promise(done=>{q=http.request({port,method:'POST',path:'/api/shares',agent:false,headers:{'Content-Type':'application/json',...headers}},r=>{r.resume();done(r.statusCode)});q.on('error',()=>done(0));q.write('{')});
  return{status,close:()=>q.destroy()}};
const within=(promise,ms)=>Promise.race([promise,wait(ms).then(()=>'no answer')]);
const guessUntilLimited=async(api,forwarded)=>{const out=[];for(let i=0;i<11;i++)out.push((await api('retrieve',{code:'AAAAAAAAAA'},{'x-forwarded-for':forwarded(i)})).status);return out.at(-1)};

test('a declared size over the limit is refused without waiting for the body',async t=>{const{port}=await start(t);
  const q=unfinished(port,{'Content-Length':15e6});assert.equal(await within(q.status,2000),413);q.close()});
test('a create request must declare its length',async t=>{const{port}=await start(t);
  const q=unfinished(port,{'Transfer-Encoding':'chunked'});assert.equal(await within(q.status,2000),411);q.close()});
test('a share holds at most 30 items',async t=>{const{api}=await start(t);const many=n=>({items:Array(n).fill({kind:'text',text:'a'})});
  assert.equal((await api('shares',many(30))).status,201);assert.equal((await api('shares',many(31))).status,400)});
test('one network cannot take a third upload place',async t=>{const{port}=await start(t);
  const held=[unfinished(port,{'Content-Length':100}),unfinished(port,{'Content-Length':100})];await wait(100);
  const third=unfinished(port,{'Content-Length':1});assert.equal(await within(third.status,2000),503);[...held,third].forEach(q=>q.close())});
test('a forwarded address counts for nothing unless a proxy is trusted',async t=>{const{api}=await start(t);
  assert.equal(await guessUntilLimited(api,i=>'10.0.0.'+i),429)});
test('behind a proxy only the address the proxy added counts',async t=>{const{api}=await start(t,{trustProxy:true});
  assert.equal(await guessUntilLimited(api,i=>`10.0.0.${i}, 198.51.100.7`),429)});
test('every reply carries the protective headers',async t=>{const{port}=await start(t);
  for(const p of['/','/app.js','/nothing-here']){const h=(await fetch(`http://127.0.0.1:${port}${p}`)).headers;
    assert.equal(h.get('x-content-type-options'),'nosniff');assert.equal(h.get('referrer-policy'),'no-referrer');
    assert.equal(h.get('x-frame-options'),'DENY');assert.equal(h.get('permissions-policy'),'camera=(), microphone=(), geolocation=()')}});
test('connections and slow requests have ceilings',async t=>{const{s}=await start(t);
  assert.deepEqual([s.maxConnections,s.headersTimeout,s.requestTimeout],[200,15000,60000])});
test('a revoked share leaves no trace of its text in the database file',async t=>{const file=tmp(),{api}=await start(t,{db:file});
  const secret='unmistakable-'+'z9'.repeat(40),kept=await api('shares',text('stays')),gone=await api('shares',text(secret));
  assert.ok(fs.readFileSync(file).includes(secret));
  assert.equal((await api('revoke',gone)).status,200);assert.ok(!fs.readFileSync(file).includes(secret));
  assert.equal((await api('retrieve',kept)).status,200)});
