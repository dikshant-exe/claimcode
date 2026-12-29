# Work plan

Current focus (owner brief, 27 Dec): security, reliability and operations milestone, on `beta`; see SECURITY_AUDIT.md. UI and UX work is postponed: FUTURE_UI_UX_ROADMAP.md. The design is frozen.

## Open
- [x] Intermittent page-load timeouts in Firefox and WebKit on CI: browser automation defects set off by Cross-Origin-Opener-Policy (docs/TESTING.md)
- [x] Keep that header (docs/SECURITY_ARCHITECTURE.md); revisit if Safari shows the fault
- [ ] Screen reader pass, real phones, Safari on Apple hardware
- [ ] Deployment (needs hosting and approval), then checks on a real host
- [ ] Operator name, contact, licence and security contact

- [x] Crash at every ledger step; safe restore command; flood limits and readiness alerts (29 Dec)
- [ ] Explain the WebKit "composer not visible" failure if it recurs (docs/TESTING.md)
- [ ] Edge WAF/DDoS service, log shipping and alert delivery
- [x] Install and recovery rehearsed on a throwaway virtual machine (docs/REHEARSAL.md, level A)
- [ ] Rehearse install and recovery on a real host (level B)
- [x] Second-pass review of the ledger by a separate agent of the same model
- [ ] Independent security test by someone else
- [ ] Consider moving password hashing off the main thread

## Rules
Work on `beta`; never change `main` or deploy without approval; never force-push; no invented claims or figures.
