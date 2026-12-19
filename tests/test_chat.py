"""Offline chat checks. The SDK uses a local HTTP transport and never contacts Google."""
import asyncio
import base64
from io import BytesIO
import json
import unittest
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi import HTTPException
from google import genai
import httpx2
from PIL import Image

from backend.agents.gemini import build_request, generate, GenerationError
from backend.models.chat import Attachment, Prompt
from backend.models.config import CHAT_MIGRATION
from backend.models.workspace import Workspace
from backend.services.attachments import prepare
from tests import test_api as base


def question():
    return {"chat_id": str(uuid4()), "request_id": str(uuid4()),
            "message": "Test தமிழில்", "mode": "study", "share_with_gemini": True}


def file(name, data):
    return Attachment(name=name, data=base64.b64encode(data).decode("ascii"))


class ChatApi(unittest.IsolatedAsyncioTestCase):
    open = base.ApiTests.open

    async def asyncSetUp(self):
        await base.ApiTests.asyncSetUp(self)
        self.prompt = question()
        self.replies["/rest/v1/rpc/pa_chat_begin"] = (200, {
            "id": self.prompt["chat_id"], "title": "Question", "history": []})
        self.replies["/rest/v1/rpc/pa_chat_finish"] = (200, True)
        self.ai = await self.open(base.config(gemini_api_key="local-offline-fixture"))
        self.streams = self.ai._transport.app.state.streams

    async def post(self, client, **args):
        return await client.post("/api/chats/stream", headers=base.AUTH, json={**self.prompt, **args})

    async def test_migration_version_and_config_are_independent(self):
        status = (await self.ai.get("/api/setup")).json()
        self.assertTrue(status["ready"])
        self.assertFalse(status["chat_ready"])
        self.replies["/rest/v1/rpc/pa_schema_version"] = (200, CHAT_MIGRATION)
        self.replies["/auth/v1/settings"] = (200, {"external": {"email": True, "google": True}})
        result = await self.ai.get("/api/setup")
        self.assertNotIn("local-offline-fixture", result.text)
        status = result.json()
        self.assertTrue(status["auth"]["google"] and status["ai_configured"] and status["chat_ready"])
        self.assertFalse((await self.client.get("/api/setup")).json()["ai_configured"])
        self.assertIn("pa_chat_begin", (await self.client.get("/api/migration?chat=true")).text)

    async def test_no_key_still_reads_history(self):
        self.assertEqual((await self.post(self.client)).status_code, 503)
        self.replies["/rest/v1/rpc/pa_chats"] = (200, [{"id": str(uuid4())}]*51)
        result = (await self.client.get("/api/chats?q=one&offset=2", headers=base.AUTH)).json()
        self.assertTrue(result["more"])
        self.assertEqual(len(result["items"]), 50)
        self.assertEqual(json.loads(self.calls[-1].content), {"p_query":"one","p_offset":2})
        self.assertNotIn("/rest/v1/rpc/pa_chat_begin", [r.url.path for r in self.calls])

    async def test_auth_consent_and_input_errors(self):
        self.assertEqual((await self.client.get("/api/chats")).status_code, 401)
        for extra in ({"share_with_gemini": False}, {"message":" "}, {"mode":"tool"},
                      {"source_id":str(uuid4())}, {"user_id":base.UID},
                      {"attachment":{"name":"../test","data":"abcd"}}):
            result = await self.post(self.ai, **extra)
            self.assertEqual(result.status_code, 422)
            self.assertNotIn("Test", result.text)
        self.assertFalse(self.calls)
        result = await self.post(self.ai, attachment=file("x.png", b"broken").model_dump())
        self.assertEqual(result.status_code, 422)
        self.assertFalse(self.streams.active)

    async def test_delete_needs_confirmation_and_exact_chat(self):
        path = "/api/chats/"+self.prompt["chat_id"]
        for confirm, value in ((False,self.prompt["chat_id"]), (True,str(uuid4()))):
            result = await self.ai.patch(path, headers=base.AUTH, json={
                "action":"delete", "value":value, "confirmed":confirm})
            self.assertEqual(result.status_code, 400)
        self.assertTrue(all(r.url.path == "/auth/v1/user" for r in self.calls))

    async def test_stream_writes_only_name_and_text(self):
        async def run(*args):
            self.assertEqual(args[-1], ("text/plain", "attachment-body"))
            yield "Hello"
            yield " தமிழில்"
            yield {"tokens": 50}
        self.streams.provider = run
        response = await self.post(self.ai, attachment=file("x.txt", b"attachment-body").model_dump())
        self.assertEqual(response.status_code, 200)
        self.assertIn("application/x-ndjson", response.headers["content-type"])
        events = [json.loads(line) for line in response.text.splitlines()]
        self.assertEqual([e["type"] for e in events], ["start", "delta", "delta", "end"])
        self.assertTrue(events[-1]["saved"])
        self.assertEqual(events[-1]["tokens"], 50)
        self.assertEqual(json.loads(self.calls[-2].content)["p_attachment"], "x.txt")
        self.assertNotIn("attachment-body", str(self.calls[-2].content))
        self.assertEqual(json.loads(self.calls[-1].content)["p_body"], "Hello தமிழில்")
        self.assertFalse(self.streams.active)

    async def test_partial_reply_and_save_failure_warn_without_leaking_errors(self):
        async def run(*args):
            yield "partial"
            raise ValueError("internal detail")
        self.replies["/rest/v1/rpc/pa_chat_finish"] = (500, "private")
        self.streams.provider = run
        response = await self.post(self.ai)
        last = json.loads(response.text.splitlines()[-1])
        self.assertFalse(last["saved"])
        self.assertIn("could not be saved", last["message"])
        self.assertNotIn("internal detail", response.text)
        self.assertEqual(last["status"], "error")
        self.assertEqual(json.loads(self.calls[-1].content)["p_body"], "partial")

    async def test_owner_stop_and_parallel_request_limit(self):
        started = asyncio.Event()
        async def hold(*args):
            yield "text"
            started.set()
            await asyncio.sleep(20)
        self.streams.provider = hold
        task = asyncio.create_task(self.post(self.ai))
        await asyncio.wait_for(started.wait(), 3)
        self.assertEqual((await self.post(self.ai)).status_code, 409)
        path = "/api/chats/stop/"
        mismatch = await self.ai.post(path+str(uuid4()), headers=base.AUTH, json={})
        self.assertEqual(mismatch.status_code, 404)
        self.replies["/auth/v1/user"][1]["id"] = str(uuid4())
        other = await self.ai.post(path+self.prompt["request_id"], headers=base.AUTH, json={})
        self.assertEqual(other.status_code, 404)
        self.replies["/auth/v1/user"][1]["id"] = base.UID
        response = await self.ai.post(path+self.prompt["request_id"], headers=base.AUTH, json={})
        self.assertTrue(response.json()["requested"])
        output = await asyncio.wait_for(task, 3)
        last = json.loads(output.text.splitlines()[-1])
        self.assertEqual(last["status"], "stopped")
        self.assertTrue(last["saved"])
        self.assertFalse(self.streams.active)

    async def test_user_rate_limit(self):
        uid = UUID(base.UID)
        for _ in range(8):
            self.streams.reserve(uid,uuid4())
            self.streams.active.pop(uid)
        self.assertEqual((await self.post(self.ai)).status_code,429)


class GeminiTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.profile = Workspace(user_id=base.UID, display_name="Test", language="ta-en", timezone="Asia/Kolkata")
        self.prompt = Prompt(**question())
        self.requests = []

    def test_file_validation(self):
        for name, raw in [("x.exe", b"hello"), ("x.csv", b"bad\x00"), ("x.pdf",b"broken"),
                          ("x.py", b"X"*32001), ("x.txt", b"\xff"), ("x.jpg", b"Not JPG")]:
            with self.assertRaises(HTTPException):
                prepare(file(name,raw))
        data = BytesIO()
        Image.new("RGB",(3,4)).save(data,"PNG")
        mime, photo = prepare(file("x.png",data.getvalue()))
        self.assertEqual(mime,"image/jpeg")
        with Image.open(BytesIO(photo)) as im:
            self.assertEqual(im.size,(3,4))

    def test_context_cost_and_language(self):
        pair = [{"role":"user","body":"A"*9000},{"role":"assistant","body":"B"*16000}]
        content, settings = build_request(self.profile, self.prompt,
            {"history":pair*10,"summary":"user excerpt"}, ("text/plain","input"))
        self.assertEqual(len(content),3)
        self.assertLess(sum(len(row.parts[0].text) for row in content[:-1]),24000)
        self.assertEqual(content[-1].parts[-1].text,self.prompt.message)
        self.assertIn("Tanglish",settings.system_instruction)
        self.assertEqual(settings.max_output_tokens,4096)
        self.assertTrue(settings.automatic_function_calling.disable)

    async def wire(self, statuses):
        real = genai.Client
        async def network(req):
            self.requests.append(req)
            status = statuses.pop(0)
            if status != 200:
                return httpx2.Response(status, json={"error":{"code":status,"message":"private provider error"}}, request=req)
            msg = {"candidates":[{"content":{"role":"model","parts":[
                {"text":"hidden", "thought":True},{"text":"visible"}]},"finishReason":"STOP"}],
                "usageMetadata":{"totalTokenCount":90}}
            return httpx2.Response(200,headers={"Content-Type":"text/event-stream"},
                                   content="data: "+json.dumps(msg)+"\n\n",request=req)
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(network)) as http:
            with httpx2.Client(transport=httpx2.MockTransport(lambda r:httpx2.Response(500))) as sync:
                def constructor(**kwargs):
                    kwargs["http_options"].httpx_async_client = http
                    kwargs["http_options"].httpx_client = sync
                    return real(**kwargs)
                with patch.object(genai,"Client",side_effect=constructor):
                    stream = generate(base.config(gemini_api_key="offline"),self.profile,self.prompt,{"history":[]},None)
                    return [i async for i in stream]

    async def test_sdk_stream_and_transient_retry(self):
        self.assertEqual(await self.wire([503,200]), ["visible",{"tokens":90}])
        self.assertEqual(len(self.requests),2)
        self.assertTrue(all(r.url.path.endswith("/models/gemini-3.1-flash-lite:streamGenerateContent") for r in self.requests))
        self.assertEqual(json.loads(self.requests[-1].content)["contents"][-1]["parts"][-1]["text"], self.prompt.message)

    async def test_quota_redaction_and_no_switch(self):
        with self.assertRaisesRegex(GenerationError,"quota reached") as err:
            await self.wire([429])
        self.assertEqual(len(self.requests),1)
        self.assertNotIn("private",str(err.exception))
