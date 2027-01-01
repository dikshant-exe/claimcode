# How can a press be reported as done and still not reach "New share"? Each case repeats "create, then
# click('text=New share')" while one thing happens to the page, and records what the page received. The app is
# not changed: the disturbance is added by this script in the test browser only.
#   BROWSER_NAME=chromium|firefox|webkit python3 test/input-delivery/delivery.py   (server: node test/webkit-newshare/serve.js)
import json, os
from playwright.sync_api import sync_playwright

U = os.environ.get('BASE_URL', 'http://localhost:3300')
BROWSER = os.environ.get('BROWSER_NAME', 'chromium')
REPEAT = int(os.environ.get('REPEAT', '20'))
# DEVICE='Pixel 7' or 'iPhone 14' presses with a finger on that device's screen size. It is emulation in a desktop
# engine, not a phone.
DEVICE = os.environ.get('DEVICE')
BUTTON = "[...document.querySelectorAll('#ticket button')].find(b => b.textContent === 'New share')"
WATCH = """() => { window.seen = []; for (const type of ['touchstart','touchend','pointerdown','mousedown','pointerup','mouseup','click','scrollend'])
  addEventListener(type, e => seen.push(type === 'scrollend' ? type : type + ':' + (e.target.textContent === 'New share' ? 'button' : (e.target.id || e.target.tagName))), true) }"""
# "on mousedown" cases run once, on the next mousedown anywhere.
ON_DOWN = "() => addEventListener('mousedown', () => {{ {0} }}, {{capture: true, once: true}})"
CASES = {
    'nothing happens': None,
    'a smooth scroll is still running': "() => { scrollTo({top: 0, behavior: 'instant'}); scrollTo({top: document.body.scrollHeight, behavior: 'smooth'}) }",
    'a smooth scroll the other way is running': "() => { scrollTo({top: document.body.scrollHeight, behavior: 'instant'}); scrollTo({top: 0, behavior: 'smooth'}) }",
    'button moves on mousedown': ON_DOWN.format(f"{BUTTON}.style.transform = 'translateY(80px)'"),
    'content appears above on mousedown': ON_DOWN.format("const d = document.createElement('div'); d.style.height = '120px'; document.querySelector('#ticket').prepend(d)"),
    'page scrolls on mousedown': ON_DOWN.format("scrollBy({top: -200, behavior: 'instant'})"),
    'something covers the button on mousedown': ON_DOWN.format("const d = document.createElement('div'); d.id = 'cover'; d.style.cssText = 'position:fixed;inset:0;z-index:99'; document.body.append(d)"),
    'button is replaced on mousedown': ON_DOWN.format(f"const b = {BUTTON}; b.replaceWith(b.cloneNode(true))"),
}
results = {}
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(); n = 0
    screen = p.devices[DEVICE] if DEVICE else {'viewport': {'width': 1280, 'height': 900}}
    for name, disturb in CASES.items():
        tally = {}; example = None
        for _ in range(REPEAT):
            n += 1
            context = browser.new_context(**{k: v for k, v in screen.items() if k != 'default_browser_type'}, service_workers='block',
                                          extra_http_headers={'X-Forwarded-For': f'10.7.{n >> 8}.{n & 255}'})
            page = context.new_page(); page.goto(U)
            page.fill('#items textarea', 'x'); page.click('#make'); page.wait_for_selector('#ticket output')
            old = page.eval_on_selector('#items textarea', 't => t.id')
            below = page.evaluate(f"{BUTTON}.getBoundingClientRect().top > innerHeight")
            page.evaluate(WATCH)
            if disturb: page.evaluate(disturb)
            try:
                (page.tap if DEVICE else page.click)('text=New share', timeout=5000)
            except Exception:
                outcome = 'click() reported a failure'
            else:
                try:
                    page.locator('#composer').wait_for(state='visible', timeout=2000); outcome = 'worked'
                except Exception:
                    now = page.eval_on_selector('#items textarea', 't => t.id')
                    outcome = 'LOST: click() succeeded, old box still hidden' if now == old else 'other'
            tally[outcome] = tally.get(outcome, 0) + 1
            if outcome != 'worked' and not example: example = page.evaluate('seen')
            context.close()
        results[name] = tally
        print(f'{name}: {json.dumps(tally)} (button started below the window: {below})' + (f'\n    page received: {example}' if example else ''), flush=True)
    print(f'{BROWSER} {browser.version}{", emulating " + DEVICE if DEVICE else ""}, {REPEAT} times each'); browser.close()
raise SystemExit(0 if results['nothing happens'] == {'worked': REPEAT} else 1)
