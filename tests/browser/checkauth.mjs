import {chromium as pw} from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await pw.launch({args:['--disable-gpu','--disable-dev-shm-usage'],executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,headless:true})
try {
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e)})
  page.on('console',msg=>{if(msg.type()==='error') console.log(msg.text().slice(0,200))})
  page.setDefaultTimeout(25000)
  const btn=name=>page.getByRole('button',{name,exact:true})
  const url='http://127.0.0.1:8090'
  const supa='http://127.0.0.1:54321'
  const user={id:'11111111-1111-4111-8111-111111111111',email:'student@example.test',role:'authenticated',aud:'authenticated',app_metadata:{},user_metadata:{}}
  const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url')
  const access_token=[encode({alg:'HS256',typ:'JWT'}),encode({sub:user.id,exp:Math.floor(Date.now()/1000)+3600,role:user.role}),encode({})].join('.')
  let data={user_id:user.id,display_name:'',language:'en',timezone:'Asia/Kolkata'}
  await page.route('**/api/setup',r=>r.fulfill({json:{auth:{state:'ready',google:true},schema:{state:'ready'},ready:true,timezone:'Asia/Kolkata'}}))
  await page.route('**/api/config',r=>r.fulfill({json:{url:supa,key:'sb_publishable_'+'z'.repeat(24)}}))
  await page.route('**/api/workspace',r=>{
    if(r.request().headers().authorization!=='Bearer '+access_token) return r.fulfill({status:401})
    if(r.request().method()==='PATCH') data={...data,...r.request().postDataJSON()}
    return r.fulfill({json:data})
  })
  let updated=0;let recovered=0;let google=0;let resent=0; let limited=false; let exchanged=0
  await page.route(supa+'/**',async r=>{
    const path=new URL(r.request().url()).pathname
    if(path.endsWith('/recover')) {
      assert.equal(new URL(r.request().url()).searchParams.get('redirect_to'),url+'/?reset=1')
      assert(r.request().postDataJSON().code_challenge)
      recovered++
      return r.fulfill({json:{}})
    }
    if(path.endsWith('/authorize')) {
      const dest=new URL(r.request().url())
      assert.equal(dest.searchParams.get('redirect_to'),url+'/')
      assert.equal(dest.searchParams.get('provider'),'google')
      assert(dest.searchParams.get('code_challenge'))
      google++
      return r.fulfill({status:302,headers:{Location:url+'/?code=test-code'}})
    }
    if(path.endsWith('/user')&&r.request().method()==='PUT'){
      assert.equal(r.request().postDataJSON().password,'new-password')
      updated++
      return r.fulfill({json:user})
    }
    if(path.endsWith('/resend')) {
      const req=r.request(), payload=req.postDataJSON()
      assert.equal(payload.email,user.email)
      assert.equal(payload.type,'signup')
      assert(!payload.password)
      assert.equal(new URL(req.url()).searchParams.get('redirect_to'),url+'/')
      assert(payload.code_challenge)
      resent++
      if(limited) return r.fulfill({status:429,json:{code:'over_email_send_rate_limit',msg:'email rate limit exceeded'}})
      return r.fulfill({json:{}})
    }
    if (path.endsWith('/token')) {
      if (new URL(r.request().url()).searchParams.get('grant_type')==='password')
        return r.fulfill({status:400,json:{code:'email_not_confirmed',msg:'Email not confirmed'}})
      const payload=r.request().postDataJSON()
      assert(payload.code_verifier)
      assert.equal(payload.auth_code,'test-code')
      exchanged++
    }
    if (path.endsWith('/logout')) return r.fulfill({status:204})
    if (path.endsWith('/signup')) return r.fulfill({json:user})
    if (path.endsWith('/token')) return r.fulfill({json:{user,access_token,refresh_token:'fixture',expires_in:3600,token_type:'bearer'}})
    return r.fulfill({json:user})
  })
  await page.goto(url,{waitUntil:'networkidle'})
  await btn('Continue').click()
  await btn('Resend confirmation email').click()
  assert.equal(resent,0)
  await page.getByLabel('Email address').fill(user.email)
  await page.getByLabel('Password').fill('fixture-password')
  await btn('Sign in').click()
  await page.getByText(/Email not confirmed/).waitFor()
  await btn('Resend confirmation email').click()
  await page.getByText(/Request accepted/).waitFor()
  assert.equal(resent,1)
  assert(await page.getByRole('button',{name:/before retrying/}).isDisabled())
  await page.goto(url+'/?code=test-code')
  await page.getByLabel('Display name').waitFor()
  assert.equal(exchanged,1)
  assert(!page.url().includes('code='))
  await btn('Sign out').click()
  await btn('Continue').waitFor()
  await page.goto(url+'/#error=access_denied&error_code=otp_expired&error_description=bad')
  await page.getByText(/This link has expired/).waitFor()
  assert(!page.url().includes('otp_expired'))
  await page.evaluate(()=>localStorage.clear())
  await page.goto(url+'/?code=missing-verifier')
  await page.getByText(/Automatic sign-in did not finish/).waitFor()
  assert.equal(exchanged,1)
  await page.setViewportSize({width:390,height:844})
  await page.getByLabel('Email address').fill(user.email)
  limited=true
  await btn('Resend confirmation email').click()
  await page.getByText(/Supabase reached its email limit/).waitFor()
  assert.equal(resent,2)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  if (process.env.PA_TEST_SCREENSHOTS) await page.screenshot({path:'checked-recovery.png',fullPage:true})
  await page.evaluate(()=>localStorage.clear())
  await page.goto(url,{waitUntil:'networkidle'})
  await btn('Continue').click()
  await page.getByLabel('Email address').fill(user.email)
  await btn('Forgot password?').click()
  await btn('Send reset link').click()
  await page.getByText(/If an account exists/).waitFor()
  assert.equal(recovered,1)
  await page.goto(url+'/?reset=1&code=test-code')
  await page.getByLabel('New password').fill('new-password')
  await page.getByLabel('Confirm password').fill('mismatch')
  await btn('Update password').click()
  await page.getByText('Passwords must match.').waitFor()
  assert.equal(updated,0)
  await page.getByLabel('Confirm password').fill('new-password')
  await btn('Update password').click()
  await page.getByText('Password updated.').waitFor()
  assert.equal(updated,1)
  await btn('Sign out').click()
  await btn('Continue').click()
  await btn('Continue with Google').click()
  await page.getByLabel('Display name').waitFor()
  assert.equal(google,1)
  assert(!page.url().includes('code='))
  console.log('Recovery and OAuth browser flows passed with mocked HTTP.')
  assert.deepEqual(errors,[])
  console.log('Resend, 429, unconfirmed login, duplicate guard, missing verifier, expired link and successful PKCE exchange passed against test-only HTTP fixtures.')
}finally{await browser.close()}
