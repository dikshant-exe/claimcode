/** @type {(s:string)=>any} */
const $=s=>document.querySelector(s);
const el=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e};
const say=t=>$('#msg').textContent=t,btn=(t,f)=>el('button',{type:'button',className:'quiet',textContent:t,onclick:f});
let files=[];
const store=(k,v)=>{try{if(v===undefined)return JSON.parse(localStorage[k]);localStorage[k]=JSON.stringify(v)}catch{return null}};
const api=async(url,body)=>{let r,d;try{r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});d=await r.json()}catch{throw Error('Could not reach the server. Check your connection and try again.')}if(!r.ok)throw Object.assign(Error(d.error),d);return d};
const copy=t=>navigator.clipboard.writeText(t).then(()=>say('Copied.'),()=>say('Copy was blocked. Select the text and copy it.'));
function addText(){const box=el('div',{className:'item'}),t=el('textarea',{placeholder:'Type or paste text, numbers, links or code'});t.setAttribute('aria-label','Clipboard text');box.append(t,btn('Remove',()=>box.remove()));$('#items').append(box)}
function addFiles(list){for(const f of list){if(files.reduce((n,x)=>n+x.size,0)+f.size>1e7){say('Files are limited to 10 MB in total.');continue}files.push(f);const box=el('div',{className:'item'},`${f.name} (${Math.ceil(f.size/1024)} KB) `);box.append(btn('Remove',()=>{files=files.filter(x=>x!==f);box.remove();total()}));$('#items').append(box)}total()}
const total=()=>$('#size').textContent=files.length?`${(files.reduce((n,x)=>n+x.size,0)/1e6).toFixed(2)} MB of files`:'';
const b64=f=>new Promise((ok,no)=>{const r=new FileReader;r.onload=()=>ok(String(r.result).split(',')[1]||'');r.onerror=no;r.readAsDataURL(f)});
$('#addText').onclick=addText;$('#files').onchange=e=>{addFiles(e.target.files);e.target.value=''};
document.onpaste=e=>{if(e.clipboardData?.files.length){e.preventDefault();addFiles(e.clipboardData?.files)}};
const drop=$('#drop');drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};drop.ondragleave=()=>drop.classList.remove('over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');addFiles(e.dataTransfer.files)};
$('#make').onclick=async()=>{const b=$('#make');b.disabled=true;say('Saving…');try{
  if(!files.length&&![...document.querySelectorAll('textarea')].some(t=>t.value))throw Error('Add some text or a file first.');
  /** @type {any[]} */
  const items=[...document.querySelectorAll('textarea')].filter(t=>t.value).map(t=>({kind:'text',text:t.value}));
  for(const f of files)items.push({kind:'file',name:f.name,type:f.type,data:await b64(f)});
  const d=await api('/api/shares',{items,minutes:+$('#minutes').value,password:$('#newpw').value,once:$('#once').checked});
  const pretty=d.code.slice(0,5)+'-'+d.code.slice(5);
  $('#ticket').replaceChildren(el('div',{className:'stub'},el('output',{textContent:pretty}),el('p',{textContent:'Expires '+new Date(d.expires).toLocaleString()}),btn('Copy code',()=>copy(pretty)),' ',btn('Copy link',()=>copy(location.origin+'/#'+pretty))));
  store('recent',[d,...(store('recent')||[])].slice(0,10));recent();say('Code ready.');
}catch(e){say(e.message)}b.disabled=false};
function recent(){const list=(store('recent')||[]).filter(r=>r.expires>Date.now());$('#recent').replaceChildren(...(list.length?list.map(r=>el('li',{className:'item'},`${r.code} · until ${new Date(r.expires).toLocaleString()} `,btn('Revoke',async()=>{try{await api('/api/revoke',r);say('Revoked.')}catch(e){say(e.message);if(e.message!=='Share not found.')return}store('recent',list.filter(x=>x!==r));recent()}))):[el('li',{textContent:'No active codes in this browser.'})]))}
$('#get').onsubmit=async e=>{e.preventDefault();const go=$('#get button');if(go.disabled)return;go.disabled=true;say('Looking…');$('#result').replaceChildren();try{
  const d=await api('/api/retrieve',{code:$('#code').value,password:$('#pw').value});
  $('#result').append(el('h2',{textContent:'Retrieved'}),...d.items.map(i=>{const box=el('div',{className:'item'});
    if(i.kind==='text')box.append(el('pre',{textContent:i.text}),btn('Copy',()=>copy(i.text)));
    else{const url=`data:application/octet-stream;base64,${i.data}`;if(/^image\/(png|jpeg|gif|webp)$/.test(i.type))box.append(el('img',{src:`data:${i.type};base64,${i.data}`,alt:i.name}));box.append(el('a',{href:url,download:i.name,textContent:'Download '+i.name}))}return box}));
  say(d.once?'Opened. This clipboard is now deleted from the server.':'Retrieved.');
}catch(e){if(e.password){$('#pwbox').hidden=false;$('#pw').focus()}say(e.message)}go.disabled=false};
onhashchange=()=>$('#code').value=location.hash.slice(1);
$('#code').oninput=()=>{$('#pwbox').hidden=true;$('#pw').value=''};
const theme=t=>document.documentElement.dataset.theme=t;theme(store('theme')||'light');
if(!store('theme')&&matchMedia('(prefers-color-scheme:dark)').matches)theme('dark');
$('#theme').onclick=()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';theme(t);store('theme',t)};
if(location.hash)$('#code').value=location.hash.slice(1);
addText();recent();
