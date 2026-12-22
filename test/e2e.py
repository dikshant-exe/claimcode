# Needs Python Playwright. Start a fresh server first (npm start).
from playwright.sync_api import sync_playwright, expect
import base64
U='http://localhost:3000'
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
with sync_playwright() as p:
    b=p.chromium.launch(); errs=[]
    def page(w=1280):
        g=b.new_context(viewport={'width':w,'height':900},accept_downloads=True).new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.goto(U); return g
    def make(g,pw='',once=False):
        g.fill('#newpw',pw); g.set_checked('#once',once); old=g.locator('output').all_inner_texts(); g.click('#make'); 
        g.wait_for_function('o=>{const e=document.querySelector("output");return e&&e.textContent!==o}',arg=(old or [''])[0]); return g.inner_text('output')
    def get(g,code,pw=None):
        if g.input_value('#code')!=code: g.fill('#code',code)
        if pw is not None: g.fill('#pw',pw)
        g.press('#pw' if pw is not None else '#code','Enter')
    a=page(); a.click('#make'); expect(a.locator('#msg')).to_contain_text('Add some text')
    a.fill('textarea','hello'); a.set_input_files('#files',[{'name':'dot.png','mimeType':'image/png','buffer':PNG}])
    code=make(a,'pw1'); r=page(390); get(r,code); expect(r.locator('#pwbox')).to_be_visible()
    get(r,code,'bad'); expect(r.locator('#msg')).to_contain_text('correct password')
    get(r,code,'pw1'); expect(r.locator('#result img')).to_be_visible()
    assert r.eval_on_selector('#result img','i=>i.naturalWidth')==1
    with r.expect_download() as d: r.click('text=Download dot.png')
    assert d.value.suggested_filename=='dot.png' and open(d.value.path(),'rb').read()==PNG
    once=make(a,once=True); r2=page(); get(r2,once); expect(r2.locator('pre')).to_have_text('hello'); get(r2,once); expect(r2.locator('#msg')).to_contain_text('No clipboard')
    gone=make(a); a.locator('#recent button').first.click(); expect(a.locator('#msg')).to_have_text('Revoked.'); get(r2,gone); expect(r2.locator('#msg')).to_contain_text('No clipboard')
    for w in (320,390,768,1280):
        g=page(w); assert g.evaluate('document.documentElement.scrollWidth')<=w,w
    k=page(); k.keyboard.press('Tab'); assert k.evaluate('document.activeElement.id')=='theme'; k.keyboard.press('Enter'); assert k.evaluate('document.documentElement.dataset.theme')=='dark'
    k.screenshot(path='/tmp/dark.png'); r.screenshot(path='/tmp/mob.png',full_page=True)
    assert not errs,errs; print('E2E PASS'); b.close()
