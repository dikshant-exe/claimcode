# Claimcode work plan

## Source of requirements
**The original specification (about 600 lines) is missing.** It was not in the conversation, the uploaded files, the repository or saved notes. This plan is built only from:

- **H**: the 235-line project handoff
- **R**: the redesign brief
- **C**: the follow-up asking for this plan

It may omit requirements. When the original specification is available, check every line of it against this file and add rows marked **S**.

## Status words
- **Verified**: implemented, and checked by a test or run named in Evidence.
- **Partial**: implemented in part, or implemented but not fully verified.
- **Todo**: not started.
- **Blocked**: needs something outside the repository.

## Milestones and dependencies
| Milestone | Contents | Depends on |
|---|---|---|
| M0 | This plan | none |
| M1 | Security and reliability gaps | M0 |
| M2 | Performance with storage full | M1 |
| M3 | Previews, Firefox and WebKit | M0 |
| M4 | Deployment files, load script | M1, M2 |
| M5 | Real host: HTTPS, load, devices | M4, and a server and domain from the owner |
| Later | Design refinement (owner has asked to defer it) | owner feedback |

## Requirements

### Sharing (H, R)
| ID | Requirement and acceptance | Status | Evidence / gap |
|---|---|---|---|
| F1 | Several text and file items in one share, order and bytes kept | Verified | api.test, e2e |
| F2 | Retrieve by code or link; a link never opens a share by itself | Verified | e2e |
| F3 | Expiry choices; expired shares are never served | Verified | api.test, ui-api.test |
| F4 | Optional password, limited guessing | Verified | api.test, regress.test |
| F5 | Open once: exactly one successful retrieval | Verified | api.test (concurrent), e2e |
| F6 | Revoke by sender only | Verified | api.test, e2e |
| F7 | Downloads with sanitised names | Verified | api.test, regress.test, e2e |
| F8 | Several files at once (ZIP) | Partial | e2e opens it with Python; not tried in OS unzip tools |
| F9 | No accounts, subscriptions or AI features | Verified | code review |
| F10 | Existing links and API stay compatible | Verified | earlier API tests unchanged; e2e loads old history |

### Interface (R)
| ID | Requirement and acceptance | Status | Evidence / gap |
|---|---|---|---|
| U1 | Landing page and consistent design system, light and dark | Partial | built; owner calls it "okish", refinement deferred |
| U2 | Quick-share workspace, drag and drop, paste | Verified | e2e (synthetic drop and paste events) |
| U3 | Rich file previews | Partial | images and text only |
| U4 | Ticket with copy link, copy code, QR | Partial | QR decoded by software, not by a phone camera |
| U5 | Recent shares with status, revoke, search | Verified | e2e, ui-api.test |
| U6 | Copy all text | Verified | e2e (Chromium) |
| U7 | Empty, loading, success and error states | Verified | e2e |
| U8 | Useful mobile interactions | Partial | native share button untested; no real phone |
| U9 | Desktop, tablet and mobile layouts, no overflow | Verified | e2e at 320, 390, 768, 1280 |
| U10 | Keyboard use and accessibility | Partial | axe and keyboard checks; no screen reader test |
| U11 | Works beyond Chromium | Todo | |

### Limits and security (H)
| ID | Requirement and acceptance | Status | Evidence / gap |
|---|---|---|---|
| S1 | 30 items, 10 MB files, 14 MB request per share | Verified | regress.test, e2e, limits.test |
| S2 | 50 MB per address, 500 MB and 1,000 shares total, transactional | Verified | limits.test |
| S3 | 4 uploads (2 per address), 40 MB in progress, 30 s | Verified | limits.test |
| S4 | 8 downloads at once | Verified | limits.test |
| S5 | A few addresses cannot occupy all slots | Partial | uploads 2 and downloads 4 per network (reliability.test); two networks can still fill uploads |
| S6 | Several addresses cannot fill storage | Partial | per-network cap, IPv6 counted per /64 (reliability.test); ten networks can still fill 500 MB |
| S7 | Cleanup and save failures are safe | Verified | reliability.test: failed cleanup, failed open-once delete, failed save |
| S8 | Server validation is authoritative; bad input is not a 500 | Verified | regress.test |
| S9 | No script injection from shared content | Verified | e2e |
| S10 | Rate limits survive restart | Todo | accepted limitation for one instance unless the owner wants it |
| S11 | Encryption at rest and malware scanning | Todo | owner decision: both need design and running cost |
| S12 | No secrets or generated data in Git | Verified | tracked files reviewed |

### Performance, delivery and deployment (H, C)
| ID | Requirement and acceptance | Status | Evidence / gap |
|---|---|---|---|
| P1 | Server stays responsive with storage full | Verified | with 493 MB stored, a small share took 150-166 ms before and 2-4 ms after on the test machine; reliability.test checks the query plans |
| P2 | GitHub Actions passes on the repository | Verified | run on bc4c89a |
| D1 | HTTPS reverse proxy with connection limits | Partial | nginx tested locally with a self-signed certificate |
| D2 | Runs as a service and stops cleanly | Partial | clean stop verified (reliability.test); service file comes in M4 |
| D3 | Load test on the real host | Blocked | no host |
| D4 | Real certificate, persistent disk, real phone check | Blocked | no host or domain |
| D5 | Single instance | Verified | documented design limit |
| G1 | Work on beta, keep history, never force-push, leave main alone | Verified | git log, remote refs |

## Release rule
Do not call this a release candidate until U11, S7, P1 and D2 are Verified, D3 and D4 are done on a real host, and the original specification has been checked.
