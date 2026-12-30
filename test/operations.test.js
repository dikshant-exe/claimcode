// What a sender is told about their shares, and the guard that keeps a restore away from a running server.
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {createApp}=require('../server');
const root=path.join(__dirname,'..'),admin=path.join(root,'scripts','admin.js');
const folder=t=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ops-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d};
const run=(db,...args)=>spawnSync(process.execPath,[admin,...args],{env:{...process.env,DB_PATH:db,LEDGER_PATH:''},encoding:'utf8'});
const body=(o={})=>({items:[{kind:'text',text:'one'}],...o});

async function start(t,options){
  const server=createApp(options);await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const stop=()=>new Promise(done=>{if(!server.listening)return done();server.closeAllConnections();server.close(done)});t.after(stop);
  const api=async(route,sent)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(sent)});return{status:r.status,...await r.json()}};
  return{api,stop};
}
/** The real server as its own process, as installed. */
async function serve(t,db){
  const child=spawn(process.execPath,[path.join(root,'server.js')],{env:{...process.env,DB_PATH:db,LEDGER_PATH:'',PORT:'0',HOST:'127.0.0.1'},stdio:['ignore','pipe','pipe']});
  const exited=new Promise(done=>child.once('exit',done));
  t.after(()=>{child.kill('SIGKILL');return exited});
  let said='';child.stderr.on('data',d=>{said+=d});
  await new Promise((done,no)=>{child.stdout.on('data',d=>{if(String(d).includes('http://'))done(undefined)});child.once('exit',()=>no(Error('server did not start: '+said)))});
  return{end:async signal=>{child.kill(signal);await exited}};
}
const files=d=>fs.readdirSync(d).sort();

test('status tells held, active and gone apart, and never calls a held share ended',async t=>{
  let time=Date.now();const d=folder(t),db=path.join(d,'c.db'),p=await start(t,{db,now:()=>time});
  const kept=await p.api('shares',body()),revoked=await p.api('shares',body()),once=await p.api('shares',body({once:true})),
    short=await p.api('shares',body({minutes:10})),limited=await p.api('shares',body({maxViews:1}));
  const all=[kept,revoked,once,short,limited].map(s=>({code:s.code,owner:s.owner}));
  const ask=async()=>{const r=await p.api('status',{shares:all});return[r.state,r.active]};
  assert.deepEqual(await ask(),[Array(5).fill('active'),Array(5).fill(true)]);
  await p.api('revoke',revoked);await p.api('retrieve',{code:once.code});await p.api('retrieve',{code:limited.code});time+=11*60000;
  assert.deepEqual(await ask(),[['active','gone','gone','gone','gone'],[true,false,false,false,false]]);
  assert.equal(run(db,'hold').status,0);
  assert.equal((await p.api('retrieve',{code:kept.code})).status,404);
  assert.deepEqual(await ask(),[['held','gone','gone','gone','gone'],[null,false,false,false,false]]);
  // Someone without the owner token learns nothing, held or not.
  assert.deepEqual((await p.api('status',{shares:[{code:kept.code,owner:'wrong'}]})).state,['gone']);
  assert.equal(run(db,'release').status,0);
  assert.equal((await ask())[0][0],'active');
  assert.equal(run(db,'hold').status,0);assert.equal((await p.api('revoke',kept)).status,200);
  assert.deepEqual((await ask())[1][0],false,'a held share can still be revoked');
});

test('restore refuses while the server runs, changes nothing, and works once it has stopped',async t=>{
  const d=folder(t),db=path.join(d,'c.db'),copy=path.join(folder(t),'backup.db');
  const server=await serve(t,db);assert.equal(run(db,'backup',copy).status,0);
  const before=files(d),inode=fs.statSync(db).ino;
  const refused=run(db,'restore',copy);
  assert.equal(refused.status,1);assert.match(refused.stderr,/server is running.*systemctl stop claimcode.*Nothing was changed/s);
  assert.deepEqual(files(d),before);assert.equal(fs.statSync(db).ino,inode);
  await server.end('SIGTERM');
  const done=run(db,'restore',copy);assert.equal(done.status,0,done.stderr);assert.match(done.stdout,/Restored/);
});

test('a killed server leaves nothing behind that blocks a restore',async t=>{
  const d=folder(t),db=path.join(d,'c.db'),copy=path.join(folder(t),'backup.db');
  const server=await serve(t,db);run(db,'backup',copy);await server.end('SIGKILL');
  assert.ok(fs.existsSync(db+'.running'));assert.equal(fs.statSync(db+'.running').size,0);
  const done=run(db,'restore',copy);assert.equal(done.status,0,done.stderr);
});

test('two servers on one database: restore waits for both',async t=>{
  const d=folder(t),db=path.join(d,'c.db'),copy=path.join(folder(t),'backup.db');
  const a=await serve(t,db),b=await serve(t,db);run(db,'backup',copy);
  await a.end('SIGKILL');assert.equal(run(db,'restore',copy).status,1);
  await b.end('SIGTERM');assert.equal(run(db,'restore',copy).status,0);
});

test('restore finds a running server when the database is named through a link',async t=>{
  const d=folder(t),db=path.join(d,'c.db'),link=path.join(folder(t),'link.db'),copy=path.join(folder(t),'backup.db');
  await serve(t,db);run(db,'backup',copy);fs.symlinkSync(db,link);
  const refused=run(link,'restore',copy);assert.equal(refused.status,1);assert.match(refused.stderr,/server is running/);
});

test('the server does not start while a restore holds the database, and a failed start holds nothing',async t=>{
  const d=folder(t),db=path.join(d,'c.db'),{runningLock}=require('../ledger');
  const alone=runningLock(db,true);assert.ok(alone);
  assert.throws(()=>createApp({db}),/restore of this database is in progress/);
  alone.close();
  fs.writeFileSync(db,'not a database'.repeat(100));
  assert.throws(()=>createApp({db}),/damaged/);
  const after=runningLock(db,true);assert.ok(after,'the failed start let go');after.close();
});
