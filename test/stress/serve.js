// The real server on port 3000 for the load stress test. NO_COOP=1 drops one response header, as a control only.
// COOP=<value> sends another value of it instead, to compare them.
'use strict';
const {createApp}=require('../../server');
const server=createApp({db:':memory:'});
if(process.env.NO_COOP==='1')server.prependListener('request',(req,res)=>{
  const writeHead=res.writeHead;
  res.writeHead=/** @type {any} */((status,headers)=>{delete headers['Cross-Origin-Opener-Policy'];return writeHead.call(res,status,headers)});
});
const coop=process.env.COOP;
if(coop)server.prependListener('request',(req,res)=>{
  const writeHead=res.writeHead;
  res.writeHead=/** @type {any} */((status,headers)=>writeHead.call(res,status,{...headers,'Cross-Origin-Opener-Policy':coop}));
});
// One line per connection and request, so a failed load can be matched with what reached the server.
/** @param {string} ev @param {import('node:net').Socket} socket @param {string} [url] */
const note=(ev,socket,url)=>process.stdout.write(JSON.stringify({t:Date.now()/1000,ev,port:socket.remotePort,url})+'\n');
server.on('connection',socket=>{note('open',socket);socket.on('close',()=>note('shut',socket))});
server.prependListener('request',(req,res)=>{const {socket}=req;note('request',socket,req.url);res.on('finish',()=>note('answered',socket,req.url))});
server.listen(3000,()=>console.log('http://localhost:3000'));
