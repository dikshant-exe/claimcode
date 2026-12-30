// Server support for the web interface: static assets and the owner-only status check.
const test=require('node:test'),assert=require('node:assert');
const {createApp}=require('../server');
async function start(t,o){const s=createApp(o);await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  const base=`http://127.0.0.1:${s.address().port}`;
  const api=async(p,b)=>{const r=await fetch(`${base}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};
  api.base=base;return api}
const items=[{kind:'text',text:'x'}];
test('every asset the page uses is served with its type',async t=>{const api=await start(t);
  const html=await(await fetch(api.base+'/')).text(),css=await(await fetch(api.base+'/style.css')).text();
  const used=[...html.matchAll(/(?:src|href)="(\/[^"#]+)"/g),...css.matchAll(/url\((\/[^)]+)\)/g)].map(m=>m[1]);
  assert.ok(used.length>=7);
  for(const u of used){const r=await fetch(api.base+u);assert.equal(r.status,200,u);assert.ok(r.headers.get('content-type'),u);assert.ok(r.headers.get('content-security-policy'),u)}
  assert.match((await fetch(api.base+'/fonts/instrument.woff2')).headers.get('cache-control'),/max-age/);
  assert.equal((await fetch(api.base+'/')).headers.get('cache-control'),'no-cache');
  assert.equal((await fetch(api.base+'/api/status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"shares":[]}'})).headers.get('cache-control'),'no-store')});
test('nothing outside the asset list can be read',async t=>{const api=await start(t);
  for(const u of ['/server.js','/../server.js','/%2e%2e/server.js','/fonts/../../server.js','/__proto__','/constructor','/toString'])assert.equal((await fetch(api.base+u)).status,404,u)});
test('status needs the owner token and returns no content',async t=>{let time=0;const api=await start(t,{now:()=>time});const c=await api('shares',{items,minutes:10});
  const r=await api('status',{shares:[c,{code:c.code,owner:'wrong'},{code:'NOPE',owner:c.owner},null]});
  assert.deepEqual(r,{status:200,active:[true,false,false,false],state:['active','gone','gone','gone']});
  time=600001;assert.deepEqual((await api('status',{shares:[c]})).active,[false])});
test('status shows revoked and opened shares as gone',async t=>{const api=await start(t);
  const a=await api('shares',{items}),b=await api('shares',{items,once:true});await api('revoke',a);await api('retrieve',b);
  assert.deepEqual((await api('status',{shares:[a,b]})).active,[false,false])});
test('status input is bounded and rate limited',async t=>{const api=await start(t);
  assert.equal((await api('status',{shares:'x'})).status,400);
  assert.equal((await api('status',{shares:Array(31).fill({})})).status,400);
  let r;for(let i=0;i<30;i++)r=await api('status',{shares:[]});assert.equal(r.status,429)});
test('security headers are sent and other sites cannot post forms',async t=>{const api=await start(t),h=(await fetch(api.base+'/')).headers;
  assert.match(h.get('content-security-policy'),/default-src 'self'.*frame-ancestors 'none'.*form-action 'self'/);
  assert.equal(h.get('cross-origin-resource-policy'),'same-origin');assert.equal(h.get('cross-origin-opener-policy'),'same-origin');assert.equal(h.get('access-control-allow-origin'),null);
  for(const type of ['text/plain','application/x-www-form-urlencoded','multipart/form-data'])assert.equal((await fetch(api.base+'/api/shares',{method:'POST',headers:{'Content-Type':type},body:JSON.stringify({items})})).status,404,type)});
test('a mistyped address gets a page; other clients get JSON',async t=>{const api=await start(t);
  const page=await fetch(api.base+'/nope',{headers:{accept:'text/html'}});assert.equal(page.status,404);assert.match(await page.text(),/Nothing here/);assert.equal(page.headers.get('x-robots-tag'),'noindex');
  const other=await fetch(api.base+'/nope');assert.equal(other.status,404);assert.deepEqual(await other.json(),{error:'Not found'})});
