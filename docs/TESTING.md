# Testing

- `npm test`: API, limits, restart, concurrency, regression and content type tests (`node --test`). `test/nginx.test.js` needs nginx and openssl and is skipped without them.
- Types: `npm ci && npx tsc -p jsconfig.json`
- Browser: `pip install -r requirements-test.txt && playwright install chromium`, start the server with a new `DB_PATH`, then `python test/e2e.py`. `BROWSER_NAME` picks chromium, firefox or webkit; `BASE_URL` points elsewhere. Accessibility rules run after `npm ci`.
- Crash points: `test/crash.test.js` kills a child process at every file and database step of each ledger change. It stands in for a crash, not a power cut.
- Still needing hardware: Safari on macOS and iOS (including whether it shows the blank page), real phone cameras for the QR code, screen readers.
- Failure drills: `node scripts/reliability.mjs` (add `FULL_DISK_DIR=<small tmpfs>` for a real full disk). Install rehearsal: [REHEARSAL.md](REHEARSAL.md).
- Load: `node scripts/load.mjs http://127.0.0.1:3000` against a throwaway database.

CI runs the type check, unit and API tests and the browser test in all three engines.

## Page-load timeouts in Firefox and WebKit

Both came from moving a new page to another process because of `Cross-Origin-Opener-Policy: same-origin`.

- Firefox 155: the page loads and runs, but Playwright is never told. About a third of fresh loads in the stress test (Mozilla bug 1706353). The browser tests turn the move off with a Firefox preference.
- WebKit 26.6 on Linux: the server answers, the browser reads the answer and never shows the page. 13 of 36,000 loads with the header, 0 of 24,000 without it ([WebKit bug 327297](https://bugs.webkit.org/show_bug.cgi?id=327297), open). The browser tests use `test/serve-without-coop.js`. Run that instead of `npm start` for WebKit.

The server still sends the header (why: SECURITY_ARCHITECTURE.md) and `test/ui-api.test.js` checks it. So the Firefox and WebKit page tests do not exercise its effect; Chromium's do.

`test/stress` repeats the page load and records what the driver, the page, the server and the sockets saw. The "Page load stress" and "Repeated browser tests" workflows run it and the whole suite many times.

`test/hardening.test.js` covers key rotation, slow readers, readiness, logs, configuration, backup. `test/restore.test.js` covers what a restore may and may not bring back. After changing test tools run `npm ci` and `npm audit`; Python tools are in `requirements-test.txt`.

Not covered by automation: real phones and cameras, Safari on Apple hardware, screen readers, a real host, and PDF rendering (only the hand-off to the browser viewer is checked).

## Intermittent browser failures seen on 28 December (CI run 52302039654)
Both passed when rerun and on the next push, so a passing rerun does not settle them.
- Firefox, draft after reload: the test slept 600 ms and assumed the draft was saved. It now waits for the stored draft, then reloads. A person who reloads within a second of typing on a slow device can lose those last words; unchanged.
- WebKit, composer not visible after "New share": see below.

## "New share" once had no effect in WebKit
**Cause unknown.** 28 December, CI run 52302039654, attempt 1, commit `d737496`, Playwright 1.63.0, WebKit 26.6. After `click('text=New share')`, filling `#items textarea` timed out: the box was `text7`, not visible. [Log excerpt](evidence/webkit-composer-2026-12-28.log).

What is established ([cases](evidence/webkit-composer-cases.txt), `test/webkit-newshare/explain.py`):
- `text7` was the box already on the page: replaying those steps in Chromium gives `text7` before the press and `text8` after it.
- So the button's handler did not clear the composer: it replaces the box as soon as it runs.
- Not a stale locator or a slow handler: with the handler 2 seconds late, Playwright moves on to the new box and fills it.
- Not a page reload: that gives a fresh `text1` which can be filled.
- A press that never reaches the button gives the logged error.

What is not established: why the press did not reach it. A lost input event in the browser or driver, and a press that landed elsewhere, are guesses that the log cannot separate.

Attempts to reproduce (`test/webkit-newshare/loop.py`, Playwright WebKit 26.6): 18,000 presses on 31 December, six shards of 3,000, none without effect ([summary](evidence/webkit-newshare-loop-2026-12-31.txt)). That loop used one window. The test prints the page state if it happens again and does not retry.
