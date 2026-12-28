// Runs one operation and kills itself at a chosen file or database step. Used by crash.test.js.
//   STEP=n     which step (0: none)        MODE=before|after|torn    TRACE=1 report the steps taken
'use strict';
const fs=require('node:fs'),{DatabaseSync}=require('node:sqlite');
const [action,db,arg]=process.argv.slice(2),target=Number(process.env.STEP||0),mode=process.env.MODE||'before';
const say=(()=>{const w=fs.writeSync;return line=>w(1,line+'\n')})();
let armed=false,step=0;const die=()=>process.kill(process.pid,'SIGKILL');
const names=new Map();
function wrap(owner,name,label){
  const real=owner[name];
  owner[name]=function(...args){
    const what=label(args);
    if(!armed||!what)return real.apply(this,args);
    if(process.env.TRACE)say('step '+what);
    if(++step!==target)return real.apply(this,args);
    if(mode==='before')die();
    // Half of a write reaches the disk, as when the machine stops in the middle of it.
    if(mode==='torn'&&name==='writeSync'){real.call(this,args[0],args[1],args[2],Math.ceil(args[3]/2),args[4]);die()}
    if(mode==='torn'&&name==='writeFileSync'){real.call(this,args[0],args[1].slice(0,Math.ceil(args[1].length/2)));die()}
    const out=real.apply(this,args);die();return out;
  };
}
const ours=p=>typeof p==='string'&&p.startsWith(db);
const openReal=fs.openSync;
fs.openSync=(p,...rest)=>{const d=openReal(p,...rest);names.set(d,String(p));return d};
const of=a=>{const p=typeof a==='number'?names.get(a):a;return ours(p)?p.slice(db.length)||'db':typeof a==='number'&&names.has(a)?'folder':''};
for(const name of['writeSync','writeFileSync','fsyncSync','ftruncateSync','renameSync','copyFileSync'])
  wrap(fs,name,args=>{const where=of(args[0]);return where&&name+' '+where.replace(/\d{6,}/,'N')});
wrap(DatabaseSync.prototype,'exec',args=>/^COMMIT/.test(args[0])?'COMMIT':'');

(async()=>{
  if(action.startsWith('admin-')){
    process.argv=[process.argv[0],'admin.js',action.slice(6),...(arg?[arg]:[])];process.env.DB_PATH=db;
    armed=true;require('../scripts/admin.js');say('done');return;
  }
  const{createApp}=require('../server'),ledger=require('../ledger');
  if(action==='prune'){const d=new DatabaseSync(db);armed=true;ledger.prune(d,db+'.ledger',Date.now());say('done');return}
  if(action==='start'){armed=true;createApp({db}).emit('close');say('done');return}
  const server=createApp({db});await new Promise(r=>server.listen(0,r));
  const body=JSON.parse(arg);armed=true;
  const r=await fetch(`http://127.0.0.1:${server.address().port}/api/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  await r.text();armed=false;say('done '+r.status);process.exit(0);
})();
