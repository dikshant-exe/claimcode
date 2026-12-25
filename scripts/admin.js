// Operator tool for abuse reports: see how much is stored, or remove one share by its code or link.
// Run it on the server with the same DB_PATH and DATA_KEY as the app.
//   node scripts/admin.js stats
//   node scripts/admin.js remove ABCDE-23456
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const {codeIds,parseKey,norm}=require('../server');
const [command,value='']=process.argv.slice(2);
const file=process.env.DB_PATH||'clipboard.db';
if(!['stats','remove'].includes(command)||!fs.existsSync(file)){
  console.error(fs.existsSync(file)?'Use: stats, or remove <code or link>':'No database at '+file);process.exit(2);
}
const db=new DatabaseSync(file);
db.exec('PRAGMA busy_timeout=2000;PRAGMA secure_delete=ON');
if(command==='stats'){
  const r=/** @type {any} */(db.prepare('SELECT COUNT(*) c, COALESCE(SUM(LENGTH(CAST(items AS BLOB))),0) n FROM shares WHERE expires>?').get(Date.now()));
  console.log(`${r.c} live shares, ${r.n} bytes`);
}else{
  const code=norm(value.slice(value.lastIndexOf('#')+1));
  let removed=0;
  for(const id of codeIds(code,parseKey(process.env.DATA_KEY))){
    removed+=Number(db.prepare('DELETE FROM shares WHERE id=?').run(id).changes);
    db.prepare('DELETE FROM views WHERE id=?').run(id);
  }
  console.log(removed?'Removed.':'No share has that code. Check DATA_KEY matches the running server.');
  process.exitCode=removed?0:1;
}
db.close();
