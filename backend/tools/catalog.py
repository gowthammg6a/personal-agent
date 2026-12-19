"""One strict catalog for manual actions and native Gemini function declarations."""
from datetime import datetime, date
from decimal import Decimal, InvalidOperation
import re
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException

IST=ZoneInfo("Asia/Kolkata")
KINDS=("tasks","notes","personal_memories","reminders","automations","expenses","incomes","budgets",
       "savings_goals","user_settings","notifications","documents","connected_apps","automation_runs",
       "tool_execution_logs","activity_logs")
# Optional fields have a ? suffix. Unknown fields and unknown tool names fail closed.
ROW={
 "tasks":"title:t250 details?:t4000 category?:t80 priority?:priority due_at?:time recurrence_rule?:repeat completed_at?:time",
 "notes":"title:t200 body:t12000 pinned?:bool tags?:tags",
 "personal_memories":"content:t4000 category?:t80",
 "reminders":"title:t250 remind_at:time recurrence_rule?:repeat enabled?:bool",
 "automations":"name:t160 kind:job next_run_at:time recurrence_rule?:repeat enabled?:bool",
 "incomes":"source:t100 amount:money received_on:date memo?:t1000",
 "expenses":"category:t100 amount:money spent_on:date memo?:t1000",
 "budgets":"category:t100 amount:money month_start:date",
 "savings_goals":"title:t160 target:money saved?:balance target_date?:date",
 "user_settings":"memory_enabled?:bool notifications_enabled?:bool default_mode?:mode theme?:theme voice_language?:language",
 "notifications":"read_at:time"
}
ENUM={
 "priority":["1","2","3"],"repeat":["once","daily","weekly","monthly"],
 "mode":["general","study","coding","research","productivity","finance","creative"],
 "theme":["dark","light","system"],"language":["ta-IN","en-IN"],
 "job":["task_summary","expense_report","meeting_alert","reminder"]
}
CREATE={"create_task":"tasks","create_note":"notes","save_memory":"personal_memories","create_reminder":"reminders",
        "schedule_report":"automations","add_expense":"expenses","add_income":"incomes","set_budget":"budgets","set_savings_goal":"savings_goals"}
TOOL={name:ROW[k] for name,k in CREATE.items()}
TOOL.update({
 "update_task":"task_title:t250 title?:t250 details?:t4000 priority?:priority due_at?:time category?:t80 recurrence_rule?:repeat done?:bool",
 "delete_task":"task_title:t250",
 "get_tasks":"query?:t100","search_notes":"query?:t100","retrieve_memory":"query?:t100",
 "get_current_time":"","get_expense_summary":"month?:month","generate_report":"month?:month",
 "analyze_document":"document_name:t250 question:t1000",
 "get_weather":"city:t100","search_web":"query:t300",
 "search_emails":"query?:t300","read_email":"message_id:key",
 "create_email_draft":"to:email subject:t200 body:t12000","send_email":"to:email subject:t200 body:t12000",
 "reply_email":"message_id:key body:t12000","forward_email":"message_id:key to:email body?:t2000",
 "get_calendar_events":"day?:date","create_calendar_event":"title:t200 start:time end:time description?:t2000 attendees?:emails",
 "update_calendar_event":"event_id:key title:t200 start:time end:time description?:t2000",
 "delete_calendar_event":"event_id:key",
 "search_drive":"query?:t160","read_drive":"file_id:key","upload_drive":"name:t150 body:t12000"
})
PLUGIN={
 "gmail":("search_emails","read_email","create_email_draft","send_email","reply_email","forward_email"),
 "calendar":("get_calendar_events","create_calendar_event","update_calendar_event","delete_calendar_event"),
 "drive":("search_drive","read_drive","upload_drive"),
 "weather":("get_weather",),"web_search":("search_web",)
}
PROVIDER={name:p for p,names in PLUGIN.items() for name in names}
DESCRIPTIONS={
 "save_memory":"Suggest an enduring preference or personal fact for review. Never suggest passwords, secrets or sensitive details.",
 "create_task":"Add a task. Priority 1 is high, 2 normal, 3 low. If recurring include a first due time.",
 "update_task":"Change an existing task identified by its exact current task_title. Set done for completion.",
 "create_reminder":"Schedule a reminder at a future IST time. Clarify ambiguous times.",
 "schedule_report":"Create an in-app task summary, weekly expense report, reminder or meeting alert.",
 "add_expense":"Record an expense in INR. Use today's date when unspecified.",
 "analyze_document":"Retrieve cited extracts from one saved document identified by its exact file name.",
 "send_email":"Propose sending one plain-text email to one exact address. Require an explicit instruction to send.",
 "create_calendar_event":"Schedule an event or meeting with start and end. Attendees is a comma-separated email list.",
 "search_web":"Search for up-to-date information. Include search query only, no private records."
}

def schema(spec):
    return {name.rstrip("?"):(kind,name.endswith("?")) for name,kind in (p.split(":") for p in spec.split())}


def clean(value,kind):
    if isinstance(value,(list,dict)) and kind!="tags": raise ValueError()
    if kind=="bool":
        if type(value) is not bool: raise ValueError()
        return value
    if kind=="tags":
        if not isinstance(value,list) or len(value)>20: raise ValueError()
        return [clean(t,"t40") for t in value]
    if value is None or type(value) is bool: raise ValueError()
    s=str(value).strip()
    if not s or any(ord(c)<32 and c not in "\n\t\r" for c in s) or re.search(r"[\u202a-\u202e\u2066-\u2069]",s):
        raise ValueError()
    if re.fullmatch("t[0-9]+",kind):
        if not isinstance(value,str) or len(s)>int(kind[1:]): raise ValueError()
        return s
    if kind in ENUM:
        if kind=="priority" and s.endswith(".0"): s=s[:-2]
        if s not in ENUM[kind]: raise ValueError()
        return int(s) if kind=="priority" else s
    if kind in ("money","balance"):
        if len(s)>18 or not re.fullmatch(r"\d{1,12}(\.\d{1,2})?",s): raise ValueError()
        if Decimal(s)==0 and kind=="money": raise ValueError()
        return str(Decimal(s).quantize(Decimal(".01")))
    if kind=="date": return date.fromisoformat(s).isoformat()
    if kind=="month": return date.fromisoformat(s+"-01").isoformat()[:7]
    if kind=="uuid": return str(UUID(s))
    if kind=="time":
        if len(s)<16: raise ValueError()
        d=datetime.fromisoformat(s)
        if not d.tzinfo: d=d.replace(tzinfo=IST)
        return d.astimezone(IST).isoformat()
    if kind=="email" and len(s)<=254 and re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Za-z0-9.-]+\.[a-zA-Z]{2,63}",s): return s
    if kind=="emails" and s.count(",")<10: return ", ".join(clean(v,"email") for v in s.split(","))
    if kind=="key" and re.fullmatch(r"[A-Za-z0-9_-]{1,250}",s): return s
    raise ValueError()


def validate(spec,args):
    fields=schema(spec)
    if not isinstance(args,dict) or set(args)-fields.keys():
        raise HTTPException(422,"Unknown fields. Check the action.")
    result={}
    for name,(kind,optional) in fields.items():
        if optional and name not in args: continue
        val=args.get(name)
        if optional and val in (None,"") and kind in ("time","date","t4000","t1000","t2000"):
            result[name]=None
            continue
        try:
            result[name]=clean(val,kind)
        except (ValueError,TypeError,OverflowError,InvalidOperation):
            raise HTTPException(422,"Check "+name.replace("_"," ")+". Use the requested format.") from None
    return result


def declarations(connected,memory):
    out=[]
    for name,spec in TOOL.items():
        if name in PROVIDER and PROVIDER[name] not in connected: continue
        if not memory and name in ("save_memory","retrieve_memory"): continue
        fields=schema(spec)
        props={}
        for key,(kind,_) in fields.items():
            if key in ("completed_at","pinned","tags","enabled"): continue
            item={"type":"BOOLEAN" if kind=="bool" else "STRING"}
            if kind in ENUM: item["enum"]=ENUM[kind]
            if kind in ("time","date","month","money","balance"):
                item["description"]={"time":"YYYY-MM-DDTHH:MM:SS+05:30 in India","date":"YYYY-MM-DD",
                    "month":"YYYY-MM","money":"INR as decimal digits","balance":"INR as decimal digits"}[kind]
            props[key]=item
        required=[k for k,(_,opt) in fields.items() if not opt and k in props]
        entry={"name":name,"description":DESCRIPTIONS.get(name,name.replace("_"," ").capitalize()+" for the current user.")}
        if props:
            entry["parameters"]={"type":"OBJECT","properties":props}
            if required: entry["parameters"]["required"]=required
        out.append(entry)
    return out
