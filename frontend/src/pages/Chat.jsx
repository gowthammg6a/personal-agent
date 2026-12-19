import {useEffect,useRef,useState} from 'react'
import {Plus, Search, Settings, PanelLeft, X, Sun, Moon, Ellipsis, Pin, MessageSquare, Sparkles,
  ChevronDown, ShieldCheck, LogOut, LoaderCircle, SquarePen, GraduationCap, CodeXml, CalendarDays,
  BookOpen, Wallet, Feather, Check, FileText} from 'lucide-react'
import {motion} from 'framer-motion'
import Brand from '../components/Brand'
import Orb from '../components/Orb'
import ChatMessage from '../components/ChatMessage'
import ChatDialog from '../components/ChatDialog'
import Composer from '../components/Composer'
import useChat from '../hooks/useChat'
import './chat.css'
import useDesk from '../hooks/useDesk'
import Desk,{DeskNav,DeskDialog,sections} from './Desk'
import {Bell} from 'lucide-react'

const modes={general:['General Assistant',Sparkles],study:['Study Assistant',GraduationCap],
  coding:['Coding Assistant',CodeXml],research:['Research Assistant',BookOpen],
  productivity:['Productivity Assistant',CalendarDays],finance:['Finance Assistant',Wallet],creative:['Creative Assistant',Feather]}
const small=()=>window.matchMedia('(max-width: 800px)').matches

export default function Chat(props) {
  const {profile,client,status,light,toggle,settings,guide}=props
  const s=useChat(props)
  const [expanded,expand]=useState(!small())
  const [menu,showMenu]=useState(false)
  const [searching,setSearching]=useState(false)
  const scroll=useRef(),field=useRef(),find=useRef(),switcher=useRef(),sticky=useRef(true)
  const home=!s.chat
  const ready=status.chat_ready&&status.ai_configured
  const [label,ModeIcon]=modes[s.mode]||modes.general
  const name=profile.display_name||'there'
  function collapse(){if(small())expand(false)}
  const d=useDesk(props,s,collapse,field)
  function start(){d.go();s.newChat();collapse();setSearching(false);field.current?.focus()}
  function search(){expand(true);setSearching(true);requestAnimationFrame(()=>find.current?.focus())}
  useEffect(()=>{
    const mq=matchMedia('(max-width: 800px)')
    const resize=()=>expand(!mq.matches)
    const click=e=>{if(!switcher.current?.contains(e.target))showMenu(false)}
    const keys=e=>{
      if(e.key==='Escape'){showMenu(false);collapse()}
      if((e.ctrlKey||e.metaKey)&&e.key==='k'){e.preventDefault();search()}
    }
    mq.addEventListener('change',resize)
    document.addEventListener('pointerdown',click)
    document.addEventListener('keydown',keys)
    document.title='Personal Agent · Chat'
    return ()=>{mq.removeEventListener('change',resize);document.removeEventListener('pointerdown',click);document.removeEventListener('keydown',keys);document.title='Personal Agent'}
  },[])
  useEffect(()=>{sticky.current=true},[s.chat?.id,s.sending])
  useEffect(()=>{
    const el=scroll.current
    if(el&&sticky.current)el.scrollTop=el.scrollHeight
  },[s.rows,s.sending])
  async function logout(){
    try{const {error}=await client.auth.signOut({scope:'local'});if(error)throw error}
    catch(e){s.warn(e.message)}
  }
  const historyItem=item=><div key={item.id} className={'history-row '+(s.chat?.id===item.id?'current':'')}>
    <button className="chat-link" disabled={s.locked} onClick={()=>{d.go();s.open(item);collapse()}} title={item.title}>
      {item.pinned?<Pin size={15}/>:<MessageSquare size={15}/>}<span>{item.title}</span></button>
    <button disabled={s.locked} className="mini" aria-label={'Options for '+item.title} onClick={()=>s.setModal({kind:'options',item})}><Ellipsis size={17}/></button>
  </div>
  return <div className={'workspace '+(expanded?'expanded':'')}>
    {expanded&&<button className="scrim" aria-label="Close sidebar" onClick={collapse}/>}
    {expanded&&<aside className="rail">
      <div className="rail-head"><Brand/><button className="icon phone" aria-label="Hide sidebar" onClick={collapse}><X size={19}/></button></div>
      <button className="primary new" onClick={start} disabled={s.locked}><Plus size={20}/>New chat</button>
      {searching?<div className="find"><Search size={17}/><input ref={find} type="search" aria-label="Search history" maxLength={160} placeholder="Search chats" value={s.query} onChange={e=>s.search(e.target.value)}/>
        <button className="mini" aria-label="Clear search" onClick={()=>{s.search('');setSearching(false)}}><X size={15}/></button></div>:
        <button className="nav-row" onClick={search}><Search size={19}/>Search chats<kbd>Ctrl K</kbd></button>}
      <div className="rail-scroll">
      <button className={'nav-row '+(!d.page?'current':'')} onClick={()=>{d.go();collapse()}} disabled={s.locked}><Sparkles size={19}/>AI Agent</button>
      {status.desk_ready&&!searching&&<DeskNav d={d} s={s}/>}
      {!status.desk_ready&&<button className="setup-hint" onClick={guide}>Unlock workspace tools →</button>}
      <div className="history">
        {s.items.some(i=>i.pinned)&&<><h4>Pinned</h4>{s.items.filter(i=>i.pinned).map(historyItem)}</>}
        <h4>{s.query?'Search results':'Recent chats'}</h4>
        {s.items.filter(i=>!i.pinned).map(historyItem)}
        {!s.items.length&&!s.loading&&<p className="empty">{s.query?'No matching chats.':status.chat_ready?'Your conversations will appear here.':'Apply the chat upgrade to load history.'}</p>}
        {s.loading?<LoaderCircle className="spin" size={17}/>:s.more&&<button className="textbtn" onClick={()=>s.getList(s.items.length)}>Load more</button>}
      </div>
      </div><div className="rail-bottom">
        <button className="nav-row" onClick={()=>s.setModal({kind:'privacy'})}><ShieldCheck size={17}/>Chat privacy</button>
        <button className="nav-row" onClick={guide}><FileText size={17}/>Setup guide</button>
        <div className="account-row">
          <button className="user-link" disabled={s.locked} onClick={settings} aria-label="Profile and settings">
            <span className="avatar">{name.slice(0,1).toUpperCase()}</span><span>{profile.display_name||'My profile'}</span><Settings size={17}/></button>
          <button className="mini" aria-label="Sign out" title="Sign out" disabled={s.locked} onClick={logout}><LogOut size={17}/></button>
        </div>
      </div>
    </aside>}
    <div className="chat-stage" inert={expanded&&small()}>
      <div className="chat-bar">
        <button className="icon" aria-label="Toggle sidebar" onClick={()=>expand(v=>!v)}><PanelLeft size={20}/></button>
        {d.page?<button className="mode-name" onClick={()=>d.go()}>← Chat <span className="section-name">/ {sections[d.page]?.[0]}</span></button>:<div className="mode" ref={switcher}>
          <button className="mode-name" aria-expanded={menu} disabled={s.locked} onClick={()=>showMenu(!menu)}><ModeIcon size={17}/>{label}<ChevronDown size={15}/></button>
          {menu&&<div className="mode-list">{Object.entries(modes).map(([key,[title,Icon]])=>
            <button key={key} onClick={()=>{s.choose(key);showMenu(false)}}><Icon size={17}/>{title}{s.mode===key&&<Check size={16}/>}</button>)}</div>}
        </div>}
        <div className="space"/>
        {status.desk_ready&&<button className="icon bell" disabled={s.locked} onClick={()=>d.go('inbox')} aria-label="Notifications"><Bell size={19}/>{d.unread>0&&<i/>}</button>}
        {!d.page&&s.chat&&<button className="icon" disabled={s.locked} aria-label="Chat options" title="Chat options" onClick={()=>s.setModal({kind:'options',item:s.chat})}><Ellipsis size={21}/></button>}
        <button className="icon" aria-label={light?'Switch to dark theme':'Switch to light theme'} onClick={toggle}>{light?<Moon size={19}/>:<Sun size={19}/>}</button>
        <button className="icon phone" disabled={s.locked} aria-label="Start new chat" onClick={start}><SquarePen size={18}/></button>
      </div>
      {d.error&&!d.modal&&<div className="chat-error" role="alert">{d.error}<button onClick={()=>d.warn('')}>Dismiss</button></div>}
      {d.page?<Desk key={d.page} d={d} s={s} {...props}/>:home?<div className="home-wrap">
        <motion.div className="welcome" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}>
          <Orb light={light}/>
          <h1>Hello, <span>{name}</span></h1>
          <p>How can I help you today?</p>
          <Composer state={s} field={field} ready={ready} guide={guide} profile={profile} home/>
        </motion.div>
      </div>:<>
        <div ref={scroll} className="thread" onScroll={e=>{
          const el=e.currentTarget
          sticky.current=el.scrollHeight-el.scrollTop-el.clientHeight<110
        }}>
          <div className="timeline">
            {s.rows[0]?.sequence_no>0&&<button className="textbtn centered" disabled={s.locked} onClick={()=>{sticky.current=false;s.older()}}>Load earlier messages</button>}
            {s.rows.map((row,i)=><ChatMessage row={row} key={row.id} previous={s.rows[i-1]}
              actions={{...s,edit:r=>{s.edit(r);field.current?.focus()}}}/>)}
            {s.rows.at(-1)?.status==='streaming'&&!s.sending&&<p className="sync">This response started in another session or was interrupted. <button onClick={()=>s.open(s.chat)}>Refresh chat</button></p>}
          </div>
        </div>
        <div className="dock"><Composer state={s} field={field} ready={ready} guide={guide} profile={profile}/></div>
      </>}
      {!d.page&&<div className="chat-footer"><button onClick={()=>s.setModal({kind:'privacy'})}>{status.model} · Verify important answers</button></div>}
    </div>
    {d.modal&&<DeskDialog d={d} s={s}/>}
    {s.modal&&<ChatDialog state={s} key={s.modal.kind} guide={guide} model={status.model}/>}
    {s.notice&&<div className="toast" role="status">{s.notice}</div>}
  </div>
}
