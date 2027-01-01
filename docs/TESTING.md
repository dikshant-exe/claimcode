# Testing

- `npm test`: API, limits, restart, concurrency, regression and content type tests (`node --test`). `test/nginx.test.js` needs nginx and openssl and is skipped without them.
- Types: `npm ci && npx tsc -p jsconfig.json`
- Browser: `pip install -r requirements-test.txt && playwright install chromium`, start the server with a new `DB_PATH`, then `python test/e2e.py`. `BROWSER_NAME` picks chromium, firefox or webkit; `BASE_URL` points elsewhere. Accessibility rules run after `npm ci`.
- Crash points: `test/crash.test.js` kills a child process at every file and database step of each ledger change. It stands in for a crash, not a power cut.
- Still needing hardware: Safari on macOS and iOS (including whether it shows the blank page), real phone cameras for the QR code, screen readers.
- Failure drills: `node scripts/reliability.mjs` (add `FULL_DISK_DIR=<small tmpfs>` for a real full disk). Install rehearsal: [REHEARSAL.md](REHEARSAL.md).
- Protections with no finding behind them: `node scripts/verify-protections.mjs` removes 53 one at a time and runs the suite (by hand, about 20 minutes). On 1 January 2027 it showed 15 that nothing noticed; `test/protections.test.js` now covers 13. The other two (unknown paths kept out of logs, the idle download timeout) have no test. [Results](evidence/protections-2027-01-01.txt).
- Cost of a hostile request: `node scripts/measure-request-cost.mjs` and `scripts/measure-request-flood.mjs` ([results](evidence/request-cost-2027-01-01.txt)).
- Load: `node scripts/load.mjs http://127.0.0.1:3000` against a throwaway database.

CI runs the type check, unit and API tests and the browser test in all three engines.

## Page-load timeouts in Firefox and WebKit

Both came from moving a new page to another process because of `Cross-Origin-Opener-Policy: same-origin`.

- Firefox 155: the page loads and runs, but Playwright is never told. About a third of fresh loads in the stress test (Mozilla bug 1706353). The browser tests turn the move off with a Firefox preference.
- WebKit 26.6 on Linux: the server answers, the browser reads the answer and never shows the page. 13 of 36,000 loads with the header, 0 of 24,000 without it ([WebKit bug 327297](https://bugs.webkit.org/show_bug.cgi?id=327297), open). The application is not needed: a tiny page from Python's own server stalled 4 times in 20,000 loads with the header and 0 times in 20,000 without it (1 January 2027, [results](evidence/blank-page-control-2027-01-01.txt), `test/input-delivery/blank.py`). In each stall the driver saw the request and nothing after it, and the page stayed on `about:blank`. A second run the same day stalled 6 times in 20,000 with the header and 0 in 20,000 without ([results](evidence/blank-page-control-2-2027-01-01.txt)). The browser tests use `test/serve-without-coop.js`. Run that instead of `npm start` for WebKit.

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

What is established ([cases](evidence/webkit-composer-cases.txt), `test/webkit-newshare/explain.py`, same outcomes in Chromium and Playwright WebKit):
- `text7` was the box already on the page: replaying those steps in Chromium gives `text7` before the press and `text8` after it.
- So the button's handler did not clear the composer: it replaces the box as soon as it runs.
- Not a stale locator or a slow handler: with the handler 2 seconds late, Playwright moves on to the new box and fills it.
- Not a page reload: that gives a fresh `text1` which can be filled.
- A press that never reaches the button gives the logged error.

What is not established: why the press did not reach it. A lost input event in the browser or driver, and a press that landed elsewhere, are guesses that the log cannot separate.

Attempts to reproduce (`test/webkit-newshare/loop.py`, Playwright WebKit 26.6, 31 December, [summary](evidence/webkit-newshare-loop-2026-12-31.txt)). No press was without effect.

| Run | Commit | Loop | Presses |
| --- | --- | --- | --- |
| 52914921320 | `50a1efd` | one window, 6 shards of 3,000 | 18,000 |
| 52954921135 | `1a420ad` | plus a second window opening 750 shares per shard; 5 shards of 1,500 (the sixth stopped on a script error before its loop) | 7,500 |
| 52955396680 | `8de9de2` | the same, 6 shards | 9,000 |

It is still not the failing run: that one had a long session behind it and ran on 28 December's runner image. The test prints the page state if it happens again and does not retry.

Ways a press can be lost (`test/input-delivery/delivery.py`, 1 January 2027, [results](evidence/input-delivery-2027-01-01.txt)). The test adds one disturbance and presses "New share" 100 times per case. Chromium, Firefox and WebKit gave the same outcomes. The button started below the window in every case, so the driver had to scroll first.

| Added by the test | Outcome |
| --- | --- |
| nothing; a smooth scroll running (either way); content appearing above on mouse down | press worked |
| the button moving, the page scrolling, or something covering the button on mouse down | lost, and `click()` still reports success |
| the button being replaced on mouse down | lost: no click event at all |

Touch on emulated `Pixel 7` (Chromium) and `iPhone 14` (WebKit) screens gave the same outcomes ([results](evidence/input-delivery-touch-2027-01-01.txt)); emulation is not a phone.

The lost cases leave what the log showed: the old box still there. This shows how it **can** happen, not how it **did**. No such disturbance has been found in the application. The run's page events were not recorded, so the log cannot be matched to a case.
