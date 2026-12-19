import asyncio
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from backend.models.chat import Change, Prompt
from backend.routes.workspace import bearer
from backend.services.attachments import prepare
from backend.services.documents import retrieve
from backend.tools.engine import agent_context

router = APIRouter(prefix="/api/chats",tags=["Conversations"])
Token = Annotated[str,Depends(bearer)]


@router.get("")
async def chats(request: Request, token: Token, q: str = Query("",max_length=160), offset: int = Query(0,ge=0,le=1000000)):
    db = request.app.state.db
    await db.identity(token)
    rows = await db.call("/rest/v1/rpc/pa_chats",token,{"p_query":q,"p_offset":offset})
    return {"items":rows[:50],"more":len(rows)>50}


@router.get("/{chat_id}")
async def thread(chat_id: UUID, request: Request, token: Token, before: int | None=Query(None,ge=0,le=1000000)):
    db = request.app.state.db
    await db.identity(token)
    data = await db.call("/rest/v1/rpc/pa_thread",token,{"p_chat":str(chat_id),"p_before":before})
    if not data:
        raise HTTPException(404,"Chat not found.")
    return data


@router.patch("/{chat_id}")
async def change(chat_id: UUID, data: Change, request: Request, token: Token):
    db = request.app.state.db
    await db.identity(token)
    if data.action=="delete" and (not data.confirmed or data.value!=str(chat_id)):
        raise HTTPException(400,"Confirm deletion for this chat first.")
    if data.action=="pin" and data.value not in ("true","false"):
        raise HTTPException(422,"Invalid pin setting.")
    result = await db.call("/rest/v1/rpc/pa_chat_change",token,{
        "p_chat":str(chat_id),"p_action":data.action,"p_value":data.value,
    })
    if not result:
        raise HTTPException(404,"Chat not found.")
    return result


@router.post("/stream")
async def stream(prompt: Prompt, request: Request, token: Token):
    state = request.app.state
    db = state.db
    profile = await db.workspace(token)
    if not db.config.gemini_api_key.get_secret_value():
        raise HTTPException(503,"Add GEMINI_API_KEY to the server .env and restart Python. Saved chats remain available.")
    job = state.streams.reserve(profile.user_id,prompt.request_id)
    try:
        attachment = await run_in_threadpool(prepare,prompt.attachment)
        extra=await agent_context(db,token,prompt) if prompt.agent else {}
        if prompt.document_ids:
            extra["sources"],extra["images"]=await retrieve(db,token,prompt.document_ids,prompt.message)
        context = await db.call("/rest/v1/rpc/pa_chat_begin",token,{
            "p_chat":str(prompt.chat_id), "p_request":str(prompt.request_id),
            "p_text":prompt.message, "p_mode":prompt.mode,
            "p_attachment":prompt.attachment.name if prompt.attachment else None,
            "p_source":str(prompt.source_id) if prompt.source_id else None,
            "p_before":str(prompt.before_id) if prompt.before_id else None,
        })
        if not context or context.get("id")!=str(prompt.chat_id):
            raise HTTPException(502,"Could not confirm this conversation.")
        context.update(extra)
        job.task = asyncio.create_task(state.streams.run(job,db,token,profile,prompt,context,attachment))
    except BaseException:
        state.streams.active.pop(profile.user_id,None)
        raise
    return StreamingResponse(job.read(),media_type="application/x-ndjson",
                             headers={"X-Accel-Buffering":"no","Cache-Control":"no-store"})


@router.post("/stop/{request_id}")
async def stop(request_id: UUID, request: Request, token: Token):
    uid = await request.app.state.db.identity(token)
    job = request.app.state.streams.active.get(uid)
    if not job or job.request_id!=request_id:
        raise HTTPException(404,"No matching response in progress.")
    job.stop()
    return {"requested":True}
