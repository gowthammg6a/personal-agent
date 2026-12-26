"""Proposal, review and execution. Local cache or encrypted hosted reviews with a database claim."""
import asyncio
import hashlib
import json
from datetime import datetime, timedelta
from decimal import Decimal
from time import monotonic
from uuid import uuid4
import re

from fastapi import HTTPException
from backend.tools.catalog import ROW, TOOL, CREATE, PROVIDER, PLUGIN, KINDS, IST, validate, clean, declarations
from backend.plugins import google, information
from backend.services import documents, hosted

pending={}


async def rpc(db,token,name,**kwargs):
    return await db.call("/rest/v1/rpc/pa_"+name,token,{"p_"+key:val for key,val in kwargs.items()})


async def board(db,token,kinds):
    if not set(kinds).issubset(set(KINDS)|{"conversations","messages"}):
        raise HTTPException(422,"Unknown view.")
    result={k:[] for k in kinds}
    offset=0
    while kinds:
        data=await rpc(db,token,"board",kinds=kinds,offset=offset)
        for k in kinds: result[k].extend(data[k])
        kinds=[k for k in kinds if len(data[k])==100]
        offset+=100
        if kinds and offset>=10000: raise HTTPException(413,"This view exceeds 10,000 entries. Use the database export.")
    return result


async def rows(db,token,kind):
    return (await board(db,token,[kind]))[kind]


async def agent_context(db,token,prompt):
    state=await board(db,token,["user_settings","connected_apps"])
    enabled=state["user_settings"][0]["memory_enabled"]
    providers=[x["provider"] for x in state["connected_apps"] if x["status"]=="connected" and
        (x["provider"] not in google.SCOPES or db.config.google_ready)]
    memories=[]
    if enabled:
        entries=await rows(db,token,"personal_memories")
        words=set(re.findall(r"[\w\u0b80-\u0bff]+",prompt.message.casefold()))
        def relevance(m):
            content=(m["content"]+" "+m["category"]).casefold()
            return sum(len(word) for word in words if len(word)>2 and word in content)
        memories=[m["content"][:500] for m in sorted(entries,key=relevance,reverse=True)[:6]]
    safe=not (prompt.attachment or prompt.reference or prompt.document_ids)
    return {"memories":memories,"tools":declarations(providers,enabled) if safe else []}


def exact(items,key,value):
    matches=[x for x in items if str(x.get(key,"")).casefold()==str(value).casefold()]
    if len(matches)!=1: raise HTTPException(409,"Select one exact matching item in the workspace.")
    return matches[0]


def label(row):
    return next((str(row[k])[:240] for k in ("title","name","original_name","content","source","category","id") if row.get(k)),"")


def readable(data):
    return {k:v for k,v in data.items() if k not in ("user_id","object_path","embedding","embedding_model","series_id")}


async def normalize(db,token,uid,name,values,manual):
    now=datetime.now(IST)
    task=None
    if name in TOOL:
        if name in ("add_income","add_expense"):
            values.setdefault("spent_on" if name=="add_expense" else "received_on",now.date().isoformat())
        args=validate(TOOL[name],values)
        if name in ("update_task","delete_task"):
            task=exact(await rows(db,token,"tasks"),"title",args.pop("task_title"))
            if "done" in args: args["completed_at"]=now.isoformat() if args.pop("done") else None
            values={"kind":"tasks","id":task["id"],"stamp":task["updated_at"],"fields":args,"delete":name=="delete_task"}
        elif name in CREATE:
            values={"kind":CREATE[name],"fields":args}
        else:
            if name=="retrieve_memory" and not (await rows(db,token,"user_settings"))[0]["memory_enabled"]:
                raise HTTPException(403,"Enable personal memory first.")
            if name in PROVIDER:
                provider=PROVIDER[name]
                await require_connected(db,token,provider)
                if "subject" in args and any(c in args["subject"] for c in "\r\n"): raise HTTPException(422,"Use one subject line.")
                if name in ("create_calendar_event","update_calendar_event") and args["end"]<=args["start"]:
                    raise HTTPException(422,"Event end must follow its start.")
                args=await google.resolve(db,uid,name,args)
            return {"tool":name,"args":args}
    elif not manual:
        raise HTTPException(403,"This action is outside the assistant's tools.")
    elif name=="disconnect":
        if values.get("provider") not in PLUGIN: raise HTTPException(422,"Unknown app.")
        return {"tool":name,"args":{"provider":values["provider"]}}
    elif name=="delete_account":
        if values.get("verify")!="DELETE MY ACCOUNT": raise HTTPException(422,"Type DELETE MY ACCOUNT to continue.")
        if not db.config.supabase_service_role_key.get_secret_value():
            raise HTTPException(503,"Account deletion requires server-side admin configuration.")
        if await rows(db,token,"documents") or any(x["provider"] in google.SCOPES for x in await rows(db,token,"connected_apps")):
            raise HTTPException(409,"Delete stored documents and disconnect Google apps first.")
        return {"tool":name,"args":{"account":str(uid),"effect":"Erase this login, conversations and all workspace records permanently."}}
    elif name!="record":
        raise HTTPException(422,"Unknown tool.")
    if set(values)-{"kind","fields","id","stamp","delete"}: raise HTTPException(422,"Invalid fields.")
    kind=values.get("kind")
    if not isinstance(kind,str) or kind not in (*ROW,"documents"): raise HTTPException(422,"Unknown collection.")
    drop=values.get("delete",False)
    if type(drop) is not bool: raise HTTPException(422,"Invalid action.")
    ident=values.get("id")
    previous=None
    if ident:
        try: ident=clean(ident,"uuid")
        except ValueError: raise HTTPException(422,"Invalid identifier.") from None
        previous=task or exact(await rows(db,token,kind),"id",ident)
        if previous["updated_at"]!=values.get("stamp"): raise HTTPException(409,"Entry changed. Refresh and try again.")
    elif drop or kind in ("user_settings","notifications","documents"): raise HTTPException(422,"Choose an existing record.")
    if drop and kind in ("user_settings","notifications"): raise HTTPException(403,"Cannot delete this record.")
    if kind=="documents" and not drop: raise HTTPException(403,"Use the document upload control.")
    if name=="update_task" and not drop:
        fields=values["fields"]
        if not fields: raise HTTPException(422,"Choose a field to update.")
        for key in ("title","due_at","recurrence_rule"):
            if previous.get(key)!=None: fields.setdefault(key,previous[key])
    fields={} if drop else validate(ROW[kind],values.get("fields",{}))
    if not fields and not drop: raise HTTPException(422,"No changes supplied.")
    if kind=="budgets" and not drop: fields["month_start"]=fields["month_start"][:7]+"-01"
    if kind=="tasks" and fields.get("recurrence_rule","once")!="once" and not fields.get("due_at"):
        raise HTTPException(422,"A repeating task needs a first deadline.")
    for key in ("remind_at","next_run_at"):
        if fields.get(key) and fields.get("enabled",True) and datetime.fromisoformat(fields[key])<=now:
            raise HTTPException(422,"Select a future date and time in India.")
    if name=="save_memory" and not (await rows(db,token,"user_settings"))[0]["memory_enabled"]:
        raise HTTPException(403,"Enable memory before saving a suggestion.")
    if kind=="personal_memories" and not drop and re.search(r"(?i)\b(password|otp|secret|api[ _-]?key|cvv|pin number)\b",fields["content"]):
        raise HTTPException(422,"Keep credentials and access codes out of memory.")
    return {"tool":name,"kind":kind,"id":ident,"stamp":previous["updated_at"] if previous else None,
            "action":"delete" if drop else "update" if previous else "create",
            "target":label(previous) if previous else None,"args":fields}


async def require_connected(db,token,provider):
    if not any(x["provider"]==provider and x["status"]=="connected" for x in await rows(db,token,"connected_apps")):
        raise HTTPException(403,"Open Plugins and connect "+provider.replace("_"," ")+" first.")


def digest(plan):
    return hashlib.sha256(json.dumps(plan,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()


async def audit(db,token,tid,plan,action):
    return await rpc(db,token,"audit",request=tid,tool=plan["tool"],hash=digest(plan),action=action)


async def propose(db,token,uid,name,args,manual=False):
    now=monotonic()
    for tid,old in list(pending.items()):
        if old[0]<now: pending.pop(tid,None)
    if len(pending)>2048 or sum(rec[1]==uid for rec in pending.values())>=32:
        raise HTTPException(429,"Too many pending reviews. Wait a few minutes.")
    plan=await normalize(db,token,uid,name,args,manual)
    tid=str(uuid4())
    result={"ticket":tid,"hash":digest(plan),"plan":plan,"expires_in":300}
    if db.config.vercel:
        result["proof"]=hosted.seal(db.config,uid,"review:"+tid,plan)
    if not await audit(db,token,tid,plan,"proposed"): raise HTTPException(502,"Unable to register action.")
    if not db.config.vercel:
        pending[tid]=(now+300,uid,plan,result["hash"])
    return result


def totals(data,month):
    expenses=[e for e in data["expenses"] if e["spent_on"].startswith(month)]
    income=sum((Decimal(str(i["amount"])) for i in data["incomes"] if i["received_on"].startswith(month)),Decimal(0))
    by={}
    for e in expenses:
        category=e["category"]
        by[category]=by.get(category,Decimal(0))+Decimal(str(e["amount"]))
    out=sum(by.values(),Decimal(0))
    return {"month":month,"currency":"INR","income":str(income),"spent":str(out),"balance":str(income-out),
            "categories":{k:str(v) for k,v in by.items()}}


async def execute(db,token,uid,plan):
    name=plan["tool"]; a=plan["args"]; kind=plan.get("kind")
    if kind=="documents":
        row=exact(await rows(db,token,kind),"id",plan["id"])
        if row["updated_at"]!=plan["stamp"]: raise HTTPException(409,"Document changed. Refresh.")
        await documents.storage(db,token,"DELETE",row["object_path"])
        await documents.doc(db,token,row["id"],"remove")
        return {"deleted":row["original_name"]}
    if kind:
        if name=="save_memory" and not (await rows(db,token,"user_settings"))[0]["memory_enabled"]:
            raise HTTPException(409,"Memory was turned off. Request a new action.")
        for key in ("remind_at","next_run_at"):
            if a.get(key) and a.get("enabled",True) and datetime.fromisoformat(a[key])<=datetime.now(IST):
                raise HTTPException(422,"Scheduled time passed. Select a future time.")
        out=await rpc(db,token,"write",kind=kind,id=plan["id"],stamp=plan["stamp"],data=a,delete=plan["action"]=="delete")
        if not out: raise HTTPException(409,"Entry is no longer available.")
        return {"result":kind.replace("_"," ")+" • "+{"create":"saved","update":"updated","delete":"deleted"}[plan["action"]],
                "id":out["id"],"item":label(out) or plan.get("target")}
    if name=="disconnect":
        provider=a["provider"]
        if provider in google.SCOPES: await google.vault(db,uid,provider,"remove")
        else: await rpc(db,token,"link",provider=provider,enabled=False)
        return {"disconnected":provider,"access":"Local grant removed. You can also revoke access in your Google account."}
    if name=="delete_account":
        await google.admin(db,"/auth/v1/admin/users/"+str(uid),"DELETE")
        return {"account_deleted":True}
    if name=="get_current_time": return {"India":datetime.now(IST).isoformat(timespec="seconds")}
    if name in ("get_tasks","search_notes","retrieve_memory"):
        k={"get_tasks":"tasks","search_notes":"notes","retrieve_memory":"personal_memories"}[name]
        if k=="personal_memories" and not (await rows(db,token,"user_settings"))[0]["memory_enabled"]:
            raise HTTPException(403,"Personal memory is off.")
        query=a.get("query","").casefold()
        found=[readable(x) for x in await rows(db,token,k) if query in " ".join(str(x.get(f,"")) for f in ("title","body","details","content","category")).casefold()]
        return {k:found[:30],"count":len(found)}
    if name in ("get_expense_summary","generate_report"):
        return totals(await board(db,token,["expenses","incomes"]),a.get("month",datetime.now(IST).strftime("%Y-%m")))
    if name=="analyze_document":
        row=exact(await rows(db,token,"documents"),"original_name",a["document_name"])
        refs,_=await documents.retrieve(db,token,[row["id"]],a["question"])
        return {"question":a["question"],"extracts":refs,"document_id":row["id"]}
    if name in PROVIDER:
        p=PROVIDER[name]
        await require_connected(db,token,p)
        if p=="weather": return await information.weather(db,a["city"])
        if p=="web_search": return await information.search(db,a["query"])
        return await google.run(db,uid,p,name,a)
    raise HTTPException(422,"Unsupported operation.")


async def decide(db,token,uid,tid,expected,approve,proof=None):
    if db.config.vercel:
        plan=hosted.unseal(db.config,uid,"review:"+tid,proof,300)
        if digest(plan)!=expected:
            raise HTTPException(409,"Review changed. Request a fresh review.")
    else:
        record=pending.get(tid)
        if not record or record[1]!=uid or record[0]<=monotonic() or record[3]!=expected or digest(record[2])!=expected:
            raise HTTPException(409,"Review expired, changed or already used. Request a fresh review.")
        plan=pending.pop(tid)[2]
    # pa_audit atomically claims a still-proposed, unexpired action before any side effect.
    if not await audit(db,token,tid,plan,"running" if approve else "denied"):
        raise HTTPException(409,"Review expired or already completed.")
    if not approve: return {"cancelled":True}
    status="unknown"
    try:
        async with asyncio.timeout(55):
            result=await execute(db,token,uid,plan)
        status="succeeded"
        return result
    except HTTPException as exc:
        if exc.status_code<500: status="failed"
        raise
    except Exception:
        raise HTTPException(502,"Outcome unverified. Check the service before retrying.") from None
    finally:
        if plan["tool"]!="delete_account" or status!="succeeded":
            try: await audit(db,token,tid,plan,status)
            except Exception: pass
