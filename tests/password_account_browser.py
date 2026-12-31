"""Isolated sign-in page and password-change checks. All service calls are intercepted.
Synthetic accounts only; no emails are sent and nothing reaches production.
"""
import base64,json,os,time
from pathlib import Path
from urllib.parse import parse_qs,urlencode,urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('MAUVE_BASE_URL','http://127.0.0.1:3000')
settings=dict(line.split('=',1) for line in Path('.env.production.local').read_text().splitlines() if '=' in line and not line.startswith('#'))
API=settings['NEXT_PUBLIC_SUPABASE_URL']
S='66666666-6666-4666-8666-666666666666'
GOOD='a-good-test-password'
club={'players':[],'seasons':[{'id':S,'name':'Test season','competition':'Test league','format':'7v7'}],'roster':[],'matches':[]}
errors=[]
def identity(kind):
 return {'id':'33333333-3333-4333-8333-333333333333','aud':'authenticated','role':'authenticated','email':kind+'@example.com','app_metadata':{},'user_metadata':{},'created_at':'2026-11-09T00:00:00Z'}
def session(kind):
 encode=lambda x:base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip('=')
 jwt=encode({'alg':'HS256','typ':'JWT'})+'.'+encode({'sub':identity(kind)['id'],'exp':int(time.time())+3600,'aud':'authenticated','role':'authenticated'})+'.contract-only'
 return {'access_token':jwt,'refresh_token':'contract-only','expires_in':3600,'expires_at':int(time.time())+3600,'token_type':'bearer','user':identity(kind)}
def new_context(browser,kind=None,width=390):
 state={'kind':kind,'saved':[],'emails':[],'resets':[],'verified':[],'reject':None,'offline':False}
 context=browser.new_context(viewport={'width':width,'height':1000})
 if kind:context.add_init_script('localStorage.setItem("mauve-fc-auth",'+json.dumps(json.dumps(session(kind)))+')')
 def stub(route):
  req=route.request;path=req.url.split(API)[-1];body=req.post_data_json if req.post_data else {};payload={};status=200
  if req.method=='OPTIONS':pass
  elif path.startswith('/auth/v1/user') and req.method=='PUT':
   if state['reject']:status=422;payload={'code':state['reject'],'error_code':state['reject'],'msg':'Rejected'}
   else:state['saved'].append(body['password']);payload=identity(state['kind'])
  elif path.startswith('/auth/v1/user'):payload=identity(state['kind']) if state['kind'] else {};status=200 if state['kind'] else 401
  elif path.startswith('/auth/v1/otp'):assert body['create_user'] is False;state['emails'].append(body['email'])
  elif path.startswith('/auth/v1/recover'):
   if state['reject']:status=429;payload={'code':state['reject'],'error_code':state['reject'],'msg':'Rejected'}
   else:state['resets'].append((body['email'],parse_qs(urlparse(req.url).query)['redirect_to'][0]))
  elif path.startswith('/auth/v1/verify') and state['offline']:route.abort();return
  elif path.startswith('/auth/v1/verify'):
   if body['token_hash']!='good-token':status=403;payload={'code':'otp_expired','error_code':'otp_expired','msg':'Expired'}
   else:state['verified'].append(body['type']);state['kind']='player';payload=session('player')
  elif path.startswith('/auth/v1/token'):
   if body.get('password')!=GOOD:status=400;payload={'message':'Invalid credentials'}
   else:state['kind']='player';payload=session('player')
  elif path.startswith('/auth/v1/logout'):state['kind']=None
  elif path.endswith('/get_team_access'):payload={'member':True,'role':state['kind'],'playerId':None}
  elif path.endswith('/get_public_club') or path.endswith('/get_captain_club'):payload=club
  elif path.endswith('/get_team_club'):payload={**club,'rsvps':[],'lineups':[]}
  elif path.endswith('/get_lineup_posts') or path.startswith('/rest/v1/match_drafts'):payload=[]
  else:status=403;payload={'message':'No real calls allowed'}
  route.fulfill(status=status,content_type='application/json',headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'},body=json.dumps(payload))
 context.route(API+'/**',stub)
 page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
 return context,page,state
def fits(page,width):assert page.evaluate('document.documentElement.scrollWidth')<=width
def alert(page):return page.locator('.auth-error[role="alert"]')
Path('artifacts').mkdir(exist_ok=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
 # Password first; the emailed link is one deliberate step away and reversible.
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/',wait_until='networkidle')
 expect(page.get_by_label('Password',exact=True)).to_be_visible()
 expect(page.get_by_role('button',name='Email me a sign-in link',exact=True)).to_be_hidden()
 page.screenshot(path='artifacts/sign-in-390.png');fits(page,390)
 page.get_by_text('Other ways to sign in',exact=True).click()
 page.get_by_role('button',name='Email me a sign-in link',exact=True).click()
 expect(page.get_by_label('Password',exact=True)).to_have_count(0)
 page.get_by_role('textbox',name='Email',exact=True).fill('player@example.com')
 page.screenshot(path='artifacts/sign-in-link-390.png')
 page.get_by_role('button',name='Send sign-in link',exact=True).click()
 expect(page.get_by_role('button',name='Use a sign-in code instead',exact=True)).to_be_visible();assert state['emails']==['player@example.com']
 page.get_by_role('button',name='Use my password instead',exact=True).click()
 expect(page.get_by_role('textbox',name='Email',exact=True)).to_have_value('player@example.com')
 page.get_by_label('Password',exact=True).fill(GOOD);page.get_by_role('button',name='Sign in',exact=True).click()
 expect(page.get_by_role('heading',name='Team',exact=True)).to_be_visible(timeout=15000)
 print('PASS password-first sign-in, optional emailed link and return to password',flush=True)
 # A signed-in player reaches the form from the Team area.
 page.get_by_role('link',name='Password',exact=True).click()
 expect(page.get_by_label('New password',exact=True)).to_be_visible(timeout=15000)
 page.screenshot(path='artifacts/password-form-390.png');fits(page,390)
 new,confirm,save=page.get_by_label('New password',exact=True),page.get_by_label('Confirm password',exact=True),page.get_by_role('button',name='Save password',exact=True)
 new.fill('another-good-password');confirm.fill('a-different-password');save.click();expect(alert(page)).to_contain_text('do not match');assert not state['saved']
 confirm.fill('another-good-password')
 for code,message in [('same_password','already your password'),('weak_password','stronger password'),('reauthentication_needed','sign out and sign in again'),('unexpected_failure','could not be saved')]:
  state['reject']=code;save.click();expect(alert(page)).to_contain_text(message);expect(new).to_have_value('another-good-password')
 assert not state['saved']
 state['reject']=None;save.click()
 expect(page.get_by_role('status').filter(has_text='Password saved.')).to_be_visible();assert state['saved']==['another-good-password']
 assert page.url.endswith('/login/')
 page.screenshot(path='artifacts/password-saved-390.png')
 page.get_by_role('button',name='Set or change password',exact=True).click();expect(new).to_have_value('')
 page.get_by_role('button',name='Cancel',exact=True).click();expect(new).to_have_count(0);assert len(state['saved'])==1
 page.get_by_role('button',name='Sign out',exact=True).click();expect(page.get_by_role('button',name='Sign in',exact=True)).to_be_visible()
 print('PASS player password change, validation, service errors, cancel and sign-out',flush=True);context.close()
 # A captain who has only ever used emailed links can set a first password.
 for width in (390,1440):
  context,page,state=new_context(browser,'captain',width)
  page.goto(BASE+'/captain/fixtures/',wait_until='networkidle')
  page.screenshot(path=f'artifacts/captain-account-{width}.png');fits(page,width)
  if width==390:page.get_by_role('button',name='Captain menu').click()
  page.get_by_role('link',name='Password',exact=True).click()
  page.get_by_label('New password',exact=True).fill(GOOD);page.get_by_label('Confirm password',exact=True).fill(GOOD)
  page.get_by_role('button',name='Save password',exact=True).click()
  expect(page.get_by_role('status').filter(has_text='Password saved.')).to_be_visible();assert state['saved']==[GOOD]
  expect(page.get_by_role('link',name='Open captain’s area')).to_be_visible();context.close()
 print('PASS captain sets a first password at mobile and desktop widths',flush=True)
 # A forgotten password: request the email, then open its link and choose a new one.
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/',wait_until='networkidle')
 page.get_by_role('textbox',name='Email',exact=True).fill('player@example.com')
 page.get_by_role('button',name='Forgot password?',exact=True).click()
 expect(page.get_by_role('heading',name='Reset your password',exact=True)).to_be_visible()
 expect(page.get_by_role('textbox',name='Email',exact=True)).to_have_value('player@example.com')
 expect(page.get_by_label('Password',exact=True)).to_have_count(0)
 page.screenshot(path='artifacts/reset-request-390.png');fits(page,390)
 send=page.get_by_role('button',name='Send reset link',exact=True)
 state['reject']='over_email_send_rate_limit';send.click();expect(alert(page)).to_contain_text('couldn’t send the reset email')
 state['reject']=None;send.click()
 expect(page.get_by_role('status').filter(has_text='password reset email is on its way')).to_be_visible()
 assert state['resets']==[('player@example.com',BASE+'/login/')],state['resets'];assert not state['emails']
 expect(send).to_have_count(0);expect(page.get_by_role('button',name='Use a sign-in code instead',exact=True)).to_have_count(0)
 page.screenshot(path='artifacts/reset-sent-390.png');fits(page,390);context.close()
 context,page,state=new_context(browser);state['kind']='player';link=session('player')
 page.goto(BASE+'/login/#'+urlencode({k:link[k] for k in ('access_token','refresh_token','expires_in','expires_at','token_type')}|{'type':'recovery'}),wait_until='networkidle')
 expect(page.get_by_role('heading',name='Set your password.',exact=True)).to_be_visible(timeout=15000)
 page.screenshot(path='artifacts/reset-choose-390.png')
 page.get_by_label('New password',exact=True).fill('a-brand-new-password');page.get_by_label('Confirm password',exact=True).fill('a-brand-new-password')
 page.get_by_role('button',name='Save password & open team',exact=True).click()
 expect(page.get_by_role('heading',name='Team',exact=True)).to_be_visible(timeout=15000);assert state['saved']==['a-brand-new-password'];context.close()
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',wait_until='networkidle')
 expect(alert(page)).to_contain_text('invalid or expired');expect(page.get_by_role('button',name='Forgot password?',exact=True)).to_be_visible();context.close()
 print('PASS forgotten password email request, reset link and expired link',flush=True)
 # A sign-in email link signs in as soon as it opens. A used one offers a new link.
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/#token_hash=good-token&type=email')
 expect(page.get_by_role('heading',name='Team',exact=True)).to_be_visible(timeout=15000);assert state['verified']==['email'],state['verified'];context.close()
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/#token_hash=used-token&type=email',wait_until='networkidle')
 expect(alert(page)).to_contain_text('invalid or expired');expect(page.get_by_role('button',name='Send sign-in link',exact=True)).to_be_visible();assert '#' not in page.url
 page.screenshot(path='artifacts/email-link-expired-390.png');fits(page,390);context.close()
 # Recovery links are also shared by captains in chats, so previews must not use them up.
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/#token_hash=good-token&type=recovery',wait_until='networkidle')
 expect(page.get_by_role('heading',name='Choose a new password',exact=True)).to_be_visible();assert not state['verified']
 page.get_by_role('button',name='Continue',exact=True).click()
 page.get_by_label('New password',exact=True).fill('a-brand-new-password');page.get_by_label('Confirm password',exact=True).fill('a-brand-new-password')
 page.get_by_role('button',name='Save password & open team',exact=True).click()
 expect(page.get_by_role('heading',name='Team',exact=True)).to_be_visible(timeout=15000);assert state['verified']==['recovery'] and len(state['saved'])==1;context.close()
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/#token_hash=used-token&type=recovery',wait_until='networkidle')
 page.get_by_role('button',name='Continue',exact=True).click();expect(alert(page)).to_contain_text('invalid or expired')
 page.get_by_role('button',name='Back to sign in',exact=True).click()
 expect(page.get_by_role('button',name='Forgot password?',exact=True)).to_be_visible();context.close()
 # An expired invitation says what to do next instead of offering a button that can't work.
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/#token_hash=old-token&type=invite',wait_until='networkidle')
 proceed=page.get_by_role('button',name='Continue',exact=True);state['offline']=True;proceed.click()
 expect(alert(page)).to_contain_text('try again');expect(proceed).to_be_enabled()
 state['offline']=False;proceed.click()
 expect(page.get_by_role('heading',name='This link has expired',exact=True)).to_be_visible();expect(alert(page)).to_contain_text('newer invitation email')
 expect(proceed).to_have_count(0);page.screenshot(path='artifacts/invite-expired-390.png');fits(page,390)
 page.get_by_role('button',name='Back to sign in',exact=True).click()
 expect(page.get_by_role('button',name='Sign in',exact=True)).to_be_visible();context.close()
 print('PASS one-tap sign-in email links, protected recovery links, used links and expired invitations',flush=True)
 # Signed-out visitors never see the form.
 context,page,state=new_context(browser)
 page.goto(BASE+'/login/?account=password',wait_until='networkidle')
 expect(page.get_by_role('button',name='Sign in',exact=True)).to_be_visible();expect(page.get_by_label('New password',exact=True)).to_have_count(0);context.close()
 assert not errors,errors
 print('PASS signed-out gate; zero browser errors',flush=True)
 browser.close()
