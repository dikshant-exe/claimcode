# Creates a share and clicks "New share" repeatedly in WebKitGTK; the composer must come back each time.
# Needs a server on :3200 using database $DB (limits are cleared between rounds). Run under xvfb-run.
import os
import sqlite3, sys, time, json
from selenium import webdriver
from selenium.webdriver.support.ui import WebDriverWait
o=webdriver.WebKitGTKOptions(); o.add_argument('--automation')
d=webdriver.WebKitGTK(options=o, service=webdriver.WebKitGTKService(executable_path='/usr/bin/WebKitWebDriver')); d.set_window_size(1280,900)
db=sqlite3.connect(os.environ.get('DB','ns.db'),timeout=10); d.get('http://localhost:3200/')
W=WebDriverWait(d,30,poll_frequency=.05); fail=0; t=time.time()
STATE="return JSON.stringify({composer:document.querySelector('#composer').hidden,ticket:document.querySelector('#ticket').hidden,tab:document.querySelector('[aria-selected=true]').id,areas:[...document.querySelectorAll('#items textarea')].map(a=>[a.id,a.offsetWidth,a.offsetHeight])})"
N=int(sys.argv[1])
for i in range(N):
    db.execute('DELETE FROM limits'); db.execute('DELETE FROM shares'); db.commit()
    try:
        d.find_element('css selector','#items textarea').send_keys('to revoke')
        m=d.find_element('id','make'); d.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})",m); m.click()
        W.until(lambda d: d.find_elements('css selector','#ticket output'))
        b=d.find_element('xpath',"//*[@id='ticket']//button[.='New share']"); d.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})",b); b.click()
        W.until(lambda d: d.find_element('css selector','#items textarea').is_displayed())
    except Exception as e:
        fail+=1; print('FAIL',i,type(e).__name__,d.execute_script(STATE),flush=True); d.get('http://localhost:3200/')
    if i%100==99: print('at',i+1,'failures',fail,flush=True)
print(f'RESULT newshare loops={N} failures={fail} seconds={round(time.time()-t)}'); d.quit(); sys.exit(1 if fail else 0)
