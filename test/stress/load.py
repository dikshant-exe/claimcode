# Loads the home page in a fresh context many times, the step that times out now and then in the browser tests.
# Same timeout as the tests. Every failure records what the page and the driver each saw.
import json, os, sys, time
from playwright.sync_api import sync_playwright

BROWSER = os.environ.get('BROWSER_NAME', 'chromium'); N = int(os.environ.get('LOADS', '200')); TRACE = os.environ.get('TRACE') == '1'
FF_PREF = os.environ.get('FF_PREF') == '1'; TOUCH = os.environ.get('TOUCH') == '1'
OUT = 'stress-out'; os.makedirs(OUT, exist_ok=True)
STATE = """() => JSON.stringify({ready: document.readyState, url: location.href, app: typeof show, now: Math.round(performance.now()),
  nav: (n => n && {dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), type: n.type})(performance.getEntriesByType('navigation')[0])})"""
failures = 0
with sync_playwright() as p:
    prefs = {'firefox_user_prefs': {'browser.tabs.remote.useCrossOriginOpenerPolicy': False}} if FF_PREF else {}
    browser = getattr(p, BROWSER).launch(**prefs); print('version', browser.version, flush=True); start = time.time()
    for i in range(N):
        c = browser.new_context(service_workers='block', **({'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True} if TOUCH else {})); log = []; t0 = time.time()
        if TRACE: c.tracing.start(snapshots=True)
        g = c.new_page(); note = lambda *x: log.append((round(time.time() - t0, 2), *x))
        g.on('request', lambda r: note('sent', r.url)); g.on('requestfinished', lambda r: note('done', r.url))
        g.on('requestfailed', lambda r: note('failed', r.url, str(r.failure)))
        g.on('console', lambda m: note('console', m.type, m.text)); g.on('pageerror', lambda e: note('pageerror', str(e)))
        g.on('framenavigated', lambda f: note('navigated', f.url)); g.on('domcontentloaded', lambda _: note('dcl')); g.on('load', lambda _: note('load'))
        failed = False
        try: g.goto('http://localhost:3000/', timeout=30000)
        except Exception as e:
            failed = True; failures += 1
            print(f'FAIL {i}', str(e).splitlines()[0], flush=True); print('  driver events', json.dumps(log), flush=True)
            try: print('  page state', g.wait_for_function(STATE, timeout=10000).json_value(), flush=True)
            except Exception as again: print('  page state unavailable:', str(again).splitlines()[0], flush=True)
            try: g.screenshot(path=f'{OUT}/{i}.png', timeout=10000)
            except Exception as again: print('  screenshot unavailable:', str(again).splitlines()[0], flush=True)
        if TRACE: c.tracing.stop(path=f'{OUT}/{i}.zip') if failed else c.tracing.stop()
        c.close()
    print(f'RESULT {BROWSER} NO_COOP={os.environ.get("NO_COOP", "0")} trace={int(TRACE)} ff_pref={int(FF_PREF)} touch={int(TOUCH)} loads={N} failures={failures} seconds={round(time.time() - start)}')
sys.exit(1 if failures else 0)
