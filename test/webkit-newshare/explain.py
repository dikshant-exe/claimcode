# What can produce the one failure seen in CI, and what cannot. Each case does the same "New share" then
# fill('#items textarea') as test/e2e.py did, with one thing made to go wrong on purpose in the test browser only,
# and shows what Playwright then reports. It does not show what happened on 28 December, only which explanations fit.
import os, re, sys
from playwright.sync_api import sync_playwright

U = os.environ.get('BASE_URL', 'http://localhost:3300')
BROWSER = os.environ.get('BROWSER_NAME', 'chromium')
BUTTON = "[...document.querySelectorAll('#ticket button')].find(b => b.textContent === 'New share')"
CASES = {
    'nothing changed': '',
    'the press never reaches the button': "() => addEventListener('click', e => { if (e.target.textContent === 'New share') e.stopImmediatePropagation() }, true)",
    'the handler runs 2 seconds late': f"() => {{ const b = {BUTTON}, go = b.onclick; b.onclick = () => setTimeout(go, 2000) }}",
    'the page reloads instead': f"() => {{ {BUTTON}.onclick = () => location.reload() }}",
}
EXPECTED = {'nothing changed': 'filled', 'the press never reaches the button': 'old box, hidden',
            'the handler runs 2 seconds late': 'filled', 'the page reloads instead': 'filled'}
wrong = 0
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    for n, (name, fault) in enumerate(CASES.items()):
        page = browser.new_context(service_workers='block', extra_http_headers={'X-Forwarded-For': f'10.9.9.{n}'}).new_page()
        page.goto(U); page.fill('#items textarea', 'first'); page.click('#make'); page.wait_for_selector('#ticket output')
        old = page.eval_on_selector('#items textarea', 't => t.id')
        if fault: page.evaluate(fault)
        page.click('text=New share')
        try:
            page.locator('#items textarea').fill('second', timeout=6000)
            result = 'filled'; detail = page.eval_on_selector('#items textarea', 't => t.id')
        except Exception as e:
            found = re.search(r'resolved to <textarea id="(\w+)"', str(e)); detail = found[1] if found else '?'
            result = 'old box, hidden' if detail == old and 'not visible' in str(e) else 'other error'
        ok = result == EXPECTED[name]; wrong += not ok
        print(f'{"ok " if ok else "NOT"} {name}: box before {old}, then {result} ({detail})')
        page.context.close()
    print(f'{BROWSER} {browser.version}'); browser.close()
sys.exit(1 if wrong else 0)
