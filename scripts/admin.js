// Operator tool. Run it on the server with the same DB_PATH, LEDGER_PATH, DATA_KEY and DATA_KEY_PREVIOUS as the app.
//   node scripts/admin.js stats
//   node scripts/admin.js remove ABCDE-23456     delete one share, by code or link
//   node scripts/admin.js backup <new file>      consistent copy, safe while the app is running
//   node scripts/admin.js verify [file]          check that a database or backup is intact
//   node scripts/admin.js restore <backup>       put a backup in place; stop the app first
//   node scripts/admin.js hold                   hold every share, after a rollback the ledger could not see
//   node scripts/admin.js held                   how many shares are held back after a restore
//   node scripts/admin.js release                serve held shares again, including any revoked or opened since
//   node scripts/admin.js discard                delete held shares
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const {codeIds,keyRing,norm}=require('../server');
const {invalidate,tables,runningLock}=require('../ledger');
const [command,value='']=process.argv.slice(2);
const file=(command==='verify'&&value)||process.env.DB_PATH||'clipboard.db';
const fail=(message,status=2)=>{console.error(message);process.exit(status)};
if(!['stats','remove','backup','verify','restore','hold','held','release','discard'].includes(command)||(['backup','restore'].includes(command)&&!value))fail('Use: stats, remove <code or link>, backup <new file>, verify [file], restore <backup>, hold, held, release or discard');
// Done before the database is opened: it may be damaged or gone, and opening it would replay its journal.
if(command==='restore'){
  try{
    const copy=new DatabaseSync(value,{readOnly:true});
    try{if(/** @type {any} */(copy.prepare('PRAGMA integrity_check').get()).integrity_check!=='ok')throw Error('it is damaged');copy.prepare('SELECT COUNT(*) FROM shares').get()}finally{copy.close()}
  }catch(e){fail('Not restored: '+value+' cannot be used ('+e.message+').',1)}
  process.umask(0o077);
  // Held until this process ends, so that a server cannot start half way through.
  let alone;try{alone=runningLock(file,true)}catch(e){fail('Not restored: cannot tell whether the server is running ('+e.message+'). Nothing was changed.',1)}
  if(!alone)fail('Not restored: the server is running on '+file+' (or another restore is). Stop it first, for example `systemctl stop claimcode`, then run this again. Nothing was changed.',1);
  const aside='.before-restore-'+Date.now(),next=file+'.restoring';
  fs.copyFileSync(value,next);fs.chmodSync(next,0o600);
  // The service runs under its own user, which owns the folder.
  if(process.getuid?.()===0){const{uid,gid}=fs.statSync(require('node:path').dirname(require('node:path').resolve(file)));fs.chownSync(next,uid,gid)}
  // The journal goes with the database it belongs to. Left in place, it would be written into the copy.
  for(const extra of['-journal','-wal','-shm',''])if(fs.existsSync(file+extra))fs.renameSync(file+extra,file+aside+extra);
  fs.renameSync(next,file);
  fs.appendFileSync(file+'.audit.log',JSON.stringify({time:new Date().toISOString(),action:'restore',result:'written'})+'\n',{mode:0o600});
  console.log('Restored. The previous files end in '+aside+' and hold share content: delete them when done. The ledger was not touched. Start the app.');
  process.exit(0);
}
if(!fs.existsSync(file))fail('No database at '+file);
process.umask(0o077);
const db=new DatabaseSync(file);
db.exec('PRAGMA busy_timeout=5000;PRAGMA secure_delete=ON');
const count=()=>/** @type {any} */(db.prepare('SELECT COUNT(*) c, COALESCE(SUM(LENGTH(CAST(items AS BLOB))),0) n FROM shares WHERE expires>?').get(Date.now()));
// What the operator did, beside the database. No codes, content or addresses.
const audit=(action,result)=>fs.appendFileSync((process.env.DB_PATH||'clipboard.db')+'.audit.log',JSON.stringify({time:new Date().toISOString(),action,result})+'\n',{mode:0o600});
const recorded=()=>{try{return /** @type {any} */(db.prepare("SELECT v FROM meta WHERE k='ledger_path'").get())?.v}catch{return undefined}};
const ledgerFile=process.env.LEDGER_PATH||recorded()||file+'.ledger';
const held=()=>/** @type {any} */(db.prepare('SELECT COUNT(*) c FROM held').get()).c;
try{
  if(['remove','hold','held','release','discard'].includes(command))tables(db);
  if(command==='stats'){const r=count();console.log(`${r.c} live shares, ${r.n} bytes`)}
  else if(command==='verify'){
    const result=/** @type {any} */(db.prepare('PRAGMA integrity_check').get()).integrity_check;
    if(result!=='ok')throw Error('Damaged: '+result);
    console.log(`Intact. ${count().c} live shares.`);
  }else if(command==='backup'){
    if(fs.existsSync(value))throw Error('Refusing to overwrite '+value);
    db.prepare('VACUUM INTO ?').run(value);fs.chmodSync(value,0o600);audit('backup','written');
    console.log('Written. It holds share content until you delete it.');
  }else if(command==='hold'){
    db.exec('INSERT OR IGNORE INTO held SELECT id FROM shares');audit('hold',held());console.log(`${held()} shares are held.`);
  }else if(command==='held')console.log(`${held()} shares are held.`);
  else if(command==='release'){
    const n=held();db.exec('DELETE FROM held');audit('release',n);console.log(`${n} shares are served again.`);
  }else if(command==='discard'){
    const n=held();
    invalidate(db,ledgerFile,()=>{const gone=/** @type {any[]} */(db.prepare('SELECT id,expires x FROM shares WHERE id IN (SELECT id FROM held)').all());
      db.exec('DELETE FROM shares WHERE id IN (SELECT id FROM held);DELETE FROM views WHERE id IN (SELECT id FROM held);DELETE FROM held');return gone.map(g=>({id:g.id,x:g.x}))});
    audit('discard',n);console.log(`${n} held shares deleted.`);
  }else{
    const code=norm(value.slice(value.lastIndexOf('#')+1));
    let removed=0;
    invalidate(db,ledgerFile,()=>codeIds(code,...keyRing(process.env.DATA_KEY,process.env.DATA_KEY_PREVIOUS)).flatMap(id=>{
      const x=/** @type {any} */(db.prepare('DELETE FROM shares WHERE id=? RETURNING expires').all(id)[0])?.expires;
      db.prepare('DELETE FROM views WHERE id=?').run(id);db.prepare('DELETE FROM held WHERE id=?').run(id);if(x!==undefined)removed++;
      // Recorded even when this database does not have it: an older or newer copy of it might.
      return[{id,x:x??Date.now()+7*864e5}]}));
    audit('remove',removed?'removed':'not found');
    console.log(removed?'Removed.':'No share has that code here; recorded, so a restored copy cannot serve it. Check DATA_KEY matches the running server.');
    process.exitCode=removed?0:1;
  }
}catch(e){console.error(e.message);process.exitCode=1}
db.close();
