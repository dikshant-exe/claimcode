// Operator tool. Run it on the server with the same DB_PATH, DATA_KEY and DATA_KEY_PREVIOUS as the app.
//   node scripts/admin.js stats
//   node scripts/admin.js remove ABCDE-23456     delete one share, by code or link
//   node scripts/admin.js backup <new file>      consistent copy, safe while the app is running
//   node scripts/admin.js verify [file]          check that a database or backup is intact
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const {codeIds,keyRing,norm}=require('../server');
const [command,value='']=process.argv.slice(2);
const file=(command==='verify'&&value)||process.env.DB_PATH||'clipboard.db';
const fail=(message,status=2)=>{console.error(message);process.exit(status)};
if(!['stats','remove','backup','verify'].includes(command)||(command==='backup'&&!value))fail('Use: stats, remove <code or link>, backup <new file>, or verify [file]');
if(!fs.existsSync(file))fail('No database at '+file);
process.umask(0o077);
const db=new DatabaseSync(file);
db.exec('PRAGMA busy_timeout=5000;PRAGMA secure_delete=ON');
const count=()=>/** @type {any} */(db.prepare('SELECT COUNT(*) c, COALESCE(SUM(LENGTH(CAST(items AS BLOB))),0) n FROM shares WHERE expires>?').get(Date.now()));
// What the operator did, beside the database. No codes, content or addresses.
const audit=(action,result)=>fs.appendFileSync((process.env.DB_PATH||'clipboard.db')+'.audit.log',JSON.stringify({time:new Date().toISOString(),action,result})+'\n',{mode:0o600});
try{
  if(command==='stats'){const r=count();console.log(`${r.c} live shares, ${r.n} bytes`)}
  else if(command==='verify'){
    const result=/** @type {any} */(db.prepare('PRAGMA integrity_check').get()).integrity_check;
    if(result!=='ok')throw Error('Damaged: '+result);
    console.log(`Intact. ${count().c} live shares.`);
  }else if(command==='backup'){
    if(fs.existsSync(value))throw Error('Refusing to overwrite '+value);
    db.prepare('VACUUM INTO ?').run(value);fs.chmodSync(value,0o600);audit('backup','written');
    console.log('Written. It holds share content until you delete it.');
  }else{
    const code=norm(value.slice(value.lastIndexOf('#')+1));
    let removed=0;
    for(const id of codeIds(code,...keyRing(process.env.DATA_KEY,process.env.DATA_KEY_PREVIOUS))){
      removed+=Number(db.prepare('DELETE FROM shares WHERE id=?').run(id).changes);
      db.prepare('DELETE FROM views WHERE id=?').run(id);
    }
    audit('remove',removed?'removed':'not found');
    console.log(removed?'Removed.':'No share has that code. Check DATA_KEY matches the running server.');
    process.exitCode=removed?0:1;
  }
}catch(e){console.error(e.message);process.exitCode=1}
db.close();
