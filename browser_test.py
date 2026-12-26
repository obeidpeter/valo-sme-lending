"""Browser journeys. Run with Playwright for Python and Chromium installed."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
from tempfile import TemporaryDirectory
import os,subprocess,json,time,statistics
base=Path(__file__).resolve().parent
output=Path(os.environ.get('VALO_SHOTS',base/'screenshots'))
output.mkdir(exist_ok=True)
port=int(os.environ.get('BROWSER_TEST_PORT','18768'))
url='http://127.0.0.1:'+str(port)
old=[]
def check(s):
 print('PASS',s,flush=True)
 old.append(s)

def text(p,s):
 expect(p.locator('body')).to_contain_text(s,timeout=5000)
def press(p,s):
 p.locator('[data-act="'+s+'"]').first.click()
def snap(p,s):
 p.screenshot(path=str(output/(s+'.png')),full_page=True)
def submit(p,form):
 p.locator('form[data-type="'+form+'"] button[type=submit]').click()
def account(p,role):
 press(p,'switch');press(p,'switch:'+role)
def modalcheck(p):
 p.locator('dialog[open] input[type=checkbox]').check()
def ready(p):
 p.locator('#workspace').wait_for()
def wide(p):
 assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),(p.url,p.viewport_size)
def refresh(p):
 p.reload();ready(p)
def reset(p,n):
 press(p,'controls');press(p,'reset:'+n);submit(p,'reset:'+n)
 p.locator('dialog').wait_for(state='hidden')
def setup(b):
 pages={}
 for role,pwd in [('sme','merchant-27'),('ops','desk-27'),('cedar','cedar-27'),('grove','grove-27'),('fund','treasury-27')]:
  p=b.new_page(viewport={'width':1440,'height':980})
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.set_default_timeout(5000)
  p.goto(url)
  if role=='sme':
   text(p,'Sign in');snap(p,'login')
  p.locator('input[name=account]').fill(role)
  p.locator('input[name=pass]').fill(pwd)
  submit(p,'login')
  text(p,'Demo controls')
  pages[role]=p
 return [pages[role] for role in ['sme','ops','cedar','grove','fund']]
def exercise(b):
 sme,ops,cedar,grove,fund=setup(b)
 check('Five authenticated workspaces opened')
 reset(ops,'new')
 refresh(sme)
 press(sme,'tab:loan')
 press(sme,'profile');submit(sme,'profile')
 text(sme,'Amount to borrow')
 press(sme,'tab:cash')
 press(sme,'statement')
 sme.locator('#csv').set_input_files(str(base/'sample.csv'))
 submit(sme,'statement')
 text(sme,'₦956,666.66')
 check('Business profile and synthetic CSV import')
 press(sme,'tab:loan')
 sme.locator('input[name=consent]').check()
 sme.locator('input[name=amount]').fill('3000000');submit(sme,'apply')
 text(sme,'Above the indicative limit')
 check('Affordability block in the server UI')
 sme.locator('input[name=amount]').fill('2000000');submit(sme,'apply')
 text(sme,'Awaiting business verification')
 refresh(cedar);text(cedar,'No application')
 refresh(ops)
 ops.locator('input[name=confirm]').check();submit(ops,'verify')
 text(ops,'Review')
 check('Consent, application and operations verification')
 for p in [cedar,grove]:
  refresh(p)
  p.locator('form[data-type=offer] input[name=confirm]').check()
  submit(p,'offer')
  text(p,'Revise existing offer')
  assert 'Grove Credit' not in cedar.locator('main').inner_text()
 refresh(sme)
 text(sme,'2 available');snap(sme,'server-overview')
 press(sme,'tab:loan');text(sme,'₦2,210,000');text(sme,'69.57%')
 check('Two independent offers, lender isolation and cost disclosure')
 press(sme,'accept:cedar');modalcheck(sme);submit(sme,'accept:cedar');text(sme,'Waiting for disbursement')
 refresh(grove);text(grove,'No application')
 press(sme,'cancel');submit(sme,'cancel');text(sme,'₦2,210,000')
 refresh(grove);text(grove,'Revise existing offer')
 press(sme,'accept:cedar');modalcheck(sme);submit(sme,'accept:cedar');text(sme,'Waiting for disbursement')
 refresh(grove);text(grove,'No application')
 refresh(cedar);text(cedar,'Decline to fund');press(cedar,'release');submit(cedar,'release');text(cedar,'Repayment schedule')
 check('One acceptance, cancellation and re-acceptance, rival access closed, disbursement')
 refresh(sme);press(sme,'tab:help')
 sme.locator('[name=text]').fill('Please check when the first payment is due.');submit(sme,'ticket')
 text(sme,'Awaiting review')
 refresh(ops);ops.locator('input[name=answer]').fill('31 January 2027');submit(ops,'resolve:0')
 text(ops,'Answered')
 refresh(sme);press(sme,'tab:help');text(sme,'31 January 2027')
 check('Borrower support and operations response')
 for i,amount in enumerate(['726666.67','726666.67','726666.66']):
  refresh(ops);press(ops,'advance:30');text(ops,'Scenario date advanced')
  refresh(sme);press(sme,'tab:loan');press(sme,'payment')
  expect(sme.locator('dialog [name=amount]')).to_have_value(amount)
  if not i:
   sme.context.set_offline(True)
   submit(sme,'payment');text(sme,'No connection')
   sme.context.set_offline(False)
   refresh(sme);press(sme,'tab:loan');text(sme,'No payments')
   press(sme,'payment')
   check('Browser connection loss, no phantom payment, reconnect')
  submit(sme,'payment');text(sme,'REC-00'+str(i+1))
  if not i:
   snap(sme,'payment')
   refresh(fund);text(fund,'₦1,333,333.33');snap(fund,'capital')
   press(sme,'payment');sme.locator('dialog [name=ref]').fill('REC-001')
   submit(sme,'payment');text(sme,'already been applied');press(sme,'close')
   check('First payment, capital exposure and duplicate receipt block')
 text(sme,'Repaid');snap(sme,'settled')
 refresh(fund);text(fund,'₦150,000')
 refresh(ops);press(ops,'tab:ledger')
 text(ops,'₦4,210,000 on each side');text(ops,'Balanced')
 snap(ops,'ledger')
 check('Three instalments settle to kobo, lender journal reconciles, capital margin')
 press(ops,'tab:lab');text(ops,'18 / 18 passed');snap(ops,'evidence')
 check('Recorded Ethereum evidence loads from authenticated server')
 reset(ops,'late');refresh(cedar);text(cedar,'Arrears review')
 submit(cedar,'default');text(cedar,'Default recorded')
 refresh(ops);press(ops,'writeoff');submit(ops,'writeoff');text(ops,'Saved')
 press(ops,'payment');ops.locator('dialog [name=amount]').fill('560000');submit(ops,'payment');text(ops,'REC-002')
 press(ops,'tab:ledger');text(ops,'Recovery income');text(ops,'Balanced');snap(ops,'recovery')
 refresh(fund);text(fund,'Outstanding claim, written off')
 expect(fund.locator('.entry',has_text='Principal at default risk').locator('b')).to_have_text('₦0')
 check('Late scenario, manual default, write-off and partial recovery')
 press(ops,'tab:home');press(ops,'access:fund');submit(ops,'access:fund');text(ops,'Restore')
 refresh(fund);text(fund,'Workspace paused')
 press(ops,'access:fund');submit(ops,'access:fund');expect(ops.locator('[data-act="access:fund"]')).to_have_text('Pause')
 refresh(fund);text(fund,'Capital overview')
 check('Access suspension and restoration')
 for pg in [sme,ops,cedar,grove,fund]:
  pg.close()
def offline(b,url):
 p=b.new_page(viewport={'width':1440,'height':1050})
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.set_default_timeout(5000)
 p.goto(url);ready(p)
 snap(p,'overview')
 p.keyboard.press('Tab');assert p.evaluate("document.activeElement.className==='skip'")
 p.keyboard.press('Enter');p.keyboard.press('Tab')
 check('Keyboard skip link')
 assert p.evaluate("performance.getEntriesByType('resource').filter(x=>x.name.startsWith('http')).length===0")
 check('No remote browser resource requested by standalone demo')
 for width in [320,360,390,768,1024,1440]:
  p.set_viewport_size({'width':width,'height':844})
  for tab in ['home','cash','help','loan']:
   press(p,'tab:'+tab);wide(p)
   if tab=='home' and width==390:snap(p,'mobile')
   if tab=='loan' and width==390:snap(p,'mobile-options')
   if tab=='loan' and width==1440:snap(p,'options')
 check('No page-level horizontal overflow across 24 borrower page and width combinations')
 for role in ['cedar','ops','fund','sme']:
  account(p,role);wide(p)
  if role in ['ops','cedar']:snap(p,role)
 p.set_viewport_size({'width':390,'height':844})
 press(p,'tab:loan');press(p,'accept:cedar');modalcheck(p);submit(p,'accept:cedar')
 account(p,'cedar');press(p,'release');submit(p,'release')
 account(p,'ops');press(p,'advance:30');wide(p)
 account(p,'sme');press(p,'payment');submit(p,'payment')
 refresh(p);text(p,'₦1,453,333.33');snap(p,'mobile-payment')
 account(p,'fund');text(p,'₦1,333,333.33');wide(p)
 press(p,'tab:lab');text(p,'18 / 18 passed');wide(p)
 check('Mobile role-switch journey, disbursement, first payment, reload and evidence')
 p.close()
with TemporaryDirectory() as tmp,sync_playwright() as pw:
 errors=[]
 html=Path(tmp)/'Valo-Demo.html'
 subprocess.run(['node','bundle.mjs',str(html)],cwd=base,check=True)
 server=subprocess.Popen(['node','server.mjs'],cwd=base,env={**os.environ,'PORT':str(port),'VALO_DB':str(Path(tmp)/'test.sqlite')},stdout=subprocess.PIPE)
 try:
  print(server.stdout.readline())
  browser=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox'])
  print('Chromium',browser.version)
  offline(browser,html.as_uri())
  exercise(browser)
  timings=[]
  page=browser.new_page()
  for i in range(5):
   page.goto(html.as_uri());ready(page)
   timings.append(page.evaluate('performance.getEntriesByType("navigation")[0].loadEventEnd'))
  browser.close()
  assert not errors,errors
  check('No uncaught JavaScript errors')
  print('Offline file',html.stat().st_size,'bytes. Five file:// load events, ms',timings,'median',statistics.median(timings))
  print(len(old),'browser checkpoints passed')
 finally:
  server.terminate();server.wait(timeout=4)
