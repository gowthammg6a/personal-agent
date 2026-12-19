import {lazy, Suspense, useEffect, useRef, useState} from 'react'
import {ArrowLeft, ArrowRight, Check, LoaderCircle, LogOut, Mail} from 'lucide-react'
import {readCallback, confirmationError, authMessage, isEmailLimit} from '../services/confirmation'
import {connect} from '../services/auth'
import {api} from '../services/api'

const Chat = lazy(()=>import('./Chat'))

function SignIn({client, back, initialError, google}) {
  const [forgot, setForgot] = useState(false)
  const [register,setRegister] = useState(false)
  const [action,setAction] = useState('')
  const busy = Boolean(action)
  const emailInput = useRef()
  const cooldownKey = 'pa:resend:' + client.supabaseUrl
  function remaining() {
    const until = Number(localStorage.getItem(cooldownKey)) || 0
    return Math.max(0, Math.min(3600, Math.ceil((until - Date.now())/1000)))
  }
  const [seconds,setSeconds] = useState(remaining)
  function cooldown(wait=60) {
    localStorage.setItem(cooldownKey, String(Date.now()+wait*1000))
    setSeconds(wait)
  }
  useEffect(() => {
    const update = () => setSeconds(remaining())
    const timer = setInterval(update,1000)
    window.addEventListener('storage',update)
    return () => {clearInterval(timer);window.removeEventListener('storage',update)}
  },[cooldownKey])
  const [message,setMessage] = useState(initialError)
  const [error,setError] = useState(!!initialError)
  async function resend() {
    if (busy || remaining() || !emailInput.current.reportValidity()) return
    const email = emailInput.current.value.trim()
    setAction('resend'); setMessage('')
    try {
      const {error} = await client.auth.resend({
        type:'signup', email, options:{emailRedirectTo:location.origin+'/'}
      })
      if (error) throw error
      cooldown()
      setError(false)
      setRegister(false)
      setMessage('Request accepted. If verification is pending, check your inbox and spam. Open only the newest link on this computer in this browser.')
    } catch (e) {
      if (e.status === 429 || isEmailLimit(e)) cooldown(isEmailLimit(e)?3600:60)
      setError(true); setMessage(authMessage(e))
    } finally {setAction('')}
  }
  async function oauth() {
    setMessage(''); setAction('google')
    try {
      const {error} = await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+'/'}})
      if (error) throw error
    } catch (e) {setAction('');setError(true);setMessage(authMessage(e))}
  }
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const email = String(fields.get('email')).trim()
    const password = String(fields.get('password'))
    setAction('submit'); setMessage('')
    try {
      if (forgot) {
        const {error} = await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/?reset=1'})
        if (error) throw error
        cooldown();setForgot(false);setError(false)
        setMessage('If an account exists, open the reset email in this browser to choose a new password.')
        return
      }
      const result = register
        ? await client.auth.signUp({email,password,options:{emailRedirectTo:location.origin+'/'}})
        : await client.auth.signInWithPassword({email,password})
      if (result.error) throw result.error
      if (!result.data.session) {
        if (register) cooldown()
        setError(false)
        setMessage('Check your email for a confirmation link. Open it in this browser, then sign in.')
      }
    } catch (e) {
      if (isEmailLimit(e)) {cooldown(3600); setRegister(false)}
      setError(true); setMessage(authMessage(e))
    } finally { setAction('') }
  }
  return <>
    <button className="textbtn" onClick={back} disabled={busy}><ArrowLeft size={15}/> Connection checks</button>
    <h1>{forgot?'Reset password':register?'Create an account':'Welcome back'}</h1>
    <p className="sub">{forgot?'Enter your account email to request a reset link.':'Use your email to access your private workspace.'}</p>
    <form onSubmit={submit}>
      <label>Email address<input ref={emailInput} readOnly={busy} type="email" name="email" autoComplete="email" placeholder="you@example.com" required/></label>
      {!forgot&&<label>Password<input name="password" type="password" required autoComplete={register?'new-password':'current-password'}
        minLength={register?8:1} placeholder={register?'At least 8 characters':'Enter your password'}/></label>}
      {!forgot&&!register&&<button className="textbtn forgot" type="button" disabled={busy} onClick={()=>{setMessage('');setForgot(true)}}>Forgot password?</button>}
      <button className="primary w-full" disabled={busy||((forgot||register)&&seconds>0)}>{forgot?'Send reset link':register?'Create account':'Sign in'} {action==='submit'?<LoaderCircle className="spin" size={16}/>:<ArrowRight size={17}/>}</button>
    </form>
    {message && <p role="status" className={'notice '+(error?'bad':'')}>{message}</p>}
    {google&&!forgot&&<button type="button" className="secondary w-full" disabled={busy} onClick={oauth}><b aria-hidden="true">G</b> Continue with Google</button>}
    {(!forgot||seconds>0)&&<button type="button" className="secondary resend w-full" disabled={busy || seconds>0} onClick={resend}>
      {action==='resend'?<LoaderCircle className="spin" size={16}/>:<Mail size={16}/>}
      {action==='resend'?'Requesting link…':seconds?'Wait '+(seconds>=60?Math.ceil(seconds/60)+' min':seconds+'s')+' before retrying':'Resend confirmation email'}
    </button>}
    <button className="textbtn centered" disabled={busy} onClick={()=>{setRegister(!forgot&&!register);setForgot(false);setMessage('')}}>{forgot?'Back to sign in':register?'Already registered? Sign in':'New here? Create an account'}</button>
  </>
}

function Password({client,done,session}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function update(e) {
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    if(form.get('password')!==form.get('again')) return setError('Passwords must match.')
    setBusy(true)
    try {
      const result=await client.auth.updateUser({password:form.get('password')})
      if(result.error) throw result.error
      done(true)
    }catch(e){setError(authMessage(e))}
    finally{setBusy(false)}
  }
  return <><h1>Choose a password</h1><p className="sub email">{session.user.email}</p>
    <form onSubmit={update}>
      <label>New password<input type="password" autoComplete="new-password" name="password" minLength={8} required/></label>
      <label>Confirm password<input type="password" autoComplete="new-password" name="again" minLength={8} required/></label>
      <button className="primary" disabled={busy}>Update password</button>
    </form>
    {error&&<p className="notice bad" role="alert">{error}</p>}
    <button className="textbtn centered" disabled={busy} onClick={()=>done(false)}>Cancel</button></>
}

function Profile({client, session, back, frame, status, light, toggle, guide, reset}) {
  const [view,setView] = useState('loading')
  const [passwordChanged,setPasswordChanged] = useState(false)
  const [profile,setProfile] = useState(null)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [saved,setSaved] = useState(false)
  const [dirty,setDirty] = useState(false)
  const [attempt,setAttempt] = useState(0)
  const token = useRef()
  token.current = session.access_token
  useEffect(() => {
    let ignore=false
    setError(''); setProfile(null)
    api('workspace',{token:token.current}).then(data=>{
      if (!ignore) {
        setProfile(data);setDirty(false)
        setView(old=>old==='loading'&&data.display_name?'chat':'profile')
      }
    }).catch(e=>{if (!ignore) setError(e.message)})
    return () => {ignore=true}
  },[attempt])

  async function save(event) {
    event.preventDefault()
    setBusy(true); setError(''); setSaved(false)
    try {
      const data = {display_name:profile.display_name.trim(), language:profile.language}
      const result = await api('workspace',{token:token.current,data})
      setProfile(result); setSaved(true); setDirty(false)
    } catch(e) {setError(e.message)}
    finally {setBusy(false)}
  }
  async function logout() {
    setBusy(true)
    try {
      const {error} = await client.auth.signOut({scope:'local'})
      if (error) throw error
      back()
    } catch (e) {setError(e.message);setBusy(false)}
  }
  const edit = e => {setDirty(true);setSaved(false);setProfile({...profile,[e.target.name]:e.target.value})}
  if(view==='password'||reset.active) return frame(<Password client={client} session={session} done={changed=>{
    setPasswordChanged(changed);reset.end();setView('profile')
  }}/>)
  if(view==='chat'&&profile) return <Suspense fallback={frame(<p>Opening your workspace…</p>)}>
    <Chat client={client} profile={profile} status={status} light={light} toggle={toggle}
      settings={()=>{setView('profile');setSaved(false)}} guide={guide}/>
  </Suspense>
  return frame(<>
    <div className="flex items-center justify-between">
      <div className="eyebrow"><span/>Profile</div>
      <button className="textbtn" onClick={logout} disabled={busy}>Sign out <LogOut size={15}/></button>
    </div>
    <h1>Your workspace</h1>
    <p className="sub email">{session.user.email}</p>
    {passwordChanged&&<p className="notice" role="status">Password updated.</p>}
    {profile?<form onSubmit={save}>
      <label>Display name<input name="display_name" autoComplete="name" value={profile.display_name} required
        maxLength={80} disabled={busy} onChange={edit} placeholder="Your name"/></label>
      <label>Preferred language<select name="language" value={profile.language} onChange={edit} disabled={busy}>
        <option value="en">English</option><option value="ta">தமிழ்</option><option value="ta-en">Tanglish</option>
      </select></label>
      <button className="primary w-full" disabled={busy || !profile.display_name.trim()}>Save profile {busy?<LoaderCircle className="spin" size={16}/>:<Check size={17}/>}</button>
    </form>:!error&&<p className="notice" role="status">Loading your profile…</p>}
    {error&&<p className="notice bad" role="alert">{error}</p>}
    {saved&&<p className="notice" role="status">Profile saved in Supabase.</p>}
    <button className="secondary w-full resend" disabled={busy||!profile?.display_name.trim()||dirty} onClick={()=>setView('chat')}>Open chat <ArrowRight size={16}/></button>
    <div className="flex justify-between gap-2"><button className="textbtn" disabled={busy} onClick={()=>{setSaved(false);setAttempt(x=>x+1)}}>Reload saved profile</button>
    <button className="textbtn" disabled={busy} onClick={()=>setView('password')}>Change password</button></div>
  </>)
}

export default function Account(props) {
  const {frame,back,status}=props
  const [resetting,setResetting]=useState(false)
  const [auth,setAuth] = useState(null)
  const [error,setError] = useState('')
  useEffect(() => {
    let subscription, ignore=false
    const callback = readCallback(location.href)
    const isReset = new URL(location.href).searchParams.get('reset')==='1' 
    connect().then(async client => {
      if (ignore) return
      // Wait for the SDK's existing PKCE exchange before removing its URL parameters.
      const init = await client.auth.initialize()
      if (ignore) return
      if (callback.present) history.replaceState(history.state, '', location.pathname)
      const {data,error} = await client.auth.getSession()
      if (ignore) return
      if (!data.session && callback.present) {
        setError(confirmationError(callback.code || init.error?.code))
      } else if (error) setError(authMessage(error))
      if(data.session && callback.present && isReset && !init.error) setResetting(true)
      if(data.session) localStorage.setItem('pa-screen','account')
      setAuth({client,session:data.session})
      subscription = client.auth.onAuthStateChange((_event,session) => {
        if (ignore) return
        if (_event==='PASSWORD_RECOVERY') setResetting(true)
        if (!session) setResetting(false)
        setAuth({client,session})
      }).data.subscription
    }).catch(e=>{if(!ignore) setError(e.message)})
    return () => { ignore=true; subscription?.unsubscribe() }
  },[])
  if (!auth) return frame(<><h2>{error?'Connection failed':'Checking session…'}</h2><p className="notice bad">{error}</p><button className="textbtn" onClick={back}>Back to setup</button></>)
  return auth.session ? <Profile key={auth.session.user.id} {...auth} {...props} reset={{active:resetting,end:()=>setResetting(false)}}/>
    : frame(<SignIn client={auth.client} back={back} google={status.auth?.google} initialError={error}/>)
}
