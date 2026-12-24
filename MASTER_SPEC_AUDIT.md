# Master specification audit

Updated 2026-12-24 against the owner's master specification (29 sections; the file itself is not in the repository). This replaces the initial source-only audit (commit c8f1d37). **The product is not complete: it is not deployed, and the storage architecture differs from the specification.**

Status: **Done** = implemented and covered by an automated test or a stated check. **Partial**, **Not done**, **Blocked** (needs the owner or outside infrastructure).

| § | Requirement | Status | Evidence and gaps |
|---|---|---|---|
| 1 | Code-based sharing, no pairing or account, sender may leave | Done locally | e2e scenarios close the sender before opening. Never run across real networks or countries |
| 2 | Priority order | Done | P0/P1 built before library and files |
| 3 | Research and skills | Partial | Reference site read; Taste skill followed for design. No testing skill exists in the environment used, so standard practice was applied. Competitor research was shallow |
| 4 | Brand and design | Partial | "Claim ticket" identity, logo, icons, social image, light and dark. Own palette instead of the suggested indigo. Name conflict: web search only, no trademark or domain check |
| 5 | Homepage | Done | Composer and retrieval first; how it works, types, privacy, FAQ, recent local clips, shortcuts |
| 6 | Content types and composer | Partial | Types detected and overridable, code editor, reorder, preview, clear, paste, drop. No formatted (rich) text |
| 6 | Local history | Done | IndexedDB library: search, filters, pin, favorite, delete, restore, date groups, clear, saved, collections, export. e2e "library" block |
| 7 | Sharing engine | Partial | Secure hashed codes, expiry, password, once (atomic), open limit (atomic), revoke, QR, link. Files are in SQLite, **not object storage** |
| 8 | Multi-item shares | Done | Order kept, copy, copy all text, per-file download, ZIP |
| 9 | Everyday features | Partial | Scratchpad, notes, pins, favorites, collections, duplicate detection, command menu, shortcuts, share expiry status. No "frequently used" sorting; saved notes serve as templates |
| 10 | Files and media | Partial | Image, audio, video, text preview; PDF handed to the browser viewer (rendering not testable headless); no document or archive preview, stated in the page |
| 11 | Daily-use interface | Partial | Send, Receive, Library, My shares. No context menus; tooltips only on icon buttons |
| 12 | No AI | Done | No AI code, keys or dependencies |
| 13 | Architecture | Partial | Node + SQLite, plain JS with checkJs. Not React/TypeScript/PostgreSQL/S3. Reasons and limits in docs/ARCHITECTURE.md; **owner to accept or ask for migration** |
| 14 | Security | Partial | See docs/SECURITY.md. No encryption at rest, no malware scanning, HTTPS depends on the proxy |
| 15 | Themes | Done | System preference, saved choice, axe contrast in both |
| 16 | Responsive | Done in emulation | Overflow checks from 320px. No real phone |
| 17 | Accessibility | Partial | axe and keyboard tests pass. No screen reader session, so WCAG 2.2 AA is not claimed |
| 18 | SEO | Done, needs PUBLIC_URL | Titles, descriptions, canonical, Open Graph, sitemap, robots, structured data |
| 19 | Testing | Partial | Numbered scenarios 1-20 covered across e2e and API tests. No object storage exists to fail; database failure is not injected. Visual review was by screenshot, by the author only |
| 20 | Performance and reliability | Partial | Lab run (Chromium, throttled, localhost): LCP 0.72 s, layout shift 0.008, about 210 KB, 12 requests. INP and memory not measured. No streaming or chunked upload; retry is a button, not automatic |
| 21 | PWA | Done | Manifest, icons, offline shell (offline reload tested in Chromium only). Install not tried on a device |
| 22 | Documentation | Done | README, docs/, CONTRIBUTING, .env.example, privacy and terms drafts. No project licence or security contact |
| 23 | GitHub | Partial | CI on three engines, type check, CodeQL, Dependabot for actions. No separate lint tool. Work is on `beta`; `main` is untouched |
| 24 | Deployment | **Blocked** | Needs a server, domain and approval. deploy/ is untested on a real host |
| 25 | Phases | Partial | Followed up to documentation; release not reached |
| 26 | Design review | Partial | Author's screenshot passes only; owner's judgement pending |
| 27 | Engineering rules | Done | No placeholders or force pushes |
| 28 | Acceptance | **Not met** | Deployment is not verified; cross-network retrieval unproven |
| 29 | Final report | Not yet | Due when 28 is met |

## Needs the owner
1. Hosting and domain, and approval to deploy.
2. Whether to keep SQLite or move to PostgreSQL and object storage (needs accounts and has running costs).
3. Operator name and contact for the legal pages, and a licence.
4. Whether to add the specification file to this public repository.
