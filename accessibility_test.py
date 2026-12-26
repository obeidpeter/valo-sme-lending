"""Optional automated accessibility and throttling checks. See README.md."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from tempfile import TemporaryDirectory
import os,subprocess,json,time
base=Path(__file__).resolve().parent
port=int(os.environ.get('A11Y_PORT','18769'))
axe=Path(os.environ.get('AXE_JS',base/'node_modules'/'axe-core'/'axe.min.js')).read_text()
summary=[]
with TemporaryDirectory() as tmp,sync_playwright() as pw:
 html=Path(tmp)/'Valo-Demo.html'
 subprocess.run(['node','bundle.mjs',str(html)],cwd=base,check=True)
 browser=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox'])
 print('Chromium',browser.version)
 checks=0
 for width in [390,1440]:
  p=browser.new_page(viewport=dict(width=width,height=950))
  p.goto(html.as_uri())
  p.add_script_tag(content=axe)
  def press(action):p.locator('[data-act="'+action+'"]').first.click(timeout=3000)
  def audit(title):
   global checks
   checks+=1
   result=p.evaluate("""async()=>{const a=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
   return {passes:a.passes.length,manual:a.incomplete.length,violations:a.violations.map(v=>({id:v.id,n:v.nodes.length,e:v.nodes[0].html.slice(0,90),msg:v.nodes[0].failureSummary.slice(0,180)}))}}""")
   print(width,title,result,flush=True)
   if result['violations']:summary.append([width,title,result['violations']])
  for action in ['home','loan','help','cash']:
   press('tab:'+action)
   audit(action)
  press('controls');audit('role controls');press('close')
  for role in ['cedar','ops','fund']:
   press('switch');press('switch:'+role);audit(role)
  p.close()
 print(checks,'axe-core views surveyed.',len(summary),'views with automated violations.')
 server=subprocess.Popen(['node','server.mjs'],cwd=base,env={**os.environ,'PORT':str(port),'VALO_DB':str(Path(tmp)/'test.sqlite')},stdout=subprocess.PIPE)
 try:
  server.stdout.readline()
  page=browser.new_page(viewport=dict(width=390,height=844))
  cdp=page.context.new_cdp_session(page)
  cdp.send('Network.enable')
  cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':150,'downloadThroughput':500000/8,'uploadThroughput':200000/8,'connectionType':'cellular3g'})
  before=time.perf_counter()
  page.goto('http://127.0.0.1:'+str(port));page.get_by_role('heading',name='Sign in').wait_for()
  print('Simulated 500 kbps down, 200 kbps up, 150ms latency, 390px. Cold sign-in visible in',round(time.perf_counter()-before,2),'seconds.')
  page.locator('[name=pass]').fill('merchant-27')
  before=time.perf_counter()
  page.locator('[type=submit]').click()
  page.get_by_role('heading',name='Loan offers').wait_for()
  print('Sign-in submission to visible loan offers',round(time.perf_counter()-before,2),'seconds.')
 finally:
  server.terminate();server.wait(timeout=4)
 browser.close()
 if summary:raise SystemExit(1)
