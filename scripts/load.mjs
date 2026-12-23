// Small load test: node scripts/load.mjs [url] [shares] [at once]
// Run it against the app port on the server itself (with TRUST_PROXY=1 it spreads requests over
// made-up addresses, so per-address limits don't hide server behaviour). Use a throwaway DB_PATH.
const [url = 'http://127.0.0.1:3000', total = '200', parallel = '4'] = process.argv.slice(2);
const data = Buffer.alloc(200_000, 7).toString('base64');
const results = { create: [], retrieve: [], revoke: [] }, failures = {};
let next = 0;
async function call(kind, path, body, n) {
  const started = performance.now();
  const r = await fetch(`${url}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${n >> 8 & 255}.${n & 255}.1` }, body: JSON.stringify(body) });
  const json = await r.json();
  results[kind].push(performance.now() - started);
  if (!r.ok) failures[`${kind} ${r.status}`] = (failures[`${kind} ${r.status}`] || 0) + 1;
  return r.ok ? json : null;
}
async function worker() {
  while (next < +total) {
    const n = next++;
    const share = await call('create', 'shares', { items: [{ kind: 'file', name: 'load.bin', data }], minutes: 10 }, n);
    if (!share) continue;
    await call('retrieve', 'retrieve', { code: share.code }, n);
    await call('revoke', 'revoke', share, n);
  }
}
const started = performance.now();
await Promise.all(Array.from({ length: +parallel }, worker));
const seconds = (performance.now() - started) / 1000;
for (const [kind, times] of Object.entries(results)) {
  times.sort((a, b) => a - b);
  const at = p => times.length ? Math.round(times[Math.min(times.length - 1, Math.floor(times.length * p))]) : '-';
  console.log(`${kind}: ${times.length} requests, median ${at(.5)} ms, 95th ${at(.95)} ms, slowest ${at(1)} ms`);
}
console.log(`${seconds.toFixed(1)} s total. Failures: ${Object.keys(failures).length ? JSON.stringify(failures) : 'none'}`);
process.exitCode = Object.keys(failures).length ? 1 : 0;
