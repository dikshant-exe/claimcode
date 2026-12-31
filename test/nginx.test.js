// Runs a real nginx with deploy/nginx.conf in front of a stand-in application, as an ordinary user, on high ports.
// Only addresses, ports and certificate paths are changed. It shows how this file behaves in the nginx installed
// here; it says nothing about the configuration on a real server. Skipped where nginx or openssl is missing.
'use strict';
const{test}=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),
  http=require('node:http'),https=require('node:https'),net=require('node:net'),{spawn,spawnSync}=require('node:child_process');
const have=name=>!spawnSync(name,[name==='nginx'?'-v':'version']).error;
const skip=!(have('nginx')&&have('openssl'))&&'needs nginx and openssl';

const freePort=()=>new Promise(r=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const{port}=s.address();s.close(()=>r(port))})});
const BIG=Buffer.alloc(8*1024*1024,'a');

async function start(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claimcode-nginx-'));fs.chmodSync(dir,0o755);
  const held=[];
  const app=http.createServer((req,res)=>{
    if(req.url.endsWith('/big')){res.writeHead(200,{'Content-Length':BIG.length});return res.end(BIG)}
    if(req.url.endsWith('/wait'))return held.push(res);
    res.end('app');
  });
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  const[plain,tls]=[await freePort(),await freePort()];
  const made=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',`${dir}/key`,'-out',`${dir}/crt`]);
  assert.equal(made.status,0,String(made.stderr));
  const swap=(text,from,to)=>{assert.ok(from.test(text),`deploy/nginx.conf no longer contains ${from}`);return text.replace(from,to)};
  let site=fs.readFileSync(path.join(__dirname,'../deploy/nginx.conf'),'utf8');
  site=swap(site,/listen 80;/,`listen 127.0.0.1:${plain};`);
  site=swap(site,/listen 443 ssl;/,`listen 127.0.0.1:${tls} ssl;`);
  site=swap(site,/ssl_certificate\s+\S+;/,`ssl_certificate ${dir}/crt;`);
  site=swap(site,/ssl_certificate_key\s+\S+;/,`ssl_certificate_key ${dir}/key;`);
  site=swap(site,/127\.0\.0\.1:3000/g,`127.0.0.1:${app.address().port}`);
  fs.writeFileSync(`${dir}/site.conf`,site);
  const temp=['client_body','proxy','fastcgi','uwsgi','scgi'].map(n=>`${n}_temp_path ${dir}/${n};`).join('');
  fs.writeFileSync(`${dir}/nginx.conf`,`${process.getuid?.()===0?'user root;':''}
daemon off; pid ${dir}/pid; error_log ${dir}/error.log warn; worker_processes 1;
events {}
http { access_log off; ${temp} include ${dir}/site.conf; }`);
  const nginx=spawn('nginx',['-p',dir,'-c',`${dir}/nginx.conf`,'-e',`${dir}/error.log`],{stdio:'ignore'});
  t.after(async()=>{nginx.kill('SIGTERM');await new Promise(r=>nginx.exitCode===null?nginx.once('exit',r):r());
    held.forEach(r=>r.end());app.closeAllConnections();app.close();fs.rmSync(dir,{recursive:true,force:true})});
  const ca=fs.readFileSync(`${dir}/crt`);
  const get=(url,{method='GET',pause=0}={})=>new Promise((resolve,reject)=>{
    const req=https.request({host:'127.0.0.1',port:tls,path:url,method,ca,agent:false},res=>{
      let size=0,head='';
      const read=()=>res.on('data',d=>{size+=d.length;if(head.length<200)head+=d});
      pause?setTimeout(read,pause):read();
      res.on('end',()=>resolve({status:res.statusCode,size,body:head,headers:res.headers}));
    });
    req.on('error',reject);req.end();
  });
  for(let i=0;;i++){
    try{await new Promise((ok,no)=>net.connect(tls,'127.0.0.1').once('connect',function(){this.end();ok()}).once('error',no));break}
    catch(e){if(i>100)throw Error('nginx did not start: '+fs.readFileSync(`${dir}/error.log`,'utf8'));await new Promise(r=>setTimeout(r,50))}
  }
  return{get,held,log:()=>fs.readFileSync(`${dir}/error.log`,'utf8')};
}

test('nginx limits the request rate for the API and for pages',{skip},async t=>{
  const{get}=await start(t);
  for(const[url,burst]of[['/api/x',20],['/x',60]]){
    // One after another, so that the limit on connections open at once plays no part.
    const all=[];for(let i=0;i<burst+40;i++)all.push(await get(url));
    const ok=all.filter(r=>r.status===200).length,refused=all.filter(r=>r.status===429);
    assert.equal(ok+refused.length,all.length);
    // The burst plus one gets through, and a few more for the time the requests take to arrive.
    assert.ok(ok>=burst&&refused.length>0,`${url}: ${ok} served, ${refused.length} refused`);
    assert.equal(refused[0].headers['retry-after'],'10');assert.match(refused[0].body,/"error"/);
  }
});

test('nginx limits connections from one address',{skip},async t=>{
  const{get,held}=await start(t);
  const waiting=Array.from({length:20},()=>get('/wait'));
  while(held.length<20)await new Promise(r=>setTimeout(r,20));
  assert.equal((await get('/x')).status,429);
  held.splice(0).forEach(r=>r.end('done'));
  assert.deepEqual((await Promise.all(waiting)).map(r=>r.status),Array(20).fill(200));
});

test('nginx keeps API responses out of temporary files',{skip},async t=>{
  const{get,log}=await start(t),written=url=>log().split('\n').filter(l=>l.includes('buffered to a temporary file')&&l.includes(`GET ${url} `)).length;
  // Control: the same slow reader does make nginx write an ordinary page response to disk.
  assert.equal((await get('/big',{pause:500})).size,BIG.length);
  assert.ok(written('/big')>0,'the control did not use a temporary file, so this test proves nothing');
  assert.equal((await get('/api/big',{pause:500})).size,BIG.length);
  assert.equal(written('/api/big'),0);
});
