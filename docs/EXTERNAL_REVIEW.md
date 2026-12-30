# Package for an external security reviewer
Prepared by the author's AI assistant. **Nothing here is an independent review.** Branch `beta`; `main` is older.

## What it is
A small Node 22 service: paste text or files, get a 10-character code, open it elsewhere. No accounts. SQLite on one disk, nginx in front, no runtime packages. Code to read, about 500 lines: `server.js`, `ledger.js`, `scripts/admin.js`; then `deploy/`.

- [Architecture](ARCHITECTURE.md), [threat model](THREAT_MODEL.md), [security design](SECURITY_ARCHITECTURE.md), [API](API.md)
- [Backup and recovery](BACKUP_AND_RECOVERY.md), [limits](DEPLOYMENT_SECURITY.md), [findings so far](../SECURITY_AUDIT.md)

## Who may do what
| Action | Needs | Limit |
|---|---|---|
| Create | nothing | 20 per 10 minutes per network |
| Open | the code (about 49 bits), and the password if set | 10 wrong codes a minute per network; 20 wrong passwords per share in 15 minutes |
| Revoke, status | the 192-bit owner token returned at creation | 60 and 30 a minute |
| Remove, restore, hold, release, discard | shell access to the server | none; there is no network admin interface |

"Network" is an IPv4 address or IPv6 /64, taken from `X-Forwarded-For` only with `TRUST_PROXY=1`.

## Ledger, in brief
An append-only file of ended shares (hashed id, expiry, opens left), flushed before the database commits and applied at every start, so an older database cannot bring them back. If it cannot vouch for the database, every share is held. Details in ARCHITECTURE.md.

## Known limits
- Not end-to-end encrypted: the operator and a compromised host can read content. Without `DATA_KEY`, so can anyone with the file.
- Ten networks, or three IPv6 /48 blocks, can fill storage; fewer can fill the transfer slots. No DDoS protection.
- Someone who knows a code can use up its password attempts and lock the recipient out for 15 minutes.
- Rolling back database and ledger together cannot be detected; the operator must run `hold`.
- The server clock is trusted: expiry and ledger pruning (a week after expiry) depend on it.
- A held share: the API says `held`, but the page still shows it as Active. The page change is written and not applied (`docs/proposals/held-status-ui.patch`).
- The guard that stops `restore` under a running server relies on local file locks (BACKUP_AND_RECOVERY.md).

## Reproduce
    npm ci && npm test && npx tsc -p jsconfig.json
    pip install -r requirements-test.txt && playwright install chromium && npm start   # then: python test/e2e.py
    node scripts/reliability.mjs
`test/crash.test.js` kills the process at each ledger step. `scripts/rehearse.sh` installs on a disposable machine only.

## Please verify
1. Can any sequence of crash, restore, concurrency or operator command serve a revoked or used-up share?
2. Is the fsync and rename order enough for real power loss on ext4 and on your choice of cloud disk?
3. Is AES-256-GCM with a key derived per code used correctly, including key rotation?
4. Can the rate or storage limits be bypassed through nginx, IPv6 or header handling?
5. Can a crafted upload or file name harm a recipient's browser or machine?
6. Is scrypt on the main thread a practical denial of service?
7. Does Safari on macOS or iOS stall on `Cross-Origin-Opener-Policy: same-origin`?
