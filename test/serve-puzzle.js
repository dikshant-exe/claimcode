// The real server, asking for the guessing puzzle from the first request, for the browser test of it.
'use strict';
const {createApp}=require('../server');
const server=createApp({guard:{wideFree:0}});
// As in serve-without-coop.js: Linux WebKit does not always show a page that sends this header.
server.prependListener('request',(req,res)=>{
  if(process.env.BROWSER_NAME!=='webkit')return;
  const writeHead=res.writeHead;
  res.writeHead=/** @type {any} */((status,headers)=>{delete headers?.['Cross-Origin-Opener-Policy'];return writeHead.call(res,status,headers)});
});
const port=Number(process.env.PORT)||3002;
server.listen(port,'127.0.0.1',()=>console.log('http://localhost:'+port));
