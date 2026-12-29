# Architecture

One Node process (`server.js`, no runtime packages) serves static files from `public/` and a small JSON API, and stores shares in one SQLite file. The browser code is plain HTML, CSS and JavaScript with no build step.

| File | Job |
|---|---|
| `public/app.js` | composer, upload, ticket and QR, receive, share history |
| `public/library.js` | IndexedDB library and draft |
| `public/commands.js` | command menu and shortcuts |
| `public/detect.js` | content type labels |
| `public/zip.js`, `public/vendor/qrcode.js` | ZIP and QR |
| `public/sw.js` | offline page shell; never caches shares |

## Why SQLite and no object storage

At these limits (10 MB of files per share, 500 MB in total, one instance) a single database gives atomic create, one-time retrieval and expiry with nothing else to run. The cost: files travel as base64 inside JSON, are held in memory, cannot resume, and the service cannot run as several instances. Larger files or more instances need object storage, streaming uploads and a shared database. That is a separate migration and has not been done.

## Database

- `shares(id, items, expires, salt, pw, once, owner, src)`: `id`, `owner` and `src` are SHA-256 of the code, revoke key and network. `items` is JSON.
- `views(id, remaining)`: only for shares with an open limit.
- `limits(k, n, until)`: rate limit counters under hashed keys.
- `meta(k,v)` and `held(id)`: the ledger this database belongs to, its sequence number, and shares held after a restore.
- With a data key, `id`, `src` and the counter keys are HMACs rather than plain SHA-256.

Schema changes so far only add tables, indexes or a defaulted column. Rolling back past open limits leaves limited shares unlimited until they expire.

## Invalidation ledger
`ledger.js` keeps `<DB_PATH>.ledger` (or `LEDGER_PATH`): an append-only list of shares revoked, removed or used up, holding hashed ids and expiry times only. The entry is flushed to disk before the database commits and before anyone is answered. Every start applies it to the database, so an older copy cannot bring those shares back. If the ledger is missing, damaged, older than the database or belongs to another one, every share is held: kept and revocable, but answered as not found until the operator releases or discards it. A write either lands whole or is cut off again. Once the file passes 1 MB, a timer merges entries and drops those a week past expiry. The database remembers where its ledger is, so a second process given another path refuses to start, and every change first checks that the file is still the right one.

The server checks the database at start and will not run on a damaged one. Restore with `admin.js restore`, which moves the old database and its journal aside; copying a backup over by hand can leave a journal that damages or undoes it.

## File storage

File bytes are base64 inside `shares.items`. `secure_delete` and full auto-vacuum are on, so deleted content is overwritten and space is returned. Backups and disk snapshots are outside the app's control.

## Share code lifecycle

1. Created: 10 characters from a 31-symbol alphabet (about 49 bits), from `crypto.randomInt`. Only its hash is stored.
2. Opened: any number of times until expiry (10 minutes, 1 hour, 1 day or 7 days).
3. Ended by the first of: expiry, the sender revoking it, a single-open share being opened, or an open limit reaching zero.

## Memory
Measured on Linux with Node 22: about 45 MB idle; about 260 MB at the peak of repeated 10 MB uploads; about 575 MB with many 10 MB downloads at once. Give the process at least 1 GB, or lower `maxUploads` and `maxDownloads`.

## Infrastructure decisions (December 2026)
| Item | Class | Reason |
|---|---|---|
| WAF | implement later (operator) | needs an edge provider; proxy limits are provided |
| DDoS protection | partly implemented; edge later | app and nginx limits cannot absorb a distributed flood |
| SSRF protection | not applicable | no outgoing requests; systemd blocks them as well |
| Sensitive-field encryption | implemented | AES-256-GCM, now with rotation |
| mTLS | not applicable | one service over localhost |
| Signed expiring URLs | unnecessary | no download has its own address |
| Uniform login errors | not applicable | no login; share lookups already answer alike |
| Device and session management | not applicable | no accounts |
| Admin gateway | not applicable | no web administration; SSH is the gate |
| Restricted outgoing traffic | implemented in deploy/ | untested on a real host |
| Tamper-resistant audit log | implement later | ship logs to a separate host |
| Multi-region | unnecessary | one small instance |
| Per-customer quotas | implemented | per network: storage, creates, uploads, downloads |
| Cache-stampede protection | not applicable | only static files are cached, built once |
| Job priority, separate pools | unnecessary | one short cleanup task |
| Event streaming | unnecessary | no consumer |
| Retention | implemented | expiry and minute cleanup; no archive wanted |
| Service discovery | not applicable | one instance |
| Materialized views | unnecessary | at most 1,000 rows, quota sums use an index |

## Considered and not built
| Item | Decision |
|---|---|
| Rich text | Plain text only. Rendering another person's markup adds an injection risk and a sanitiser dependency |
| Right-click menus | Every action is already a visible button; replacing the browser's menu gets in the way of copy and paste |
| Chunked, resumable uploads | Not worth it at a 10 MB cap. Needed if the cap is raised |
| PostgreSQL | Only needed to run several instances |
| Separate file storage | Only needed for files much larger than 10 MB. Needs an account and has running costs |
