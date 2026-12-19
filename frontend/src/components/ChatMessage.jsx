import {memo} from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import highlight from 'rehype-highlight'
import {Copy, Pencil, RefreshCw, Paperclip, Sparkles} from 'lucide-react'
import 'highlight.js/styles/github-dark.css'

const plugins=[gfm]
const RenderMarkdown=memo(function RenderMarkdown({body}){
  return <Markdown skipHtml remarkPlugins={plugins} rehypePlugins={renderPlugins} components={components}>{body}</Markdown>
})
const renderPlugins=[[highlight,{detect:false,ignoreMissing:true}]]
const components={
  a:({href,children})=> /^https?:\/\//i.test(href||'')?<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>:<span>{children}</span>,
  img:({alt})=><em>{alt || 'Remote image hidden'}</em>,
  table:({children})=><div className="table-scroll"><table>{children}</table></div>,
  pre:({children})=><pre tabIndex="0">{children}</pre>
}
export default memo(function ChatMessage({row,previous,actions}) {
  const mine=row.role==='user'
  const live=row.status==='streaming'
  const editable=mine?row:previous
  const canEdit=editable?.role==='user' && !editable.id.startsWith('user-')
  async function copy(){
    try{await navigator.clipboard.writeText(row.body);actions.toast('Copied to clipboard')}
    catch{actions.warn('Select the text to copy. Clipboard permission was denied.')}
  }
  return <article className={'turn '+(mine?'mine':'reply')}>
    {!mine&&<div className="speaker"><Sparkles size={15}/>Personal Agent</div>}
    {row.attachment_name&&<div className="file-tag"><Paperclip size={14}/>{row.attachment_name}</div>}
    {mine?<div className="bubble">{row.body}</div>:<div className="prose">
      {live?<div className="stream-text">{row.body||'Thinking'}<span className="cursor"/></div>:
      <RenderMarkdown body={row.body}/>}
    </div>}
    {!live&&<div className="turn-actions">
      {row.status==='stopped'&&<span>Stopped</span>}
      {row.status==='error'&&<span>Response incomplete</span>}
      {row.body&&<button title="Copy message" aria-label="Copy message" onClick={copy}><Copy size={15}/></button>}
      {canEdit&&<button disabled={actions.locked} title={mine?'Edit in a new chat':'Regenerate in a new chat'} aria-label={mine?'Edit message':'Regenerate response'}
        onClick={()=>mine?actions.edit(row):actions.send(previous)}>{mine?<Pencil size={15}/>:<RefreshCw size={15}/>}</button>}
      {row.tokens>0&&<small>{row.tokens} tokens</small>}
    </div>}
  </article>
})
