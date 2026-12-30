// The real server without one response header, for the browser tests in WebKit only.
// Linux WebKit sometimes receives a page sending Cross-Origin-Opener-Policy and never shows it
// (https://bugs.webkit.org/show_bug.cgi?id=327297, measured by test/stress). It has no setting to turn that off.
// server.js is unchanged, and test/ui-api.test.js checks that it sends the header.
'use strict';
const {createApp}=require('../server');
const server=createApp({db:process.env.DB_PATH||'clipboard.db'});
server.prependListener('request',(req,res)=>{
  const writeHead=res.writeHead;
  res.writeHead=/** @type {any} */((status,headers)=>{delete headers?.['Cross-Origin-Opener-Policy'];return writeHead.call(res,status,headers)});
});
const port=Number(process.env.PORT)||3000;
server.listen(port,()=>console.log('http://localhost:'+port+' (without Cross-Origin-Opener-Policy)'));
