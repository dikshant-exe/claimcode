# Work plan

Current focus (owner brief, 27 Dec): security, reliability and operations milestone, on `beta`; see SECURITY_AUDIT.md. UI and UX work is postponed: FUTURE_UI_UX_ROADMAP.md. The design is frozen.

## Open
- [x] Intermittent page-load timeouts in Firefox and WebKit on CI: browser automation defects set off by Cross-Origin-Opener-Policy (docs/TESTING.md)
- [ ] Decide whether to keep that header: the WebKit fault may also reach real Linux WebKit users
- [ ] Screen reader pass, real phones, Safari on Apple hardware
- [ ] Deployment (needs hosting and approval), then checks on a real host
- [ ] Operator name, contact, licence and security contact

- [ ] Edge WAF/DDoS service, log shipping and alert delivery
- [x] Install and recovery rehearsed on a throwaway virtual machine (docs/REHEARSAL.md, level A)
- [ ] Rehearse install and recovery on a real host (level B)
- [ ] Independent re-check of the last ledger fixes, and an independent security test
- [ ] Consider moving password hashing off the main thread

## Rules
Work on `beta`; never change `main` or deploy without approval; never force-push; no invented claims or figures.
