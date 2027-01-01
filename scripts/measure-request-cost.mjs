// Peak memory and stall caused by one request of at most 14 MB. Runs the real server on a throwaway database.
//   node scripts/measure-request-cost.mjs [checkout to measure]      Linux only (reads /proc)
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
const repo=process.argv[2]||process.cwd(),N=13_900_000;
const fill=(head,unit,tail)=>head+unit.repeat(Math.floor((N-head.length-tail.length)/unit.length)).replace(/,$/,'')+tail;
const shapes={
  'plain 13.9 MB string':()=>'{"items":[{"kind":"text","text":"'+'a'.repeat(N)+'"}]}',
  'empty arrays':()=>fill('{"items":[','[],','[]]}'),
  'empty objects':()=>fill('{"items":[','{},','{}]}'),
  'unused field of nested objects':()=>fill('{"x":[','{"a":{}},','0]}'),
  'many distinct keys':()=>{let s='{"x":{',i=0;while(s.length<N-20)s+='"k'+(i++).toString(36)+'":0,';return s+'"z":0}}'},
  'deep nesting':()=>'{"x":'+'['.repeat(N/2-10)+']'.repeat(N/2-10)+'}',
};
const status=pid=>Object.fromEntries(fs.readFileSync(`/proc/${pid}/status`,'utf8').split('\n').map(l=>l.split(':\t')));
const get=port=>new Promise(ok=>{const t=Date.now();http.get({port,path:'/healthz',agent:false},r=>{r.resume();r.on('end',()=>ok(Date.now()-t))}).on('error',()=>ok(-1))});
for(const[name,make]of Object.entries(shapes)){
  const dir=fs.mkdtempSync(os.tmpdir()+'/cost-'),port=3900+Math.floor(Math.random()*90),body=make();
  const s=spawn('node',['server.js'],{cwd:repo,env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DB_PATH:dir+'/c.db'},stdio:['ignore','ignore','pipe']});
  let err='';s.stderr.on('data',d=>err+=d);await new Promise(r=>setTimeout(r,700));
  const before=parseInt(status(s.pid).VmHWM);let worst=0,done=false;
  const pinger=(async()=>{while(!done){worst=Math.max(worst,await get(port));await new Promise(r=>setTimeout(r,20))}})();
  const t=Date.now();
  const code=await new Promise(ok=>{const q=http.request({port,method:'POST',path:'/api/shares',headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)}},r=>{r.resume();r.on('end',()=>ok(r.statusCode))});q.on('error',e=>ok(e.code));q.end(body)});
  const took=Date.now()-t;done=true;await pinger;
  const alive=s.exitCode===null&&s.signalCode===null,peak=alive?Math.round(parseInt(status(s.pid).VmHWM)/1024):null;
  console.log(`${name}: status ${code}, ${took} ms, health check worst ${worst} ms, peak RSS ${peak} MB (idle ${Math.round(before/1024)} MB), server alive ${alive}${alive?'':' '+err.slice(-200).replace(/\n/g,' ')}`);
  s.kill();fs.rmSync(dir,{recursive:true,force:true});
}
