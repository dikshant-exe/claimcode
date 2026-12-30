# Claimcode (working name; availability not checked)

Move text, links, code and files between devices with a short code or QR. No account.

- Send up to 30 items (10 MB of files) with an expiry, password, single open or open limit.
- Open with the code on any device; copy, preview, download one or all as ZIP.
- A browser-only library with search, pins, favorites, collections and a saved draft.
- Command menu, keyboard shortcuts, light and dark themes, installable.
- Pages for features, help and settings, including deleting everything kept in the browser.

## Run

Node 22.13 or later (use 22.24.0 or a later security release in production). Nothing to install.

    npm start   # http://localhost:3000
    npm test

Settings are listed in `.env.example`.

## Read this before using it
Content is encrypted at rest only when `DATA_KEY` is set, it is **never** end-to-end encrypted, and files are not scanned. There is no HTTPS of its own, and only one instance can run. It has not been deployed or checked on a real host.

## Documentation
- [For an external reviewer](docs/EXTERNAL_REVIEW.md)
[Design](docs/DESIGN.md) · [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Security](SECURITY.md) · [Operations](docs/OPERATIONS.md) · [Testing](docs/TESTING.md) · [Deployment](deploy/README.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Contributing](CONTRIBUTING.md) · [Status against the specification](MASTER_SPEC_AUDIT.md)

Privacy and terms drafts are served at `/privacy` and `/terms`.

Bundled third-party files: `public/vendor/qrcode.js` (qrcode-generator 1.4.4, MIT) and two fonts in `public/fonts` (SIL OFL, licences alongside). No licence has been chosen for this project.
