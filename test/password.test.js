// New share passwords are exactly six ASCII letters or digits, held as upper case. Older shares keep their own.
const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {createApp}=require('../server');
async function start(t,o){const s=createApp(o);await new Promise(r=>s.listen(0,r));t.after(()=>{s.closeAllConnections();s.close()});
  return async(p,b,ip)=>{const r=await fetch(`http://127.0.0.1:${s.address().port}/api/${p}`,{method:'POST',headers:{'Content-Type':'application/json',...(ip?{'x-forwarded-for':ip}:{})},body:JSON.stringify(b)});return{status:r.status,...await r.json()}}}
const tmp=()=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),'cc-pw-')),'db');
const items=[{kind:'text',text:'x'}];
const RULE='A password must be exactly 6 characters, using both letters (A–Z) and numbers (0–9).';
const TYPED='This password is exactly 6 letters or numbers.';

test('a lower-case password is held as upper case and opens in either case',async t=>{const db=tmp(),api=await start(t,{db});
  const c=await api('shares',{items,password:'ab12cd'});assert.equal(c.status,201);
  const d=new DatabaseSync(db);const row=/** @type {any} */(d.prepare('SELECT salt,pw FROM shares').get());d.close();
  assert.deepEqual(Buffer.from(row.pw),crypto.scryptSync('AB12CD',row.salt,32));
  for(const password of['ab12cd','AB12CD','aB12Cd'])assert.equal((await api('retrieve',{code:c.code,password})).status,200,password)});

test('any mix with at least one letter and one digit is accepted, wherever they sit',async t=>{const api=await start(t);
  for(const password of['A1B2C3','AAAAA1','1AAAAA','99999z','z99999','9z8y7x'])assert.equal((await api('shares',{items,password})).status,201,password)});

const bad={'six digits':['123456','000000'],'six letters':['abcdef','ABCDEF','PaSsWd'],'too short':['a','abc12','12345'],'too long':['abc1234','ABCDEFG','a'.repeat(100),'AB12CD'+'x'.repeat(200)],
  'symbols':['abc12!','abc-12','______','ab.12c'],'spaces':['ab 12c',' abc12','abc12 ','      ','abc123 ',' abc123','abc123\n','abc12\t'],
  // Several of these become A to Z, or look like them, once upper-cased or normalised.
  'Unicode':['abc12é','ａｂｃ１２３','ABC１２3','abc12ſ','abc12ı','abcd\uFB01','abc1ß','АВС123','abc12\u212A','abc123\u200B','١٢٣٤٥٦','abc1😀']};
for(const[kind,passwords]of Object.entries(bad))test(`a new share refuses a password with ${kind==='too short'||kind==='too long'?'a length that is '+kind:kind}`,async t=>{
  const db=tmp(),api=await start(t,{db});
  for(const password of passwords){const r=await api('shares',{items,password});assert.equal(r.status,400,JSON.stringify(password));assert.equal(r.error,RULE)}
  const d=new DatabaseSync(db);t.after(()=>d.close());assert.equal(/** @type {any} */(d.prepare('SELECT COUNT(*) n FROM shares').get()).n,0)});

test('no password or an empty one still makes an open share',async t=>{const api=await start(t);
  for(const password of[undefined,null,'']){const c=await api('shares',{items,password});assert.equal(c.status,201);assert.equal((await api('retrieve',{code:c.code})).status,200)}});

test('a character that only upper-cases into the password does not open the share',async t=>{const api=await start(t);
  const c=await api('shares',{items,password:'SSIK5S'});
  for(const password of['ſSIK5S','SSıK5S','SSI\u212A5S','ßIK5S','SSIK5S ']){const r=await api('retrieve',{code:c.code,password});assert.equal(r.status,401,password);assert.equal(r.error,TYPED)}
  assert.equal((await api('retrieve',{code:c.code,password:'ssik5s'})).status,200)});

test('the server says a share takes six characters, and only for such a share',async t=>{const api=await start(t);
  const c=await api('shares',{items,password:'abc123'});
  for(const password of[undefined,'wrong1']){const r=await api('retrieve',{code:c.code,password});assert.equal(r.status,401);assert.equal(r.sixCharacters,true);assert.equal(r.error,'Enter the correct password.')}
  assert.equal((await api('retrieve',{code:c.code,password:'short'})).error,TYPED)});

test('badly formed passwords count against the same limits as wrong ones',async t=>{const api=await start(t,{trustProxy:true});
  const c=await api('shares',{items,password:'abc123'});
  for(let i=0;i<20;i++)assert.equal((await api('retrieve',{code:c.code,password:'!'},'10.0.0.'+i)).status,401);
  assert.equal((await api('retrieve',{code:c.code,password:'abc123'},'10.0.1.1')).status,429)});

test('a six-digit or six-letter password set before both were required still opens its share',async t=>{
  for(const password of['000000','ABCDEF']){const db=tmp(),api=await start(t,{db});const c=await api('shares',{items,password:'abc123'});
    // As the server stored it then: upper case, with the share listed in pwrule.
    const d=new DatabaseSync(db),salt=crypto.randomBytes(16);d.prepare('UPDATE shares SET salt=?,pw=?').run(salt,crypto.scryptSync(password,salt,32));d.close();
    assert.equal((await api('retrieve',{code:c.code,password:password.toLowerCase()})).status,200,password)}});

// What the server stored before the rule: the password as typed, cut to 100 characters, with nothing in pwrule.
function asBefore(db,password){const d=new DatabaseSync(db),salt=crypto.randomBytes(16);
  d.prepare('UPDATE shares SET salt=?,pw=?').run(salt,crypto.scryptSync(password.slice(0,100),salt,32));d.exec('DELETE FROM pwrule');d.close()}
for(const[name,password]of Object.entries({short:'pw','four digits':'1234','lower case of six':'abc123','with spaces and symbols':' correct horse! ',Unicode:'नमस्ते-ſ','over 100 characters':'k'.repeat(130)}))
  test(`a share made before the rule still opens with its ${name} password, exactly as typed`,async t=>{const db=tmp(),api=await start(t,{db});
    const c=await api('shares',{items,password:'abc123'});asBefore(db,password);
    const asked=await api('retrieve',{code:c.code});assert.equal(asked.status,401);assert.equal(asked.sixCharacters,undefined);
    const upper=password.slice(0,100).toUpperCase();
    if(upper!==password.slice(0,100)){const r=await api('retrieve',{code:c.code,password:upper});assert.equal(r.status,401);assert.equal(r.error,'Enter the correct password.')}
    assert.equal((await api('retrieve',{code:c.code,password})).status,200)});

test('a database from before the rule is opened without changing its passwords',async t=>{const db=tmp(),api=await start(t,{db});
  const c=await api('shares',{items,password:'abc123'});asBefore(db,'Old password');
  const d=new DatabaseSync(db);d.exec('DROP TABLE pwrule');d.close();
  const again=await start(t,{db});assert.equal((await again('retrieve',{code:c.code,password:'Old password'})).status,200)});

test('the shares table keeps its columns, so the version before can still write to it',async t=>{const db=tmp();await start(t,{db});
  const d=new DatabaseSync(db);t.after(()=>d.close());
  assert.deepEqual(d.prepare('PRAGMA table_info(shares)').all().map(c=>c.name),['id','items','expires','salt','pw','once','owner','src'])});

test('the rule is forgotten once its share has expired',async t=>{const db=tmp();let time=0;const api=await start(t,{db,now:()=>time});
  await api('shares',{items,password:'abc123',minutes:10});time=600001;await api('retrieve',{code:'X'});
  const d=new DatabaseSync(db);t.after(()=>d.close());assert.equal(/** @type {any} */(d.prepare('SELECT COUNT(*) n FROM pwrule').get()).n,0)});

test('the page checks the same pattern and message as the server',()=>{
  const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),pick=(s,name)=>new RegExp(`const ${name} ?= ?(.*);`).exec(s)?.[1];
  for(const name of['NEW_PASSWORD','PASSWORD','BAD_PASSWORD','BAD_TYPED'])assert.equal(pick(read('public/app.js'),name),pick(read('server.js'),name),name)});
