# Security and reliability audit

By the same assistant that wrote much of the code. **It is not an independent audit or penetration test.** Started 27 December 2026 at `dca5a24`; statuses last checked 31 December 2026 (see the date and commit of the latest CI run for what was run when).

One finding is High (#33, fixed). No critical finding is known. The first four tables are the history, in the words of the time; [Status of every finding](#status-of-every-finding) is the current state and how to check it.

| # | Severity | Component | Was already there | Gap | Fix | Test (`test/hardening.test.js` unless said) |
|---|---|---|---|---|---|---|
| 1 | Medium | downloads | slot caps, 60 s idle timeout | a slow reader could hold a slot without limit, so two networks could block all downloads | 10-minute total limit | reader who stops reading |
| 2 | Medium | keys | AES-256-GCM with `DATA_KEY` | no way to change the key without losing shares | `DATA_KEY_PREVIOUS` | rotated key; storage limit kept |
| 3 | Medium | recovery | secure delete | no consistent backup, check or restore procedure | `admin.js backup`, `verify` | backup restores; damaged file |
| 4 | Medium | operations | `/healthz`, error messages | no readiness, request ids, totals or alerts | `/readyz`, structured logs | readiness; failed request; totals |
| 5 | Low | database privacy | addresses stored as SHA-256 | reversible by trying every address | HMAC when a key is set | hashes cannot be rebuilt |
| 6 | Low | configuration | key length checked | other bad values were accepted silently | checked at start, with warnings | unsafe configuration |
| 7 | Low | files | systemd `UMask` | database world-readable when started by hand | owner-only | database permissions |
| 8 | Low | errors | rollback on failure | a full disk answered 500 | 507 and a `disk_full` event | full disk (simulated) |
| 9 | Low | headers | strict CSP | plugins not explicitly blocked | `object-src 'none'` | policy |
| 10 | Low | CI | pinned tool versions | actions by tag, broad default token, no lockfile | commit pins, read-only token, lockfile, `npm audit` | CI itself |
| 11 | Low | perimeter | connection limit | no request-rate limit at the proxy; outgoing traffic unrestricted | nginx limits, systemd IP rules | nginx run by hand |
| 12 | Low | operator tool | remove by code | no record of use | audit line | operator actions |
| 13 | Low | documentation | | `.env.example` was referenced but ignored by git | added | |
| 14 | Medium | rate limits | counters in the database | a failed save (database locked over 2 s) left the attempt uncounted | the request now fails | cannot be counted |
| 15 | Low | proxy | | nginx could write opened content to temporary files | `proxy_max_temp_file_size 0` | nginx run by hand |

Items 14 and 15 came from a second review pass by a separate agent of the same model.

## Second round: restore, disk space and scans
| # | Severity | Gap | Fix | Test |
|---|---|---|---|---|
| 16 | Medium (was accepted) | restoring a backup served revoked and used-up shares again | invalidation ledger kept apart from the database; shares are held when it cannot cover them | `test/restore.test.js` |
| 17 | Medium | on a nearly full disk, senders could not revoke | new shares stop below `MIN_FREE_MB` free | `test/restore.test.js`; real full disk in `scripts/reliability.mjs` |
| 18 | Low | `pillow` had CVE-2026-137940 | removed; the browser test decodes PNG itself | browser test; `pip-audit` found nothing |

A separate agent of the same model then tried to break items 16 and 17 and found, among others: a damaged ledger plus a pre-ledger backup could still serve revoked shares; a half-finished write could damage the ledger and hold every share; the ledger could grow large and stall requests; and a second process with another `LEDGER_PATH` could take the database over. These are fixed, each with a test in `test/restore.test.js`, and several weak assertions in the drills and rehearsal were tightened.

## Third round: second review of the ledger (28 December)
A new agent of the same model, given the code and not the earlier conclusions, reviewed it again. This is a second pass, not an independent audit.

| # | Severity | Gap | Fix |
|---|---|---|---|
| 19 | Medium-high | the operator tool, given a wrong `LEDGER_PATH`, said "Removed." and a restore brought the share back | path, identity and age of the ledger are checked before every change |
| 20 | Medium | a ledger swapped for a stale copy while running went unnoticed | same check; `/readyz` answers 503 |
| 21 | Medium | compaction replaced a linked ledger with a local file | written through the link; a broken link stops the start |
| 22 | Medium | the separate-volume advice did not work with the service's changing user | documented with `StateDirectory`; in the rehearsal |
| 23 | Low | the operator tool removed without recording before the first start, or when the share was absent | refuses in the first case, records in the second |
| 24 | Low | `/readyz` passed with a directory where the ledger should be | fixed |
| 25 | Low | (found while fixing) free space was not checked on the ledger's volume | checked on both |

Accepted: a crash between recording a single open and saving it loses that share; a sender's revoke against an older database that lacks the share records nothing.

The reviewer also removed parts of the code to see whether tests noticed. Tests were added for the pruning margin and for entries kept in a replacement ledger. At the time no test covered the flush to disk, the write-then-rename replacement or the copy kept for inspection; `test/crash.test.js` has since covered the first two. The copy kept for inspection still has no test.

## Fourth round: crash points, recovery and flood limits (29 December)
| # | Severity | Gap | Fix | Test |
|---|---|---|---|---|
| 26 | Medium | a backup copied beside a leftover journal was damaged, or silently turned back into the newer data, and the server started anyway | integrity check at start; `admin.js restore` moves the journal aside | `test/restore.test.js` |
| 27 | Low | nothing held shares after a rollback the ledger could not see, short of deleting the ledger | `admin.js hold` | same |
| 28 | Medium | one network could open the same large share without end | ten-minute allowance per network | `test/flood.test.js` |
| 29 | Medium | two slow uploaders took all four places, blocking text shares | separate places for small uploads | same |
| 30 | Low | one customer's many IPv6 blocks each had a full allowance | /48 ceiling on new shares | same |
| 31 | Low | losing readiness was not logged | `not_ready` line, new alerts, health timer | same, and the rehearsal |
| 32 | Medium | the documented drop-in let the service start without the ledger volume (shares were then held, but a revoke would go to the wrong disk) | `AssertPathIsMountPoint` | the rehearsal |
| 33 | High | one IPv4 address could take all 1000 share slots with one-byte shares in about 8 hours, locking everyone out for up to 7 days (reproduced 30 December) | 100 live shares per network | `test/flood.test.js` |
| 34 | Medium | one IPv6 /48 could fill the store by changing /64 | 200 MB and 400 shares per /48 | same |

| # | Severity | Gap | State |
|---|---|---|---|
| 35 | Low | `restore` ran under a running server (writes then failed until restart) | fixed: lock held by every server; `test/operations.test.js`, rehearsal |
| 36 | Low | status called a held share active | fixed: `state`, `active: null`, and History shows "On hold by the operator"; `test/operations.test.js`, held-share section of `test/e2e.py` |

## Fifth round: cost of a single request (1 January 2027)
| # | Severity | Gap | Fix | Test |
|---|---|---|---|---|
| 37 | High | a body of brackets within the 14 MB limit took up to 2 GB to parse, before any rate limit. One address, inside the nginx limits, got the server killed under its 1 GB cap in seconds (reproduced, [results](docs/evidence/request-cost-2027-01-01.txt)) | at most 2,000 brackets, commas and strings, counted before parsing | `test/flood.test.js` |

Every ledger write, replacement, compaction, repair and discard was interrupted at each step (`test/crash.test.js`): no case was found where an ended share returned or a good one was lost. An upload slot attack from many addresses and a traffic flood remain open (docs/DEPLOYMENT_SECURITY.md).

CodeQL (JavaScript, TypeScript, Python and workflow files, `security-extended`) reported two results in test code at the fourth round, both judged false positives (two more, in the measuring scripts added 1 January 2027, are listed in `docs/evidence/codeql-2027-01-01.txt`): `js/http-to-file-access` at `test/crash-child.js:6` (a helper prints its own test server's response status) and `js/file-access-to-http` at `test/nginx.test.js:43` (the test uses the certificate it has just made to verify its own local nginx). Encryption-key rotation, request limits, proxy address handling, blocked outgoing traffic and log privacy were checked again: see `scripts/reliability.mjs` and `docs/REHEARSAL.md`. There are no sessions or cookies; the only long-lived token is the 192-bit revoke key in the sender's browser, stored hashed on the server.

## Status of every finding
**Proven** means `node scripts/verify-findings.mjs <number>` passes the named tests with the fix in place and sees them fail with the fix taken out, in a throwaway copy. CI runs the whole script on every push. These are the project's own tests, written by the same assistant as the fixes: not independent verification. The script lists what it takes out and which tests it runs. It shows that the test depends on the fix, not that the fix is complete.

| # | Affected | Expected behaviour now | Status and evidence |
|---|---|---|---|
| 1 | `server.js` retrieve | a download is cut off after 10 minutes | fixed, proven |
| 2 | `server.js` keys | shares made with an earlier `DATA_KEY_PREVIOUS` still open and revoke | fixed, proven |
| 3 | `scripts/admin.js` | `backup`, `verify`, `restore` | added; `test/hardening.test.js`, `test/restore.test.js` |
| 4 | `server.js` | `/readyz`, request ids, totals, alerts | added; `test/hardening.test.js`, `test/flood.test.js` |
| 5 | `server.js` stored addresses | keyed hashes when a data key is set | fixed, proven |
| 6 | `server.js` configuration | bad values stop the start | fixed, proven |
| 7 | `server.js` files | database readable by its owner only | fixed, proven |
| 8 | `server.js` errors | full disk answers 507 | fixed, proven (disk full is simulated; a real one in `scripts/reliability.mjs` needs root) |
| 9 | `server.js` headers | `object-src 'none'` | fixed, proven |
| 10 | `.github/workflows` | actions pinned by commit, read-only token, `npm audit` | in place; read the workflow files |
| 11 | `deploy/nginx.conf`, `claimcode.service` | proxy request-rate limits; no outgoing traffic | nginx limit on `/api/`: proven with a real nginx (`test/nginx.test.js`). Outgoing traffic: `scripts/rehearse.sh` shows that a process in the service's control group cannot reach the internet or the metadata address, while the machine can; not part of the proof script |
| 12 | `scripts/admin.js` | removals are logged without codes | fixed, proven |
| 13 | `.env.example` | tracked in git | fixed; `git ls-files .env.example` |
| 14 | `server.js` limits | an attempt that cannot be counted fails | fixed, proven |
| 15 | `deploy/nginx.conf` | `proxy_max_temp_file_size 0` | fixed, proven with a real nginx (`test/nginx.test.js`, with a control that does use a temporary file) |
| 16 | `ledger.js`, `server.js` | a restore does not bring back ended shares | fixed, proven |
| 17 | `server.js` create | new shares stop below `MIN_FREE_MB` | fixed, proven |
| 18 | `test/e2e.py` | no Pillow dependency | fixed; `pip-audit -r requirements-test.txt` clean on 31 December |
| 19 | `ledger.js` check, operator tool | wrong `LEDGER_PATH` is refused | fixed, proven |
| 20 | `server.js` readiness | a stale ledger swapped in turns `/readyz` to 503 | fixed, proven |
| 21 | `ledger.js` write | a linked ledger stays linked | fixed, proven |
| 22 | `docs`, systemd drop-in | ledger on a second volume works with the service user | documented; asserted by `scripts/rehearse.sh` |
| 23 | `ledger.js` check | no unrecorded removal before the first start | fixed, proven |
| 24 | `server.js` readiness | a directory at the ledger path is not ready | fixed, proven (test added 31 December; the fix had none) |
| 25 | `server.js` free space | the ledger's volume is checked too | fixed, proven |
| 26 | `server.js` start | a damaged database stops the start | fixed, proven |
| 27 | `scripts/admin.js` | `hold` holds every share | added, proven |
| 28 | `server.js` retrieve | download allowance per network | fixed, proven |
| 29 | `server.js` uploads | small uploads have their own places | fixed, proven |
| 30 | `server.js` create | /48 ceiling on new shares | fixed, proven |
| 31 | `server.js` log, health timer | loss of readiness is logged and alerted | fixed, proven (log line); timer and alert asserted by `scripts/rehearse.sh` |
| 32 | systemd drop-in | without the ledger volume the service does not start | fixed; asserted by `scripts/rehearse.sh` only |
| 33 | `server.js` create | 100 live shares per network | fixed, proven |
| 34 | `server.js` create | 200 MB and 400 shares per IPv6 /48 | fixed, proven |
| 35 | `ledger.js` lock, operator tool | `restore` refuses while the server runs | fixed, proven |
| 36 | `server.js` status, `public/app.js` | a held share is reported as held | fixed, proven (API); page checked by the held-share section of `test/e2e.py` |
| 37 | `server.js` request bodies | a body made of very many parts is refused before it is parsed | fixed, proven |

To reproduce a finding by hand, run its edit from `scripts/verify-findings.mjs` in your own copy and watch the test output.

## Accepted, not fixed
| Severity | Finding | Why |
|---|---|---|
| Medium | A distributed flood can occupy slots or fill the 500 MB store | needs an edge service; per-network limits are in place |
| Medium | Without `DATA_KEY` a stolen database is readable | allowed for local use; a warning is printed for an https deployment |
| Medium | Rolling back the whole disk or machine reverts the database and the ledger together | nothing on the same machine can notice; put `LEDGER_PATH` on another volume |
| Low | A locked database makes a request fail after about 6 s, and the process serves nothing else while it waits | SQLite calls are synchronous; only another process (backup, admin tool) can lock it |
| Low | One address shared by many people can be locked for a minute at a time by one of them | per-network limit kept; see docs/EXTERNAL_REVIEW.md area 2 |
| Low | Password hashing blocks the process for about 40 ms | limited per network; moving it off the main thread changes the order of limit checks and needs its own change |
| Low | Someone with a code can lock its password for 15 minutes | the alternative allows more guessing |
| Low | No malware scanning; not end to end | product decisions for the owner |
| Low | A crash between recording a single open and saving it loses that share | the safe direction |
| Low | Secret-scan matches in `server.js` and tests | reviewed: the code alphabet, field names and made-up test values |

## Checked and sound
Atomic one-time and open limits, atomic quota checks, parameterised SQL, fixed static file list, no outgoing requests, text-only rendering of shared content, uniform 404s, owner-only revoke and status, rate counters that survive restarts, expiry enforced on read, no caching of shares (service worker or HTTP).
