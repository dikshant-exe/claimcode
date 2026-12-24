'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');

async function start(t, options) {
  const server = createApp({ db: ':memory:', ...options });
  await new Promise(done => server.listen(0, done));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + /** @type {any} */ (server.address()).port;
  return path => fetch(base + path);
}

test('pages, manifest, worker and icons are served', async t => {
  const get = await start(t);
  for (const [path, type] of [['/privacy', 'text/html'], ['/terms', 'text/html'], ['/sw.js', 'text/javascript'], ['/manifest.webmanifest', 'application/manifest+json'], ['/icon-192.png', 'image/png'], ['/og.png', 'image/png'], ['/robots.txt', 'text/plain']]) {
    const r = await get(path);
    assert.strictEqual(r.status, 200, path);
    assert.ok(r.headers.get('content-type').startsWith(type), path);
  }
  const manifest = await (await get('/manifest.webmanifest')).json();
  for (const icon of manifest.icons) assert.strictEqual((await get(icon.src)).status, 200, icon.src);
  assert.strictEqual((await get('/sitemap.xml')).status, 404);
  assert.doesNotMatch(await (await get('/')).text(), /canonical/);
});

test('every cached shell file exists', async t => {
  const get = await start(t);
  const list = (await (await get('/sw.js')).text()).match(/SHELL = \[(.*)\]/)[1];
  for (const [, path] of list.matchAll(/'([^']+)'/g)) assert.strictEqual((await get(path)).status, 200, path);
});

test('a public address adds canonical, social image and sitemap', async t => {
  const get = await start(t, { publicUrl: 'https://clip.example/ignored' });
  const html = await (await get('/')).text();
  assert.match(html, /rel="canonical" href="https:\/\/clip\.example\/"/);
  assert.match(html, /og:image" content="https:\/\/clip\.example\/og\.png"/);
  assert.match(await (await get('/sitemap.xml')).text(), /clip\.example\/privacy/);
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/clip\.example\/sitemap\.xml/);
});
