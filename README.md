# Claimcode (working name; availability not checked)
Share text and files with one code. Node 22.13+, nothing to install.

The web app has Send, Receive and History views, QR codes, ZIP download and local history search. Bundled third-party files: `public/vendor/qrcode.js` (qrcode-generator 1.4.4, MIT) and two fonts in `public/fonts` (SIL OFL, licences alongside).

    npm start   # http://localhost:3000
    npm test

Env: PORT, HOST, DB_PATH, TRUST_PROXY=1 (only behind one reverse proxy).
See `deploy/README.md` to deploy and `WORK_PLAN.md` for status.
Deploy on a host with HTTPS and a persistent disk. Run one instance (upload and download slots are in memory).
Behind nginx, start with `HOST=127.0.0.1 TRUST_PROXY=1 npm start` and use `deploy/nginx.conf`.
API (JSON POST): /api/shares {items,minutes,password,once}; /api/retrieve {code,password}; /api/revoke {code,owner}; /api/status {shares:[{code,owner}]} returns {active:[boolean]} (30 per request, 30 requests per minute).
Codes are 10 characters (about 49 bits) and stored hashed. Content is stored unencrypted in SQLite.


## Setup
The app needs no install step. Type check (needs network): `npm install --no-save --no-package-lock typescript@6.0.3 @types/node@22 && npx tsc -p jsconfig.json`. Browser test: `pip install playwright==1.63.0 zxing-cpp==2.3.0 pillow && playwright install chromium`, start the server on a fresh DB_PATH, then `python test/e2e.py`. It also runs accessibility checks if `axe-core@4.11.0` is installed.

## Architecture
public/ (plain HTML, CSS, JS; no build step) calls server.js (Node http), which stores shares in one SQLite table. Codes and owner tokens are stored as SHA-256, passwords as salted scrypt. Expired rows are deleted every minute and before each API request.

## Limits (server.js defaults)
- Per share: 30 items, 10 MB of files, 14 MB request body. Other requests: 4 KB.
- Stored: 500 MB of share data and 1,000 shares in total; 50 MB per address. SQLite file overhead is extra.
- Uploads: 4 at once, 2 per address, 40 MB in progress, 30 s each. Downloads: 8 at once, 4 per address.
- An "address" is one IPv4 address or one IPv6 /64 network.
- Per address: 20 share requests per 10 minutes, 10 failed retrievals per minute. Per share: 20 wrong passwords per 15 minutes.

## Security limitations
- No HTTPS of its own; put it behind a TLS proxy and use one instance.
- Not encrypted at rest or end to end. No malware scanning.
- A few addresses can occupy every upload or download slot; many addresses can fill storage.
- People behind one shared address or network share its limits.
- Password hashing blocks the event loop briefly. Rate limits reset on restart.
- An open-once share is lost if the response never arrives.
- Revoke tokens, share names and file names are kept in the sender's localStorage.

Use Node 22.24.0 or a later security release.

## Not built
Accounts, object storage, history synced between devices, collections, PWA, SEO.

## Local library and shortcuts

The Library tab, the unsent draft and recent entries are stored in the browser (IndexedDB) and are never uploaded. Text from a share is added as recent, except for one-time and password-protected shares. Unkept recent entries are capped at 200; deleted entries can be restored for 30 days. Ctrl or Command + K opens the command menu; press ? for all shortcuts, where single-key shortcuts can be switched off.

Rollback note: a server older than open limits ignores them, so limited shares would become unlimited until they expire.
