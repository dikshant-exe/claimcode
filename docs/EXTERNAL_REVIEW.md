# Package for an external security reviewer
Prepared by the author's AI assistant. **Nothing here is an independent review**, and none has happened. It is not a penetration test, and the service is not declared ready for production.

## Scope and state
- Repository `dikshant-exe/claimcode` (public), branch `beta`. Review the latest `beta` commit and quote its hash in your report. `main` is older: do not review it.
- Nothing is deployed from this work: no server, domain, release or GitHub deployment.
- In scope: `server.js`, `ledger.js`, `scripts/admin.js`, `public/`, `deploy/`. Out of scope unless agreed: denial of service against infrastructure you do not own.
- Please report each finding with severity, affected file, steps to reproduce, expected and actual behaviour. Send anything exploitable to the owner privately, not as a public issue.

## What it is
A small Node 22 service: paste text or files, get a 10-character code, open it elsewhere. No accounts. SQLite on one disk, nginx in front, no runtime packages. Server code to read first: `server.js`, `ledger.js`, `scripts/admin.js`, about 550 long, dense lines (roughly 48,000 characters); then `public/` and `deploy/`.

- [Architecture](ARCHITECTURE.md), [threat model](THREAT_MODEL.md), [security design](SECURITY_ARCHITECTURE.md), [API](API.md)
- [Backup and recovery](BACKUP_AND_RECOVERY.md), [limits](DEPLOYMENT_SECURITY.md), [findings so far, with a status for each](../SECURITY_AUDIT.md#status-of-every-finding)

## Who may do what
| Action | Needs | Limit |
|---|---|---|
| Create | nothing | 20 per 10 minutes per network |
| Open | the code (about 49 bits), and the password if set | 10 wrong codes a minute per network; 20 wrong passwords per share in 15 minutes; 2 GB downloaded per network in 10 minutes |
| Revoke, status | the 192-bit owner token returned at creation | 60 and 30 a minute |
| Remove, restore, hold, release, discard | shell access to the server | none; there is no network admin interface |

Storage: 100 live shares and 50 MB per network, four times that per IPv6 /48, 1000 shares and 500 MB in all.

"Network" is an IPv4 address or IPv6 /64, taken from `X-Forwarded-For` only with `TRUST_PROXY=1`.

## Ledger, in brief
An append-only file of ended shares (hashed id, expiry, opens left), flushed before the database commits and applied at every start, so an older database cannot bring them back. If it cannot vouch for the database, every share is held. Details in ARCHITECTURE.md.

## Known limits
- Not end-to-end encrypted: the operator and a compromised host can read content. Without `DATA_KEY`, so can anyone with the file.
- Ten networks, or three IPv6 /48 blocks, can fill storage. Two networks can hold all the slots for large uploads or for downloads for a while. No DDoS protection.
- A locked database stalls the whole process: the request fails after about 6 s. Password hashing blocks it for tens of milliseconds.
- Someone who knows a code can use up its password attempts and lock the recipient out for 15 minutes.
- Rolling back database and ledger together cannot be detected; the operator must run `hold`.
- The server clock is trusted: expiry and ledger pruning (a week after expiry) depend on it.
- The guard that stops `restore` under a running server relies on local file locks (BACKUP_AND_RECOVERY.md).

## Reproduce
Node 22.13 or later and Python 3.

    git clone -b beta https://github.com/dikshant-exe/claimcode && cd claimcode
    npm ci && npm test && npx tsc -p jsconfig.json && npm audit
    node scripts/verify-findings.mjs      # each fix taken out in a throwaway copy; its test must then fail
    node scripts/reliability.mjs          # concurrency and failure drills, a few minutes
    pip install -r requirements-test.txt && playwright install chromium firefox webkit
    npm start                             # then, in a second terminal: python test/e2e.py

Restart the server with a new database (`DB_PATH`) between browser runs: creation is limited per address. `BROWSER_NAME=firefox` or `webkit` picks the browser. `test/crash.test.js` kills the process at each ledger step. `scripts/rehearse.sh` installs systemd and nginx and changes system files: only on a machine you will throw away.

**What the browser tests change.** Both are test-side; `server.js` sends `Cross-Origin-Opener-Policy: same-origin` always.
- WebKit: start `node test/serve-without-coop.js` instead of `npm start`. It removes that one header, because Linux Playwright WebKit sometimes never shows a page that has it. So WebKit results do not cover the header.
- Firefox: the test turns off the browser preference `browser.tabs.remote.useCrossOriginOpenerPolicy`, so Firefox results do not cover its effect either.

GitHub workflows: CI (all three browsers, every push), Security scan (CodeQL), Repeated browser tests (45 full runs), Install rehearsal.

## Not verified
Nothing below has been run. Treat each as open.
- **A real server.** The install rehearsal runs on a disposable GitHub runner: no real domain, TLS certificate, firewall, cloud disk or power cut. Steps and checklist: [REHEARSAL.md](REHEARSAL.md).
- **Safari on macOS or iOS.** Playwright WebKit and WebKitGTK on Linux are not Safari.
- **Load from many addresses at once**, and behaviour behind an edge service.
- **Screen readers and real phones.** Only automated axe checks and narrow windows.

## Open problems
- **WebKit, "New share" once had no effect** (CI run 52302039654, attempt 1, job 161751051092). The text box the test could not fill was still the old one (`text7`; the same steps in Chromium give `text7` before the press and `text8` after), so the press did not reach the page's code. Why is unknown. `test/webkit-newshare/` made 18,000 presses in Playwright WebKit 26.6 on 31 December ([run 52914921320](https://github.com/dikshant-exe/claimcode/actions/runs/52914921320)) and every one took effect, so it is not reproduced and nothing is fixed.
- **Linux Playwright WebKit blank page** with the header above ([WebKit bug 327297](https://bugs.webkit.org/show_bug.cgi?id=327297)). Not seen in 10,000 loads of stock WebKitGTK; see TESTING.md and SECURITY_ARCHITECTURE.md.
- **No automated check** of the nginx request limits, `proxy_max_temp_file_size 0` or the systemd network rules (findings #11 and #15).
- **CodeQL** reports one result, judged a false positive: `test/crash-child.js:6`.
- Housekeeping: a finished branch, `verify/held-ui` (same commit as `f2d8a6a`), could not be deleted from the assistant's session (403). The owner can delete it on GitHub.

## Please verify
1. Can any sequence of crash, restore, concurrency or operator command serve a revoked or used-up share?
2. Is the fsync and rename order enough for real power loss on ext4 and on your choice of cloud disk?
3. Is AES-256-GCM with a key derived per code used correctly, including key rotation?
4. Can the rate or storage limits be bypassed through nginx, IPv6 or header handling?
5. Can a crafted upload or file name harm a recipient's browser or machine?
6. Is scrypt on the main thread a practical denial of service?
7. Does Safari on macOS or iOS stall on `Cross-Origin-Opener-Policy: same-origin`?
