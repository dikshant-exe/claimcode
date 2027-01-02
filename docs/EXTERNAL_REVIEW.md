# Package for an external security reviewer
**Claimcode is NOT production-ready.** It stays so until the real-host and device checks and an independent security review are done.

Prepared by the author's AI assistant. **Nothing here is an independent review**, and none has happened. It is not a penetration test, and the service is not declared ready for production.

## Scope and state
- Repository `dikshant-exe/claimcode` (public), branch `beta`. Review the latest `beta` commit and quote its hash in your report. `main` is older: do not review it.
- Nothing is deployed from this work: no server, domain, release or GitHub deployment.
- In scope: `server.js`, `ledger.js`, `scripts/admin.js`, `public/`, `deploy/`. Out of scope unless agreed: denial of service against infrastructure you do not own.
- Please report each finding with severity, affected file, steps to reproduce, expected and actual behaviour. Send anything exploitable to the owner privately, not as a public issue.

## Where things stand
| Kind | What | Where |
|---|---|---|
| Vulnerabilities found and still open | none known, apart from the accepted risks. That is the author's assistant's view, not a clean bill | |
| Found and fixed | 37 findings, two of them High (#33, and #37 found 1 January 2027) | [status of every finding](../SECURITY_AUDIT.md#status-of-every-finding) |
| Accepted risks | floods, readable content without `DATA_KEY` and others | [accepted, not fixed](../SECURITY_AUDIT.md#accepted-not-fixed), "Known limits" below |
| Unanswered questions | one WebKit test failure, a Linux WebKit blank page | "Open problems" below |
| Never tested | a real server, Safari, real devices | "Not verified" below |

## What it is
A small Node 22 service: paste text or files, get a 10-character code, open it elsewhere. No accounts. SQLite on one disk, nginx in front, no runtime packages. Server code to read first: `server.js`, `ledger.js`, `scripts/admin.js`, about 550 long, dense lines (roughly 48,000 characters); then `public/` and `deploy/`.

- [Architecture](ARCHITECTURE.md), [threat model](THREAT_MODEL.md), [security design](SECURITY_ARCHITECTURE.md), [API](API.md)
- [Backup and recovery](BACKUP_AND_RECOVERY.md), [limits](DEPLOYMENT_SECURITY.md), [deployment readiness](DEPLOYMENT_READINESS.md), [findings so far, with a status for each](../SECURITY_AUDIT.md#status-of-every-finding)

## Who may do what
| Action | Needs | Limit |
|---|---|---|
| Create | nothing | 20 per 10 minutes per network |
| Open | the code (about 49 bits), and the password if set | 10 wrong codes a minute per network; 20 wrong passwords per share in 15 minutes; 2 GB downloaded per network in 10 minutes |
| Revoke, status | the 192-bit owner token returned at creation | 60 and 30 a minute |
| Remove, restore, hold, release, discard | shell access to the server | none; there is no network admin interface |

Storage: 100 live shares and 50 MB per network, four times that per IPv6 /48, 1000 shares and 500 MB in all.

"Network" is an IPv4 address or IPv6 /64, taken from `X-Forwarded-For` only with `TRUST_PROXY=1`.

## Review by area
Test names are files in `test/` without `.test.js`. "Tests" are the project's own.

### 1. Authentication and authorisation
- **Examine:** whether anything can read, revoke, check or administer without the right secret.
- **Protection:** no accounts, cookies or web admin. The code is permission to read; a 192-bit owner token (stored hashed) is needed to revoke or check; operator actions need a shell.
- **Files:** `server.js` (`/api/revoke`, `/api/status`), `scripts/admin.js`
- **Tests:** `api` (password, revoke and owner check), `ui-api` (status needs the owner token), `operations`
- **Uncertain:** anyone who learns a code can read it. The owner token sits in the sender's browser storage, so script running on the origin or a shared device can use it.
- **Verify independently:** try to revoke or check with no, wrong, truncated or another share's token, and with held shares.

### 2. Share codes and guessing
- **Examine:** randomness, size of the code space, and every way a guess is counted or answered.
- **Protection:** 10 characters from 31, drawn with `crypto.randomInt` (about 49.5 bits); one 404 for unknown, expired and revoked; 10 wrong codes or passwords a minute per network. Above 100 in ten minutes from one IPv4 /24 or IPv6 /48, or 300 in a minute from everyone, a proof of work (16 to 19 bits) is required before a code is looked at. It blocks no one. Counted alerts name no address, code or password.
- **Files:** `server.js` (`code`, `netKey`, `/api/retrieve`), `guard.js`, `public/pow.js`
- **Tests:** `guard` (distributed attempts, thresholds, replay and forgery, legitimate users, failures of the counters), `api`, `reliability` (IPv6 /64), `protections` (forwarded addresses), `e2e` (the puzzle in the browser)
- **Uncertain:**
  - The puzzle is a speed bump. Native or GPU code solves it far faster than a phone, so the size of the code is the real defence.
  - There is no ceiling on guesses from many networks, on purpose: any such ceiling could be used to stop everyone.
  - One attacker behind the same address as other people (carrier NAT) can still use up that address's 10 wrong tries a minute. This is unchanged; fixing it means loosening the per-network limit.
  - Someone can keep the puzzle switched on for everyone by sending wrong codes. Scripts using the API, and tabs loaded before this version, cannot open shares then until they solve it or reload.
  - The thresholds are estimates, not measured on real traffic. IPv6 blocks wider than /48 are counted separately. nginx counts each IPv6 address separately.
  - Restarting the server ends outstanding puzzles, not the counts.
- **Verify independently:** estimate the request rate the real host and edge can sustain; look for any answer or timing that tells a live code from a dead one; time the puzzle on the slowest phones you support.

### 3. Uploads and downloads
- **Examine:** what is accepted, how it is stored, and what a recipient's browser does with it.
- **Protection:** JSON only; 14 MB body, 10 MB of files, 30 items, 200,000 characters a text; content set as text; downloads saved as generic binary; previews only for listed image, audio and video types and for files starting `%PDF-`; names cleaned; only http(s) made into links.
- **Files:** `server.js` (create), `public/app.js` (`card`, `linked`, `saveBlob`), `public/zip.js`, `public/library.js`
- **Tests:** `api`, `regress`, `views`, `protections`; hostile text in `test/e2e.py`
- **Uncertain:** nothing is scanned, so a download can be malware. The sender chooses name and type. Marks such as U+061C and zero-width characters are not removed from names. The page's protections have no take-it-out checks like the server's.
- **Verify independently:** send crafted names, types and bytes (SVG, HTML, polyglot PDF, very long names) and open them in each target browser.

### 4. Path traversal and filesystem isolation
- **Examine:** any way a request chooses a file.
- **Protection:** uploads never become files; only a fixed map of assets is served; the service has a read-only system and one writable folder.
- **Files:** `server.js` (`files`), `deploy/claimcode.service`, `ledger.js` (`canonical`)
- **Tests:** `ui-api` (nothing outside the asset list can be read), `protections`, `restore` (ledger links)
- **Uncertain:** operator-supplied paths (`DB_PATH`, `LEDGER_PATH`) are trusted. The sandbox settings have only run on a throwaway machine.
- **Verify independently:** encoded and doubled paths through nginx; review `admin.js` file handling run as root.

### 5. Archives and symlinks
- **Examine:** whether anything unpacks an archive or follows a link chosen by a user.
- **Protection:** the server unpacks nothing. The page only builds ZIP files, from cleaned and de-duplicated names.
- **Files:** `public/zip.js`
- **Tests:** `regress` (names inside a ZIP can be unpacked on Windows); ZIP download in `test/e2e.py`
- **Uncertain:** a ZIP a user uploads is passed on as it is; unpacking it is the recipient's risk.
- **Verify independently:** unpack generated ZIPs with Windows, macOS and Linux tools, using reserved and look-alike names.

### 6. Request limits and resource exhaustion
- **Examine:** the cost of one request, and of many, in memory, time, disk and connections.
- **Protection:** size and time limits; at most 2,000 brackets, commas and strings in a body (finding 37); places for uploads and downloads; storage ceilings; 200 connections.
- **Files:** `server.js` (`read`, `tooManyParts`), `deploy/nginx.conf`, `claimcode.service` (`MemoryMax`)
- **Tests:** `limits`, `flood`, `protections`, `nginx`; `scripts/measure-request-cost.mjs` and `measure-request-flood.mjs` ([results](evidence/request-cost-2027-01-01.txt))
- **Uncertain:** a body is received and parsed before the creation limit is checked, so a refused client still costs bandwidth and a place. A 14 MB file name still costs about 400 MB at the worst measured. Many addresses at once were not measured. No test fails if the 60-second idle download timeout is removed.
- **Verify independently:** fuzz body shapes under the real memory cap; load from many addresses against a copy of the host.

### 7. Rate limiting and abuse
- **Examine:** whether a limit can be bypassed, reset or turned against someone else.
- **Protection:** counters in the database (they survive restarts), keyed by network; nginx limits in front; a count that cannot be saved refuses the request.
- **Files:** `server.js` (`bump`, `used_`, `netKey`), `deploy/nginx.conf`
- **Tests:** `reliability`, `flood`, `hardening`, `protections`, `nginx`
- **Uncertain:** wrong `TRUST_PROXY` or an edge service without real-IP settings breaks the limits. People behind one address share them. No abuse reporting contact exists.
- **Verify independently:** forged and repeated `X-Forwarded-For` through the real proxy chain; IPv6 rotation.

### 8. Passwords and expiry
- **Examine:** strength against guessing, compatibility with older shares, and whether an expired share can still be read.
- **Protection:** a new password is exactly 6 ASCII letters and digits with at least one of each, held as upper case; the server checks this itself, before upper-casing. scrypt with a random salt, constant-time comparison; 20 wrong or badly formed tries per share in 15 minutes, counted across all networks; expiry checked on every read and swept each minute.
- **Older shares:** listed in no `pwrule` row, so their password is compared exactly as typed (first 100 characters). They keep whatever strength they had until they expire, at most 7 days.
- **Files:** `server.js` (`PASSWORD`, `hashPw`, `/api/retrieve`, `sweep`), `public/app.js` (same pattern)
- **Tests:** `password`, `api`, `regress` (per-share limit, replayed passwords), `reliability` (failed cleanup)
- **Uncertain:** The rule allows about 1.87 billion values (31 bits), and longer passwords are no longer possible. Random ones are safe against the per-share limit (about 13,000 tries in 7 days); ones people choose, such as `abc123`, are not. Shares made before both kinds were required may be all digits or all letters. A stolen database can be searched offline. The lock lets someone with the code keep the recipient out. The server clock is trusted.
- **Rollback:** the version before can read the database, but compares these passwords as typed, so a recipient must type capitals. It accepts any password for the shares it creates.
- **Verify independently:** decide whether the fixed length is acceptable; test clock jumps on the real host.

### 9. Open-once and revocation
- **Examine:** whether any order of requests, crashes and restores serves an ended share.
- **Protection:** delete, count and ledger entry in one transaction; ledger flushed first and applied at start.
- **Files:** `server.js`, `ledger.js`, `scripts/admin.js`
- **Tests:** `api`, `views`, `crash`, `restore`, `hardening` (two processes)
- **Uncertain:** killing a process is not a power cut. A share is used up before the reply arrives, so a dropped connection loses it. Rolling database and ledger back together cannot be detected.
- **Verify independently:** power-cut tests on the chosen disk; concurrency across processes; restore sequences of your own.

### 10. Encryption and keys
- **Examine:** primitives, key derivation, nonces, what is bound to what, and key handling.
- **Protection:** AES-256-GCM, a key per code derived by HMAC from `DATA_KEY`, random 12-byte nonce, row id as additional data; lookups and stored addresses keyed.
- **Files:** `server.js` (`parseKey`, `codeIds`, `seal`, `unseal`)
- **Tests:** `security`, `hardening` (rotation)
- **Uncertain:** not end to end. Without `DATA_KEY` content is stored readable and only a warning is printed. With the key and the database, codes can be searched for offline (49.5 bits). Rotation does not re-encrypt. Nobody with cryptography expertise has reviewed it.
- **Verify independently:** cryptographic review; check how the key is stored, copied and rotated on the host.

### 11. Headers and browser security
- **Examine:** policy on every reply, cross-site requests, the service worker.
- **Protection:** CSP `default-src 'self'` without inline script, `frame-ancestors`, `base-uri`, `form-action`, COOP, CORP, nosniff, no referrer, HSTS when `PUBLIC_URL` is https; POST needs a JSON content type and no CORS is granted.
- **Files:** `server.js` (`send`), `deploy/nginx.conf`, `public/sw.js`
- **Tests:** `hardening` (CSP), `ui-api`, `security` (HSTS), `protections`, axe rules in `test/e2e.py`
- **Uncertain:** HSTS has no `includeSubDomains` or preload. nginx's own refusals carry none of these headers. The Firefox and WebKit page tests do not exercise COOP.
- **Verify independently:** scan the real host's replies, including errors from nginx and any edge service.

### 12. Database integrity and recovery
- **Examine:** damage, disk full, restore and upgrade.
- **Protection:** rollback journal, integrity check at start, guarded restore, free-space floor, `secure_delete`.
- **Files:** `server.js`, `ledger.js`, `scripts/admin.js`
- **Tests:** `restore`, `crash`, `operations`, `limits`, `protections`; `scripts/reliability.mjs`
- **Uncertain:** `quick_check` does not find every kind of damage. One disk, one instance. Nothing has been restored on a real host.
- **Verify independently:** restore drill and disk-full drill on the real host; power-cut testing.

### 13. Sensitive information
- **Examine:** content, codes, tokens or addresses leaking to logs, disk, caches or other people.
- **Protection:** `no-store` on API replies, no temporary files in nginx, addresses and codes hashed, deleted content overwritten, the worker never stores API replies.
- **Files:** `server.js`, `deploy/nginx.conf`, `public/sw.js`, `public/library.js`
- **Tests:** `hardening`, `regress` (damaged row and logs), `nginx`, `protections`, `restore` (ledger holds no content)
- **Uncertain:** server memory, swap and disk snapshots can hold content. History and drafts stay readable in the browser. An edge service or host may log more than expected. No test fails if unknown paths start being logged.
- **Verify independently:** read every log the real host produces after a session; look at browser storage on a shared device.

### 14. Errors and logging
- **Examine:** what an error tells a caller, and whether failures are noticed.
- **Protection:** short fixed messages; one JSON line per event; parse errors masked; alerts for failures, disk, readiness and floods.
- **Files:** `server.js` (`log`, `snapshot`, `watch`), `deploy/claimcode-health.*`
- **Tests:** `hardening`, `flood`, `regress`
- **Uncertain:** the JSON alerts go nowhere until the operator ships logs; only the readiness timer sends a message. Other error text (`e.message`) is logged as it is.
- **Verify independently:** force each failure on the host and confirm a person is told.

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
    pip install pip-audit && pip-audit -r requirements-test.txt
    node scripts/verify-findings.mjs      # each fix taken out in a throwaway copy; its test must then fail
    node scripts/reliability.mjs          # concurrency and failure drills, a few minutes
    node scripts/verify-protections.mjs   # removes 53 core protections one at a time; about 20 minutes
    pip install -r requirements-test.txt && playwright install chromium firefox webkit
    npm start                             # then, in a second terminal: python test/e2e.py

Restart the server with a new database (`DB_PATH`) between browser runs: creation is limited per address. `BROWSER_NAME=firefox` or `webkit` picks the browser. `test/nginx.test.js` runs `deploy/nginx.conf` in a real nginx; it needs `nginx` and `openssl` and is **skipped** without them, so check the skip count. `test/crash.test.js` kills the process at each ledger step. `scripts/rehearse.sh` installs systemd and nginx and changes system files: only on a machine you will throw away.

**What the browser tests change.** Both are test-side; `server.js` sends `Cross-Origin-Opener-Policy: same-origin` always.
- WebKit: start `node test/serve-without-coop.js` instead of `npm start`. It removes that one header, because Linux Playwright WebKit sometimes never shows a page that has it. So WebKit results do not cover the header.
- Firefox: the test turns off the browser preference `browser.tabs.remote.useCrossOriginOpenerPolicy`, so Firefox results do not cover its effect either.

GitHub workflows: CI (all three browsers, every push), Security scan (CodeQL), Repeated browser tests (45 full runs), Install rehearsal.

## Assumptions about deployment
None of these has been checked on a real host. The design depends on them.
- nginx is the only way in, sets `X-Forwarded-For` itself, and nothing sits in front of it without the real-IP module set.
- One instance, on a local disk whose `fsync` and file locks work.
- The data key is stored apart from the database and its backups.
- The clock is right, and someone receives the alerts.

## Not verified
Nothing below has been run. Treat each as open.
- **A real server.** The install rehearsal runs on a disposable GitHub runner: no real domain, TLS certificate, firewall, cloud disk or power cut. Steps and checklist: [REHEARSAL.md](REHEARSAL.md).
- **Safari on macOS or iOS.** Playwright WebKit and WebKitGTK on Linux are not Safari.
- **Load from many addresses at once**, and behaviour behind an edge service.
- **Screen readers and real phones.** Only automated axe checks, narrow windows and touch emulation.

## Browser and device coverage
| What | State | Kind |
|---|---|---|
| Chromium, Firefox, WebKit on Linux | full browser test in CI | automated |
| "New share" lost once in WebKit | cause unknown; not reproduced. Ways it could happen are shown | open question, not a confirmed application defect |
| Blank page with `Cross-Origin-Opener-Policy` | reproduces without the application (10 in 40,000 loads with the header, 0 in 40,000 without), only in Playwright's Linux WebKit so far | browser or test-environment behaviour |
| Phone-sized screens with touch | emulated `Pixel 7` and `iPhone 14` in desktop engines, "New share" only, [same outcomes as with a mouse](evidence/input-delivery-touch-2027-01-01.txt) | emulation, not a phone |
| Safari on macOS and iOS | not run | no Apple device |
| Real Android or iPhone, QR scanning, on-screen keyboard, file pickers | not run | no device |
| Screen readers (VoiceOver, TalkBack, NVDA) | not run; only automated axe rules | needs a person |

Manual script for a device: create a text share and a file share; open each by code, link and QR; revoke; reload during a draft; press "New share" ten times; turn on the screen reader and repeat, noting whether the code, errors and progress are announced and where focus lands.

## Open problems
- **WebKit, "New share" once had no effect** (CI run 52302039654, attempt 1). Evidence and analysis: [TESTING.md](TESTING.md#new-share-once-had-no-effect-in-webkit). Cause unknown, nothing fixed. A layout change between mouse down and mouse up would produce it; none has been found in the application.
- **Linux Playwright WebKit blank page** with the header above ([WebKit bug 327297](https://bugs.webkit.org/show_bug.cgi?id=327297)). Also happens without Claimcode's code, on a test page with that header. Not seen in 10,000 loads of stock WebKitGTK; see TESTING.md and SECURITY_ARCHITECTURE.md.
- **Tested only on a throwaway machine:** the systemd network rules (`scripts/rehearse.sh`). The nginx tests use the nginx of the test machine, not of your host.
- **CodeQL** reports four results, none in the service itself and all judged false positives: `test/crash-child.js:6` (a helper prints its own test server's status), `test/nginx.test.js:43` and `scripts/measure-request-flood.mjs:25` (a certificate just generated is used to verify a local nginx), `scripts/measure-request-cost.mjs:29` (a local measuring script prints the status and error text of the server it started). None is suppressed. [Detail](evidence/codeql-2027-01-01.txt).
- Housekeeping: a finished branch, `verify/held-ui` (same commit as `f2d8a6a`), could not be deleted from the assistant's session (403). The owner can delete it on GitHub.

## Last fresh-clone check
Commit `99e9ebd`, 2 January 2027: every command that ran exited 0 (190 tests, none skipped; every listed finding has a test that fails without its fix; the browser test in Chromium only). Its first run of the browser test failed because a test server from an earlier check still held port 3000; the recorded run is the one made after stopping it. Firefox and WebKit ran in CI. [Exact commands, versions and results](evidence/fresh-clone-99e9ebd.txt).

## Before production
- A rehearsal on the real host: domain, TLS, firewall, disk, backup and restore, alerts reaching a person.
- Safari on macOS and iOS, including the blank page.
- An independent security review.
- The owner's decision on the accepted risks, above all floods and readable content on a compromised host.

## Please verify
1. Can any sequence of crash, restore, concurrency or operator command serve a revoked or used-up share?
2. Is the fsync and rename order enough for real power loss on ext4 and on your choice of cloud disk?
3. Is AES-256-GCM with a key derived per code used correctly, including key rotation?
4. Can the rate or storage limits be bypassed through nginx, IPv6 or header handling?
5. Can a crafted upload or file name harm a recipient's browser or machine?
6. Is scrypt on the main thread a practical denial of service?
7. Does Safari on macOS or iOS stall on `Cross-Origin-Opener-Policy: same-origin`?
