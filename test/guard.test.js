// Guessing across many addresses: when a puzzle is asked for, that it never blocks anyone, and what is logged.
const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const {createApp,readConfig}=require('../server');
const {createGuard,wideNet}=require('../guard');
const page=vm.createContext({setTimeout});vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/pow.js'),'utf8'),page);
const solve=async p=>({token:p.token,solution:await vm.runInContext('solveProof',page)(p.token,p.bits)});
const tmp=()=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cc-g-')),'db');
async function start(t,o={}){const s=createApp({trustProxy:true,...o,guard:{wideFree:5,surgeAt:1000,bits:8,maxBits:11,...o.guard}});
  await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  const api=async(p,b,ip='192.0.2.1')=>{const r=await fetch(`http://127.0.0.1:${s.address().port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-for':ip},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};
  api.guess=(ip,body={code:'AAAAAAAAAA'})=>api('retrieve',body,ip);
  api.open=async(body,ip)=>{const r=await api('retrieve',body,ip);return r.challenge?api('retrieve',{...body,proof:await solve(r.challenge)},ip):r};
  return api}
const items=[{kind:'text',text:'x'}];
const block=(i,x='1')=>`2001:db8:${x}:${i.toString(16)}::1`;

test('the wider network is the IPv6 /48 or the IPv4 /24',()=>{
  assert.equal(wideNet('2001:db8:1:2::/64'),'2001:db8:1::/48');assert.equal(wideNet('203.0.113.77'),'203.0.113.0/24')});

test('the page computes the same SHA-256 as the server, across block boundaries',()=>{
  const head=vm.runInContext('shaHead',page);
  for(let n=0;n<200;n++){const text=crypto.randomBytes(100).toString('base64').slice(0,n%130);
    assert.equal(head(text),crypto.createHash('sha256').update(text).digest().readUInt32BE(0),text)}});

for(const[name,ip]of[['IPv6 /64 blocks of one /48',i=>block(i)],['IPv4 addresses of one /24',i=>'203.0.113.'+i]])
  test(`${name} share an allowance, after which a puzzle is asked for before the code is looked at`,async t=>{const api=await start(t);
    const c=await api('shares',{items},'198.51.100.1');
    for(let i=1;i<=5;i++)assert.equal((await api.guess(ip(i))).status,404,'guess '+i);
    const dead=await api.guess(ip(6)),live=await api.guess(ip(7),{code:c.code});
    for(const r of[dead,live]){assert.equal(r.status,429);assert.equal(r.challenge.bits,8);assert.deepEqual(Object.keys(r).sort(),['challenge','error','status'])}
    assert.equal(dead.error,live.error);
    // Someone else is not asked, and a neighbour in the same block still gets in by solving it.
    assert.equal((await api.guess('198.51.100.9')).status,404);
    assert.equal((await api.open({code:c.code},ip(8))).status,200)});

test('the puzzle grows with the failures and stops growing at its ceiling',async t=>{const api=await start(t);const seen=[];
  for(let i=0;i<5;i++)await api.guess(block(i));
  for(let i=5;i<60;i++){const r=await api.open({code:'AAAAAAAAAA'},block(i));assert.equal(r.status,404);const next=await api.guess(block(500));seen.push(next.challenge.bits)}
  assert.deepEqual([...new Set(seen)],[8,9,10,11])});

test('a proof is good once, for one code, in time, and only if it is real work',async t=>{let time=1e12;const api=await start(t,{now:()=>time});
  for(let i=0;i<5;i++)await api.guess(block(i));
  const ask=async()=>(await api.guess(block(9))).challenge,use=(proof,code='AAAAAAAAAA')=>api.guess(block(9),{code,proof});
  const good=await solve(await ask());assert.equal((await use(good)).status,404);assert.equal((await use(good)).status,429,'used twice');
  assert.equal((await use(await solve(await ask()),'BBBBBBBBBB')).status,429,'another code');
  const late=await solve(await ask());time+=120001;assert.equal((await use(late)).status,429,'too late');
  // The failures have expired with the clock; make the block fail again.
  for(let i=0;i<5;i++)await api.guess(block(i));
  const p=await ask();let lazy=0;while(Math.clz32(crypto.createHash('sha256').update(p.token+':'+lazy).digest().readUInt32BE(0))>=p.bits)lazy++;
  assert.equal((await use({token:p.token,solution:String(lazy)})).status,429,'no work');
  const[expires,nonce,,mac]=p.token.split('.');
  for(const token of[[expires,nonce,0,mac].join('.'),[expires,nonce,p.bits,'0'.repeat(32)].join('.'),[+expires+1,nonce,p.bits,mac].join('.'),'a.b.c','x'.repeat(500),'é.é.é.é'])
    assert.equal((await use(await solve({token,bits:0}))).status,429,token);
  for(const proof of[null,1,'x',[],{},{token:p.token},{token:1,solution:2},{token:p.token,solution:'9'.repeat(100)}])assert.equal((await use(proof)).status,429,JSON.stringify(proof))});

test('a code written differently is the same code to the puzzle',async t=>{const api=await start(t);const c=await api('shares',{items});
  for(let i=0;i<5;i++)await api.guess(block(i));
  const p=(await api.guess(block(9),{code:c.code})).challenge,typed=c.code.slice(0,5).toLowerCase()+' - '+c.code.slice(5);
  assert.equal((await api.guess(block(9),{code:typed,proof:await solve(p)})).status,200)});

test('the per-network limit still applies, and a solved puzzle does not get past it',async t=>{const api=await start(t);
  for(let i=0;i<10;i++)assert.equal((await api.open({code:'AAAAAAAAAA'},'192.0.2.7')).status,404);
  const r=await api.guess('192.0.2.7');assert.equal(r.status,429);assert.equal(r.challenge,undefined)});

test('a forwarded address is ignored without a trusted proxy, and only the last one counts with it',async t=>{
  const direct=await start(t,{trustProxy:false});for(let i=0;i<5;i++)await direct.guess('10.'+i+'.0.1');
  assert.ok((await direct.guess('10.99.0.1')).challenge,'a new header value did not escape the count');
  const proxied=await start(t);for(let i=0;i<5;i++)await proxied.guess(`10.${i}.0.1, 203.0.113.${i}`);
  assert.ok((await proxied.guess('1.2.3.4, 203.0.113.200')).challenge)});

test('a spike from many unrelated networks asks everyone for a puzzle, blocks no one, and ends',async t=>{let time=1e12;const db=tmp();
  const api=await start(t,{db,now:()=>time,guard:{surgeAt:30}});const c=await api('shares',{items,password:'abc123',once:true,minutes:10080});
  for(let i=0;i<29;i++)assert.equal((await api.guess(`10.${i}.0.1`)).status,404);
  assert.equal((await api('retrieve',{code:c.code},'198.51.100.1')).status,401,'no puzzle below the threshold');
  await api.guess('10.200.0.1');
  const asked=await api('retrieve',{code:c.code,password:'abc123'},'198.51.100.1');assert.equal(asked.status,429);assert.ok(asked.challenge,'the one-time share was not opened');
  assert.equal((await api.open({code:c.code,password:'abc123'},'198.51.100.1')).status,200);
  time+=600001;assert.equal((await api.guess('198.51.100.2')).status,404)});

test('counts survive a restart; a puzzle from before it is replaced',async t=>{const db=tmp(),first=await start(t,{db});
  for(let i=0;i<5;i++)await first.guess(block(i));const p=(await first.guess(block(9))).challenge,proof=await solve(p);
  const again=await start(t,{db});const r=await again.guess(block(9),{code:'AAAAAAAAAA',proof});
  assert.equal(r.status,429);assert.equal((await again.guess(block(9),{code:'AAAAAAAAAA',proof:await solve(r.challenge)})).status,404)});

test('the puzzle can be switched off; the counting stays',async t=>{const logged=[];t.mock.method(console,'error',l=>logged.push(String(l)));
  const api=await start(t,{challenge:false,guard:{surgeAt:8}});
  for(let i=0;i<20;i++)assert.equal((await api.guess(block(i))).status,404);
  assert.ok(logged.some(l=>l.includes('guessing_surge')));
  assert.equal(readConfig({}).options.challenge,true);assert.equal(readConfig({GUESS_CHALLENGE:'0'}).options.challenge,false);
  assert.throws(()=>readConfig({GUESS_CHALLENGE:'off'}),/GUESS_CHALLENGE/)});

test('alerts say what to do, once, and never carry a code, a password or an address',async t=>{const logged=[];
  t.mock.method(console,'error',l=>logged.push(String(l)));const api=await start(t,{guard:{surgeAt:8}});
  const c=await api('shares',{items,password:'abc123'});
  for(let i=0;i<30;i++)await api.open({code:'ZZZZZ'+(10000+i),password:'zz9999'},block(i));
  await api.open({code:c.code,password:'qq7777'},block(40));
  const events=logged.map(l=>JSON.parse(l));
  for(const name of['guessing_surge','guessing_from_one_block']){const of=events.filter(e=>e.event===name);assert.equal(of.length,1,name);assert.match(of[0].action,/OPERATIONS/)}
  assert.doesNotMatch(logged.join(),new RegExp(['ZZZZZ','zz9999','qq7777','abc123','2001:db8',c.code].join('|'),'i'))});

test('five-minute totals count failures and flag an unusual number',async t=>{const logged=[];
  for(const f of['log','error'])t.mock.method(console,f,l=>logged.push(String(l)));
  const api=await start(t,{statsMs:150,guard:{unusualAt:4}});
  for(let i=0;i<5;i++)await api.guess('192.0.2.'+i);await new Promise(r=>setTimeout(r,400));
  const stats=logged.map(l=>JSON.parse(l)).filter(e=>e.event==='stats'),hit=stats.find(s=>s.failed_codes);
  assert.equal(stats.reduce((n,s)=>n+s.failed_codes,0),5);assert.ok(hit.alerts.includes('failed_opens_unusual'));assert.equal(stats.at(-1).failed_codes,0)});

test('a broken log does not stop a share from opening',async t=>{const api=await start(t,{guard:{surgeAt:2,wideFree:2}});const c=await api('shares',{items});
  t.mock.method(console,'error',()=>{throw Error('log pipe closed')});
  for(let i=0;i<5;i++)assert.equal((await api.open({code:'AAAAAAAAAA'},block(i))).status,404);
  assert.equal((await api.open({code:c.code},block(9))).status,200)});

test('the guard never throws when its counters or the log fail, and then asks for nothing',async()=>{
  const broken=()=>{throw Error('disk full')},g=createGuard({bump:broken,used:broken,now:Date.now,log:broken});
  assert.doesNotThrow(()=>{g.failed('10.0.0.0/24','code');g.failed('10.0.0.0/24','password')});
  assert.equal(g.required('10.0.0.0/24'),0);
  assert.deepEqual(g.take(),{counts:{failed_codes:1,failed_passwords:1,puzzles_sent:0,puzzles_solved:0},alerts:[]});
  const p=g.puzzle('AAAAAAAAAA',8);assert.equal(g.accept(await solve(p),'AAAAAAAAAA',8),true)});
