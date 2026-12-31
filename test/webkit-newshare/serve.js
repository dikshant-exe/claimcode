// The test server for loop.py: room for thousands of shares, each round from its own address,
// and no Cross-Origin-Opener-Policy, as in the WebKit browser tests (see ../serve-without-coop.js).
'use strict';
const {createApp}=require('../../server');
const server=createApp({db:process.env.DB_PATH||':memory:',trustProxy:true,maxShares:1e6,quota:1e10,perAddr:1e10,perAddrShares:1e6});
server.prependListener('request',(req,res)=>{
  const writeHead=res.writeHead;
  res.writeHead=/** @type {any} */((status,headers)=>{delete headers?.['Cross-Origin-Opener-Policy'];return writeHead.call(res,status,headers)});
});
server.listen(Number(process.env.PORT)||3300);
