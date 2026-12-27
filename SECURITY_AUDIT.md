# Security and reliability audit

27 December 2026, from reading the source on `beta` at `dca5a24`, by the same assistant that wrote much of it. It is not an independent audit or penetration test.

No critical or high-severity weakness was found.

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

## Accepted, not fixed
| Severity | Finding | Why |
|---|---|---|
| Medium | A distributed flood can occupy slots or fill the 500 MB store | needs an edge service; per-network limits are in place |
| Medium | Without `DATA_KEY` a stolen database is readable | allowed for local use; a warning is printed for an https deployment |
| Medium | Restoring a backup revives revoked and opened shares | inherent; documented, backups not recommended |
| Low | Password hashing blocks the process for about 40 ms | limited per network; moving it off the main thread changes the order of limit checks and needs its own change |
| Low | Someone with a code can lock its password for 15 minutes | the alternative allows more guessing |
| Low | No malware scanning; not end to end | product decisions for the owner |
| Low | `pillow` 13.0.0 has CVE-2026-137940 | test tool only, the affected function (ImageMath) is not used, and no fixed release was on PyPI |
| Low | Secret-scan matches in `server.js` and tests | reviewed: the code alphabet, field names and made-up test values |

## Checked and sound
Atomic one-time and open limits, atomic quota checks, parameterised SQL, fixed static file list, no outgoing requests, text-only rendering of shared content, uniform 404s, owner-only revoke and status, rate counters that survive restarts, expiry enforced on read, no caching of shares (service worker or HTTP).
