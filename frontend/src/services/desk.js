import {access} from './chats'

export async function request(client,path='',body,raw=false) {
  const binary=body instanceof File
  const headers={Authorization:'Bearer '+await access(client)}
  if(body) headers['Content-Type']=binary?'application/octet-stream':'application/json'
  const r=await fetch('/api/desk'+path,{headers,cache:'no-store',method:body?'POST':'GET',
    body:body?(binary?body:JSON.stringify(body)):undefined,signal:AbortSignal.timeout(75000)})
  if(!r.ok){
    const e=await r.json().catch(()=>null)
    throw new Error(e?.detail||'Could not verify the result. Refresh before retrying.')
  }
  return raw?r.blob():r.json()
}
export function saveFile(name,data,type='application/json'){
  const node=document.createElement('a')
  node.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}))
  node.download=name.replace(/[\/\\:*?"<>|]/g,'_')
  node.click()
  setTimeout(()=>URL.revokeObjectURL(node.href),30000)
}
export const india=(d=new Date())=>new Date(new Date(d).getTime()+19800000).toISOString().slice(0,16)
export const today=()=>india().slice(0,10)
export const dateText=t=>t?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):''
export const label=k=>k.replaceAll('_',' ').replace(/^./,s=>s.toUpperCase())
export const inr=n=>Number(n).toLocaleString('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2})
export function csvCell(v){
  const s=String(v??'')
  return '"'+(/^[\s]*[=+\-@]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'
}
