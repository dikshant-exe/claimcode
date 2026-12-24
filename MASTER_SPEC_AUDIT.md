# Master specification audit — Claimcode

Status: **initial source audit; not a completion report**  
Target branch: `beta`  
Source of truth: the owner's 1,414-line Universal Online Clipboard master directive, supplied 2026-12-24.

## Guardrails

- Preserve the existing `beta` history and current implementation. Do not restore an old archive over it.
- Do not modify or merge into `main` without explicit approval.
- The product remains clipboard-first: add content → generate code → share code → enter code → retrieve content.
- No mandatory accounts, device pairing, simultaneous sender/receiver presence, or AI features.
- Do not claim tests, visual inspections, deployments, or production checks unless actually run.
- The owner specified Taste as the only design skill. Taste was not available in the current ChatGPT tool/skill inventory during this audit; do not claim it was used or substitute another design skill without authorization.

## Verified from current beta source

| Area | Observed implementation | Evidence |
|---|---|---|
| Backend | Node.js HTTP server with built-in SQLite; single-instance design | `server.js`, `README.md` |
| Share creation | Persists text/file items, returns a 10-character code, owner token and expiry | `server.js` |
| Retrieval | Separate POST retrieval by code, optional password, expiry enforcement | `server.js` |
| Access controls | Hashed code and owner token, scrypt password hash, rate limits, quotas, one-time deletion | `server.js` |
| Share controls | Sender can revoke; status endpoint checks active shares | `server.js` |
| Limits | 30 items, 10 MB files/share, 14 MB request, 500 MB total, 1,000 shares, per-network quotas | `server.js`, `README.md` |
| Frontend | Send / Receive / History tabs; text areas, file input, paste, drag/drop, expiry, optional password, one-time share | `public/index.html`, `public/app.js` |
| File handling | Base64 file transport; raster image thumbnails; audio/video elements appear in styles and prior work plan; ZIP support is described in README | source and prior work plan; runtime verification still required |
| History | Browser-local history uses localStorage (not IndexedDB) | `public/app.js` |
| Design | Existing light/dark theme, responsive CSS, keyboard-accessible tabs and focus styling | `public/style.css`, `public/index.html` |
| Documentation | README describes actual limits, single-instance deployment and important security limitations | `README.md` |

## Gaps against the master directive

These are not assertions that every item is impossible; they are requirements not demonstrated by the source inspected so far.

### P0/P1 — core clipboard and sharing
- The current composer is primarily text areas plus file attachments. Dedicated URL/number/code item types and a purpose-built code editor are not demonstrated.
- No reorder control or explicit item-editing workflow was found in the inspected composer.
- Upload progress is implemented with XMLHttpRequest, but file bytes are first read into data URLs and JSON; streaming/chunked object uploads are not demonstrated.
- Backend storage is SQLite on local disk, not PostgreSQL plus S3-compatible object storage.
- Cross-browser, cross-network production retrieval remains dependent on a real deployed host and external verification.

### P2/P3 — local productivity and organization
- Current history is localStorage-based and limited; IndexedDB-backed local persistence is not demonstrated.
- Saved snippets, favorites, pins, restore, date grouping, local scratchpad mode and keyboard command menu are not demonstrated.
- Collections and collection-level organization are not demonstrated.
- My Shares currently appears as History, not a separately verified share-management workspace.

### P4 — file and media
- PDF preview is not demonstrated.
- Document/office preview is not demonstrated.
- Archive preview/extraction is not demonstrated.
- Malware scanning is absent according to README.
- File handling currently stores base64 payloads inside SQLite share JSON; object storage and streaming are not demonstrated.
- Do not advertise preview support for a format until it is implemented and tested.

### Platform, delivery and compliance
- PWA manifest, service worker, installability and offline shell are not demonstrated.
- Technical SEO artifacts (robots, sitemap, canonical and social metadata) are not demonstrated by the inspected homepage.
- A privacy/terms draft, API reference, threat model and full architecture documentation need verification.
- README states content is not encrypted at rest or end-to-end; do not imply otherwise.
- Rate limits are in memory and reset on restart; the existing work plan records this limitation.
- Existing work plan marks real-host HTTPS/load/mobile verification as blocked pending infrastructure.

### Quality and verification
- Existing work plan reports automated API/browser tests and CI, but this audit did not execute those tests.
- The latest live CI status was not independently checked in this audit.
- Visual screenshots were not captured or reviewed in this environment.
- Screen-reader/manual accessibility, real mobile devices, real Safari/Firefox, and production upload/retrieval remain unverified.
- A passing test suite does not establish that every master-spec acceptance criterion is met.

## Required execution order

1. Complete a source-level requirement-by-requirement reconciliation of all 29 master-spec sections, linking each requirement to code and tests.
2. Resolve architecture and operational blockers for durable production storage, database, quotas, expiry cleanup and file delivery before expanding secondary features.
3. Finish the complete P0/P1 composer and cross-browser code retrieval workflow.
4. Implement local scratchpad, IndexedDB history, search, saved snippets and collections only after core sharing is reliable.
5. Complete secure previews and file handling for explicitly supported formats.
6. Complete PWA, SEO, public documentation and legal drafts where appropriate.
7. Add/extend unit, integration, API, Playwright, responsive, accessibility and security tests.
8. Perform the Taste-led visual review across all screens, themes and mobile breakpoints once the actual Taste instructions are available.
9. Deploy the real backend, database and object storage; verify code creation/retrieval and file round trips in production.
10. Update this audit with evidence, test counts, CI links and explicit remaining blockers. Only then decide whether release criteria are met.

## Release rule

Do not call the product complete or production-ready until the master directive has been reconciled requirement by requirement, critical workflows pass in separate browser contexts, security and accessibility checks are documented, and the live deployment has been verified.