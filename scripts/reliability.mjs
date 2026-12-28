// Failure and load drills against real server processes on this machine. Prints what it measured.
//   node scripts/reliability.mjs            add FULL_DISK_DIR=<small mounted folder> for the real full-disk drill
import { spawn } from 'node:child_process';
import { mkdtempSync, statSync, readFileSync, rmSync, truncateSync, openSync, writeSync, unlinkSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'drill-'));
const port = 3900 + (process.pid % 90), url = `http://127.0.0.1:${port}`;
let child, log = '', failures = 0, n = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`); };
async function start(db) {
  const began = Date.now();
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', TRUST_PROXY: '1', DB_PATH: db, MIN_FREE_MB: process.env.FULL_DISK_DIR && db.startsWith(process.env.FULL_DISK_DIR) ? '4' : '0' } });
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  for (;;) { try { if ((await fetch(url + '/healthz')).ok) return Date.now() - began; } catch { /* not yet */ } if (child.exitCode !== null) throw Error(log); await new Promise(r => setTimeout(r, 20)); }
}
const stop = async (signal = 'SIGTERM') => { const gone = new Promise(r => child.once('exit', r)); child.kill(signal); await gone; };
const ip = () => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n++ & 255}`;
const api = async (route, body, from = ip()) => {
  const r = await fetch(`${url}/api/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': from }, body: JSON.stringify(body) });
  const out = { status: r.status, ...await r.json() };
  if (out.code) codes.add(out.code);
  return out;
};
const codes = new Set();
const text = t => ({ items: [{ kind: 'text', text: t }] });
const file = mb => ({ items: [{ kind: 'file', name: 'f.bin', data: Buffer.alloc(mb * 1e6, 7).toString('base64') }] });
const verify = db => execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/admin.js', 'verify', db]).toString().trim();
const rss = () => Math.round(Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, 'utf8'))[1]) / 1024);

// 1. Killed outright in the middle of creating and revoking, ten times; then an older copy is put back.
{
  const db = path.join(dir, 'kill.db'), saved = [], revoked = [];
  await start(db);
  const doomed = []; for (let i = 0; i < 100; i++) doomed.push(await api('shares', text('to be revoked')));
  await stop(); copyFileSync(db, db + '.old');
  for (let round = 0; round < 10; round++) {
    await start(db);
    let acknowledged; const oneRevoked = new Promise(r => { acknowledged = r; });
    const work = [
      ...Array.from({ length: 30 }, () => api('shares', text('x'.repeat(2000))).then(r => r.status === 201 && saved.push(r)).catch(() => {})),
      ...doomed.slice(round * 10, round * 10 + 10).map(s => api('revoke', s).then(r => { if (r.status === 200) { revoked.push(s); acknowledged(); } }).catch(() => {})),
    ];
    // Kill at a different moment each round, but only once there is an acknowledged revoke to lose.
    await Promise.race([oneRevoked, new Promise(r => setTimeout(r, 10000))]);
    await new Promise(r => setTimeout(r, round * 5));
    await stop('SIGKILL'); await Promise.all(work);
  }
  await start(db);
  let lost = 0; for (const s of saved) if ((await api('retrieve', s)).status !== 200) lost++;
  check('kill -9 during writes', saved.length > 0 && lost === 0, `${saved.length} acknowledged shares, ${lost} lost; ${verify(db)}`);
  await stop(); copyFileSync(db + '.old', db); await start(db);
  let back = 0; for (const s of revoked) if ((await api('retrieve', s)).status !== 404) back++;
  check('revocations acknowledged before a kill survive a restore', revoked.length >= 10 && back === 0, `${revoked.length} revoked, ${back} came back`);
  await stop();
}

// 2. Another process holds the write lock.
{
  const { DatabaseSync } = await import('node:sqlite');
  const db = path.join(dir, 'lock.db'); await start(db);
  const other = new DatabaseSync(db); other.exec('BEGIN EXCLUSIVE');
  const began = Date.now(), r = await api('shares', text('a'));
  const waited = Date.now() - began; other.exec('ROLLBACK'); other.close();
  check('locked database', r.status === 500 && (await api('shares', text('a'))).status === 201, `answered ${r.status} after ${waited} ms, then recovered`);
  await stop();
}

// 3. Clients that never finish. Node checks its limits every 30 seconds, so allow that much over.
{
  await start(path.join(dir, 'slow.db'));
  const held = (request) => new Promise(done => { const began = Date.now(), s = net.connect(port, '127.0.0.1', () => s.write(request)); let got = ''; s.on('data', d => { got += d; }); s.on('error', () => {}); s.on('close', () => done({ seconds: Math.round((Date.now() - began) / 1000), status: got.split(' ')[1] || 'closed' })); });
  const [headers, body, others] = await Promise.all([
    held('POST /api/retrieve HTTP/1.1\r\nHost: x\r\n'),
    held('POST /api/shares HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{'),
    new Promise(r => setTimeout(r, 1000)).then(() => api('shares', text('others are served'))),
  ]);
  check('unfinished headers are dropped', headers.seconds <= 46, `${headers.status} after ${headers.seconds} s`);
  check('unfinished upload is dropped', body.seconds <= 32, `${body.status} after ${body.seconds} s`);
  check('others are served meanwhile', others.status === 201);
  await stop();
}

// 4. Full-size data: fill to the limits, then measure.
{
  const db = path.join(dir, 'large.db'); await start(db);
  const shares = [];
  for (let i = 0; i < 70; i++) { const r = await api('shares', file(5)); if (r.status !== 201) break; shares.push(r); }
  for (let i = shares.length; i < 1000; i++) { const r = await api('shares', text('y'.repeat(100))); if (r.status !== 201) break; shares.push(r); }
  const full = await api('shares', text('one more'));
  const size = Math.round(statSync(db).size / 1e6);
  check('limits hold at full size', full.status === 507, `${shares.length} shares, ${size} MB, next create ${full.status}`);
  let t = Date.now(); for (const s of shares.slice(-50)) await api('retrieve', s);
  console.log(`     small retrieve at full size: ${((Date.now() - t) / 50).toFixed(1)} ms each`);
  let peak = rss(); const watch = setInterval(() => { peak = Math.max(peak, rss()); }, 20);
  const results = await Promise.all(Array.from({ length: 24 }, (_, i) => api('retrieve', shares[i]).then(r => r.status)));
  clearInterval(watch);
  check('24 large downloads at once', results.every(s => s === 200 || s === 503) && results.includes(200), `${results.filter(s => s === 200).length} served, ${results.filter(s => s === 503).length} told to retry, peak memory ${peak} MB`);
  t = Date.now(); execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/admin.js', 'backup', db + '.backup'], { env: { ...process.env, DB_PATH: db } });
  console.log(`     backup of ${size} MB: ${Date.now() - t} ms; ${verify(db + '.backup')}`);
  await stop(); console.log(`     restart at full size: ${await start(db)} ms`); await stop();
  // Restore failure: a truncated copy must be refused, not half-served.
  truncateSync(db + '.backup', Math.floor(statSync(db + '.backup').size / 2));
  let refused = false; try { verify(db + '.backup'); } catch { refused = true; }
  check('a truncated backup is rejected by verify', refused);
}

// 5. Uploads at once.
{
  await start(path.join(dir, 'many.db'));
  const statuses = await Promise.all(Array.from({ length: 20 }, () => api('shares', file(2)).then(r => r.status).catch(() => 'error')));
  check('20 uploads at once', statuses.every(s => s === 201 || s === 503) && statuses.includes(201), `${statuses.filter(s => s === 201).length} saved, ${statuses.filter(s => s === 503).length} told to retry`);
  await stop();
}

// 6. The most memory a few clients can make it hold: every download slot taken by readers that do not read,
//    with full-size uploads and more downloads arriving on top.
{
  await start(path.join(dir, 'memory.db'));
  const big = [];
  for (let i = 0; i < 12; i++) big.push(await api('shares', file(9.9)));
  let peak = rss(); const watch = setInterval(() => { peak = Math.max(peak, rss()); }, 20);
  const stalled = await Promise.all(big.slice(0, 8).map(s => new Promise(done => {
    const body = JSON.stringify({ code: s.code }), c = net.connect(port, '127.0.0.1', () => c.write(`POST /api/retrieve HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nx-forwarded-for: ${ip()}\r\nContent-Length: ${body.length}\r\n\r\n${body}`));
    c.once('data', d => { c.pause(); done({ c, status: d.toString().split(' ')[1] }); });
  })));
  const uploads = await Promise.all(Array.from({ length: 4 }, () => api('shares', file(9.9)).then(r => r.status)));
  const extra = await Promise.all(big.slice(8).map(s => api('retrieve', s).then(r => r.status)));
  const small = await api('shares', text('still here'));
  await new Promise(r => setTimeout(r, 2000)); clearInterval(watch);
  check('stalled downloads hold only their slots', stalled.every(s => s.status === '200') && extra.every(s => s === 503) && small.status === 201 && peak < 1024,
    `uploads ${uploads.join(' ')}, extra downloads ${extra.join(' ')}, peak memory ${peak} MB`);
  for (const s of stalled) s.c.destroy();
  await stop();
}

// 7. A genuinely full disk.
if (process.env.FULL_DISK_DIR) {
  const db = path.join(mkdtempSync(path.join(process.env.FULL_DISK_DIR, 'run-')), 'full.db'); await start(db);
  const first = await api('shares', file(1)); let last;
  for (let i = 0; i < 30; i++) { last = await api('shares', file(1)); if (last.status !== 201) break; }
  const ready = (await fetch(url + '/readyz')).status;
  const open = (await api('retrieve', first)).status, revoke = (await api('revoke', first)).status;
  check('a near-full disk refuses new shares and still opens and revokes', last.status === 507 && open === 200 && revoke === 200, `create ${last.status}, readyz ${ready}, retrieve ${open}, revoke ${revoke}`);
  // Now something else takes every remaining byte.
  await stop();
  const hog = path.join(process.env.FULL_DISK_DIR, 'hog');
  try { const fd = openSync(hog, 'w'); const block = Buffer.alloc(4096); for (;;) writeSync(fd, block); } catch (e) { if (e.code !== 'ENOSPC') throw e; }
  await start(db);
  check('restarts on a completely full disk', (await fetch(url + '/healthz')).status === 200, verify(db));
  await stop(); unlinkSync(hog);
}

check('no content or codes in the logs', codes.size > 0 && !/yyyyyyyy|others are served|to be revoked/.test(log) && ![...codes].some(c => log.includes(c)));
rmSync(dir, { recursive: true, force: true });
console.log(failures ? `${failures} drill(s) failed` : 'all drills passed');
process.exit(failures ? 1 : 0);
