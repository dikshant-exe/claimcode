// Extra friction against guessing codes, on top of the per-network limits in server.js, and the counting behind
// the alerts. It never blocks anyone: at its strictest it asks for a proof of work before a code is looked at.
// Nothing here is logged or stored that names an address, a code or a password.
const crypto=require('node:crypto');
const WIDE_WINDOW=600000,SURGE_WINDOW=60000,HOLD=600000,TTL=120000;
/** One IPv6 customer can hold a whole /48, and one attacker often holds neighbouring IPv4 addresses. */
const wideNet=ip=>ip.endsWith('::/64')?ip.split(':').slice(0,3).join(':')+'::/48':ip.split('.').slice(0,3).join('.')+'.0/24';
const zeroBits=hash=>Math.clz32(hash.readUInt32BE(0));

/** `bump` and `used` are the counters of server.js: they survive a restart and store only hashes of their names. */
function createGuard({bump,used,now,log,challenge=true,wideFree=100,surgeAt=300,bits=16,maxBits=19,unusualAt=50}){
  // A restart forgets this, so a puzzle handed out before it is simply replaced by a new one.
  const secret=crypto.randomBytes(32),sign=(head,c)=>crypto.createHmac('sha256',secret).update(head+'.'+c).digest('hex').slice(0,32);
  const fresh=()=>({failed_codes:0,failed_passwords:0,puzzles_sent:0,puzzles_solved:0});
  let counts=fresh(),usual=0;
  // Counting and telling must never stop a share from opening.
  const quietly=(f,otherwise)=>{try{return f()}catch(e){try{log('error','guard_failed',{error:e.message})}catch{/* the log itself is broken */}return otherwise}};
  return{
    /** The difficulty a caller in this wider network must meet now; 0 for none, which is the normal case. */
    required:wide=>!challenge?0:quietly(()=>{
      const n=used('R'+wide);let need=used('S')?bits:0;
      // One step harder each time the failures double, up to a ceiling a phone can still manage.
      if(n>=wideFree)need=Math.min(maxBits,bits+Math.max(0,Math.floor(Math.log2(n/Math.max(1,wideFree)))));
      return need},0),
    /** A puzzle for one code. */
    puzzle(code,need){counts.puzzles_sent++;const head=[now()+TTL,crypto.randomBytes(8).toString('hex'),need].join('.');
      return{token:head+'.'+sign(head,code),bits:need}},
    /** Whether `proof` solves a puzzle made here for this code, at least this hard, and not used before. */
    accept(proof,code,need){
      const{token,solution}=proof||{};
      if(typeof token!=='string'||typeof solution!=='string'||token.length>120||solution.length>20)return false;
      const parts=token.split('.');if(parts.length!==4)return false;
      const[expires,nonce,level,mac]=parts,want=Buffer.from(sign([expires,nonce,level].join('.'),code)),got=Buffer.from(mac);
      if(got.length!==want.length||!crypto.timingSafeEqual(got,want))return false;
      if(!(Number(expires)>=now())||!(Number(level)>=need))return false;
      if(zeroBits(crypto.createHash('sha256').update(token+':'+solution).digest())<Number(level))return false;
      if(quietly(()=>bump('u'+nonce,TTL+1000),1)>1)return false;
      counts.puzzles_solved++;return true},
    /** Call once for each wrong code or password that was actually checked. */
    failed(wide,kind){
      counts[kind==='password'?'failed_passwords':'failed_codes']++;
      const seen=quietly(()=>({block:bump('R'+wide,WIDE_WINDOW),all:bump('G',SURGE_WINDOW)}),null);
      if(!seen)return;
      quietly(()=>{
        if(seen.all>=surgeAt&&bump('S',HOLD)===1)log('error','guessing_surge',{failed_in_a_minute:seen.all,puzzle_for_everyone:challenge,action:'See docs/OPERATIONS.md, "Guessing alerts".'});
        if(seen.block===Math.max(1,wideFree))log('warn','guessing_from_one_block',{failed_in_ten_minutes:seen.block,action:'See docs/OPERATIONS.md, "Guessing alerts".'})},null);
    },
    /** Totals since the last call, and what is out of the ordinary about them. */
    take(){
      const out=counts,total=out.failed_codes+out.failed_passwords;counts=fresh();
      const unusual=total>=Math.max(unusualAt,5*usual);
      // A burst does not become the new normal.
      if(!unusual)usual=usual*.8+total*.2;
      return{counts:out,alerts:[...(unusual?['failed_opens_unusual']:[]),...(quietly(()=>used('S'),0)?['guessing_surge']:[])]}},
  };
}
module.exports={createGuard,wideNet};
