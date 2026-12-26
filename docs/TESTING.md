# Testing

- `npm test`: API, limits, restart, concurrency, regression and content type tests (`node --test`).
- Types: `npm install --no-save --no-package-lock typescript@6.0.3 @types/node@22 && npx tsc -p jsconfig.json`
- Browser: `pip install playwright==1.63.0 zxing-cpp==2.3.0 pillow && playwright install chromium`, start the server with a new `DB_PATH`, then `python test/e2e.py`. `BROWSER_NAME` picks chromium, firefox or webkit; `BASE_URL` points elsewhere. Accessibility rules run when `axe-core@4.11.0` is installed.
- Load: `node scripts/load.mjs http://127.0.0.1:3000` against a throwaway database.

CI runs the type check, unit and API tests and the browser test in all three engines.

Not covered by automation: real phones and cameras, Safari on Apple hardware, screen readers, a real host, and PDF rendering (only the hand-off to the browser viewer is checked).
