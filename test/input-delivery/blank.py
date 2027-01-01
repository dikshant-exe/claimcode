# The Linux WebKit blank page, without the application: one tiny page from Python's own server, with and
# without Cross-Origin-Opener-Policy: same-origin, loaded in a fresh context each time. If this stalls too,
# the application's code is not needed for the fault. Failures record what the driver saw.
import os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

COOP = os.environ.get('COOP', '1') == '1'
LOADS = int(os.environ.get('LOADS', '500'))
BROWSER = os.environ.get('BROWSER_NAME', 'webkit')
PAGE = b'<!doctype html><meta charset="utf-8"><title>t</title><link rel="icon" href="data:,"><p>hello</p>'

class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Content-Length', str(len(PAGE)))
        if COOP: self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.end_headers(); self.wfile.write(PAGE)
    def log_message(self, *a): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://localhost:{server.server_port}/'
failures = 0; started = time.time()
with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    for i in range(LOADS):
        context = browser.new_context(); page = context.new_page(); seen = []; t0 = time.time()
        note = lambda *x: seen.append((round(time.time() - t0, 2), *x))
        page.on('request', lambda r: note('request')); page.on('response', lambda r: note('response', r.status))
        page.on('requestfinished', lambda r: note('finished')); page.on('requestfailed', lambda r: note('failed', str(r.failure)))
        page.on('console', lambda m: note('console', m.type, m.text)); page.on('pageerror', lambda e: note('pageerror', str(e)))
        page.on('framenavigated', lambda f: note('navigated')); page.on('load', lambda _: note('load'))
        try:
            page.goto(url, timeout=15000)
        except Exception as e:
            failures += 1
            print('FAIL', i, str(e).splitlines()[0], '\n  driver saw', seen, '\n  page.url', page.url, flush=True)
            try: print('  document', page.wait_for_function("() => document.readyState + ' / ' + document.body.innerText", timeout=5000).json_value(), flush=True)
            except Exception as again: print('  document unreachable:', str(again).splitlines()[0], flush=True)
        context.close()
    print(f'RESULT {BROWSER} {browser.version} coop={int(COOP)} loads={LOADS} failures={failures} seconds={round(time.time() - started)}')
    browser.close()
server.shutdown()
