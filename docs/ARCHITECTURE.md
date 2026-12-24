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

Schema changes so far only add tables, indexes or a defaulted column. Rolling back past open limits leaves limited shares unlimited until they expire.

## File storage

File bytes are base64 inside `shares.items`. `secure_delete` and full auto-vacuum are on, so deleted content is overwritten and space is returned. Backups and disk snapshots are outside the app's control.

## Share code lifecycle

1. Created: 10 characters from a 31-symbol alphabet (about 49 bits), from `crypto.randomInt`. Only its hash is stored.
2. Opened: any number of times until expiry (10 minutes, 1 hour, 1 day or 7 days).
3. Ended by the first of: expiry, the sender revoking it, a single-open share being opened, or an open limit reaching zero.
