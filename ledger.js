// The invalidation ledger: a small append-only file, kept apart from the database, that records every share
// revoked, removed or used up. Restoring an older database cannot undo what is written here, because the
// server applies the ledger each time it starts. When the ledger cannot be shown to cover a database
// (lost, older, damaged or someone else's), the shares in it are held: kept, but not served.
// It holds row ids (hashes) and expiry times. No codes, content, keys or addresses.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');

const flushFolder=file=>{let d;try{d=fs.openSync(path.dirname(path.resolve(file)),'r');fs.fsyncSync(d)}catch{/* not supported everywhere */}finally{if(d!==undefined)fs.closeSync(d)}};
/** Replaces the file in one step, so a crash leaves the old one or the new one. */
function write(file,id,seq,events){
  const next=file+'.new',d=fs.openSync(next,'w',0o600);
  try{fs.writeFileSync(d,[{ledger:id,seq},...events].map(e=>JSON.stringify(e)+'\n').join(''));fs.fsyncSync(d)}finally{fs.closeSync(d)}
  fs.renameSync(next,file);flushFolder(file);
}
/** Cuts a half-written last line off an open file, which needs no disk space. Returns the length kept. */
function trim(d){
  let end=fs.fstatSync(d).size;const size=end,block=Buffer.alloc(4096);
  while(end>0){const from=Math.max(0,end-block.length),got=fs.readSync(d,block,0,end-from,from),at=block.subarray(0,got).lastIndexOf(10);
    if(at>=0){end=from+at+1;break}end=from}
  if(end<size){fs.ftruncateSync(d,end);fs.fsyncSync(d)}
  return end;
}
/**
 * Never creates the file: if it has gone, an invalidation must fail loudly rather than start an empty history.
 * All or nothing, so a failed write cannot leave a fragment for the next entry to be glued to.
 * Callers hold the database write lock, so there is one writer at a time.
 */
function append(file,lines){
  const d=fs.openSync(file,'r+');
  try{
    const at=trim(d),data=Buffer.from(lines.map(e=>JSON.stringify(e)+'\n').join(''));
    try{for(let done=0;done<data.length;)done+=fs.writeSync(d,data,done,data.length-done,at+done);fs.fsyncSync(d)}
    catch(e){try{fs.ftruncateSync(d,at)}catch{/* the next append or start trims it */}throw e}
  }finally{fs.closeSync(d)}
}
/** One entry for each share says the same as many: gone, or the fewest opens left. */
function compact(events){
  const by=new Map();
  for(const e of events){const had=by.get(e.id);if(!had){by.set(e.id,{...e});continue}
    had.x=Math.max(had.x,e.x);had.n=Math.max(had.n,e.n);if(!had.left||!e.left)delete had.left;else had.left=Math.min(had.left,e.left)}
  return[...by.values()];
}
/** null when there is no file. A half-written last line is a crash during an unacknowledged change, and is dropped. */
function read(file){
  let text;try{text=fs.readFileSync(file,'utf8')}catch(e){if(e.code==='ENOENT')return null;throw e}
  const lines=text.split('\n'),torn=lines.pop()!=='';
  let id='',seq=0,damaged=false;const events=[],undone=new Set();
  lines.forEach((line,i)=>{let e;try{e=JSON.parse(line)}catch{damaged=true;return}
    if(i===0){if(typeof e?.ledger!=='string'){damaged=true;return}id=e.ledger;seq=e.seq||0;return}
    if(e?.undo)undone.add(e.undo);else if(typeof e?.id==='string'){events.push(e);seq=Math.max(seq,e.n||0)}else damaged=true});
  return{id,seq,damaged:damaged||!id,torn,events:events.filter(e=>!undone.has(e.t))};
}
const meta=(db,k)=>/** @type {any} */(db.prepare('SELECT v FROM meta WHERE k=?').get(k))?.v;
// Writes only on a change, so that an ordinary start needs no disk space.
const setMeta=(db,k,v)=>meta(db,k)===String(v)||db.prepare('INSERT INTO meta VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2').run(k,String(v));
const tables=db=>db.exec('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT);CREATE TABLE IF NOT EXISTS held(id TEXT PRIMARY KEY)');
const transaction=(db,work)=>{db.exec('BEGIN IMMEDIATE');try{const out=work();db.exec('COMMIT');return out}catch(e){try{db.exec('ROLLBACK')}catch{/* already rolled back */}throw e}};

/**
 * Runs `change` in a write transaction. It returns the invalidations it made, as {id, x: expires, left?},
 * and they are on disk in the ledger before the transaction is committed and so before anyone is answered.
 * @param {any} db @param {string|null} file @param {()=>any[]} change
 */
function invalidate(db,file,change){
  db.exec('BEGIN IMMEDIATE');let written='';
  try{
    const events=change();
    if(events.length&&file&&meta(db,'ledger')){const n=Number(meta(db,'seq'))+1,tag=crypto.randomBytes(6).toString('hex');setMeta(db,'seq',n);append(file,events.map(e=>({n,t:tag,...e})));written=tag}
    db.exec('COMMIT');
  }catch(e){
    // The change did not happen, so the next start must not apply it.
    if(written)try{append(/** @type {string} */(file),[{undo:written}])}catch{/* it will be applied: the safe direction */}
    try{db.exec('ROLLBACK')}catch{/* already rolled back */}throw e}
}

/** Brings a database into line with the ledger. Called at every start. Returns why shares were held, or ''. */
function reconcile(db,file){
  tables(db);
  // A second process started with another LEDGER_PATH must not take the database away from the running one.
  const here=path.resolve(file),before=meta(db,'ledger_path');
  if(before&&before!==here&&!fs.existsSync(here)&&fs.existsSync(before))throw Error('Configuration: this database records its ledger at '+before+'. Set LEDGER_PATH to it, or move that file to '+here+'.');
  return transaction(db,()=>{
    const found=read(file),mine=meta(db,'ledger'),seq=Number(meta(db,'seq')||0);
    for(const e of found?.events||[]){
      if(e.left){db.prepare('UPDATE views SET remaining=MIN(remaining,?) WHERE id=?').run(e.left,e.id);continue}
      for(const table of['shares','views','held'])db.prepare('DELETE FROM '+table+' WHERE id=?').run(e.id);
    }
    let why='';
    if(!mine){
      // A new database, or one from before the ledger existed. A ledger with history next to the latter
      // means an old copy was put back, and it cannot say what happened before the ledger began.
      if(found&&(found.damaged||found.seq||found.events.length))why=found.damaged?'the ledger is damaged':'the database is older than the ledger';
    }else if(!found)why='the ledger is missing';
    else if(found.damaged)why='the ledger is damaged';
    else if(found.id!==mine)why='the ledger belongs to another database';
    else if(found.seq<seq)why='the ledger is older than the database';
    if(why&&!db.prepare('INSERT OR IGNORE INTO held SELECT id FROM shares').run().changes&&!/** @type {any} */(db.prepare('SELECT 1 FROM held').get()))why='';
    const keep=found&&!found.damaged&&(found.id===mine||!mine)&&found.seq>=seq;
    // A replacement starts past zero and keeps what could be read, so that putting the same old copy back
    // again is still recognised. The old file stays in place until the new one is ready.
    const id=keep?found.id:crypto.randomUUID(),top=keep?found.seq:found||mine?Math.max(found?.seq||0,seq)+1:0;
    setMeta(db,'ledger',id);setMeta(db,'seq',top);setMeta(db,'ledger_path',here);
    if(!keep){
      if(found)try{fs.copyFileSync(file,file+'.replaced-'+Date.now())}catch{/* only for inspection */}
      write(file,id,top,compact(found?.events||[]));
    }else if(found.torn){const d=fs.openSync(file,'r+');try{trim(d)}finally{fs.closeSync(d)}}
    return why;
  });
}

/**
 * Merges entries and drops those for shares that expired over a week ago (the margin allows for a clock
 * that ran ahead). Holding the write lock keeps other writers out meanwhile.
 */
function prune(db,file,now){
  transaction(db,()=>{const found=read(file);if(found&&!found.damaged)write(file,found.id,found.seq,compact(found.events).filter(e=>e.x>now-7*864e5))});
}

module.exports={reconcile,invalidate,prune,read,tables};
