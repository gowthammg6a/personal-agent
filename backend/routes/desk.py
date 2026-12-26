"""Authenticated workspace routes. The browser never receives an OAuth secret."""
import asyncio
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import quote
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import Field, BaseModel
from google import genai
from google.genai import errors, types

from backend.agents.gemini import LANGUAGES, provider_error
from backend.models.chat import Payload
from backend.routes.workspace import bearer
from backend.services import documents
from backend.plugins import google
from backend.tools.catalog import KINDS, IST
from backend.tools.engine import board, rpc, propose, decide

router=APIRouter(prefix="/api/desk",tags=["Workspace tools"])
Token=Annotated[str,Depends(bearer)]


class Proposal(Payload):
    name: str=Field(pattern=r"^[a-z_]{2,60}$")
    args: dict=Field(default_factory=dict)


class Decision(Payload):
    ticket: UUID
    hash: str=Field(pattern=r"^[0-9a-f]{64}$")
    approve: bool=Field(strict=True)
    proof: str | None=Field(default=None,max_length=145000)


class Connection(Payload):
    provider: Literal["gmail","calendar","drive","weather","web_search"]


class Callback(Payload):
    state: str=Field(max_length=256)
    code: str=Field(max_length=4096)


async def session(request: Request,token: Token):
    db=request.app.state.db
    return db,token,await db.identity(token)


Account=Annotated[tuple,Depends(session)]


@router.get("")
async def desk(account: Account,kinds: str=Query("user_settings,connected_apps,notifications",max_length=420)):
    db,token,uid=account
    requested=list(dict.fromkeys(kinds.split(",")))
    if not set(requested).issubset(KINDS): raise HTTPException(422,"Unknown view.")
    data=await board(db,token,requested)
    return {**data,"hosted":db.config.vercel,"upload_mib":4 if db.config.vercel else 10,"google_ready":db.config.google_ready,"admin_ready":bool(db.config.supabase_service_role_key.get_secret_value()),
            "web_search":"Tavily" if db.config.tavily_api_key.get_secret_value() else "Wikipedia only"}


@router.post("/review")
async def review(data: Proposal,account: Account):
    return await propose(*account,data.name,data.args,manual=True)


@router.post("/decision")
async def decision(data: Decision,account: Account):
    return await decide(*account,str(data.ticket),data.hash,data.approve,data.proof)


@router.post("/connect")
async def connect(data: Connection,account: Account):
    db,token,uid=account
    if data.provider in google.SCOPES:
        return {"url":google.authorize(db.config,uid,data.provider)}
    return {"connected":await rpc(db,token,"link",provider=data.provider,enabled=True)}


@router.post("/oauth")
async def oauth(data: Callback,account: Account):
    db,_,uid=account
    return await google.exchange(db,uid,data.state,data.code)


@router.post("/tick")
async def tick(account: Account):
    db,token,_=account
    return {"delivered":await rpc(db,token,"tick")}


@router.get("/export")
async def export(account: Account):
    db,token,_=account
    data=await board(db,token,list(KINDS)+["conversations","messages"])
    data["profile"]=(await db.workspace(token)).model_dump(mode="json")
    data["exported"]=datetime.now(IST).isoformat()
    return data


@router.post("/upload")
async def upload(account: Account,request: Request,name: str=Query(min_length=1,max_length=250)):
    db,token,_=account
    return await documents.upload(db,token,name,await request.body())


@router.get("/documents/{key}")
async def read_doc(key: UUID,account: Account,download: bool=False):
    db,token,_=account
    row=await documents.doc(db,token,key,"read")
    if download:
        raw=await documents.storage(db,token,"GET",row["object_path"])
        return Response(raw,media_type="application/octet-stream",headers={
            "Content-Disposition":"attachment; filename*=UTF-8''"+quote(row["original_name"],safe="")})
    return {"name":row["original_name"],"parts":row["parts"]}


class Quiz(Payload):
    topic: str=Field(min_length=2,max_length=200)
    share_with_gemini: Literal[True]


class Question(BaseModel):
    question:str
    choices:list[str]
    correct:int
    explanation:str


@router.post("/quiz")
async def quiz(data: Quiz,request: Request,token: Token):
    state=request.app.state
    profile=await state.db.workspace(token)
    config=state.db.config
    if not config.gemini_api_key.get_secret_value(): raise HTTPException(503,"Set the Gemini key first.")
    state.streams.reserve(profile.user_id,uuid4())
    provider=None
    try:
        opts=types.HttpOptions(timeout=45000,retry_options=types.HttpRetryOptions(attempts=1))
        provider=genai.Client(api_key=config.gemini_api_key.get_secret_value(),vertexai=False,http_options=opts)
        async with asyncio.timeout(50),provider.aio as client:
            response=await client.models.generate_content(model=config.gemini_model,contents=data.topic,
              config=types.GenerateContentConfig(response_mime_type="application/json",response_schema=list[Question],
              max_output_tokens=3500,system_instruction="Generate 5 practice questions on the topic. Give four distinct options per question. Correct is the zero-based index. Explain the right answer briefly in "+LANGUAGES[profile.language]+"."))
        questions=[Question.model_validate(x) for x in response.parsed]
        if not 1<=len(questions)<=10 or not all(len(x.choices)==4 and len(set(x.choices))==4 and 0<=x.correct<4 for x in questions):
            raise ValueError()
        return {"questions":questions}
    except errors.APIError as e:
        raise HTTPException(429 if e.code==429 else 502,provider_error(e.code)) from None
    except Exception:
        raise HTTPException(502,"No valid quiz was received. Try a smaller topic.") from None
    finally:
        state.streams.active.pop(profile.user_id,None)
        if provider: provider.close()
