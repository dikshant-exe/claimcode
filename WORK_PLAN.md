# Claimcode provisional work plan

> **This is not the original specification.** The original (about 600 lines) was not available in the
> conversation, uploads, repository or saved notes, and it has not been reconstructed. Requirements below
> come only from confirmed sources. If the original is recovered, reconcile every line of it with this
> file and mark added rows **S**.

## Sources
| Mark | Source |
|---|---|
| H | 235-line project handoff (includes earlier reported test results) |
| R | Redesign brief |
| C | Owner's follow-up messages about the work plan |
| D | README, source and tests in this repository |

## Status words
**Verified**: implemented and checked by the test or run named. **Partial**: implemented in part, or not
fully verified. **Todo**: not started. **Blocked**: needs something outside the repository.

## Milestones
| Milestone | Contents | Depends on | State |
|---|---|---|---|
| M0 | Provisional plan | none | done |
| M1 | Per-network limits, download cap, failure safety, clean stop | M0 | done |
| M2 | Performance with storage full | M1 | done |
| M3 | Media previews, Firefox and WebKit | M0 | done |
| M4 | Security headers, 404 page, service file, load script, deploy guide | M1, M2 | done in the repository |
| M5 | Real host: HTTPS, load, real devices | M4 and a server and domain | blocked |
| M6 | Design refinement | owner feedback | deferred by owner |
| M7 | Reconcile with original specification | the specification | blocked |

## Requirements

### Sharing
| ID | Src | Requirement and acceptance | Status | Evidence or gap |
|---|---|---|---|---|
| F1 | H D | Several text and file items, order and bytes kept | Verified | api.test, e2e |
| F2 | H R | Retrieve by code or link; a link never opens a share by itself | Verified | e2e |
| F3 | H D | 10 min, 1 h, 1 day, 7 days; expired shares never served; removed within a minute | Verified | api.test, ui-api.test, reliability.test |
| F4 | H D | Optional password, stored as salted scrypt | Verified | api.test, code review |
| F5 | H D | Open once: exactly one successful retrieval | Verified | api.test (concurrent), e2e |
| F6 | H | Revoke by sender only | Verified | api.test, e2e |
| F7 | H D | Downloads with sanitised names | Verified | api.test, regress.test, e2e |
| F8 | R | Several files at once as ZIP, non-English names kept | Verified | e2e: Python and unzip; not tried in Windows or macOS tools |
| F9 | H R | No accounts, subscriptions or AI | Verified | code review |
| F10 | R D | Existing links, API, database and local history stay usable | Verified | earlier API tests unchanged, limits.test migration, e2e old history |
| F11 | D | 10-character codes; codes and owner tokens stored hashed | Verified | code review, server.js |

### Interface
| ID | Src | Requirement and acceptance | Status | Evidence or gap |
|---|---|---|---|---|
| U1 | R | Landing page and design system, light and dark | Partial | built; owner calls it "okish" (M6) |
| U2 | R | Quick share, drag and drop, paste | Partial | e2e with simulated events; no manual OS drag or real paste |
| U3 | R | Rich previews | Partial | image, text, audio tested; video untested; no PDF preview |
| U4 | R | Copy link, copy code, QR, device share | Partial | QR decoded by software; share sheet stubbed |
| U5 | R | History with status, search, revoke | Verified | e2e, ui-api.test |
| U6 | R | Copy all text | Verified | e2e (clipboard read back in Chromium only) |
| U7 | R H | Empty, loading, success and error states | Verified | e2e |
| U8 | R | Useful mobile interactions | Partial | emulated touch; no real phone |
| U9 | R H | 320, 390, 768, 1280 px without overflow | Verified | e2e |
| U10 | R H | Keyboard use and accessibility | Partial | axe and keyboard checks; no screen reader |
| U11 | C | Works in Chromium, Firefox and WebKit | Verified | CI run 51384250533 on 50b4848, passed twice. Test engines only, not desktop Safari or Firefox by hand. Firefox paste event is simulated; its test may retry one page load (Mozilla bug 1706353, cause unconfirmed) |
| U12 | C | Friendly page for unknown addresses | Verified | ui-api.test, e2e |

### Limits and security
| ID | Src | Requirement and acceptance | Status | Evidence or gap |
|---|---|---|---|---|
| S1 | H | 30 items, 10 MB files, 14 MB request, 200,000 characters per text | Verified | regress.test, limits.test, e2e |
| S2 | H | 50 MB per network; 500 MB and 1,000 shares total; transactional | Verified | limits.test |
| S3 | H | 4 uploads (2 per network), 40 MB in progress, 30 s | Verified | limits.test |
| S4 | H | 8 downloads at once, 4 per network | Verified | limits.test, reliability.test |
| S5 | H | A few addresses cannot occupy all slots | Partial | two networks can still fill uploads or downloads |
| S6 | H | Several addresses cannot fill storage | Partial | IPv6 counted per /64; ten networks can still fill 500 MB |
| S7 | H | Cleanup and save failures are safe | Verified | reliability.test |
| S8 | D | 20 shares per 10 min and 10 failed retrievals per min per network; 20 wrong passwords per 15 min per share | Verified | api.test, regress.test, reliability.test |
| S9 | H | Server validation authoritative; bad input is not a 500 | Verified | regress.test |
| S10 | R | Shared content cannot run scripts | Verified | e2e |
| S11 | C | Browser security headers; no cross-site form posts | Verified | ui-api.test |
| S12 | H | Rate limits survive restart | Todo | accepted limitation for one instance |
| S13 | H | Encryption at rest, malware scanning | Todo | owner decision: design and running cost |
| S14 | H | No secrets or generated data in Git | Verified | tracked files reviewed |

### Performance, delivery, deployment
| ID | Src | Requirement and acceptance | Status | Evidence or gap |
|---|---|---|---|---|
| P1 | C | Responsive with storage full | Verified | 493 MB stored: small share 150-166 ms before, 2-4 ms after (test machine) |
| P2 | H | GitHub Actions passes | Verified | run 51384250533, three browser jobs, run twice |
| D1 | H | HTTPS reverse proxy with connection limits | Partial | nginx tested locally, self-signed certificate |
| D2 | C | Runs as a service and stops cleanly | Partial | stop tested; service file never started under systemd |
| D3 | H | Load test on the real host | Blocked | script ready; local run of 400 shares, no failures, 95th percentile under 35 ms |
| D4 | H | Real certificate, persistent disk, real phone check | Blocked | needs a server and domain |
| D5 | H | Single instance | Verified | documented design limit |
| D6 | D | Node 22.13+, nothing to install | Verified | CI, local runs |
| D7 | D | Data survives a killed process | Verified | limits.test |
| G1 | H C | Work on beta, keep history, no force-push, main untouched | Verified | git log, remote refs |

## Missing or unconfirmed
- Everything that appears only in the original specification.
- The README calls "Claimcode" a working name whose availability was never checked. Owner decision.
- Earlier README "not built" items (object storage, collections, PWA, SEO) are not confirmed requirements.
  History, ZIP and QR from that list are now built.

## Release rule
Do not call this a release candidate until D3 and D4 are done on a real host and
the original specification has been reconciled or the owner has accepted this plan in its place.
