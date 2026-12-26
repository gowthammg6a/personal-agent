import {lazy, Suspense, useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BookOpen, Clock3, Moon, Sun} from 'lucide-react'
import {MotionConfig, motion} from 'framer-motion'
import {Guide} from './components/Guide'
import Orb from './components/Orb'
import Brand from './components/Brand'
import Setup from './pages/Setup'
import {readCallback} from './services/confirmation'
import {useChecks} from './hooks/useChecks'
import '@fontsource-variable/manrope'
import './style.css'

const Account = lazy(() => import('./pages/Account'))
const isLocal = ['localhost','127.0.0.1'].includes(location.hostname)
const googleReturn=location.pathname==='/google/callback'
if(googleReturn) {
  const params=new URLSearchParams(location.search)
  sessionStorage.setItem('pa-google',JSON.stringify({state:params.get('state'),code:params.get('code')}))
  history.replaceState(null,'','/')
}
const hadCallback = googleReturn||readCallback(location.href).present

function App() {
  const [light,toggle] = useState(()=> localStorage.getItem('pa-theme')==='light')
  const [guide,open] = useState(false)
  const [account,show] = useState(hadCallback || localStorage.getItem('pa-screen')==='account')
  const [status,check] = useChecks()
  useEffect(()=>{
    localStorage.setItem('pa-theme', light?'light':'dark')
    document.documentElement.dataset.theme=light?'light':'dark'
  },[light])
  useEffect(() => {
    // Some browsers navigate to a new fragment in the already-open tab.
    function handleFragment() {
      if (readCallback(location.href).present) location.reload()
    }
    window.addEventListener('hashchange', handleFragment)
    return () => window.removeEventListener('hashchange', handleFragment)
  },[])
  function screen(enabled) {
    localStorage.setItem('pa-screen',enabled?'account':'checks')
    show(enabled)
  }
  const viewAccount = status.ready && account
  const frame = children => (
    <div className="shell">
      <header className="bar flex items-center justify-between">
        <Brand/>
        <nav className="flex items-center">
          <button className="textbtn" onClick={()=>open(true)}><BookOpen size={17}/>Setup guide</button>
          <div className="separator"/>
          <button aria-label={light?'Switch to dark theme':'Switch to light theme'} className="icon" onClick={()=>toggle(x=>!x)}>
            {light?<Moon size={19}/>:<Sun size={19}/>}
          </button>
        </nav>
      </header>
      <main>
        <div className="hero">
          <Orb light={light}/>
          <div className="tagline">One Agent.<br/><span>Endless Possibilities.</span></div>
        </div>
        <motion.section key={viewAccount?'account':'setup'} className="panel"
          initial={{y:8,opacity:0}} animate={{y:0,opacity:1}} transition={{duration:0.32}}>
          {children}
        </motion.section>
      </main>
      <footer className="bar flex items-center justify-between">
        <span className="flex items-center gap-2"><i className="dot"/>{isLocal?'Local workspace':'Personal workspace'}</span>
        <span className="flex items-center gap-2"><Clock3 size={14}/> {status.timezone || 'Asia/Kolkata'}</span>
      </footer>
    </div>
  )
  return <MotionConfig reducedMotion="user">
    {viewAccount
      ? <Suspense fallback={frame(<p>Loading account…</p>)}>
          <Account frame={frame} back={()=>screen(false)} status={status} light={light} toggle={()=>toggle(x=>!x)} guide={()=>open(true)}/>
        </Suspense>
      : frame(<Setup status={status} check={check} guide={()=>open(true)} next={()=>screen(true)}/>)}
    {guide&&<Guide hosted={status.hosted} issue={!isLocal && !status.online && status.issue} missing={status.configuration_required} complete={status.desk_ready} close={()=>open(false)} upgraded={status.chat_ready} configured={status.schema?.state==='ready'}/> }
  </MotionConfig>
}

createRoot(document.getElementById('root')).render(<App/>)
