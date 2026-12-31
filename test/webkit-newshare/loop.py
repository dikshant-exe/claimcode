# Looks for the failure seen once in CI: after "New share", the text box stayed hidden. The log showed the box it
# found was still the old one, so the press never reached the page's code. This repeats create, "New share" and
# records what the page received. It never presses twice: a press with no effect is counted and reported.
import os, sys, time
from playwright.sync_api import sync_playwright

U = os.environ.get('BASE_URL', 'http://localhost:3300')
ROUNDS = int(os.environ.get('ROUNDS', '200'))
BROWSER = os.environ.get('BROWSER_NAME', 'webkit')
WATCH = """
  window.seen = [];
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click'])
    addEventListener(type, e => seen.push([type, e.target.tagName, (e.target.textContent || '').slice(0, 30), e.clientX, e.clientY]), true);
"""
STATE = """() => {
  const b = [...document.querySelectorAll('#ticket button')].find(b => b.textContent === 'New share'), r = b && b.getBoundingClientRect();
  return { composerHidden: document.querySelector('#composer').hidden, ticketHidden: document.querySelector('#ticket').hidden,
    boxes: [...document.querySelectorAll('#items textarea')].map(t => t.id), tab: document.querySelector('[aria-selected=true]')?.id,
    button: r && { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, scrollY, events: seen };
}"""

failures = 0; opened = 0; started = time.time()
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(); page = None
    # As in the failing run: a second window opens each open-once share before "New share" is pressed.
    other = browser.new_context(service_workers='block').new_page(); other.goto(U); other.click('#tab-receive')
    for n in range(ROUNDS):
        if n % 50 == 0:
            if page: page.context.close()
            context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
            context.add_init_script(WATCH); page = context.new_page(); page.goto(U)
        page.set_extra_http_headers({'X-Forwarded-For': f'10.{n >> 16 & 255}.{n >> 8 & 255}.{n & 255}'})
        page.locator('#items textarea').fill(f'round {n}')
        if n % 2: page.click('#once')
        page.click('#make'); page.wait_for_selector('#ticket output')
        if n % 2:
            code = page.inner_text('#ticket output')
            other.set_extra_http_headers({'X-Forwarded-For': f'11.{n >> 16 & 255}.{n >> 8 & 255}.{n & 255}'})
            if other.locator('#get').is_hidden(): other.click('text=Clear and open another')
            other.fill('#code', code); other.press('#code', 'Enter'); other.wait_for_selector('.got'); opened += 1
        before = page.evaluate(STATE); page.evaluate('seen.length = 0')
        page.click('text=New share')  # the same call as the test that failed
        try:
            page.wait_for_selector('#composer', state='visible', timeout=5000)
        except Exception:
            failures += 1
            print('NO EFFECT round', n, '\n before', before, '\n after', page.evaluate(STATE), flush=True)
            context.close(); page = None
            context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
            context.add_init_script(WATCH); page = context.new_page(); page.goto(U)
        if n % 500 == 499: print(n + 1, 'rounds,', failures, 'with no effect', flush=True)
    version = browser.version; browser.close()
print(f'{BROWSER} {version}: {ROUNDS} rounds, {failures} presses with no effect, {opened} shares opened in the second window, {time.time() - started:.0f}s')
sys.exit(1 if failures else 0)
