# Page loads in the distribution's own WebKitGTK (no test-tool patches), driven by WebKitWebDriver.
# Needs: apt install webkit2gtk-driver xvfb; pip install selenium; a server on URL. Run under xvfb-run.
import os, sys, time
from selenium import webdriver

N = int(os.environ.get('LOADS', '50')); URL = os.environ.get('URL', 'http://localhost:3000/')

def session():
    o = webdriver.WebKitGTKOptions(); o.add_argument('--automation')
    d = webdriver.WebKitGTK(options=o, service=webdriver.WebKitGTKService(executable_path='/usr/bin/WebKitWebDriver'))
    d.set_page_load_timeout(30); return d

d = session(); first = d.current_window_handle; failures = 0; start = time.time()
print('engine', d.capabilities.get('browserName'), d.capabilities.get('browserVersion'), flush=True)
for i in range(N):
    if i and i % 250 == 0: print('at', i, 'failures', failures, flush=True)
    try:
        d.switch_to.new_window('tab'); d.get(URL)
        if not d.execute_script("return typeof show === 'function' && !!document.querySelector('#composer')"): raise RuntimeError('page without app')
        d.close(); d.switch_to.window(first)
    except Exception as e:
        failures += 1; print('FAIL', i, type(e).__name__, str(e).splitlines()[0], flush=True)
        try: d.quit()
        except Exception: pass
        d = session(); first = d.current_window_handle
d.quit()
print(f'RESULT webkitgtk coop={os.environ.get("HDR", "on")} loads={N} failures={failures} seconds={round(time.time() - start)}')
sys.exit(1 if failures else 0)
