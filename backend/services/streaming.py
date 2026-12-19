"""Per-user limits and live generation jobs for the single-worker launcher."""
import asyncio
import json
from collections import OrderedDict, deque
from time import monotonic

from fastapi import HTTPException

from backend.agents.gemini import GenerationError, generate
from backend.tools.engine import propose


class Job:
    def __init__(self, request_id):
        self.request_id = request_id
        self.events = asyncio.Queue()
        self.task = None
        self.cancelled = False
        self.generating = False

    def stop(self):
        if not self.cancelled:
            self.cancelled = True
            if self.generating:
                self.task.cancel()

    async def read(self):
        try:
            while True:
                try:
                    event = await asyncio.wait_for(self.events.get(), 12)
                except TimeoutError:
                    event = {"type":"ping"}
                if event is None:
                    return
                yield json.dumps(event, ensure_ascii=False)+"\n"
        finally:
            if self.task and not self.task.done():
                self.stop()


class Streams:
    def __init__(self):
        self.active = {}
        self.recent = OrderedDict()
        self.provider = generate

    def reserve(self, uid, request_id):
        if uid in self.active:
            raise HTTPException(409, "Another response is active. Stop it or wait.")
        if len(self.active) >= 32:
            raise HTTPException(429, "Server busy. Wait and retry.")
        now = monotonic()
        requests = self.recent.setdefault(uid,deque())
        self.recent.move_to_end(uid)
        if len(self.recent)>4096:
            self.recent.popitem(last=False)
        while requests and now-requests[0] >= 60:
            requests.popleft()
        if len(requests)>=8:
            raise HTTPException(429,"Wait a minute before sending another Gemini request.")
        requests.append(now)
        self.active[uid] = job = Job(request_id)
        return job

    async def run(self, job, db, token, profile, prompt, context, attachment):
        send = job.events.put_nowait
        status, answer, warning, tokens = "complete", "", "", None
        try:
            send({"type":"start", "chat_id":context["id"], "title":context["title"]})
            if job.cancelled:
                raise asyncio.CancelledError
            job.generating = True
            async with asyncio.timeout(105):
                async for item in self.provider(db.config,profile,prompt,context,attachment):
                    if isinstance(item,dict):
                        if "tool" in item:
                            send({"type":"preparing","name":item["tool"]})
                            plan=await propose(db,token,profile.user_id,item["tool"],item["args"])
                            answer=("Requested approval to **"+item["tool"].replace("_"," ")+"**. "
                                    "See Settings → Action history for review `"+plan["ticket"][:8]+"`.")
                            send({"type":"review","data":plan,"text":answer})
                        else:
                            tokens = item.get("tokens")
                        continue
                    if len(answer)+len(item)>64000:
                        raise GenerationError("Maximum saved reply size reached. Ask for a shorter answer.")
                    item = item.replace("\0","")
                    answer += item
                    send({"type":"delta","text":item})
            if context.get("sources") and answer:
                import re
                refs="\n\n**Sources supplied**\n"+"\n".join("- ["+label+"] "+re.sub(r"[^\w .\-]","",name)
                  for label,name,_ in context["sources"])
                if len(answer)+len(refs)<=64000:
                    answer+=refs
                    send({"type":"delta","text":refs})
            if not answer.strip():
                raise GenerationError("Gemini returned no visible text.")
        except asyncio.CancelledError:
            status = "stopped"
        except HTTPException as exc:
            status,warning="error",str(exc.detail)
        except GenerationError as exc:
            status, warning = "error", str(exc)
        except TimeoutError:
            status, warning = "error", "Gemini timed out. Retry when ready."
        except Exception:
            status, warning = "error", "Could not reach Gemini. Check the network and API configuration."
        finally:
            job.generating = False
            saved = False
            try:
                saved = await db.call("/rest/v1/rpc/pa_chat_finish",token,{
                    "p_chat":str(prompt.chat_id), "p_request":str(prompt.request_id),
                    "p_body":answer, "p_status":status,
                })
                if saved is not True:
                    raise ValueError("Not persisted")
            except Exception:
                saved = False
                warning = (warning+" This reply could not be saved. Copy it before leaving.").strip()
            finally:
                self.active.pop(profile.user_id,None)
                send({"type":"end","status":status,"saved":saved is True,"message":warning,"tokens":tokens})
                send(None)

    async def close(self):
        tasks=[]
        for job in list(self.active.values()):
            if job.task:
                job.stop()
                tasks.append(job.task)
        if tasks:
            await asyncio.gather(*tasks,return_exceptions=True)
