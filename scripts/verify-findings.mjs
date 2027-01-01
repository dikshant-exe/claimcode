// Evidence for SECURITY_AUDIT.md: for each finding, the named tests pass on this code, and fail once the fix
// is taken out again. Works on throwaway copies; nothing in the repository is changed.
//   node scripts/verify-findings.mjs          all findings
//   node scripts/verify-findings.mjs 33 35    some of them
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const S = 'server.js', L = 'ledger.js', A = 'scripts/admin.js';
// [finding, what is taken out, test file, test name pattern, ...[file, text to replace, replacement]]
const CASES = [
  [1, 'total download deadline', 'hardening', 'reader who stops reading', [S, 'setTimeout(()=>res.destroy(),downloadMs)', 'setTimeout(()=>{},downloadMs)']],
  [2, 'older data keys', 'hardening', 'rotated data key|setting or rotating a key', [S, "...str(previous).split(',').map(v=>parseKey(v.trim()))", '']],
  [5, 'keyed address hashes', 'hardening', 'address hashes cannot be rebuilt', [S, "const tag=(label,v)=>key?mac(key,label+v).toString('hex'):sha(v);", 'const tag=(label,v)=>sha(v);']],
  [6, 'configuration checks', 'hardening', 'unsafe configuration', [S, "if(!['','0','1'].includes(env.TRUST_PROXY||''))throw Error('TRUST_PROXY must be 1 or 0.');", '']],
  [7, 'owner-only database file', 'hardening', 'for its own user only', [S, '  process.umask(0o077);\n', '']],
  [8, '507 for a full disk', 'hardening', 'full disk or database', [S, "e?.errcode===13||e?.code==='ENOSPC'?507:500", '500']],
  [9, "object-src 'none'", 'hardening', 'blocked by the content security policy', [S, "object-src 'none'; ", '']],
  [11, 'nginx request-rate limit on the API', 'nginx', 'request rate', ['deploy/nginx.conf', '        limit_req zone=claimcode_api burst=20 nodelay;\n', '']],
  [15, 'no temporary files for API responses', 'nginx', 'temporary files', ['deploy/nginx.conf', '        proxy_max_temp_file_size 0;\n', '']],
  [12, 'audit line for removal', 'hardening', 'operator actions are recorded', [A, "    audit('remove',removed?'removed':'not found');\n", '']],
  [14, 'counting that cannot be skipped', 'hardening', 'cannot be counted', [S, "RETURNING n').all(", "RETURNING n').get("], [S, 'now()+win,by))[0].n;', 'now()+win,by)).n;']],
  [16, 'applying the ledger at start', 'restore', 'does not revive', [L, 'for(const e of found?.events||[]){', 'for(const e of []){']],
  [17, 'free-space floor', 'restore', 'new shares stop while there is still room', [S, 'if(free!==null&&free-Buffer.byteLength(json)<minFree)', 'if(false)']],
  [19, 'checks before each change (wrong path)', 'restore', 'does not record|ledger swapped', [L, 'check(db,file);const n=', 'const n=']],
  [20, 'readiness check of the ledger (swapped while running)', 'restore', 'ledger swapped', [S, 'try{ledger.check(db,journal);', 'try{']],
  [23, 'refusal before the first start', 'restore', 'no ledger yet', [L, 'if(!id)throw Error(', 'if(false)throw Error(']],
  [24, 'both checks of what is at the ledger path', 'restore', 'directory where the ledger', [S, "if(!fs.statSync(journal).isFile())return'ledger: not a file';", ''], [S, 'try{ledger.check(db,journal);', 'try{']],
  [21, 'writing through a ledger link', 'restore', 'reached through a link', [L, "const file=canonical(link),next=file+'.new'", "const file=link,next=file+'.new'"]],
  [25, "free space on the ledger's volume", 'restore', 'full ledger volume', [S, '...(journal?[ledger.canonical(journal)]:[])', '']],
  [26, 'integrity check at start', 'restore', 'damaged database stops|page overwritten|leftover journal', [S, "if(intact!=='ok'){", 'if(false){']],
  [27, 'admin.js hold', 'restore', 'rolled back together', [A, "db.exec('INSERT OR IGNORE INTO held SELECT id FROM shares');audit('hold',held())", "audit('hold',held())"]],
  [28, 'download allowance', 'flood', 'cannot download without end', [S, "if(used_('d'+ip)>=downloadBudget)return", 'if(false)return']],
  [29, 'separate places for small uploads', 'flood', 'slow large uploads|as installed', [S, 'const light=smallSlots>0&&len<=65536;', 'const light=false;']],
  [30, '/48 ceiling on creation', 'flood', 'share a ceiling on new shares', [S, ">100)return send(res,429", ">1e9)return send(res,429"]],
  [31, 'readiness log line', 'flood', 'losing and regaining readiness', [S, "log(why?'error':'info',why?'not_ready':'ready_again',why?{reason:why}:{})", '0']],
  [33, 'share count per network', 'flood', 'every share slot with tiny shares', [S, '||own.c>=perAddrShares', '']],
  [34, '/48 storage ceiling', 'flood', 'cannot fill the store by changing', [S, '||wide.n+bytes>4*perAddr||wide.c>=4*perAddrShares', '']],
  [35, 'restore guard', 'operations', 'restore', [A, 'if(!alone)fail(', 'if(false)fail(']],
  [36, 'held status', 'operations', 'status tells held', [S, "return id===undefined?'gone':isHeld(id)?'held':'active'});", "return id===undefined?'gone':'active'});"]],
  [37, 'limit on the parts of a request body', 'flood', 'very many parts', [S, 'if(tooManyParts(raw))return no(400);', '']],
  ['flush', 'fsync of a ledger entry', 'crash', 'flushed to the ledger before', [L, 'at+done);fs.fsyncSync(d)}', 'at+done)}']],
  ['replace', 'fsync before rename', 'crash', 'replaced by writing beside', [L, "join(''));fs.fsyncSync(d)}finally", "join(''))}finally"]],
];

const run = (dir, file, pattern) => spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=${pattern}`, `test/${file}.test.js`],
  { cwd: dir, encoding: 'utf8', timeout: 180000 });
const count = (out, word) => +(out.match(new RegExp(`^# ${word} (\\d+)`, 'm'))?.[1] ?? 0);

const only = process.argv.slice(2);
let bad = 0;
for (const [finding, what, file, pattern, ...edits] of CASES) {
  if (only.length && !only.includes(String(finding))) continue;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claimcode-finding-'));
  try {
    for (const entry of fs.readdirSync(root)) if (!['.git', 'node_modules'].includes(entry)) fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
    const before = run(dir, file, pattern);
    for (const [target, from, to] of edits) {
      const at = path.join(dir, target), source = fs.readFileSync(at, 'utf8');
      if (source.split(from).length !== 2) throw Error(`the text to take out is not in ${target} exactly once: ${from}`);
      fs.writeFileSync(at, source.replace(from, () => to));
    }
    const after = run(dir, file, pattern);
    if (count(before.stdout, 'skipped')) { bad++; console.log(`NOT  #${finding}: its test was skipped here (${what}); nothing is shown`); continue; }
    const passed = before.status === 0 && count(before.stdout, 'pass') > 0, caught = after.status !== 0;
    if (!passed || !caught) bad++;
    console.log(`${passed && caught ? 'ok  ' : 'NOT '} #${finding} without ${what}: with the fix ${count(before.stdout, 'pass')} passed, ${count(before.stdout, 'fail')} failed; without it ${count(after.stdout, 'fail')} failed`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log(bad ? `${bad} without evidence` : 'every listed finding has a test that fails without its fix');
process.exit(bad ? 1 : 0);
