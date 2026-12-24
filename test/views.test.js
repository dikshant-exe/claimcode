const test=require('node:test'),assert=require('node:assert');
const {createApp}=require('../server');
async function start(t,o){const s=createApp(o);await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  return async(p,b)=>{const r=await fetch(`http://127.0.0.1:${s.address().port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return{status:r.status,...await r.json()}}}
const items=[{kind:'text',text:'x'}];
test('an open limit holds under simultaneous requests',async t=>{const api=await start(t);const c=await api('shares',{items,maxViews:3});
  const all=await Promise.all(Array.from({length:8},()=>api('retrieve',c)));const ok=all.filter(r=>r.status===200);
  assert.equal(ok.length,3);assert.deepEqual(ok.map(r=>r.remaining).sort(),[0,1,2]);assert.equal((await api('status',{shares:[c]})).active[0],false)});
test('open limit input is validated; shares without one are unlimited',async t=>{const api=await start(t);
  for(const maxViews of [0.5,-1,101,'3',{}])assert.equal((await api('shares',{items,maxViews})).status,400,JSON.stringify(maxViews));
  const c=await api('shares',{items});const r=await api('retrieve',c);assert.equal('remaining' in r,false);assert.equal((await api('retrieve',c)).status,200)});
test('the sender chosen content type is kept, unknown values are dropped',async t=>{const api=await start(t);
  const c=await api('shares',{items:[{kind:'text',text:'1',as:'code'},{kind:'text',text:'2',as:'<b>'}]});const r=await api('retrieve',c);
  assert.equal(r.items[0].as,'code');assert.equal('as' in r.items[1],false)});
