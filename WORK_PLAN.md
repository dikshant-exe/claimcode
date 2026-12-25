# Work plan

Sources, in order of authority: the owner's latest design brief (24 Dec, three references), the master specification (29 sections), `MASTER_SPEC_AUDIT.md`. A box is ticked only after it has been run and checked.

## A. Redesign (green and off-white, large centred send box)
- [ ] Colour and type system, light and dark
- [ ] Header and navigation; phone bottom bar
- [ ] Hero headline and one large centred sharing box (Send, Receive, Library, My shares)
- [ ] Composer: Text, Link, Code, Files, drop zone, settings, create button
- [ ] Created-share screen, receive screen, errors, empty states
- [ ] Recent shares (real ones from this browser only)
- [ ] How it works, features, limits and privacy, FAQ, footer
- [ ] About page (new), Privacy, Terms, 404
- [ ] Remove the rejected ten-cells styling

## B. Specification gaps that need no outside input
- [ ] SEO: canonical and sitemap entries for every public page (§18)
- [ ] "Most copied" sorting in the library (§9)
- [ ] Automatic upload retry that cannot create a duplicate share (§20)
- [ ] Database failure test (§19)

## C. Proof before pushing
- [ ] Unit tests, type check, browser tests, accessibility check
- [ ] Screenshots: phone, tablet, desktop, light and dark
- [ ] Commit, push to `beta`, CI on Chromium, Firefox and WebKit
- [ ] Audit and README updated with what was actually run

## Still open after this (not claimed as done)
Rich-text formatting (§6), context menus (§11), streaming or chunked uploads (§20), object storage and PostgreSQL (§13), manual screen reader pass (§17), real phones (§16).

## Blocked on the owner
Hosting, domain and deployment (§24, §28); storage decision; operator name, contact and licence.

## Rules
Work on `beta`; never change `main` or deploy without approval; never force-push; no invented claims or figures.
