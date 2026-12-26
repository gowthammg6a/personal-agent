"""Google authorization-code flow with PKCE and owner-bound encrypted refresh tokens."""
from base64 import urlsafe_b64encode, urlsafe_b64decode
from email.message import EmailMessage
from email.utils import parseaddr
from hashlib import sha256
import json
import secrets
from time import monotonic
from urllib.parse import urlencode,quote
from datetime import datetime,timedelta
from uuid import uuid4

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import HTTPException
import httpx
from backend.tools.catalog import clean, IST
from backend.services.documents import parse, MIME
from backend.services import hosted

ROOT="https://www.googleapis.com/auth/"
SCOPES={"gmail":[ROOT+"gmail.readonly",ROOT+"gmail.compose"],
        "calendar":[ROOT+"calendar.events"],"drive":[ROOT+"drive.file"]}
TOKEN="https://oauth2.googleapis.com/token"
MAIL="https://gmail.googleapis.com/gmail/v1/users/me/"
CAL="https://www.googleapis.com/calendar/v3/calendars/primary/events"
DRIVE="https://www.googleapis.com/drive/v3/files"
states={}


async def request(db,method,url,*,raw=False,limit=4000000,**kwargs):
    # All destinations come from fixed provider endpoints. Never follow redirects.
    try:
        async with db.client.stream(method,url,timeout=20,**kwargs) as r:
            if not r.is_success:
                if r.status_code in (401,403):
                    raise HTTPException(403,"Provider denied access. Check permissions and reconnect if needed.")
                if r.status_code==429: raise HTTPException(429,"Provider quota reached. Wait before retrying.")
                if r.status_code==404: raise HTTPException(404,"Requested item is unavailable.")
                if r.status_code==412: raise HTTPException(409,"The event changed. Review its latest details.")
                raise HTTPException(502,"Provider returned HTTP "+str(r.status_code)+". Check the integration and the result before retrying.")
            data=bytearray()
            async for block in r.aiter_bytes():
                data.extend(block)
                if len(data)>limit: raise HTTPException(413,"Provider response too large. Select a smaller item.")
            if raw: return bytes(data)
            return json.loads(data) if data else {}
    except (httpx.HTTPError,ValueError):
        raise HTTPException(502,"Provider response could not be verified. Check the original service before retrying.") from None


async def admin(db,path,method="POST",data=None):
    key=db.config.supabase_service_role_key.get_secret_value()
    if not key: raise HTTPException(503,"Configure a server-only Supabase admin key for this operation.")
    headers={"apikey":key}
    if not key.startswith("sb_secret_"): headers["Authorization"]="Bearer "+key
    return await request(db,method,db.config.supabase_url+path,headers=headers,json=data)


def b64(data):
    return urlsafe_b64encode(data).decode("ascii").rstrip("=")


async def vault(db,uid,provider,action,refresh=None):
    config=db.config
    if not config.google_ready or provider not in SCOPES:
        raise HTTPException(503,"Configure Google OAuth, the Supabase admin key and an encryption key on the server.")
    cipher=AESGCM(sha256(config.oauth_encryption_key.get_secret_value().encode()).digest())
    aad=f"personal-agent:v1:{uid}:{provider}".encode()
    args={"p_owner":str(uid),"p_provider":provider,"p_action":action}
    if refresh:
        nonce=secrets.token_bytes(12)
        args.update(p_box=cipher.encrypt(nonce,refresh.encode(),aad).hex(),p_nonce=nonce.hex(),p_scopes=SCOPES[provider])
    value=await admin(db,"/rest/v1/rpc/pa_vault",data=args)
    if action=="get":
        if not value: raise HTTPException(403,"Connect this Google app first.")
        try:
            return cipher.decrypt(bytes.fromhex(value["nonce"]),bytes.fromhex(value["box"]),aad).decode()
        except Exception:
            raise HTTPException(503,"Stored grant cannot be decrypted. Recover your encryption key or reconnect.") from None
    if not value or not value.get("ok"): raise HTTPException(502,"Could not confirm the Google connection.")


def authorize(config,uid,provider):
    if not config.google_ready or provider not in SCOPES:
        raise HTTPException(503,"See the Google connection guide in docs/INTEGRATIONS.md.")
    now=monotonic()
    for key,val in list(states.items()):
        if val[0]<now or (val[1]==uid and val[2]==provider): states.pop(key)
    if len(states)>2048: raise HTTPException(429,"Wait for a previous sign-in to finish.")
    state=secrets.token_urlsafe(32); verifier=secrets.token_urlsafe(56)
    if config.vercel:
        state=hosted.seal(config,uid,"google",[provider,verifier])
    else:
        states[state]=(now+600,uid,provider,verifier)
    return "https://accounts.google.com/o/oauth2/v2/auth?"+urlencode({
      "client_id":config.google_client_id,"redirect_uri":config.app_origin+"/google/callback","response_type":"code",
      "access_type":"offline","prompt":"consent select_account","state":state,"scope":" ".join(SCOPES[provider]),
      "code_challenge":b64(sha256(verifier.encode()).digest()),"code_challenge_method":"S256"})


async def exchange(db,uid,state,code):
    c=db.config
    if c.vercel:
        if not c.google_ready:
            raise HTTPException(503,"Check the Google settings.")
        provider,verifier=hosted.unseal(c,uid,"google",state,600)
    else:
        data=states.get(state)
        if not data or data[1]!=uid or data[0]<monotonic():
            raise HTTPException(403,"The Google link has expired or belongs to another account.")
        _,_,provider,verifier=states.pop(state)
    body=await request(db,"POST",TOKEN,data={"client_id":c.google_client_id,"client_secret":c.google_client_secret.get_secret_value(),
        "redirect_uri":c.app_origin+"/google/callback","code":code,"code_verifier":verifier,"grant_type":"authorization_code"})
    if not body.get("refresh_token") or not set(SCOPES[provider]).issubset(body.get("scope","").split()):
        raise HTTPException(403,"Google did not grant all requested permissions. Review consent and reconnect.")
    await vault(db,uid,provider,"put",body["refresh_token"])
    return {"provider":provider,"connected":True}


async def bearer(db,uid,provider):
    refresh=await vault(db,uid,provider,"get")
    c=db.config
    try:
        response=await db.client.post(TOKEN,data={"refresh_token":refresh,"client_id":c.google_client_id,
            "client_secret":c.google_client_secret.get_secret_value(),"grant_type":"refresh_token"},timeout=15)
        data=response.json()
    except (ValueError,httpx.HTTPError):
        raise HTTPException(503,"Google sign-in is unreachable.") from None
    if data.get("error")=="invalid_grant":
        await vault(db,uid,provider,"expired")
    if not response.is_success or not data.get("access_token"):
        raise HTTPException(403,"Unable to refresh access. Reconnect the Google app.")
    return {"Authorization":"Bearer "+data["access_token"]}


def text_body(payload):
    if payload.get("mimeType")=="text/plain" and payload.get("body",{}).get("data"):
        return urlsafe_b64decode(payload["body"]["data"]+"==").decode("utf-8","replace")
    return "\n".join(text_body(p) for p in payload.get("parts",[]) if p.get("mimeType")!="message/rfc822")


async def email_read(db,headers,key):
    result=await request(db,"GET",MAIL+"messages/"+key,headers=headers,params={"format":"full"},limit=12000000)
    p=result["payload"]
    fields={h["name"].lower():h["value"] for h in p.get("headers",[])}
    return {"id":result["id"],"from":fields.get("from",""),"subject":fields.get("subject",""),
      "to":fields.get("to",""),"date":fields.get("date",""),"body":(text_body(p) or result.get("snippet",""))[:24000],
      "reply_to":parseaddr(fields.get("reply-to") or fields.get("from",""))[1],
      "message":fields.get("message-id",""),"thread":result.get("threadId")}


async def resolve(db,uid,tool,args):
    # Resolve all implicit recipients and forwarded text BEFORE the confirmation is shown.
    if tool in ("reply_email","forward_email"):
        row=await email_read(db,await bearer(db,uid,"gmail"),args["message_id"])
        subject=row["subject"].replace("\r"," ").replace("\n"," ")[:200]
        if tool=="reply_email":
            try: to=clean(row["reply_to"],"email")
            except ValueError: raise HTTPException(422,"Check the recipient. Compose a new email manually.") from None
            args.update(to=to,subject=subject if subject.lower().startswith("re:") else "Re: "+subject,
                        thread=row["thread"],reference=row["message"][:255])
        else:
            args.update(subject="Fwd: "+subject,body=(args.get("body") or "")+"\n\nForwarded text from "+row["from"]+"\n"+row["body"])
    if tool in ("delete_calendar_event","update_calendar_event"):
        row=await request(db,"GET",CAL+"/"+args["event_id"],headers=await bearer(db,uid,"calendar"))
        args["current"]={k:row.get(k) for k in ("summary","start","end","etag")}
        args["current"]["attendees"]=[p.get("email") for p in row.get("attendees",[])]
    return args


def event_view(x):
    return {"event_id":x["id"],"title":x.get("summary","Busy"),"start":x.get("start",{}).get("dateTime") or x.get("start",{}).get("date"),
            "end":x.get("end",{}).get("dateTime") or x.get("end",{}).get("date"),"url":x.get("htmlLink","")}


async def run(db,uid,p,tool,a):
    h=await bearer(db,uid,p)
    if tool=="search_emails":
        result=await request(db,"GET",MAIL+"messages",headers=h,params={"maxResults":8,"q":a.get("query","")})
        import asyncio
        async def header(entry):
            row=await request(db,"GET",MAIL+"messages/"+entry["id"],headers=h,params={"format":"metadata"})
            meta={x["name"].lower():x["value"] for x in row.get("payload",{}).get("headers",[])}
            return {"message_id":entry["id"],"subject":meta.get("subject",""),"from":meta.get("from",""),"date":meta.get("date","")}
        return {"emails":await asyncio.gather(*(header(x) for x in result.get("messages",[])))}
    if tool=="read_email": return await email_read(db,h,a["message_id"])
    if tool in ("create_email_draft","send_email","reply_email","forward_email"):
        message=EmailMessage()
        message["To"]=a["to"]; message["Subject"]=a["subject"]
        if a.get("reference"):
            message["In-Reply-To"]=a["reference"]; message["References"]=a["reference"]
        message.set_content(a["body"])
        body={"raw":b64(message.as_bytes())}
        if a.get("thread"): body["threadId"]=a["thread"]
        draft=tool=="create_email_draft"
        r=await request(db,"POST",MAIL+("drafts" if draft else "messages/send"),headers=h,
                        json={"message":body} if draft else body)
        return {"status":"Draft saved" if draft else "Gmail accepted the message","id":r["id"]}
    if tool=="get_calendar_events":
        start=datetime.fromisoformat(a["day"]).replace(tzinfo=IST) if a.get("day") else datetime.now(IST)
        end=start+timedelta(days=1 if a.get("day") else 14)
        res=await request(db,"GET",CAL,headers=h,params={"timeMin":start.isoformat(),"timeMax":end.isoformat(),
            "singleEvents":"true","orderBy":"startTime","maxResults":50,"timeZone":"Asia/Kolkata"})
        return {"events":[event_view(e) for e in res.get("items",[])]}
    if p=="calendar":
        path=CAL+("/"+a["event_id"] if a.get("event_id") else "")
        if a.get("current"): h["If-Match"]=a["current"]["etag"]
        if tool=="delete_calendar_event":
            await request(db,"DELETE",path,headers=h,params={"sendUpdates":"all"})
            return {"deleted":a["event_id"]}
        body={"summary":a["title"],"start":{"dateTime":a["start"]},"end":{"dateTime":a["end"]}}
        if a.get("description"): body["description"]=a["description"]
        if a.get("attendees"): body["attendees"]=[{"email":x.strip()} for x in a["attendees"].split(",")]
        res=await request(db,"PATCH" if "event_id" in a else "POST",path,headers=h,json=body,params={"sendUpdates":"all"})
        return event_view(res)
    if tool=="search_drive":
        query=a.get("query","").replace("\\","\\\\").replace("'","\\'")
        result=await request(db,"GET",DRIVE,headers=h,params={"q":"trashed=false"+(" and name contains '"+query+"'" if query else ""),
          "pageSize":25,"fields":"files(id,name,size,mimeType,modifiedTime,webViewLink)"})
        return {"files":result.get("files",[])}
    if tool=="upload_drive":
        boundary=uuid4().hex
        body=("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+json.dumps({"name":a["name"],"mimeType":"text/plain"})+
              "\r\n--"+boundary+"\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n"+a["body"]+"\r\n--"+boundary+"--\r\n")
        return await request(db,"POST","https://www.googleapis.com/upload/drive/v3/files",params={"uploadType":"multipart","fields":"id,name,webViewLink"},
          headers={**h,"Content-Type":"multipart/related; boundary="+boundary},content=body.encode())
    if tool=="read_drive":
        path=DRIVE+"/"+a["file_id"]
        info=await request(db,"GET",path,headers=h,params={"fields":"id,name,mimeType,size,modifiedTime,webViewLink"})
        mime=info["mimeType"]
        exports={"application/vnd.google-apps.document":"text/plain","application/vnd.google-apps.spreadsheet":"text/csv"}
        if mime in exports:
            params={"mimeType":exports[mime]}; path+="/export"; mime=exports[mime]
        else: params={"alt":"media"}
        ext=next((k for k in ("pdf","docx","csv","txt") if MIME[k]==mime),None)
        if not ext: raise HTTPException(422,"Select a Google Doc, Sheet, PDF, DOCX, TXT or CSV.")
        raw=await request(db,"GET",path,headers=h,params=params,raw=True,limit=10485760)
        chunks=await parse(raw,ext)
        return {**info,"text":"\n".join(x["body"] for x in chunks)[:24000]}
    raise HTTPException(422,"Unknown Google action.")
