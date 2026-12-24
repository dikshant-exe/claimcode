# Work plan

Source of requirements: the owner's master specification. Section-by-section status is in `MASTER_SPEC_AUDIT.md`.

## Done
Core sharing; composer with types, code editor, reorder and preview; open limits; local library, drafts, collections; command menu and shortcuts; file previews, PDF hand-off and ZIP; installable offline shell; SEO; documentation and legal drafts; CI on Chromium, Firefox and WebKit.

## Next, needs no outside input
1. "Most copied" sorting in the library.
2. Automatic retry for failed uploads without creating duplicate shares (needs an idempotency key).
3. Inject database failures in tests.
4. Manual screen reader pass (needs a person or device).

## Blocked on the owner
Hosting, domain and deployment approval; storage architecture decision; operator details and licence; checks on real phones.

## Rules
Work on `beta`; never change `main` or deploy without approval; never force-push.
