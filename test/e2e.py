import ssl, urllib.request
# Browser tests. Needs: pip install -r requirements-test.txt, and a fresh server (npm start).
# Accessibility checks also run when axe-core is installed (npm ci).
# The server allows 20 new shares per 10 minutes per address, so restart it between runs.
import io, json, os, re, shutil, subprocess, sys, tempfile, wave, zipfile, struct, zlib
import zxingcpp
from playwright.sync_api import sync_playwright, expect

U = os.environ.get('BASE_URL', 'http://localhost:3000')
AXE = 'node_modules/axe-core/axe.min.js'
AXE = open(AXE).read() if os.path.exists(AXE) else None
# PNGs are written and read here with the standard library, so the tests need no image package.
def png_chunk(kind, data): return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
PNG = b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', struct.pack('>IIBBBBB', 40, 24, 8, 2, 0, 0, 0)) + png_chunk(b'IDAT', zlib.compress((b'\0' + b'\xcc\x33\x33' * 40) * 24)) + png_chunk(b'IEND', b'')

def grey(png):
    """An 8-bit, non-interlaced RGB or RGBA screenshot as a grey image the barcode reader accepts."""
    at, data = 8, b''
    while at < len(png):
        size, kind = struct.unpack('>I4s', png[at:at + 8]); body = png[at + 8:at + 8 + size]; at += 12 + size
        if kind == b'IHDR': w, h, depth, colour, _, _, interlace = struct.unpack('>IIBBBBB', body); assert depth == 8 and colour in (2, 6) and not interlace, body
        if kind == b'IDAT': data += body
    n = 3 if colour == 2 else 4; raw = zlib.decompress(data); previous = bytearray(w * n); out = bytearray()
    for y in range(h):
        kind, row = raw[y * (w * n + 1)], bytearray(raw[y * (w * n + 1) + 1:(y + 1) * (w * n + 1)])
        for i in range(w * n):
            a = row[i - n] if i >= n else 0; b = previous[i]; c = previous[i - n] if i >= n else 0
            if kind == 1: row[i] = (row[i] + a) & 255
            elif kind == 2: row[i] = (row[i] + b) & 255
            elif kind == 3: row[i] = (row[i] + (a + b) // 2) & 255
            elif kind == 4: p = a + b - c; row[i] = (row[i] + min((a, b, c), key=lambda v: abs(p - v))) & 255
        previous = row; out += bytes((row[i] * 299 + row[i + 1] * 587 + row[i + 2] * 114) // 1000 for i in range(0, w * n, n))
    return memoryview(bytes(out)).cast('B', (h, w))
CSV = b'a,b\n1,2\n'
BROWSER = os.environ.get('BROWSER_NAME', 'chromium')
wav = io.BytesIO()
with wave.open(wav, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b'\0\0' * 4000)
WAV = wav.getvalue()
def f(name, data, mime='text/plain'): return {'name': name, 'mimeType': mime, 'buffer': data}

# Automated Firefox can lose a navigation that moves to a new process because of Cross-Origin-Opener-Policy: the
# page loads, but Playwright is never told (test/stress measures it). This stops the move in the test browser only.
# The server still sends the header, and test/ui-api.test.js checks that it does.
LAUNCH = {'firefox_user_prefs': {'browser.tabs.remote.useCrossOriginOpenerPolicy': False}} if BROWSER == 'firefox' else {}

# Only Chromium lets a test read the clipboard back.
CLIPBOARD = BROWSER == 'chromium' and U.startswith('http://localhost')

with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
    def context(w=1280, scheme='light', **kw):
        c = browser.new_context(viewport={'width': w, 'height': 900}, color_scheme=scheme, accept_downloads=True, ignore_https_errors=True, service_workers='block', **kw)
        if CLIPBOARD: c.grant_permissions(['clipboard-read', 'clipboard-write'], origin=U)
        return c
    def open_page(c, path=''):
        g = c.new_page(); g.on('pageerror', lambda e: errors.append(str(e)))
        g.on('dialog', lambda d: d.accept())
        g.goto(U + '/' + path)
        return g
    def axe(g, what):
        if not AXE: return
        # Contrast is only meaningful once entrance fades have finished; a slow runner can take longer than a fixed pause.
        g.evaluate('Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))')
        g.evaluate(AXE)
        bad = g.evaluate('axe.run().then(r => r.violations.map(v => v.id + " " + v.nodes.map(n => n.target.join()).join(";")))')
        assert not bad, (what, bad)
    def fits(g, what):
        assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), ('overflow', what, g.viewport_size)
    def create(g):
        g.click('#make'); expect(g.locator('#ticket output')).to_be_visible(); return g.inner_text('#ticket output')
    def receive(g, code, pw=None):
        g.click('#tab-receive')
        if g.locator('#get').is_hidden(): g.click('text=Clear and open another')
        if g.input_value('#code') != code: g.fill('#code', code)
        if pw is not None: g.fill('#pw', pw)
        g.press('#pw' if pw is not None else '#code', 'Enter')
    def clip(g): return g.evaluate('navigator.clipboard.readText()')
    def new_share(g):
        g.locator('#ticket').get_by_role('button', name='New share').click()
        try: expect(g.locator('#composer')).to_be_visible()
        except AssertionError:
            # Seen once in WebKit and not explained: say what the page looked like. No second try.
            print('composer not shown:', g.evaluate("""({ composer: document.querySelector('#composer').hidden, ticket: document.querySelector('#ticket').hidden,
                display: getComputedStyle(document.querySelector('#composer')).display, tab: document.querySelector('[aria-selected=true]')?.id,
                text: document.querySelector('#ticket').textContent.slice(0, 80) })"""), file=sys.stderr)
            raise

    ctx = context(); a = open_page(ctx)
    # Empty states, keyboard tabs
    expect(a.locator('h1')).to_be_visible(); axe(a, 'landing')
    a.click('#make'); expect(a.locator('#sendError')).to_contain_text('Add some text')
    a.click('#tab-history'); expect(a.locator('#recent')).to_contain_text('No shares yet'); axe(a, 'empty history')
    a.click('text=Create a share'); expect(a.locator('#send')).to_be_visible()
    a.focus('#tab-send'); a.keyboard.press('ArrowRight'); expect(a.locator('#tab-receive')).to_be_focused(); expect(a.locator('#receive')).to_be_visible()
    a.keyboard.press('End'); expect(a.locator('#history')).to_be_visible()
    a.keyboard.press('ArrowRight'); expect(a.locator('#send')).to_be_visible()

    # Composer: add and remove, limits, drag and drop, paste
    a.click('#addText'); expect(a.locator('#items textarea')).to_have_count(2)
    a.locator('#items .text-item').nth(1).get_by_role('button', name='Remove').click(); expect(a.locator('#items textarea')).to_have_count(1)
    a.set_input_files('#files', [f('big.bin', b'0' * 10_000_001)]); expect(a.locator('#sendError')).to_contain_text('limited to 10 MB'); expect(a.locator('.file-item')).to_have_count(0)
    a.set_input_files('#files', [f('gone.txt', b'x')]); a.get_by_role('button', name='Remove gone.txt').click(); expect(a.locator('.file-item')).to_have_count(0)
    def fire(kind, name):
        a.evaluate('''([kind, name]) => {
          const dt = new DataTransfer(); dt.items.add(new File(['dropped'], name, {type: 'text/plain'}));
          let e;
          if (kind === 'paste') {
            // Firefox drops files from a script-made ClipboardEvent, so attach the data to the event directly.
            e = new Event('paste', {bubbles: true, cancelable: true});
            Object.defineProperty(e, 'clipboardData', {value: dt});
          } else e = new DragEvent(kind, {dataTransfer: dt, bubbles: true, cancelable: true});
          document.body.dispatchEvent(e);
        }''', [kind, name])
    a.click('#tab-history'); fire('dragenter', 'drop.txt'); expect(a.locator('#overlay')).to_be_visible(); fire('drop', 'drop.txt')
    expect(a.locator('#overlay')).to_be_hidden(); expect(a.locator('#send')).to_be_visible(); expect(a.locator('.file-item')).to_contain_text('drop.txt')
    fire('paste', 'pasted.txt'); expect(a.locator('.file-item')).to_have_count(2)
    for n in ('drop.txt', 'pasted.txt'): a.get_by_role('button', name='Remove ' + n).click()

    # Settings
    before = a.inner_text('#expiryHint'); a.check('input[value="10080"]'); assert a.inner_text('#expiryHint') != before
    a.check('input[value="1440"]')
    a.fill('#newpw', 'pw1ab!'); a.click('[data-reveal=newpw]'); expect(a.locator('#newpw')).to_have_attribute('type', 'text'); a.click('[data-reveal=newpw]')
    NOTE = 'hello <img src=x onerror=window.pwned=1>\nsee https://example.com/a. and javascript:alert(1)'
    a.locator('#items textarea').first.fill(NOTE)
    a.click('#addText'); a.locator('#items textarea').nth(1).fill('second note')
    a.set_input_files('#files', [f('dot.png', PNG, 'image/png'), f('data.csv', CSV, 'text/csv'), f('data.csv', b'other', 'text/csv'), f('नोट.txt', 'नमस्ते'.encode())])
    expect(a.locator('.thumb img')).to_have_count(1); expect(a.locator('#meter')).to_contain_text('6 of 30')

    # Content types, ordering, duplicates, preview, clear
    second = a.locator('#items .text-item').nth(1)
    second.locator('textarea').fill('https://example.com/x'); expect(second.locator('select option').first).to_have_text('Auto: Link')
    second.locator('textarea').fill('second note')
    second.get_by_role('button', name='Move up').click(); expect(a.locator('#items textarea').first).to_have_value('second note')
    a.locator('#items .text-item').first.get_by_role('button', name='Move down').click(); expect(a.locator('#items textarea').first).to_have_value(NOTE)
    a.click('#addText'); extra = a.locator('#items .text-item').last
    extra.locator('textarea').fill('second note'); extra.locator('textarea').blur(); expect(a.locator('#note')).to_contain_text('twice')
    extra.locator('select').select_option('code'); extra.locator('textarea').fill('if (x) {'); expect(extra.locator('.gutter')).to_be_visible()
    extra.locator('textarea').press('End'); extra.locator('textarea').press('Enter'); extra.locator('textarea').press('Tab'); extra.locator('textarea').press_sequentially('y();')
    expect(extra.locator('textarea')).to_have_value('if (x) {\n  y();'); expect(extra.locator('.gutter')).to_have_text('1\n2')
    extra.locator('textarea').press('Escape'); extra.locator('textarea').press('Tab'); expect(extra.locator('textarea')).not_to_be_focused()
    a.click('#preview'); expect(a.locator('#previewList article')).to_have_count(7); axe(a, 'preview'); a.keyboard.press('Escape')
    extra.get_by_role('button', name='Remove').click()
    a.fill('#label', 'Office handover'); axe(a, 'composer'); fits(a, 'composer')

    # Create: a badly formed password is refused before anything is sent, then a lower-case one is accepted
    for bad in ('pw1', 'pw1abcd', 'pw1ab!', 'pw1 ab', '123456', 'abcdef'):
        a.fill('#newpw', bad); a.click('#make'); expect(a.locator('#sendError')).to_contain_text('both letters'); expect(a.locator('#ticket output')).to_be_hidden()
    a.fill('#newpw', 'pw1abc')

    # Create: ticket, QR, copy, new share
    a.focus('#label'); a.keyboard.press('Control+Enter'); expect(a.locator('#ticket output')).to_be_visible()
    code = a.inner_text('#ticket output'); assert re.fullmatch(r'[2-9A-Z]{5}-[2-9A-Z]{5}', code), code
    a.wait_for_timeout(500)
    found = zxingcpp.read_barcodes(grey(a.locator('.qr').screenshot()))
    assert [r.text for r in found] == [f'{U}/#{code}'], found
    if CLIPBOARD:
        a.click('text=Copy link'); expect(a.locator('#msg')).to_have_text('Link copied.'); assert clip(a) == f'{U}/#{code}'
        a.click('text=Copy code'); expect(a.locator('#msg')).to_have_text('Code copied.'); assert clip(a) == code
    axe(a, 'ticket'); fits(a, 'ticket')
    a.click('text=New share'); expect(a.locator('#items textarea')).to_have_value(''); expect(a.locator('#newpw')).to_have_value(''); expect(a.locator('.file-item')).to_have_count(0)

    # Open limit and code view; Clear all asks first
    a.locator('#items textarea').fill('const a = 1;\n  export default a;'); a.select_option('#maxViews', '3'); limited = create(a)
    expect(a.locator('#ticket')).to_contain_text('opened 3 times'); a.click('text=New share')
    counted = open_page(context()); receive(counted, limited); expect(counted.locator('#result')).to_contain_text('2 more times')
    expect(counted.locator('.got h3')).to_have_text('Code 1'); expect(counted.locator('.got .source')).to_have_text('const a = 1;\n  export default a;'); axe(counted, 'code result')
    a.locator('#items textarea').fill('to be cleared'); a.click('#clearAll'); expect(a.locator('#items textarea')).to_have_value('to be cleared')
    a.click('text=Yes, clear everything'); expect(a.locator('#items textarea')).to_have_value('')

    # Retrieve by link: filled in, not opened; password; previews; downloads
    rctx = context(390, 'dark'); r = open_page(rctx, '#' + code)
    expect(r.locator('#receive')).to_be_visible(); expect(r.locator('#code')).to_have_value(code); expect(r.locator('.got')).to_have_count(0)
    r.fill('#code', 'abc'); r.press('#code', 'Enter'); expect(r.locator('#getError')).to_contain_text('10 letters')
    r.fill('#code', f'{U}/#{code.lower()}'); expect(r.locator('#code')).to_have_value(code)
    r.press('#code', 'Enter'); expect(r.locator('#pwbox')).to_be_visible(); expect(r.locator('#getError')).to_contain_text('protected')
    receive(r, code, 'bad'); expect(r.locator('#getError')).to_contain_text('exactly 6 letters'); axe(r, 'password form error')
    receive(r, code, 'wrong1'); expect(r.locator('#getError')).to_contain_text('not the correct password'); axe(r, 'password error')
    receive(r, code, 'pW1aBc'); expect(r.locator('.got')).to_have_count(6); assert '#' not in r.url
    expect(r.locator('.got pre').first).to_contain_text('<img src=x'); assert r.evaluate('window.pwned') is None
    expect(r.locator('.got pre a')).to_have_count(1); expect(r.locator('.got pre a')).to_have_attribute('href', 'https://example.com/a')
    assert r.eval_on_selector('.preview img', 'i => i.naturalWidth') == 40
    r.click('.preview'); expect(r.locator('#viewer')).to_be_visible(); r.keyboard.press('Escape'); expect(r.locator('#viewer')).to_be_hidden()
    r.locator('summary', has_text='Preview').first.click(); expect(r.locator('details pre').first).to_contain_text('a,b')
    with r.expect_download() as d: r.get_by_role('button', name='Download dot.png').click()
    assert d.value.suggested_filename == 'dot.png' and open(d.value.path(), 'rb').read() == PNG
    with r.expect_download() as d: r.click('text=Download all as ZIP')
    z = zipfile.ZipFile(d.value.path()); assert z.testzip() is None
    assert z.namelist() == ['text-1.txt', 'text-2.txt', 'dot.png', 'data.csv', 'data (2).csv', 'नोट.txt'], z.namelist()
    assert z.read('नोट.txt').decode() == 'नमस्ते'
    if shutil.which('unzip'): subprocess.run(['unzip', '-tqq', d.value.path()], check=True)
    assert z.read('dot.png') == PNG and z.read('data.csv') == CSV and z.read('data (2).csv') == b'other' and z.read('text-1.txt').decode() == NOTE
    with r.expect_download() as d: r.locator('text=Save .txt').nth(1).click()
    assert open(d.value.path()).read() == 'second note'
    if CLIPBOARD:
        r.click('text=Copy all text'); expect(r.locator('#msg')).to_contain_text('All text copied'); assert clip(r) == NOTE + '\n\nsecond note'
        r.locator('.got').nth(1).get_by_role('button', name='Copy').click(); expect(r.locator('#msg')).to_have_text('Copied.'); assert clip(r) == 'second note'
    axe(r, 'result'); fits(r, 'result')
    r.click('text=Clear and open another'); expect(r.locator('.got')).to_have_count(0); expect(r.locator('#code')).to_have_value('')

    # Open once
    a.locator('#items textarea').fill('only once'); a.click('#once'); once = create(a); expect(a.locator('#ticket')).to_contain_text('Opens once')
    receive(r, once); expect(r.locator('#result')).to_contain_text('single-open share'); expect(r.locator('.got pre')).to_have_text('only once')
    receive(r, once); expect(r.locator('#getError')).to_contain_text('No clipboard')

    # History: statuses, search, QR without losing a draft, revoke, clear
    new_share(a); a.locator('#items textarea').fill('to revoke'); gone = create(a); new_share(a)
    a.locator('#items textarea').fill('unsent draft')
    a.click('#tab-history'); rows = a.locator('#recent li'); expect(rows).to_have_count(4)
    expect(rows.filter(has_text=once)).to_contain_text('Opened or removed')
    expect(rows.filter(has_text=code)).to_contain_text('Active'); axe(a, 'history'); fits(a, 'history')
    for q in ('office', code, code.replace('-', '').lower(), 'dot.png'):
        a.fill('#search', q); expect(rows).to_have_count(1); expect(rows).to_contain_text('Office handover')
    a.fill('#search', 'zzz'); expect(rows).to_contain_text('Nothing matches'); a.fill('#search', '')
    rows.filter(has_text=code).get_by_role('button', name='QR').click(); expect(a.locator('#ticket output')).to_have_text(code)
    a.click('text=Back to draft'); expect(a.locator('#items textarea')).to_have_value('unsent draft'); a.click('#tab-history')
    row = rows.filter(has_text=gone)
    row.get_by_role('button', name='Revoke').click(); row.get_by_role('button', name='Keep it').click(); expect(row).to_contain_text('Active')
    row.get_by_role('button', name='Revoke').click(); row.get_by_role('button', name='Yes, revoke').click()
    expect(a.locator('#msg')).to_have_text('Revoked.'); expect(row).to_contain_text('Revoked')
    receive(r, gone); expect(r.locator('#getError')).to_contain_text('No clipboard')
    a.click('text=Clear ended shares'); expect(rows).to_have_count(2); expect(rows.filter(has_text=code)).to_have_count(1)

    # A link pasted into an already open tab
    r.evaluate('h => location.hash = h', code); expect(r.locator('#code')).to_have_value(code)

    # Failures keep the draft
    a.click('#tab-send')
    a.route('**/api/shares', lambda route: route.abort()); a.click('#make'); expect(a.locator('#sendError')).to_contain_text('Could not reach'); a.unroute('**/api/shares')
    a.route('**/api/shares', lambda route: route.fulfill(status=503, content_type='application/json', body='{"error":"The server is busy. Try again shortly."}'))
    a.click('#make'); expect(a.locator('#sendError')).to_contain_text('busy'); expect(a.locator('#make')).to_have_text('Try again'); a.unroute('**/api/shares')
    held = []; a.route('**/api/shares', lambda route: held.append(route)); a.click('#make'); expect(a.locator('#progress')).to_be_visible(); expect(a.locator('#make')).to_be_disabled()
    a.click('#cancel'); expect(a.locator('#sendError')).to_contain_text('cancelled'); expect(a.locator('#make')).to_be_enabled()
    expect(a.locator('#items textarea')).to_have_value('unsent draft'); held[0].abort(); a.unroute('**/api/shares')

    # Audio preview loads and can be played; the device share sheet gets the link
    sctx = context(390); sctx.add_init_script('window.shared = []; Object.defineProperty(navigator, "share", {value: d => { shared.push(d); return Promise.resolve() }})')
    m = open_page(sctx); m.set_input_files('#files', [f('beep.wav', WAV, 'audio/wav')]); heard = create(m)
    m.get_by_role('button', name='Share…').click(); assert m.evaluate('shared') == [{'title': 'Claimcode', 'url': f'{U}/#{heard}'}]
    receive(m, heard); expect(m.locator('.got audio')).to_be_visible(); fits(m, 'audio')
    expect(m.locator('.got audio')).to_have_js_property('duration', 0.5); axe(m, 'audio')

    # Touch input on a phone-sized screen (Firefox has no mobile emulation)
    if BROWSER != 'firefox':
        tctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, ignore_https_errors=True)
        ph = open_page(tctx); ph.tap('#tab-receive'); ph.locator('#code').fill(heard); ph.tap('#open')
        expect(ph.locator('.got')).to_have_count(1); fits(ph, 'touch')

    # History saved by the previous version still lists and revokes
    a.evaluate("localStorage.recent = JSON.stringify([{code: 'ABCDE23456', owner: 'x', expires: Date.now() + 60000}])")
    a.click('#tab-history'); expect(rows).to_have_count(1); expect(rows).to_contain_text('ABCDE-23456'); a.click('#tab-send')

    # Theme persists
    a.click('#theme'); expect(a.locator('html')).to_have_attribute('data-theme', 'dark'); a.reload(); expect(a.locator('html')).to_have_attribute('data-theme', 'dark')

    # Storage blocked: sharing still works
    bctx = context(); bctx.add_init_script('Object.defineProperty(window, "localStorage", {get() { throw new Error("blocked") }})')
    b = open_page(bctx); b.locator('#items textarea').fill('no storage'); create(b)

    # Unknown address
    lost = open_page(context(320), 'missing-page'); expect(lost.locator('h1')).to_have_text('Nothing here.'); fits(lost, '404'); axe(lost, '404')
    lost.click('text=Go to Claimcode'); expect(lost.locator('#workspace')).to_be_visible()

    # Layout and accessibility at each width, in both themes
    for scheme in ('light', 'dark'):
        for w in (320, 390, 768, 1280):
            c = context(w, scheme); g = open_page(c)
            for tab in ('send', 'receive', 'history'):
                g.click('#tab-' + tab); fits(g, tab)
                if w in (390, 1280): axe(g, (scheme, w, tab))
            c.close()
    assert not errors, errors
    print(f'E2E PASS ({BROWSER})' + ('' if AXE else ' (accessibility checks skipped: axe-core not installed)'))
    browser.close()
# Library, draft, command menu and shortcuts, in a fresh browser session.
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
    c = browser.new_context(viewport={'width': 1280, 'height': 900}, ignore_https_errors=True, accept_downloads=True)
    if CLIPBOARD: c.grant_permissions(['clipboard-read', 'clipboard-write'], origin=U)
    g = c.new_page(); g.on('pageerror', lambda e: errors.append(str(e))); g.goto(U + '/')
    rows = g.locator('#clips li.clip')
    # The draft survives a reload, and clearing removes it
    g.locator('#items textarea').fill('draft survives')
    # Saving is delayed and then written by the browser, which can be slow on a first visit: wait for it, not for a fixed time.
    stored = lambda: g.evaluate('Library.draft.get().then(d => (d?.items ?? []).map(i => i.text))')
    for _ in range(100):
        if stored() == ['draft survives']: break
        g.wait_for_timeout(100)
    assert stored() == ['draft survives'], 'the draft was never saved'
    g.reload()
    expect(g.locator('#items textarea')).to_have_value('draft survives')
    g.click('#saveDraft'); expect(g.locator('#msg')).to_contain_text('Saved 1 item')
    g.click('#saveDraft'); expect(g.locator('#msg')).to_contain_text('Already in your library')
    g.click('#clearAll'); g.click('text=Yes, clear everything'); g.wait_for_timeout(300); g.reload(); expect(g.locator('#items textarea')).to_have_value('')
    # Notes, collections, search, filters, pin, favourite
    g.click('#tab-library'); expect(rows).to_have_count(1)
    g.click('#newClip'); g.click('#clipDialog button.primary'); expect(g.locator('#clipError')).to_contain_text('Write something')
    g.fill('#clipName', 'Bank details form'); g.fill('#clipText', 'https://example.com/form'); g.fill('#clipCollection', 'Office'); g.click('#clipDialog button.primary')
    expect(rows).to_have_count(2)
    g.fill('#clipSearch', 'bank'); expect(rows).to_have_count(1); g.fill('#clipSearch', '')
    g.select_option('#collectionFilter', 'Office'); expect(rows).to_have_count(1); g.select_option('#collectionFilter', '')
    g.select_option('#typeFilter', 'url'); expect(rows).to_have_count(1); g.select_option('#typeFilter', '')
    form = rows.filter(has_text='Bank details form')
    form.get_by_role('button', name='Pin').click(); expect(g.locator('#clips li.day h3').first).to_have_text('Pinned'); expect(g.locator('#clips li.day h3').nth(1)).to_have_text('Today')
    form.get_by_role('button', name='Favorite').click(); g.check('#clipView input[value="favorite"]'); expect(rows).to_have_count(1); g.check('#clipView input[value=""]')
    form.get_by_role('button', name='Edit').click(); g.fill('#clipName', 'Office form'); g.click('#clipDialog button.primary'); expect(rows.first).to_contain_text('Office form')
    # Delete, restore, delete for good
    other = rows.filter(has_text='draft survives'); other.get_by_role('button', name='Delete').click(); expect(rows).to_have_count(1)
    g.check('#clipView input[value="trash"]'); expect(rows).to_have_count(1); rows.get_by_role('button', name='Restore').click(); expect(rows).to_have_count(0); g.check('#clipView input[value=""]')
    expect(rows).to_have_count(2)
    # Copy with the keyboard, export, share a selection
    rows.filter(has_text='Office form').focus(); g.keyboard.press('c'); expect(rows.filter(has_text='Office form')).to_contain_text('copied 1 time')
    if CLIPBOARD: assert g.evaluate('navigator.clipboard.readText()') == 'https://example.com/form'
    with g.expect_download() as d: g.click('#exportClips')
    assert sorted(x['text'] for x in json.load(open(d.value.path()))) == ['draft survives', 'https://example.com/form']
    g.click('#shareShown'); expect(g.locator('#send')).to_be_visible(); expect(g.locator('#items textarea')).to_have_count(2)
    # Shared text appears as recent; one-time shares are not recorded
    g.locator('#items textarea').first.fill('recent from a share'); g.click('#make'); expect(g.locator('#ticket output')).to_be_visible(); g.click('text=New share')
    g.locator('#items textarea').fill('secret once'); g.click('#once'); g.click('#make'); expect(g.locator('#ticket output')).to_be_visible()
    g.click('#tab-library'); expect(rows.filter(has_text='recent from a share')).to_have_count(1); expect(rows.filter(has_text='secret once')).to_have_count(0)
    g.click('#clearRecent'); g.click('text=Yes, clear recent'); expect(rows.filter(has_text='recent from a share')).to_have_count(0); expect(rows.filter(has_text='Office form')).to_have_count(1)
    # Command menu and single keys
    g.keyboard.press('Control+k'); expect(g.locator('#commands')).to_be_visible()
    g.keyboard.type('open a'); expect(g.locator('#commandList li')).to_have_count(1); g.keyboard.press('Enter'); expect(g.locator('#receive')).to_be_visible(); expect(g.locator('#code')).to_be_focused()
    g.keyboard.type('r'); expect(g.locator('#code')).to_have_value('R')  # typing is never hijacked
    g.locator('#tab-receive').focus(); g.keyboard.press('/'); expect(g.locator('#clipSearch')).to_be_focused()
    g.locator('#tab-library').focus(); g.keyboard.press('?'); expect(g.locator('#help')).to_be_visible(); g.click('#singleKeys'); g.keyboard.press('Escape')
    g.locator('#tab-library').focus(); g.keyboard.press('r'); expect(g.locator('#library')).to_be_visible()
    g.click('#commandButton'); g.keyboard.press('ArrowDown'); g.keyboard.press('ArrowUp'); expect(g.locator('#commandList li').first).to_have_attribute('aria-selected', 'true'); g.keyboard.press('Escape')
    # Accessibility and layout
    if AXE:
        def check(what):
            g.wait_for_timeout(100); g.evaluate('Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))'); g.evaluate(AXE)
            bad = g.evaluate('axe.run().then(r => r.violations.map(v => v.id + " " + v.nodes.map(n => n.target.join()).join(";")))'); assert not bad, (what, bad)
        for theme in ('light', 'dark'):
            check(('library', theme))
            g.click('#newClip'); check(('note dialog', theme)); g.keyboard.press('Escape')
            g.click('#commandButton'); check(('commands', theme)); g.keyboard.press('Escape')
            g.click('#theme')
    for w in (320, 390, 768):
        g.set_viewport_size({'width': w, 'height': 800}); assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), w
    # PDF offers the browser viewer; other binaries say there is no preview
    g.set_viewport_size({'width': 1280, 'height': 900}); g.goto(U + '/')
    g.locator('#tab-send').click()
    g.locator('#files').set_input_files([{'name': 'doc.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4\n%%EOF'}, {'name': 'blob.bin', 'mimeType': 'application/octet-stream', 'buffer': b'\x00\x01'}])
    g.click('#make'); code = g.locator('#ticket output').inner_text()
    g.goto(U + '/#' + code); g.reload()
    if not g.locator('#result .got').count(): g.locator('#get button[type=submit], #get button.primary').first.click()
    expect(g.locator('#result')).to_contain_text('No preview for this type')
    g.evaluate('window.open = (u, t, f) => { window.opened = [u, f]; return null }')
    g.get_by_role('button', name='Open PDF doc.pdf').click(); assert g.evaluate('opened[0].startsWith("blob:") && opened[1] === "noopener"')
    # Recent entries on the page, the legal pages, and the offline shell
    g.goto(U + '/'); expect(g.locator('#recentLocal li').first).to_be_visible()
    for path in ('/privacy', '/terms'):
        g.goto(U + path); expect(g.locator('h1')).to_be_visible(); g.set_viewport_size({'width': 320, 'height': 700}); assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), path
        if AXE: check(path)
    if BROWSER == 'chromium':
        g.goto(U + '/'); g.evaluate('navigator.serviceWorker.ready'); g.reload(); c.set_offline(True); g.reload(); expect(g.locator('#make')).to_be_visible(); c.set_offline(False)
    assert not errors, errors
    print(f'E2E LIBRARY PASS ({BROWSER})')
    browser.close()
# The specification's numbered scenarios 1 to 10: one item of each type, sent in one browser and opened in another.
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
    def fresh():
        g = browser.new_context(ignore_https_errors=True, accept_downloads=True, service_workers='block').new_page()
        g.on('pageerror', lambda e: errors.append(str(e)))
        log = []
        g.on('request', lambda r: log.append(('sent', r.url))); g.on('requestfinished', lambda r: log.append(('done', r.url)))
        g.on('requestfailed', lambda r: log.append(('failed', r.url + ' ' + str(r.failure)))); g.on('domcontentloaded', lambda _: log.append(('dom', '')))
        try: g.goto(U + '/')
        except Exception:
            done = {u for kind, u in log if kind != 'sent'}
            print('DIAG contexts', len(browser.contexts), 'pending', [u for kind, u in log if kind == 'sent' and u not in done])
            print('DIAG log', log)
            # Tells a page that never finished apart from a browser driver that missed it finishing.
            try: print('DIAG page', g.evaluate("[document.readyState, location.href, typeof show, performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd]"))
            except Exception as e: print('DIAG page', e)
            try: print('DIAG server', urllib.request.urlopen(U + '/healthz', timeout=5, context=ssl._create_unverified_context()).read())
            except Exception as e: print('DIAG server', e)
            raise
        return g
    cases = [('number', '9801234567890'), ('plain text', 'Meet at the gate at five.'), ('URL', 'https://example.com/a?b=1&c=2'), ('code', 'for (const x of list) {\n  print(x);\n}')]
    files = [('image', 'dot.png', 'image/png', PNG), ('file', 'data.bin', 'application/octet-stream', bytes(range(256)))]
    for name, value in cases + [(n, None) for n, *_ in files]:
        sender = fresh()
        if value is not None: sender.locator('#items textarea').fill(value)
        else:
            _, filename, mime, content = next(x for x in files if x[0] == name)
            sender.locator('#files').set_input_files([{'name': filename, 'mimeType': mime, 'buffer': content}])
        sender.click('#make'); expect(sender.locator('#ticket output')).to_be_visible(); code = sender.locator('#ticket output').inner_text()
        sender.context.close()  # the sender does not need to stay online
        receiver = fresh(); receiver.click('#tab-receive'); receiver.fill('#code', code); receiver.press('#code', 'Enter')
        expect(receiver.locator('#result .got')).to_have_count(1)
        if value is not None: assert receiver.locator('#result .got pre:not(.gutter)').evaluate('e => e.textContent') == value, name
        if value is None:
            with receiver.expect_download() as d: receiver.get_by_role('button', name='Download ' + filename).click()
            assert open(d.value.path(), 'rb').read() == content, name
        receiver.context.close()
    assert not errors, errors
    print(f'E2E SCENARIOS PASS ({BROWSER})')
    browser.close()
# The sharing box: add buttons, a wrong code, recent shares, safe retry, library sorting and the phone layout.
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
    g = browser.new_context(ignore_https_errors=True, viewport={'width': 390, 'height': 760}, service_workers='block').new_page()
    g.on('pageerror', lambda e: errors.append(str(e))); g.goto(U + '/')
    dock = lambda: g.evaluate("getComputedStyle(document.querySelector('.go')).position")
    nav = g.locator('.tabs').bounding_box(); assert nav['y'] + nav['height'] >= 759, ('navigation is at the bottom', nav)
    assert dock() == 'static'
    g.click('#addLink'); expect(g.locator('#items textarea')).to_have_count(1); expect(g.locator('#items select')).to_have_value('url')
    g.locator('#items textarea').fill('https://example.com'); assert dock() == 'sticky'
    g.click('#addCode'); expect(g.locator('#items textarea')).to_have_count(2); expect(g.locator('#items select').nth(1)).to_have_value('code')
    with g.expect_file_chooser(): g.click('#pickFiles')
    g.click('#tab-receive'); g.fill('#code', 'aaaaa-bbbbb'); g.press('#code', 'Enter'); expect(g.locator('#codebox')).to_have_class('codebox bad')
    g.fill('#code', 'AA'); expect(g.locator('#codebox')).to_have_class('codebox')
    # The first reply is lost after the server has made the share: the retry must get the same one.
    made = []
    def lose_first(route):
        response = route.fetch(); made.append(response.json()['code'])
        route.abort() if len(made) == 1 else route.fulfill(response=response)
    g.route('**/api/shares', lose_first)
    g.click('#tab-send'); g.click('#make'); expect(g.locator('#ticket output')).to_be_visible(); g.unroute('**/api/shares')
    assert len(made) == 2 and made[0] == made[1], made
    code = g.locator('#ticket output').inner_text(); assert re.fullmatch(r'[2-9A-Z]{5}-[2-9A-Z]{5}', code), repr(code)
    for w in (320, 390, 820, 1280):
        g.set_viewport_size({'width': w, 'height': 760})
        assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), ('ticket overflow', w)
        assert g.evaluate("(()=>{const o=document.querySelector('#ticket output');return o.scrollWidth<=o.clientWidth})()"), ('code clipped', w)
    expect(g.locator('#latest li')).to_have_count(1); g.click('#viewAll'); expect(g.locator('#history')).to_be_visible()
    # Most copied first
    g.click('#tab-library')
    for text in ('rarely used', 'often used'):
        g.click('#newClip'); g.fill('#clipText', text); g.click('#clipForm button.primary')
    g.locator('#clips li.clip', has_text='rarely used').get_by_role('button', name='Edit').click(); g.click('#clipForm button.primary')
    expect(g.locator('#clips li.clip').first).to_contain_text('rarely used')
    g.context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=U) if CLIPBOARD else None
    if CLIPBOARD:
        g.locator('#clips li.clip', has_text='often used').get_by_role('button', name='Copy').click()
        g.select_option('#sortClips', 'copies'); expect(g.locator('#clips li.clip').first).to_contain_text('often used')
    for path in ('/about', '/privacy', '/terms', '/nowhere'):
        g.set_viewport_size({'width': 320, 'height': 700}); g.goto(U + path); expect(g.locator('h1')).to_be_visible()
        assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), ('overflow', path)
    assert not errors, errors
    print(f'E2E SHARING BOX PASS ({BROWSER})')
    browser.close()
# Regressions found in the release audit.
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
    c = browser.new_context(ignore_https_errors=True, service_workers='block'); g = c.new_page(); g.on('pageerror', lambda e: errors.append(str(e)))
    made = []; g.on('request', lambda r: made.append(r.url) if r.url.endswith('/api/shares') else None)
    g.goto(U + '/'); g.fill('#items textarea', 'only once, please'); g.check('#once'); g.click('#make'); expect(g.locator('#ticket output')).to_be_visible()
    # The command menu must not send the finished share a second time.
    g.keyboard.press('Control+k'); g.fill('#commandSearch', 'Create share'); g.keyboard.press('Enter'); g.wait_for_timeout(600)
    assert len(made) == 1, ('shares created', len(made))
    # What was sent must not come back as a draft after a reload.
    g.reload(); g.wait_for_timeout(600); expect(g.locator('#items textarea')).to_have_value('')
    # Nothing can be edited while it is uploading, so nothing typed then is thrown away.
    held = []
    g.route('**/api/shares', lambda route: held.append(route))
    g.fill('#items textarea', 'slow upload'); g.click('#make'); g.wait_for_timeout(300)
    assert g.evaluate("document.querySelector('.content').inert && document.querySelector('#options').inert"), 'composer stays editable during upload'
    held[0].continue_(); expect(g.locator('#ticket output')).to_be_visible(); g.unroute('**/api/shares')
    assert not g.evaluate("document.querySelector('.content').inert"), 'composer stays locked'
    # Deleting this browser's data works while another tab is open.
    other = c.new_page(); other.goto(U + '/settings'); other.click('#wipe'); other.click('#sure button[value=yes]'); expect(other.locator('#done')).to_have_text('Deleted.')
    # An active share keeps its revoke key even after many newer ones.
    g.evaluate("localStorage.recent = JSON.stringify(Array.from({length: 45}, (_, i) => ({code: 'AAAAA' + String(10000 + i), owner: 'x', expires: Date.now() + 1e6, created: Date.now(), summary: '1 text'})))")
    g.reload(); g.click('#clearAll'); g.fill('#items textarea', 'one more'); g.click('#make'); expect(g.locator('#ticket output')).to_be_visible()
    assert g.evaluate("JSON.parse(localStorage.recent).length") == 46
    assert not errors, errors
    print(f'E2E REGRESSIONS PASS ({BROWSER})')
    browser.close()
# The pages added with the current design: reachable from the home page, accessible in both themes, narrow screens.
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
    for scheme in ('light', 'dark'):
        c = browser.new_context(color_scheme=scheme, ignore_https_errors=True, service_workers='block', reduced_motion='reduce', viewport={'width': 320, 'height': 700})
        g = c.new_page(); g.on('pageerror', lambda e: errors.append(str(e)))
        for path in ('/', '/features', '/about', '/help', '/settings', '/privacy', '/terms', '/offline'):
            g.goto(U + path); expect(g.locator('h1')).to_be_visible()
            assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), ('overflow', scheme, path)
            if AXE:
                g.evaluate(AXE)
                bad = g.evaluate('axe.run().then(r => r.violations.map(v => v.id + " " + v.nodes.map(n => n.target.join()).join(";")))')
                assert not bad, (scheme, path, bad)
        c.close()
    c = browser.new_context(ignore_https_errors=True, service_workers='block'); g = c.new_page(); g.on('pageerror', lambda e: errors.append(str(e)))
    g.goto(U + '/'); g.click('nav.pill >> text=Features'); expect(g.locator('h1')).to_have_text('Features')
    g.click('nav.pill >> text=About'); expect(g.locator('h1')).to_contain_text('About'); g.click('nav.pill >> text=Home'); expect(g.locator('#make')).to_be_visible()
    g.goto(U + '/settings'); g.check('input[value=dark]'); g.uncheck('#single'); g.goto(U + '/')
    assert g.evaluate('document.documentElement.dataset.theme') == 'dark', 'theme not kept'
    g.locator('body').press('r'); expect(g.locator('#receive')).to_be_hidden()
    assert not errors, errors
    print(f'E2E PAGES PASS ({BROWSER})')
    browser.close()

# Held shares, on a server of this test's own, because the operator's `hold` affects every share in a database.
with sync_playwright() as p, tempfile.TemporaryDirectory() as folder:
    env = {**os.environ, 'DB_PATH': os.path.join(folder, 'held.db'), 'LEDGER_PATH': '', 'PORT': '3001', 'HOST': '127.0.0.1'}
    server = subprocess.Popen(['node', 'test/serve-without-coop.js' if BROWSER == 'webkit' else 'server.js'], env=env, stdout=subprocess.PIPE, text=True)
    try:
        assert 'http://' in server.stdout.readline(), 'the server for the held-share test did not start'
        def admin(*args): subprocess.run(['node', 'scripts/admin.js', *args], env=env, check=True, capture_output=True)
        browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
        g = browser.new_context(service_workers='block').new_page(); g.on('pageerror', lambda e: errors.append(str(e)))
        g.goto('http://localhost:3001/')
        names = ['kept', 'revoked later', 'removed later', 'expired later', 'opened once', 'open limit']
        made = g.evaluate("""async names => {
            const list = [];
            for (const label of names) {
                const body = { items: [{ kind: 'text', text: label }], minutes: 60, once: label === 'opened once', ...(label === 'open limit' ? { maxViews: 1 } : {}) };
                const d = await (await fetch('/api/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
                list.push({ code: d.code, owner: d.owner, expires: d.expires, label, once: body.once, created: Date.now() });
            }
            localStorage.recent = JSON.stringify(list); return list;
        }""", names)
        code = {s['label']: s['code'] for s in made}
        row = lambda name: g.locator('#recent li').filter(has=g.locator('strong', has_text=name))
        stored = lambda: {s['label']: s for s in g.evaluate('JSON.parse(localStorage.recent)')}
        def look(want):
            g.click('#tab-send'); g.click('#tab-history')
            for name, status in want.items(): expect(row(name).locator('.status')).to_have_text(status)
        def open_share(name): assert g.evaluate("""async code => (await fetch('/api/retrieve', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })).status""", code[name]) == 200
        g.reload()
        look({name: 'Active' for name in names})

        admin('hold')
        held = 'On hold by the operator'
        look({name: held for name in names})
        assert all(s['held'] and not s.get('ended') for s in stored().values()), 'a held share was recorded as ended'
        expect(row('kept').get_by_role('button', name='Revoke')).to_be_visible()
        expect(g.locator('#historyCount')).to_have_text(str(len(names)))
        g.reload(); g.click('#tab-history'); expect(row('kept').locator('.status')).to_have_text(held)

        # Ending a held share: by its sender, by the operator, and by time.
        row('revoked later').get_by_role('button', name='Revoke').click(); row('revoked later').get_by_role('button', name='Yes, revoke').click()
        expect(row('revoked later').locator('.status')).to_have_text('Revoked')
        admin('remove', code['removed later'])
        g.evaluate("""() => { const list = JSON.parse(localStorage.recent);
            list.find(s => s.label === 'expired later').expires = Date.now() - 1000; localStorage.recent = JSON.stringify(list); }""")
        look({'kept': held, 'removed later': 'No longer available', 'expired later': 'Expired', 'revoked later': 'Revoked'})

        admin('release')
        look({'kept': 'Active', 'opened once': 'Active', 'open limit': 'Active'})
        assert not stored()['kept'].get('held') and not stored()['kept'].get('ended'), 'release did not clear the hold'
        open_share('opened once'); open_share('open limit')
        look({'kept': 'Active', 'opened once': 'Opened or removed', 'open limit': 'No longer available',
              'removed later': 'No longer available', 'expired later': 'Expired', 'revoked later': 'Revoked'})

        # `null` alone, as from any server that does not say why, must not end a share either.
        g.route('**/api/status', lambda route: route.fulfill(json={'active': [None]}))
        with g.expect_response('**/api/status') as answer: look({'kept': 'Active'})
        assert answer.value.json() == {'active': [None]}
        g.evaluate('new Promise(done => setTimeout(done, 0))')  # the page handles the reply before the next task
        assert not stored()['kept'].get('ended'), 'null was read as ended'
        assert not errors, errors
        print(f'E2E HELD SHARES PASS ({BROWSER})')
        browser.close()
    finally:
        server.kill(); server.wait()

# The puzzle asked for after many wrong codes, on a server of this test's own that asks from the first request.
with sync_playwright() as p:
    server = subprocess.Popen(['node', 'test/serve-puzzle.js'], env={**os.environ, 'PORT': '3002'}, stdout=subprocess.PIPE, text=True)
    try:
        assert 'http://' in server.stdout.readline(), 'the server for the puzzle test did not start'
        browser = getattr(p, BROWSER).launch(**LAUNCH); errors = []
        g = browser.new_context(service_workers='block').new_page(); g.on('pageerror', lambda e: errors.append(str(e)))
        g.goto('http://localhost:3002/')
        g.locator('#items textarea').fill('behind a puzzle'); g.click('#options summary') if g.locator('#newpw').is_hidden() else None
        g.fill('#newpw', 'abc123'); g.click('#make'); code = g.locator('#ticket output').inner_text()
        answers = []; g.on('response', lambda r: answers.append(r.status) if r.url.endswith('/api/retrieve') else None)
        g.click('#tab-receive'); g.fill('#code', code); g.press('#code', 'Enter'); expect(g.locator('#pwbox')).to_be_visible()
        g.fill('#pw', 'abc123'); g.press('#pw', 'Enter'); expect(g.locator('.got pre')).to_have_text('behind a puzzle')
        assert answers == [429, 401, 429, 200], answers
        rate = g.evaluate("() => { const t = performance.now(); for (let i = 0; i < 100000; i++) shaHead('x'.repeat(60) + i); return 100000 / (performance.now() - t) * 1000; }")
        print(f'puzzle speed ({BROWSER}): {rate:,.0f} hashes a second; average 16-bit puzzle {65536 / rate:.2f} s, 19-bit {524288 / rate:.2f} s')
        assert not errors, errors
        print(f'E2E PUZZLE PASS ({BROWSER})')
        browser.close()
    finally:
        server.terminate(); server.wait()
