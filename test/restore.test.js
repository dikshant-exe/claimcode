// What a restored database must never do: serve something that was revoked or used up after the copy was made.
const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite');
const {createApp}=require('../server'),ledger=require('../ledger');
const ADMIN=path.join(__dirname,'../scripts/admin.js');
const items=[{kind:'text',text:'still mine'}];
const tmp=()=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cc-')),'c.db');
async function start(t,o){const s=createApp({trustProxy:true,...o});await new Promise(r=>s.listen(0,r));
  let open=true;const stop=()=>new Promise(r=>{if(!open)return r();open=false;s.closeAllConnections();s.close(r)});t.after(stop);
  let n=0;const api=async(p,b)=>{const r=await fetch(`http://127.0.0.1:${s.address().port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-for':'10.0.'+(n>>8)+'.'+(n++&255)},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};
  return{s,api,stop,status:async c=>(await api('retrieve',c)).status}}
const copy=(db,to)=>fs.copyFileSync(db,to);
const admin=(db,...args)=>execFileSync(process.execPath,[ADMIN,...args],{env:{...process.env,DB_PATH:db},stdio:['ignore','pipe','pipe']}).toString();
const quiet=t=>{const lines=[];t.mock.method(console,'error',l=>lines.push(String(l)));return lines};

/** A database with one share of each kind, copied, after which every one but `kept` is invalidated. */
async function scenario(t,{how=copy}={}){const db=tmp(),old=db+'.old';let a=await start(t,{db});
  const make=extra=>a.api('shares',{items,...extra});
  const kept=await make(),revoked=await make(),once=await make({once:true}),twice=await make({maxViews:2}),three=await make({maxViews:3}),removed=await make();
  how(db,old);
  assert.equal((await a.api('revoke',revoked)).status,200);assert.equal(await a.status(once),200);
  assert.equal(await a.status(twice),200);assert.equal(await a.status(twice),200);
  assert.equal(await a.status(three),200);admin(db,'remove',removed.code);await a.stop();
  return{db,old,kept,revoked,once,twice,three,removed,restore:()=>copy(old,db),start:async()=>a=await start(t,{db})}}

for(const[name,how]of[['a plain file copy',copy],['admin.js backup',(db,to)=>admin(db,'backup',to)]])
test('restoring '+name+' does not revive revoked, opened, used-up or removed shares',async t=>{const x=await scenario(t,{how});
  x.restore();const a=await x.start();
  assert.equal(await a.status(x.kept),200,'untouched shares survive');
  for(const c of[x.revoked,x.once,x.twice,x.removed])assert.equal(await a.status(c),404);
  // One of three opens was used before the copy was restored: two remain, not three.
  assert.equal(await a.status(x.three),200);assert.equal((await a.api('retrieve',x.three)).remaining,0);assert.equal(await a.status(x.three),404);
  assert.equal(a.s.snapshot().alerts.includes('shares_held'),false)});

const losses={
  'the ledger is missing':db=>fs.rmSync(db+'.ledger'),
  'the ledger is damaged':db=>fs.appendFileSync(db+'.ledger','not json\n'),
  'the ledger belongs to another database':db=>fs.writeFileSync(db+'.ledger','{"ledger":"someone-else","seq":99}\n'),
};
for(const[why,lose]of Object.entries(losses))
test('when '+why+', restored shares are held: kept, not served, still revocable',async t=>{const lines=quiet(t),x=await scenario(t);
  x.restore();lose(x.db);let a=await x.start();
  assert.ok(lines.some(l=>l.includes('restore_hold')&&l.includes(why)),lines.join());
  for(const c of[x.kept,x.revoked,x.once])assert.equal(await a.status(c),404);
  const told=await a.api('status',{shares:[x.kept]});assert.deepEqual([told.active[0],told.state[0]],[null,'held'],'not false, so the sender keeps the revoke key');
  assert.equal((await a.api('revoke',x.three)).status,200,'a held share can still be revoked');
  const fresh=await a.api('shares',{items});assert.equal(await a.status(fresh),200,'new shares work');
  // The hold survives a restart, and the operator decides.
  await a.stop();a=await x.start();assert.equal(await a.status(x.kept),404);
  assert.match(admin(x.db,'held'),/^[1-9]\d* shares are held/);admin(x.db,'release');assert.equal(await a.status(x.kept),200)});

test('a ledger older than the database holds the shares',async t=>{quiet(t);const db=tmp();let a=await start(t,{db});
  const one=await a.api('shares',{items}),two=await a.api('shares',{items});copy(db+'.ledger',db+'.earlier');
  await a.api('revoke',one);await a.stop();copy(db+'.earlier',db+'.ledger');
  a=await start(t,{db});assert.equal(await a.status(two),404)});

test('discard deletes held shares and records it, so a second restore cannot bring them back',async t=>{quiet(t);const x=await scenario(t);
  x.restore();fs.rmSync(x.db+'.ledger');let a=await x.start();await a.stop();copy(x.db,x.db+'.held');
  admin(x.db,'discard');copy(x.db+'.held',x.db);a=await x.start();admin(x.db,'release');assert.equal(await a.status(x.kept),404)});

test('upgrading a database from before the ledger holds nothing',async t=>{const db=tmp();let a=await start(t,{db});
  const c=await a.api('shares',{items});await a.stop();
  const d=new DatabaseSync(db);d.exec('DROP TABLE meta;DROP TABLE held');d.close();fs.rmSync(db+'.ledger');
  a=await start(t,{db});assert.equal(await a.status(c),200)});

test('a copy from before the ledger, put back beside a ledger with history, is held',async t=>{quiet(t);const db=tmp();let a=await start(t,{db});
  const c=await a.api('shares',{items}),gone=await a.api('shares',{items});await a.stop();copy(db,db+'.before');
  let d=new DatabaseSync(db+'.before');d.exec('DROP TABLE meta;DROP TABLE held');d.close();
  a=await start(t,{db});await a.api('revoke',gone);await a.stop();copy(db+'.before',db);
  a=await start(t,{db});assert.equal(await a.status(gone),404);assert.equal(await a.status(c),404)});

test('a half-written last line is dropped without holding anything',async t=>{const x=await scenario(t);
  fs.appendFileSync(x.db+'.ledger','{"n":99,"id":"ab');let a=await x.start();
  assert.equal(await a.status(x.kept),200);assert.ok(fs.readFileSync(x.db+'.ledger','utf8').endsWith('\n'));
  assert.equal((await a.api('revoke',x.kept)).status,200);await a.stop();
  a=await x.start();assert.equal(ledger.read(x.db+'.ledger').damaged,false);assert.equal(a.s.snapshot().alerts.includes('shares_held'),false)});

test('if the ledger cannot be written, nothing is revoked or used up and no success is reported',async t=>{quiet(t);const db=tmp();const a=await start(t,{db});
  const c=await a.api('shares',{items,once:true});fs.renameSync(db+'.ledger',db+'.away');
  assert.equal((await a.api('revoke',c)).status,500);assert.equal(await a.status(c),500);
  assert.equal(fs.existsSync(db+'.ledger'),false,'never silently replaced');
  fs.renameSync(db+'.away',db+'.ledger');assert.equal(await a.status(c),200)});

test('a one-time open that fails to save is not applied at the next start',async t=>{quiet(t);const db=tmp();let a=await start(t,{db});
  const c=await a.api('shares',{items,once:true});
  const reader=new DatabaseSync(db);reader.exec('BEGIN');reader.prepare('SELECT COUNT(*) FROM shares').get();
  assert.equal(await a.status(c),500);reader.exec('ROLLBACK');reader.close();
  // A second failure-free change takes the same number as the undone one, and must still count.
  const other=await a.api('shares',{items});assert.equal((await a.api('revoke',other)).status,200);
  copy(db,db+'.old');await a.stop();a=await start(t,{db});
  assert.equal(await a.status(c),200);assert.equal(ledger.read(db+'.ledger').events.filter(e=>e.id).length,2)});

test('pruning removes only entries for shares that have expired',async t=>{const x=await scenario(t),file=x.db+'.ledger';
  const before=ledger.read(file),d=new DatabaseSync(x.db);
  ledger.prune(d,file,Date.now());assert.deepEqual(ledger.read(file).events.map(e=>e.id).sort(),[...new Set(before.events.map(e=>e.id))].sort(),"one entry for each share, none lost");
  ledger.prune(d,file,Date.now()+20*864e5);d.close();
  const after=ledger.read(file);assert.deepEqual([after.events.length,after.seq,after.id],[0,before.seq,before.id]);
  assert.equal(fs.statSync(file).mode&0o777,0o600)});

test('the ledger holds no codes, keys or content',async t=>{const x=await scenario(t),text=fs.readFileSync(x.db+'.ledger','utf8');
  for(const c of[x.revoked,x.once,x.twice])assert.ok(!text.includes(c.code)&&!text.includes(c.owner));
  assert.doesNotMatch(text,/still mine|10\.0\./)});

test('a server killed outright right after revoking keeps the revocation through a restore',async t=>{const db=tmp();
  const {spawn}=require('node:child_process'),port=21000+process.pid%9000;const child=spawn(process.execPath,[path.join(__dirname,'../server.js')],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DB_PATH:db}});t.after(()=>child.kill('SIGKILL'));
  await new Promise(r=>child.stdout.once('data',r));
  const api=async(p,b)=>(await fetch(`http://127.0.0.1:${port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})).json();
  const c=await api('shares',{items});assert.ok(c.code);copy(db,db+'.old');assert.equal((await api('revoke',c)).ok,true);
  child.kill('SIGKILL');await new Promise(r=>child.once('exit',r));copy(db+'.old',db);
  const a=await start(t,{db});assert.equal(await a.status(c),404)});

test('new shares stop while there is still room to revoke',async t=>{quiet(t);const db=tmp();let a=await start(t,{db,minFree:0});
  const c=await a.api('shares',{items});await a.stop();a=await start(t,{db,minFree:1e18});
  assert.equal((await a.api('shares',{items})).status,507);assert.equal(await a.status(c),200);assert.equal((await a.api('revoke',c)).status,200)});

test('a write that fails halfway leaves no fragment, and later revocations still count',async t=>{quiet(t);const db=tmp();let a=await start(t,{db});
  const one=await a.api('shares',{items}),two=await a.api('shares',{items}),kept=await a.api('shares',{items});copy(db,db+'.old');
  const real=fs.writeSync;let broke=false;
  const mock=t.mock.method(fs,'writeSync',(...args)=>{if(args.length===5&&!broke){broke=true;real(args[0],args[1],0,10,args[4]);throw Object.assign(Error('full'),{code:'ENOSPC'})}return real(...args)});
  assert.equal((await a.api('revoke',one)).status,507);mock.mock.restore();assert.ok(broke);
  assert.ok(fs.readFileSync(db+'.ledger','utf8').endsWith('\n'));
  assert.equal((await a.api('revoke',two)).status,200);await a.stop();copy(db+'.old',db);a=await start(t,{db});
  assert.equal(await a.status(two),404);assert.equal(await a.status(kept),200);assert.equal(await a.status(one),200)});

test('a torn line left by a crash does not damage the ledger when the operator tool writes next',async t=>{const db=tmp();let a=await start(t,{db});
  const c=await a.api('shares',{items}),kept=await a.api('shares',{items});await a.stop();
  fs.appendFileSync(db+'.ledger','{"n":9,"i');admin(db,'remove',c.code);a=await start(t,{db});
  assert.equal(await a.status(c),404);assert.equal(await a.status(kept),200)});

/** A copy from before the ledger existed, taken before `gone` was revoked. */
async function preLedger(t){const db=tmp();let a=await start(t,{db});
  const kept=await a.api('shares',{items}),gone=await a.api('shares',{items});await a.stop();copy(db,db+'.before');
  const d=new DatabaseSync(db+'.before');d.exec('DROP TABLE meta;DROP TABLE held');d.close();
  a=await start(t,{db});await a.api('revoke',gone);await a.stop();return{db,kept,gone,restore:()=>copy(db+'.before',db)}}

test('a damaged ledger and a pre-ledger copy: the shares stay held however often the copy is put back',async t=>{quiet(t);const x=await preLedger(t);
  fs.appendFileSync(x.db+'.ledger','not json\n');
  for(let i=0;i<3;i++){x.restore();const a=await start(t,{db:x.db});assert.equal(await a.status(x.gone),404,'restore '+i);assert.equal(await a.status(x.kept),404);await a.stop()}});

test('if the replacement ledger cannot be written, the start fails and the next one still holds',async t=>{quiet(t);const x=await preLedger(t);
  fs.appendFileSync(x.db+'.ledger','not json\n');x.restore();
  const real=fs.renameSync;const mock=t.mock.method(fs,'renameSync',(from,to)=>{if(to===x.db+'.ledger')throw Object.assign(Error('full'),{code:'ENOSPC'});return real(from,to)});
  assert.throws(()=>createApp({db:x.db}),/full/);mock.mock.restore();
  const a=await start(t,{db:x.db});assert.equal(await a.status(x.gone),404)});

test('a second server with another ledger path is refused and changes nothing',async t=>{const db=tmp(),ledgerAt=db+'.elsewhere';const a=await start(t,{db,ledger:ledgerAt});
  const c=await a.api('shares',{items});assert.throws(()=>createApp({db}),/records its ledger at/);
  assert.equal(await a.status(c),200);admin(db,'remove',c.code);assert.equal(await a.status(c),404)});

test('the server compacts a large ledger by itself, keeping what still matters',async t=>{const db=tmp();let a=await start(t,{db});
  const c=await a.api('shares',{items,once:true});copy(db,db+'.old');assert.equal(await a.status(c),200);await a.stop();
  const later=Date.now()+864e5;fs.appendFileSync(db+'.ledger',Array.from({length:20000},(_,i)=>JSON.stringify({n:1,t:'x',id:'many',x:later,left:20000-i})+'\n').join(''));
  a=await start(t,{db,sweepMs:20});await new Promise(r=>setTimeout(r,300));await a.stop();
  assert.ok(fs.statSync(db+'.ledger').size<1000);assert.equal(ledger.read(db+'.ledger').events.find(e=>e.id==='many').left,1);
  copy(db+'.old',db);a=await start(t,{db});assert.equal(await a.status(c),404)});

test('a ledger swapped for an older one while running is refused, not written to',async t=>{quiet(t);const db=tmp();const a=await start(t,{db});
  const one=await a.api('shares',{items}),two=await a.api('shares',{items});copy(db+'.ledger',db+'.earlier');
  assert.equal((await a.api('revoke',one)).status,200);copy(db+'.ledger',db+'.current');copy(db+'.earlier',db+'.ledger');
  const ready=async()=>(await fetch(`http://127.0.0.1:${a.s.address().port}/readyz`)).status;
  assert.equal((await a.api('revoke',two)).status,500);assert.equal(await ready(),503);assert.equal(await a.status(two),200);
  assert.equal(ledger.read(db+'.ledger').events.length,0);
  copy(db+'.current',db+'.ledger');assert.equal(await ready(),200);assert.equal((await a.api('revoke',two)).status,200)});

test('a directory where the ledger should be is not ready',async t=>{quiet(t);const db=tmp();const a=await start(t,{db});
  const ready=async()=>(await fetch(`http://127.0.0.1:${a.s.address().port}/readyz`)).status;
  assert.equal(await ready(),200);fs.renameSync(db+'.ledger',db+'.kept');fs.mkdirSync(db+'.ledger');
  assert.equal(await ready(),503);fs.rmdirSync(db+'.ledger');fs.renameSync(db+'.kept',db+'.ledger');assert.equal(await ready(),200)});

test('the operator tool refuses a ledger the database does not record',async t=>{const db=tmp();const a=await start(t,{db});
  const c=await a.api('shares',{items});copy(db+'.ledger',db+'.copy');
  assert.throws(()=>execFileSync(process.execPath,[ADMIN,'remove',c.code],{env:{...process.env,DB_PATH:db,LEDGER_PATH:db+'.copy'},stdio:'pipe'}),/records its ledger/);
  assert.equal(await a.status(c),200);assert.equal(ledger.read(db+'.copy').events.length,0)});

test('the operator tool will not remove from a database that has no ledger yet',async t=>{const db=tmp();const a=await start(t,{db});
  const c=await a.api('shares',{items});await a.stop();const d=new DatabaseSync(db);d.exec('DROP TABLE meta');d.close();
  assert.throws(()=>admin(db,'remove',c.code),/Start the server once/);
  const e=new DatabaseSync(db);assert.equal(e.prepare('SELECT COUNT(*) c FROM shares').get().c,1);e.close()});

test('a removal made while an older copy is in place still applies to the newer one',async t=>{const db=tmp();let a=await start(t,{db});
  await a.stop();copy(db,db+'.older');a=await start(t,{db});const c=await a.api('shares',{items});await a.stop();copy(db,db+'.newer');
  copy(db+'.older',db);assert.throws(()=>admin(db,'remove',c.code),e=>/recorded/.test(String(e.stdout)));copy(db+'.newer',db);
  a=await start(t,{db});assert.equal(await a.status(c),404)});

test('a ledger reached through a link stays where it is, and a broken link stops the start',async t=>{const db=tmp(),away=path.dirname(tmp())+'/away.ledger',link=db+'.ledger';
  fs.symlinkSync(away,link);assert.throws(()=>createApp({db}),/link to a ledger that is not there/);assert.ok(fs.lstatSync(link).isSymbolicLink());
  fs.rmSync(link);let a=await start(t,{db});await a.stop();fs.renameSync(link,away);fs.symlinkSync(away,link);
  a=await start(t,{db});const c=await a.api('shares',{items});assert.equal((await a.api('revoke',c)).status,200);
  const d=new DatabaseSync(db);ledger.prune(d,link,Date.now());d.close();
  assert.ok(fs.lstatSync(link).isSymbolicLink());assert.equal(ledger.read(away).events.length,1)});

test('a copy of the ledger does not let a second server take the database over',async t=>{const db=tmp();const a=await start(t,{db});
  const c=await a.api('shares',{items});copy(db+'.ledger',db+'.copy');
  assert.throws(()=>createApp({db,ledger:db+'.copy'}),/records its ledger at/);assert.equal((await a.api('revoke',c)).status,200)});

test('entries are kept for a week past expiry, in case the clock ran ahead',async t=>{const db=tmp();let at=Date.now();const a=await start(t,{db,now:()=>at});
  const c=await a.api('shares',{items,minutes:10});await a.api('revoke',c);await a.stop();
  const d=new DatabaseSync(db),left=days=>{ledger.prune(d,db+'.ledger',at+days*864e5);return ledger.read(db+'.ledger').events.length};
  assert.equal(left(6),1);assert.equal(left(8),0);d.close()});

test('a replacement ledger keeps the entries that could still be read',async t=>{quiet(t);const x=await scenario(t),before=ledger.read(x.db+'.ledger').events.map(e=>e.id);
  fs.appendFileSync(x.db+'.ledger','not json\n');await x.start();
  const after=ledger.read(x.db+'.ledger');assert.equal(after.damaged,false);assert.deepEqual(after.events.map(e=>e.id).sort(),[...new Set(before)].sort())});

test('a full ledger volume stops new shares although the database volume has room',async t=>{quiet(t);const db=tmp(),volume=path.dirname(tmp());
  const real=fs.statfsSync;t.mock.method(fs,'statfsSync',p=>p===volume?{bavail:1,bsize:4096}:real(p));
  const a=await start(t,{db,ledger:volume+'/shares.ledger',minFree:1e6});assert.equal((await a.api('shares',{items})).status,507)});

test('zero bytes left at the end by a power cut are dropped without holding anything',async t=>{const x=await scenario(t);
  fs.appendFileSync(x.db+'.ledger',Buffer.alloc(200));const a=await x.start();
  assert.equal(await a.status(x.kept),200);assert.equal((await a.api('revoke',x.kept)).status,200);assert.equal(ledger.read(x.db+'.ledger').damaged,false)});

test('an emptied ledger holds the shares',async t=>{quiet(t);const x=await scenario(t);x.restore();fs.truncateSync(x.db+'.ledger',0);
  const a=await x.start();assert.equal(await a.status(x.kept),404);assert.equal(await a.status(x.revoked),404)});

/**
 * A backup of a stopped server, then newer data, then a process killed inside a large transaction, which
 * leaves a journal. The rows are small and overwritten so that the journal's pages collide with the copy's.
 */
async function crashedDatabase(t){const db=tmp();const a=await start(t,{db});await a.stop();
  const fill=(n,ch)=>{const d=new DatabaseSync(db),put=d.prepare("INSERT OR REPLACE INTO shares VALUES(?,?,?,NULL,NULL,0,'','')");
    d.exec('BEGIN');for(let i=0;i<n;i++)put.run('row'+i,JSON.stringify([{kind:'text',text:ch.repeat(3000)}]),Date.now()+864e5);d.exec('COMMIT');d.close()};
  fill(100,'a');copy(db,db+'.backup');fill(300,'b');
  require('node:child_process').spawnSync(process.execPath,['-e',`const d=new (require('node:sqlite').DatabaseSync)(${JSON.stringify(db)});d.exec('PRAGMA cache_size=1');d.exec('BEGIN');d.exec("UPDATE shares SET items=replace(items,'b','c')");process.kill(process.pid,'SIGKILL')`]);
  assert.ok(fs.statSync(db+'-journal').size>0,'a journal was left');return{db}}

test('a backup copied into place by hand beside a leftover journal is damaged, and refused',async t=>{const x=await crashedDatabase(t);
  fs.copyFileSync(x.db+'.backup',x.db);assert.throws(()=>createApp({db:x.db}),/database is damaged/)});

test('admin.js restore moves the journal aside, so the backup arrives intact',async t=>{const x=await crashedDatabase(t);
  assert.match(admin(x.db,'restore',x.db+'.backup'),/Restored/);assert.equal(fs.existsSync(x.db+'-journal'),false);
  assert.ok(fs.readdirSync(path.dirname(x.db)).some(f=>/before-restore-\d+-journal$/.test(f)),'kept with the database it belongs to');
  assert.equal(fs.statSync(x.db).mode&0o777,0o600);assert.match(admin(x.db,'verify'),/Intact\. 100 live/);
  const a=await start(t,{db:x.db});assert.equal(a.s.snapshot().alerts.includes('shares_held'),false)});

test('admin.js restore leaves everything alone when the backup is unusable',async t=>{const db=tmp();let a=await start(t,{db});
  const c=await a.api('shares',{items});await a.stop();fs.writeFileSync(db+'.bad','not a database');const before=fs.readFileSync(db);
  for(const bad of[db+'.bad',db+'.absent'])assert.throws(()=>admin(db,'restore',bad),/Not restored/);
  assert.deepEqual(fs.readFileSync(db),before);assert.equal(fs.existsSync(db+'.absent'),false);a=await start(t,{db});assert.equal(await a.status(c),200)});

test('a damaged database stops the start',async t=>{const db=tmp();fs.writeFileSync(db,'garbage '.repeat(1000));assert.throws(()=>createApp({db}),/database is damaged/)});
test('a database with one page overwritten stops the start',async t=>{const db=tmp();const a=await start(t,{db});
  for(let i=0;i<20;i++)await a.api('shares',{items:[{kind:'text',text:'p'.repeat(20000)}]});await a.stop();
  const d=fs.openSync(db,'r+'),half=Math.floor(fs.fstatSync(d).size/8192)*4096;fs.writeSync(d,Buffer.alloc(4096,0x5a),0,4096,half);fs.closeSync(d);
  assert.throws(()=>createApp({db}),/database is damaged/)});

test('separate disks: whichever one is lost, nothing revoked returns',async t=>{quiet(t);const db=tmp(),ledgerAt=path.join(path.dirname(tmp()),'shares.ledger');
  let a=await start(t,{db,ledger:ledgerAt});const kept=await a.api('shares',{items}),gone=await a.api('shares',{items});
  admin(db,'backup',db+'.backup');assert.equal((await a.api('revoke',gone)).status,200);await a.stop();
  // The data disk dies: restore the backup onto a new one. The ledger survived.
  fs.rmSync(db);admin(db,'restore',db+'.backup');a=await start(t,{db,ledger:ledgerAt});
  assert.equal(await a.status(kept),200);assert.equal(await a.status(gone),404);await a.stop();
  // The data disk dies and there is no backup: an empty service starts, and keeps the ledger.
  const entries=ledger.read(ledgerAt).events.length;fs.rmSync(db);a=await start(t,{db,ledger:ledgerAt});
  assert.equal(a.s.snapshot().alerts.includes('shares_held'),false);assert.ok(ledger.read(ledgerAt).events.length>=entries);await a.stop();
  // The ledger disk dies: the data is kept but not served.
  admin(db,'restore',db+'.backup');fs.rmSync(ledgerAt);a=await start(t,{db,ledger:ledgerAt});
  assert.equal(await a.status(kept),404);assert.equal(await a.status(gone),404)});

test('after database and ledger are rolled back together, admin.js hold stops them being served',async t=>{const db=tmp();let a=await start(t,{db});
  const c=await a.api('shares',{items});await a.stop();admin(db,'hold');a=await start(t,{db});assert.equal(await a.status(c),404);
  assert.equal(a.s.snapshot().alerts.includes('shares_held'),true);admin(db,'release');assert.equal(await a.status(c),200)});
