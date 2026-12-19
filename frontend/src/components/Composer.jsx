import {useEffect,useRef,useState} from 'react'
import {Mic, MicOff, ArrowUp, Square, X, Paperclip, FileText, CalendarDays, CodeXml, LoaderCircle} from 'lucide-react'
import {attachment} from '../services/chats'

const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
const starts=[
  [CalendarDays,'Plan my day','Help me plan my day. Ask me about my deadlines and available study time first.','productivity'],
  [CodeXml,'Help me learn Python','Teach me Python step by step. Start with a short example and give me one practice question.','study'],
  [FileText,'Summarize a document','Summarize the attached document. List the key points and any dates or actions.','general']
]

export default function Composer({state:s,profile,home,field,ready,guide}) {
  const input=useRef(),recognizer=useRef()
  const [listening,listen]=useState(false)
  const [reading,load]=useState(false)
  useEffect(()=>{
    const el=field.current
    el.style.height='auto'
    el.style.height=Math.min(180,Math.max(home?60:40,el.scrollHeight))+'px'
  },[s.draft,home])
  useEffect(()=>()=>{if(recognizer.current){recognizer.current.onresult=null;recognizer.current.abort()}},[])
  async function pick(e){
    const file=e.target.files?.[0]
    e.target.value=''
    if(!file)return
    load(true)
    try {s.attach(await attachment(file));s.warn('');field.current?.focus()}
    catch(e){s.warn(e.message)} finally{load(false)}
  }
  function dictate() {
    if (listening){recognizer.current?.stop();return}
    try {
      const voice=new Speech()
      recognizer.current=voice
      voice.lang=profile.language==='ta'?'ta-IN':'en-IN'
      voice.interimResults=false
      voice.onresult=e=>s.write(old=>(old+' '+e.results[0][0].transcript).trim().slice(0,12000))
      voice.onerror=()=>s.warn('Dictation unavailable. Check microphone permissions or use the keyboard.')
      voice.onend=()=>listen(false)
      voice.start();listen(true)
    }catch{s.warn('Your browser could not start dictation. Type your message instead.')}
  }
  return <div className="composer-zone">
    {(s.context?.reference||s.context?.documents?.length>0)&&<div className="edit-note">
      {s.context.documents?.map(d=>d.original_name).join(' · ')||'Selected workspace context'} · one turn
      <button onClick={()=>s.setContext(null)}>Remove</button></div>}
    {s.branch&&<div className="edit-note">Editing in a new chat. The original is kept.<button onClick={s.cancelEdit}>Cancel</button></div>}
    {s.error&&<div className="chat-error" role="alert"><span>{s.error}</span><button aria-label="Dismiss" onClick={()=>s.warn('')}><X size={16}/></button></div>}
    {!ready&&<button className="setup-hint" onClick={guide}>Finish setup to send messages →</button>}
    <div className="composer">
      {s.file&&<div className="file-tag"><FileText size={15}/><span>{s.file.name}</span>
        <button aria-label="Remove attachment" disabled={s.locked} onClick={()=>s.attach(null)}><X size={16}/></button></div>}
      <textarea ref={field} rows={1} maxLength={12000} placeholder={listening?'Listening…':'Ask Personal Agent anything…'}
        aria-label="Message" readOnly={s.locked} value={s.draft} onChange={e=>s.write(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!listening&&!reading){e.preventDefault();s.send()}}}/>
      <div className="tools">
        <input hidden type="file" ref={input} onChange={pick} accept=".png,.jpg,.jpeg,.pdf,.txt,.md,.csv,.py,.json"/>
        <button className="icon" title="Attach a file up to 3 MB" aria-label="Attach file" disabled={s.locked||reading} onClick={()=>input.current.click()}>
          {reading?<LoaderCircle className="spin" size={20}/>:<Paperclip size={21}/>}</button>
        <div className="space"/>
        {s.draft.length>10500&&<small>{s.draft.length}/12000</small>}
        {Speech&&<button className={'icon '+(listening?'listening':'')} disabled={s.locked} onClick={dictate}
          title="Dictate with your browser’s speech service" aria-label={listening?'Stop dictation':'Dictate'}>{listening?<MicOff size={21}/>:<Mic size={21}/>}</button>}
        {s.sending?<button className="send" onClick={s.stop} disabled={s.stopping} aria-label="Stop response" title="Stop response">
          {s.stopping?<LoaderCircle className="spin" size={17}/>:<Square size={16} fill="currentColor"/>}</button>:
        <button className="send" disabled={!s.draft.trim()||s.busy||listening||reading} aria-label="Send message" title="Send message" onClick={()=>s.send()}><ArrowUp size={22}/></button>}
      </div>
    </div>
    {home&&<div className="starters">{starts.map(([Icon,label,prompt,mode])=>
      <button key={label} disabled={s.locked} onClick={()=>{
        s.choose(mode);s.write(prompt);field.current.focus()
        if(Icon===FileText)input.current.click()
      }}><Icon size={16}/>{label}</button>)}</div>}
  </div>
}
