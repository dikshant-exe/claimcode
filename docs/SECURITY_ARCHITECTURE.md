# Security architecture

Browser → (operator's edge service, optional) → nginx (TLS, coarse limits) → one Node process on 127.0.0.1 → one SQLite file.

## Permissions
- **Read:** the 10-character code, plus the password if one was set.
- **Delete:** the code and the sender's 24-byte revoke key.
- **Operate:** shell access to the server. There is no web administration and no login.

No signed URLs: every read is a `POST` carrying the code, and no download has its own address, so there is nothing to sign.

## Data at rest
With `DATA_KEY`, content is sealed with AES-256-GCM under a key derived from the data key and the share code; the row id is bound in as associated data. Code ids, address hashes and rate counter keys are HMACs of the data key. Passwords are salted scrypt hashes. This is encryption at rest, **not** end to end: the running server sees content while creating and opening a share.

### Rotating the key
1. Generate a new key. Put it in `DATA_KEY` and the old one in `DATA_KEY_PREVIOUS`; restart.
2. New shares use the new key. Older ones still open, revoke and list.
3. After 7 days (the longest life of a share) remove `DATA_KEY_PREVIOUS` and restart.

Rows are not re-encrypted (the server does not have their codes). If a key has leaked, rotating protects only new shares; delete the database to remove everything sealed with the old key. Shares made before any key was set stay unencrypted until they expire.

Rolling back to code without `DATA_KEY_PREVIOUS` during a rotation makes shares sealed with the old key unopenable until you roll forward.

### Restores
Revocations and used-up opens are also written to a ledger outside the database and flushed before the reply ([architecture](ARCHITECTURE.md)). It holds ids and expiry times only. Anyone who can edit it controls the server already.

## Requests
- Body limits: 14 MB for create, 4 KB for the rest. Upload time limit 30 s, whole request 60 s, download 10 minutes.
- At most 4 uploads (2 per network), 40 MB in flight, 8 downloads (4 per network), 200 connections.
- Limits are per IPv4 address or IPv6 /64. `X-Forwarded-For` is read only with `TRUST_PROXY=1`, and only its last entry.
- Every reply carries CSP (`object-src 'none'`, no inline script), `nosniff`, `no-referrer`, frame denial, COOP, CORP, a permissions policy and a request id. HSTS when `PUBLIC_URL` is https.

### Decision: keep `Cross-Origin-Opener-Policy: same-origin` (28 December 2026)
It stops another site that opens Claimcode in a window from keeping a handle to it, which it could use to send that window to a look-alike page or to probe it. `frame-ancestors` does not cover windows.

The cost: in Linux WebKit (WebKitGTK and WPE) a new page with this header sometimes never shows: 13 of 36,000 loads in our stress test ([WebKit bug 327297](https://bugs.webkit.org/show_bug.cgi?id=327297), still open, no developer reply). Chromium and Firefox users are not affected by it. Safari on Apple devices has **not** been tested. `same-origin-allow-popups` was tested as an alternative on 28 December: it stalled too (4 of 10,000 loads, against 1 of 10,000 for `same-origin` in the same run; [workflow](../.github/workflows/webkit-header.yml)). The numbers are too small to rank them, but it is clearly not a cure, so there is no weaker value worth having. Removing the header altogether stalled 0 of 24,000 and gives up the protection.

The header stays because the protection applies to every visitor and the fault to a rare load in a little-used engine. Revisit if Safari on Apple hardware shows it, or if users report blank pages. Removing it is one entry in the `writeHead` call in `server.js`; the test in `test/ui-api.test.js` would have to change with it, on purpose.

## Logs
Request failures (id, known route name, status, time), cleanup failures, disk-full events and five-minute totals. Never content, codes, passwords, keys, addresses or unknown request paths. Operator actions go to `<DB_PATH>.audit.log`.

The audit log is an ordinary file: someone with server access can change it. To make tampering visible, send it and the journal to a separate log host.
