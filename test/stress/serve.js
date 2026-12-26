// The real server on port 3000 for the load stress test. NO_COOP=1 drops one response header, as a control only.
'use strict';
const {createApp}=require('../../server');
const server=createApp({db:':memory:'});
if(process.env.NO_COOP==='1')server.prependListener('request',(req,res)=>{
  const writeHead=res.writeHead;
  res.writeHead=/** @type {any} */((status,headers)=>{delete headers['Cross-Origin-Opener-Policy'];return writeHead.call(res,status,headers)});
});
server.listen(3000,()=>console.log('http://localhost:3000'));
