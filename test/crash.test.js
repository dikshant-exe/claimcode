// Stops the process at every file and database step of each change, then checks what a restart serves,
// also after an older copy of the database is put back. A kill stands in for a crash; that data survives a
// power cut rests on the order of flushes, checked at the end.
const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync,execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {createApp}=require('../server');
const CHILD=path.join(__dirname,'crash-child.js'),ADMIN=path.join(__dirname,'../scripts/admin.js');
const items=[{kind:'text',text:'x'}];
const servers=new Set();
test.afterEach(async()=>{for(const s of servers)await s.close()});
const quiet=t=>t.mock.method(console,'error',()=>{});

async function open(db){const s=createApp({db,trustProxy:true});await new Promise(r=>s.listen(0,r));let n=0;
  const api=async(p,b)=>{const r=await fetch(`http://127.0.0.1:${s.address().port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-for':'10.1.'+(n>>8)+'.'+(n++&255)},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};
  const server={api,close:()=>new Promise(r=>{if(!servers.delete(server))return r();s.closeAllConnections();s.close(r)})};servers.add(server);return server}
/** The files as they are now, to be put back before each attempt and, for the database, to play the old copy. */
const snapshot=db=>{const files={};for(const f of[db,db+'.ledger'])files[f]=fs.existsSync(f)?fs.readFileSync(f):null;
  return{files,restore(only){for(const[f,bytes]of Object.entries(files)){if(only&&f!==only)continue;for(const extra of['','-journal'])if(f===db||!extra)fs.rmSync(f+extra,{force:true});if(bytes)fs.writeFileSync(f,bytes,{mode:0o600})}}}};
const run=(args,env)=>spawnSync(process.execPath,['--disable-warning=ExperimentalWarning',CHILD,...args],{env:{...process.env,...env},encoding:'utf8',timeout:30000});

/** Calls `verify` after a kill at every step, then once for the run that finishes. */
async function everyStep(state,args,verify,atLeast=4){
  let kills=0;
  for(const mode of['before','after','torn'])for(let step=1;;step++){
    assert.ok(step<60,'the operation has an end');state.restore();
    const r=run(args,{STEP:String(step),MODE:mode}),finished=r.stdout.includes('done');
    assert.ok(finished||r.signal==='SIGKILL',r.stderr);
    await verify({finished,status:Number(/done (\d+)/.exec(r.stdout)?.[1]||0),where:`${args[0]}: ${mode} step ${step}`});
    if(finished)break;kills++;
  }
  assert.ok(kills>=atLeast,'the steps were reached: '+kills);
}
async function fixture(){const db=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cr-')),'c.db');const a=await open(db);
  const make=extra=>a.api('shares',{items,...extra});
  const x={db,kept:await make(),plain:await make(),once:await make({once:true}),twice:await make({maxViews:2}),earlier:await make()};
  assert.equal((await a.api('revoke',x.earlier)).status,200);await a.close();return x}

/** The rules after any crash during a change to `share`. `gone` says whether this state counts as ended. */
function changeRules(x,before,share){return async({finished,where})=>{
  let a=await open(x.db);
  const look=await a.api('status',{shares:[share]}),dead=!look.active[0];
  if(finished)assert.ok(dead,where+': an acknowledged change holds');
  assert.equal((await a.api('retrieve',x.kept)).status,200,where+': others are served');
  assert.equal((await a.api('retrieve',x.earlier)).status,404,where);
  await a.close();before.restore(x.db);a=await open(x.db);
  if(dead)assert.equal((await a.api('retrieve',share)).status,404,where+': it stays ended when the old copy returns');
  assert.equal((await a.api('retrieve',x.kept)).status,200,where+': nothing else is held');
  assert.equal((await a.api('retrieve',x.earlier)).status,404,where);
  // And the ledger still takes new entries.
  const next=await a.api('shares',{items});assert.equal((await a.api('revoke',next)).status,200,where);await a.close();
}}

for(const[name,action,pick]of[
  ['a sender revoking','revoke',x=>x.plain],
  ['a one-time open','retrieve',x=>x.once],
  ['the operator removing a share','admin-remove',x=>x.plain]])
test('killed at any step of '+name+', nothing returns and nothing else is lost',async t=>{quiet(t);const x=await fixture(),before=snapshot(x.db),share=pick(x);
  await everyStep(before,[action,x.db,action.startsWith('admin')?share.code:JSON.stringify(share)],changeRules(x,before,share))});

test('killed at any step of a limited open, the count never goes back up',async t=>{quiet(t);const x=await fixture(),before=snapshot(x.db);
  await everyStep(before,['retrieve',x.db,JSON.stringify(x.twice)],async({finished,where})=>{
    let a=await open(x.db);const now=await a.api('retrieve',x.twice);assert.equal(now.status,200,where);if(finished)assert.equal(now.remaining,0,where);await a.close();
    // The old copy says two opens are left. It may offer only what was left after the one just made.
    before.restore(x.db);a=await open(x.db);const then=await a.api('retrieve',x.twice);
    assert.equal(then.status,now.remaining?200:404,where);if(now.remaining)assert.equal(then.remaining,now.remaining-1,where);
    assert.equal((await a.api('retrieve',x.kept)).status,200,where);await a.close()})});

test('killed at any step of compaction, every ended share stays ended',async t=>{quiet(t);const x=await fixture(),before=snapshot(x.db);
  let a=await open(x.db);await a.api('revoke',x.plain);await a.api('retrieve',x.once);await a.close();
  await everyStep(snapshot(x.db),['prune',x.db],async({where})=>{
    before.restore(x.db);a=await open(x.db);
    for(const gone of[x.plain,x.once,x.earlier])assert.equal((await a.api('retrieve',gone)).status,404,where);
    assert.equal((await a.api('retrieve',x.kept)).status,200,where);await a.close()})});

/** After a crash while starting: `served` says whether the good share should be served or held. */
const startRules=(x,served,gone)=>async({where})=>{
  for(const again of[1,2]){const a=await open(x.db);
    assert.equal((await a.api('retrieve',x.kept)).status,served?200:404,where+' start '+again);
    for(const share of gone)assert.equal((await a.api('retrieve',share)).status,404,where+' start '+again);await a.close()}};
const beforeLedger=db=>{const d=new DatabaseSync(db);d.exec('DROP TABLE meta;DROP TABLE held');d.close()};

test('killed at any step of the first start after upgrading, nothing is held or lost',async t=>{quiet(t);const x=await fixture();
  beforeLedger(x.db);fs.rmSync(x.db+'.ledger');
  await everyStep(snapshot(x.db),['start',x.db],startRules(x,true,[x.earlier]))});

for(const[name,damage]of[
  ['a damaged ledger',x=>fs.appendFileSync(x.db+'.ledger','not json\n')],
  ['a missing ledger',x=>fs.rmSync(x.db+'.ledger')]])
test('killed at any step of holding shares for '+name+', they are never served',async t=>{quiet(t);const x=await fixture();damage(x);
  await everyStep(snapshot(x.db),['start',x.db],startRules(x,false,[x.earlier,x.plain]))});

test('killed at any step of holding a copy from before the ledger, it is never served',async t=>{quiet(t);const x=await fixture();
  // Taken before the ledger existed: put back beside a ledger that has history.
  beforeLedger(x.db);fs.appendFileSync(x.db+'.ledger','not json\n');
  await everyStep(snapshot(x.db),['start',x.db],startRules(x,false,[x.plain]))});

test('killed at any step of repairing a torn line, nothing is held',async t=>{quiet(t);const x=await fixture();
  fs.appendFileSync(x.db+'.ledger','{"n":9,"id":"ab');
  await everyStep(snapshot(x.db),['start',x.db],startRules(x,true,[x.earlier]),2)});

test('killed at any step of discarding held shares, none of them is ever served',async t=>{quiet(t);const x=await fixture();fs.rmSync(x.db+'.ledger');
  await (await open(x.db)).close();const held=snapshot(x.db);
  await everyStep(held,['admin-discard',x.db],async({finished,where})=>{
    for(const copy of[false,true]){if(copy)held.restore(x.db);const a=await open(x.db);
      assert.equal((await a.api('retrieve',x.kept)).status,404,where);
      if(finished)assert.equal((await a.api('status',{shares:[x.kept]})).active[0],false,where+': discarded stays discarded');await a.close()}})});

const trace=args=>run(args,{TRACE:'1'}).stdout.split('\n').filter(l=>l.startsWith('step ')).map(l=>l.slice(5));
test('a revocation is flushed to the ledger before the database commits',async t=>{const x=await fixture();
  const steps=trace(['revoke',x.db,JSON.stringify(x.plain)]);
  const flushed=steps.indexOf('fsyncSync .ledger'),committed=steps.indexOf('COMMIT',flushed);
  assert.ok(steps.indexOf('writeSync .ledger')>=0&&steps.indexOf('writeSync .ledger')<flushed&&committed>flushed,steps.join(', '))});
test('a ledger is replaced by writing beside it, flushing, renaming and flushing the folder',async t=>{const x=await fixture();fs.appendFileSync(x.db+'.ledger','not json\n');
  const steps=trace(['start',x.db]),at=s=>steps.indexOf(s);
  const order=['copyFileSync .ledger','writeFileSync .ledger.new','fsyncSync .ledger.new','renameSync .ledger.new','fsyncSync folder','COMMIT'];
  assert.deepEqual(steps.filter(s=>order.includes(s)),order,steps.join(', '));assert.equal(at('writeFileSync .ledger'),-1,'never written in place')});
