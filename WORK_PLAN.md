# Work plan

Sources, in order of authority: the owner's latest design brief (24 Dec, three references), the master specification (29 sections), `MASTER_SPEC_AUDIT.md`. A box is ticked only after it has been run and checked.

## A. Redesign (green and off-white, large centred send box)
- [x] Colour and type system, light and dark
- [x] Header and navigation; phone bottom bar
- [x] Hero headline and one large centred sharing box (Send, Receive, Library, My shares)
- [x] Composer: Text, Link, Code, Files, drop zone, settings, create button
- [x] Created-share screen, receive screen, errors, empty states
- [x] Recent shares (real ones from this browser only)
- [x] How it works, features, limits and privacy, FAQ, footer
- [x] About page (new), Privacy, Terms, 404
- [x] Remove the rejected ten-cells styling

## B. Specification gaps that need no outside input
- [x] SEO: canonical and sitemap entries for every public page (§18)
- [x] "Most copied" sorting in the library (§9)
- [x] Automatic upload retry that cannot create a duplicate share (§20)
- [x] Database failure test (§19)

## C. Proof before pushing
- [x] Unit tests, type check, browser tests, accessibility check
- [x] Screenshots: phone, tablet, desktop, light and dark
- [x] Commit, push to `beta`, CI on Chromium, Firefox and WebKit
- [x] Audit and README updated with what was actually run

## D. Landing page, second pass (25 Dec)
- [x] Three concepts compared, green stage built, light and dark, new icons and social image
- [ ] Owner review

## Still open after this (not claimed as done)
Rich-text formatting (§6), context menus (§11), streaming or chunked uploads (§20), object storage and PostgreSQL (§13), manual screen reader pass (§17), real phones (§16).

## Blocked on the owner
Hosting, domain and deployment (§24, §28); storage decision; operator name, contact and licence.

## Rules
Work on `beta`; never change `main` or deploy without approval; never force-push; no invented claims or figures.
