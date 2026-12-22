const test=require('node:test'),assert=require('node:assert');
const {createApp}=require('../server');
async function start(t,o){const s=createApp(o);await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  const base=`http://127.0.0.1:${s.address().port}`;
  const api=async(p,b,h)=>{const r=await fetch(`${base}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json',...h},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};
  api.base=base;return api}
const items=[{kind:'text',text:'x'}];
test('page loads with a query string',async t=>{const api=await start(t);assert.equal((await fetch(api.base+'/?utm=1')).status,200)});
test('null body is a 400, not a crash',async t=>{const api=await start(t);assert.equal((await api('retrieve',null)).status,400)});
test('spoofing characters and leading dots leave filenames',async t=>{const api=await start(t);const c=await api('shares',{items:[{kind:'file',name:'..\u202Egpj.exe',data:''}]});assert.equal((await api('retrieve',c)).items[0].name,'_gpj.exe')});
test('total storage is capped',async t=>{const api=await start(t,{quota:100});assert.equal((await api('shares',{items:[{kind:'text',text:'a'.repeat(200)}]})).status,507)});
test('password guessing is limited per share across addresses',async t=>{const api=await start(t,{trustProxy:true});const c=await api('shares',{items,password:'right'});let r;
  for(let i=0;i<21;i++)r=await api('retrieve',{code:c.code,password:'no'},{'x-forwarded-for':'10.0.0.'+i});assert.equal(r.status,429)});
test('over 10 MB of files is refused',async t=>{const api=await start(t);assert.equal((await api('shares',{items:[{kind:'file',name:'b',data:Buffer.alloc(10e6+3).toString('base64')}]})).status,413)});
