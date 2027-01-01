// One address sends costly 14 MB bodies through nginx (deploy/nginx.conf) while a second address keeps
// asking for a share code that does not exist. Everything is on this machine, on a throwaway database.
//   node scripts/measure-request-flood.mjs <checkout> <seconds> <deep|objects|name|text> <senders>
// Needs Linux, nginx, openssl, root, and free ports 8443, 8480, 3988. For a real memory cap make a control group
// and pass it: mkdir /sys/fs/cgroup/memory/x && echo 1G > .../memory.limit_in_bytes; CGROUP=<that directory>
// (cgroup v1; on v2 use memory.max).
import {spawn,spawnSync} from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
const repo=process.argv[2],seconds=Number(process.argv[3]||40),shape=process.argv[4]||'deep',senders=Number(process.argv[5]||2),group=process.env.CGROUP;
const N=13_900_000,body=shape==='name'?'{"items":[{"kind":"file","data":"YQ==","name":"'+'a'.repeat(N)+'"}]}':shape==='text'?'{"x":"'+'é'.repeat(N/2)+'"}':shape==='deep'?'{"x":'+'['.repeat(N/2-10)+']'.repeat(N/2-10)+'}':'{"items":['+'{},'.repeat(Math.floor((N-20)/3))+'{}]}';
const dir=fs.mkdtempSync(os.tmpdir()+'/flood-');fs.chmodSync(dir,0o755);
spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',`${dir}/key`,'-out',`${dir}/crt`]);
let site=fs.readFileSync(`${repo}/deploy/nginx.conf`,'utf8').replace('listen 80;','listen 127.0.0.1:8480;').replace('listen 443 ssl;','listen 127.0.0.1:8443 ssl;')
  .replace(/ssl_certificate\s+\S+;/,`ssl_certificate ${dir}/crt;`).replace(/ssl_certificate_key\s+\S+;/,`ssl_certificate_key ${dir}/key;`).replace(/127\.0\.0\.1:3000/g,'127.0.0.1:3988');
fs.writeFileSync(`${dir}/site.conf`,site);
fs.writeFileSync(`${dir}/nginx.conf`,`user root; daemon off; pid ${dir}/pid; error_log ${dir}/error.log warn; worker_processes 1; events {}
http { access_log off; ${['client_body','proxy','fastcgi','uwsgi','scgi'].map(n=>`${n}_temp_path ${dir}/${n};`).join('')} include ${dir}/site.conf; }`);
const app=spawn('node',['server.js'],{cwd:repo,env:{...process.env,PORT:'3988',HOST:'127.0.0.1',TRUST_PROXY:'1',DB_PATH:`${dir}/c.db`},stdio:'ignore'});
if(group)fs.writeFileSync(`${group}/cgroup.procs`,String(app.pid));
const nginx=spawn('nginx',['-p',dir,'-c',`${dir}/nginx.conf`,'-e',`${dir}/error.log`],{stdio:'ignore'});
await new Promise(r=>setTimeout(r,1200));
const ca=fs.readFileSync(`${dir}/crt`);
const post=(from,url,data)=>new Promise(ok=>{const t=Date.now(),q=https.request({host:'127.0.0.1',port:8443,localAddress:from,method:'POST',path:url,ca,agent:false,timeout:20000,headers:{'content-type':'application/json','content-length':Buffer.byteLength(data)}},r=>{r.resume();r.on('end',()=>ok([r.statusCode,Date.now()-t]))});
  q.on('timeout',()=>q.destroy(Error('timeout')));q.on('error',e=>ok([e.message.slice(0,30),Date.now()-t]));q.end(data)});
let peak=0,dead='';const end=Date.now()+seconds*1000,sent={},victim=[];
app.on('exit',(c,s)=>dead=`server exited (code ${c}, signal ${s}) after ${Math.round((Date.now()-end)/1000+seconds)} s`);
const sample=setInterval(()=>{try{peak=Math.max(peak,parseInt(fs.readFileSync(`/proc/${app.pid}/status`,'utf8').match(/VmRSS:\s+(\d+)/)[1]))}catch{}},25);
const attack=async()=>{while(Date.now()<end&&!dead){const[s]=await post('127.0.0.1','/api/shares',body);sent[s]=(sent[s]||0)+1;if(s===429)await new Promise(r=>setTimeout(r,200))}};
const probe=async()=>{while(Date.now()<end){const[s,ms]=await post('127.0.0.2','/api/retrieve','{"code":"AAAAAAAAAA"}');victim.push([s,ms]);await new Promise(r=>setTimeout(r,7000/1))}};
await Promise.all([...Array.from({length:senders},attack),probe()]);
clearInterval(sample);
const times=victim.map(v=>v[1]).sort((a,b)=>a-b);
console.log(`${shape}, ${senders} senders from one address, ${seconds} s, ${group?'in control group '+group:'no memory cap'}`);
console.log('  attacker replies by status:',JSON.stringify(sent));
console.log(`  other address: ${victim.length} requests, statuses ${[...new Set(victim.map(v=>v[0]))]}, median ${times[times.length>>1]} ms, worst ${times.at(-1)} ms`);
console.log(`  peak server RSS ${Math.round(peak/1024)} MB; ${dead||'server still running'}`);
app.kill('SIGKILL');nginx.kill('SIGTERM');await new Promise(r=>setTimeout(r,500));fs.rmSync(dir,{recursive:true,force:true});process.exit(0);
