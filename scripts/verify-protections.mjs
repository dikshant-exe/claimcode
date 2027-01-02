// Takes out one core protection at a time, in a throwaway copy, and runs the whole test suite against it.
// A protection that can be removed with every test still passing has no regression test. Slow (about 20 minutes
// on two cores), so it is run by hand: node scripts/verify-protections.mjs ['name|name']   JOBS=3 by default.
// These are the project's own checks. They show a test depends on the line, not that the protection is enough.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),S='server.js';
const CASES=[
 ['wrong-code limit',"if(used_('r'+ip)>=10)","if(used_('r'+ip)>=1e9)"],
 ['password lock after 20 wrong tries',"used_('p'+id)>=20","used_('p'+id)>=1e9"],
 ['limit on password hashing',"bump('h'+ip,60000)>30","bump('h'+ip,60000)>1e9"],
 ['password comparison',"crypto.timingSafeEqual(hashPw(typed,r.salt),r.pw))","true)"],
 ['new passwords are six letters or digits',"if(b.password&&!NEW_PASSWORD.test(b.password))","if(false)"],
 ['new passwords need a letter and a digit',"NEW_PASSWORD=/^(?=.*[A-Za-z])(?=.*[0-9])","NEW_PASSWORD=/^"],
 ['puzzle asked for after many failures',"if(need&&!guard.accept(b.proof,c,need))","if(false)"],
 ['failed codes counted across networks',"guard.failed(wide,'code');",""],
 ['puzzle signature',"if(got.length!==want.length||!crypto.timingSafeEqual(got,want))return false;","","guard.js"],
 ['puzzle tied to its code',"update(head+'.'+c)","update(head)","guard.js"],
 ['puzzle expiry',"!(Number(expires)>=now())||","","guard.js"],
 ['puzzle needs real work',"if(zeroBits(crypto.createHash('sha256').update(token+':'+solution).digest())<Number(level))return false;","","guard.js"],
 ['puzzle used once',"if(quietly(()=>bump('u'+nonce,TTL+1000),1)>1)return false;","","guard.js"],
 ['password form tested before upper-casing',"PASSWORD.test(b.password)?b.password.toUpperCase():null","b.password.toUpperCase()"],
 ['passwords from before the rule compared as typed',"!ruled?b.password.slice(0,100):","!ruled?b.password.toUpperCase():"],
 ['creation rate limit',"bump('c'+ip,600000)>20","bump('c'+ip,600000)>1e9"],
 ['status rate limit',"bump('s'+ip,60000)>30","bump('s'+ip,60000)>1e9"],
 ['revoke rate limit',"bump('v'+ip,60000)>60","bump('v'+ip,60000)>1e9"],
 ['owner check on revoke',"AND owner=? RETURNING expires","AND (owner=? OR 1) RETURNING expires"],
 ['owner check on status',"WHERE id=? AND owner=? AND expires>?","WHERE id=? AND (owner=? OR 1) AND expires>?"],
 ['expiry check on read',"SELECT * FROM shares WHERE id=? AND expires>?","SELECT * FROM shares WHERE id=? AND ?>0"],
 ['held shares not served',"if(r&&isHeld(id))r=null;",""],
 ['one-time deletion',"if(r.once||(v&&remaining<=0))","if(v&&remaining<=0)"],
 ['open limit',"if(r.once||(v&&remaining<=0))","if(r.once)"],
 ['request size limit',"if(len>LIMIT)throw 413;",""],
 ['total file size limit',"if(size>MAXFILES)","if(false)"],
 ['item count limit',"items.length>30","items.length>1e9"],
 ['text length limit',"str(i.text).length>200000","str(i.text).length>1e9"],
 ['file name cleaning',".replace(/[\\/\\\\\\x00-\\x1f\\x7f\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]/g,'_')",""],
 ['leading dot removal',".replace(/^[._]*_|^\\.+/,'_')",""],
 ['JSON content type required (cross-site posts)',"||!/^application\\/json/.test(req.headers['content-type']||''))",")"],
 ['only the proxy-added address is used',".split(',').pop()",".split(',').shift()"],
 ['forwarded header ignored without TRUST_PROXY',"(trustProxy&&String(","(String("],
 ['IPv6 /64 counted as one network',"all.slice(0,4)","all.slice(0,8)"],
 ['uploads per network',"if(mine>=2||","if("],
 ['total upload memory',"||inflight+len>maxInflight",""],
 ['total downloads at once',"downloads>=maxDownloads||",""],
 ['downloads per network',"||mine>=addrDownloads",""],
 ['total stored bytes',"||all.n+bytes>quota",""],
 ['total share count',"all.c>=maxShares||",""],
 ['stored bytes per network',"own.n+bytes>perAddr||",""],
 ['Content-Length required',"if(!Number.isInteger(len))","if(false)"],
 ['retry key tied to the network',"sha(ip+'|'+b.key)","sha(b.key)"],
 ['parse errors kept out of logs',"e instanceof SyntaxError?'SyntaxError: a stored share could not be read':e.message","e.message"],
 ['unknown paths kept out of logs',"ROUTES.includes(String(req.url))?","true?"],
 ['deleted content overwritten',"db.exec('PRAGMA secure_delete=ON');",""],
 ['ciphertext bound to its row',"x.setAAD(Buffer.from(id));\n  const body","const body"],
 ['content sealed when a key is set',"stored=key?seal(json,key,k,id):json","stored=json"],
 ['no-store on API replies',"res.getHeader('Cache-Control')||'no-store'","res.getHeader('Cache-Control')||'public'"],
 ['nosniff',"'X-Content-Type-Options':'nosniff',",""],
 ['Referrer-Policy',"'Referrer-Policy':'no-referrer',",""],
 ['X-Frame-Options',"'X-Frame-Options':'DENY',",""],
 ['CSP default-src',"default-src 'self'; ",""],
 ['CSP frame-ancestors',"frame-ancestors 'none'; ",""],
 ['CSP base-uri',"base-uri 'none'; ",""],
 ['CSP form-action',"; form-action 'self'",""],
 ['Cross-Origin-Opener-Policy',"'Cross-Origin-Opener-Policy':'same-origin',",""],
 ['Cross-Origin-Resource-Policy',"'Cross-Origin-Resource-Policy':'same-origin',",""],
 ['Permissions-Policy',"'Permissions-Policy':'camera=(), microphone=(), geolocation=()',",""],
 ['HSTS',"...(secure?{'Strict-Transport-Security':'max-age=31536000'}:{})",""],
 ['upload timeout',"setTimeout(()=>fail(408),uploadMs)","setTimeout(()=>{},uploadMs)"],
 ['connection ceiling',"server.maxConnections=200;",""],
 ['header and request timeouts',"server.requestTimeout=60000;server.headersTimeout=15000;",""],
 ['idle download timeout',"res.setTimeout(60000,()=>res.destroy());",""],
];
const names=fs.readdirSync(path.join(root,'test')).filter(f=>f.endsWith('.test.js')).map(f=>'test/'+f);
const one=([what,from,to,target=S])=>new Promise(done=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-'));
  for(const e of fs.readdirSync(root))if(!['.git','node_modules'].includes(e))fs.cpSync(path.join(root,e),path.join(dir,e),{recursive:true});
  const file=path.join(dir,target),source=fs.readFileSync(file,'utf8');
  if(source.split(from).length!==2){fs.rmSync(dir,{recursive:true,force:true});return done({what,state:'BAD EDIT',failed:[]})}
  fs.writeFileSync(file,source.replace(from,()=>to));
  const p=spawn(process.execPath,['--test','--test-reporter=tap','--test-timeout=60000',...names],{cwd:dir,detached:true});
  let out='';p.stdout.on('data',d=>out+=d);
  const t=setTimeout(()=>{try{process.kill(-p.pid,'SIGKILL')}catch{}},240000);
  p.on('close',code=>{clearTimeout(t);fs.rmSync(dir,{recursive:true,force:true});
    done({what,state:code===0?'SURVIVED':'caught',failed:[...out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map(m=>m[1]).filter(n=>!n.startsWith('test/')).slice(0,3)})})});
const queue=process.argv[2]?CASES.filter(c=>process.argv[2].split('|').includes(c[0])):[...CASES],results=[];
await Promise.all(Array.from({length:+process.env.JOBS||3},async()=>{while(queue.length){const r=await one(queue.shift());results.push(r);console.log(`${r.state.padEnd(8)} ${r.what}${r.failed.length?'  <- '+r.failed[0]:''}`)}}));
console.log(`${results.length} removed; ${results.filter(r=>r.state==='SURVIVED').length} survived; ${results.filter(r=>r.state==='BAD EDIT').length} bad edits`);
