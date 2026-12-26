"""Production-only behavior. No provider receives a request."""
import os
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch
from urllib.parse import urlparse, parse_qs
from uuid import uuid4

import httpx
from fastapi import HTTPException

from api.agent import make_app
from backend.plugins import google
from backend.tools import engine
from tests.test_api import config, fixture_key


class Hosting(IsolatedAsyncioTestCase):
    async def client(self, env):
        with patch.dict(os.environ, env, clear=True):
            app = make_app()
        await self.enterAsyncContext(app.router.lifespan_context(app))
        return await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),base_url="https://project.example.test"))

    async def test_no_local_fallback_or_secret_leak(self):
        for env in ({}, {"SUPABASE_ANON_KEY":"do-not-print","GEMINI_API_KEY":"do-not-print"}):
            c = await self.client(env)
            self.assertEqual((await c.get("/api/health")).status_code, 200)
            res = await c.get("/api/setup")
            self.assertTrue(res.json()["configuration_required"])
            self.assertNotIn("do-not-print", res.text)
            self.assertEqual((await c.get("/api/config")).status_code, 503)
            self.assertEqual((await c.post("/api/desk/review",json={})).status_code, 503)

    async def test_secure_config_and_origin(self):
        c = await self.client({"VERCEL":"1","VERCEL_PROJECT_PRODUCTION_URL":"project.example.test",
            "SUPABASE_URL":"https://project.supabase.co","SUPABASE_ANON_KEY":fixture_key("anon"),
            "APP_ENV":"development","GEMINI_API_KEY":"server-side"})
        app = c._transport.app
        self.assertEqual(app.state.config.app_env,"production")
        self.assertEqual(app.state.config.app_origin,"https://project.example.test")
        self.assertEqual((await c.get("/docs")).status_code,404)
        self.assertEqual((await c.get("/api/desk")).status_code,401)
        self.assertEqual(set((await c.get("/api/config")).json()), {"url","key"})
        self.assertIn("pa_vault",(await c.get("/api/migration?workspace=true")).text)

    async def test_host_without_lifespan(self):
        with patch.dict(os.environ, {"VERCEL":"1", "VERCEL_URL":"project.example.test",
                "SUPABASE_URL":"https://project.supabase.co", "SUPABASE_ANON_KEY":fixture_key("anon")}, clear=True):
            app = make_app()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                    base_url="https://project.example.test") as client:
            self.assertEqual((await client.get("/api/desk")).status_code,401)
            self.assertIsNotNone(app.state.db)
            await app.state.db.client.aclose()

    async def test_worker_change_and_one_time_claim(self):
        cfg = config(vercel=True,oauth_encryption_key="test-only"*5)
        db = SimpleNamespace(config=cfg)
        uid = uuid4()
        plan = {"tool":"add_task","args":{"title":"Buy milk"}}
        with patch.object(engine,"normalize",AsyncMock(return_value=plan)), \
             patch.object(engine,"audit",AsyncMock(side_effect=[True,True,True,False])), \
             patch.object(engine,"execute",AsyncMock(return_value={"ok":True})) as run:
            p = await engine.propose(db,"access",uid,"add_task",{})
            self.assertNotIn(p["ticket"],engine.pending)
            other = SimpleNamespace(config=cfg)
            for owner,ticket,blob in [(uuid4(),p["ticket"],p["proof"]),(uid,str(uuid4()),p["proof"]),
                                       (uid,p["ticket"],p["proof"][4:]), (uid,p["ticket"],None)]:
                with self.assertRaises(HTTPException):
                    await engine.decide(other,"access",owner,ticket,p["hash"],True,blob)
            with patch("time.time",return_value=2**36), self.assertRaises(HTTPException):
                await engine.decide(other,"access",uid,p["ticket"],p["hash"],True,p["proof"])
            await engine.decide(other,"access",uid,p["ticket"],p["hash"],True,p["proof"])
            with self.assertRaises(HTTPException):
                await engine.decide(other,"access",uid,p["ticket"],p["hash"],True,p["proof"])
            run.assert_awaited_once()

    async def test_google_pkce_works_on_a_new_worker(self):
        cfg = config(vercel=True,oauth_encryption_key="test-only"*5,google_client_id="example",
                     google_client_secret="test",supabase_service_role_key="test")
        db = SimpleNamespace(config=cfg)
        uid = uuid4()
        params = parse_qs(urlparse(google.authorize(cfg,uid,"calendar")).query)
        state = params["state"][0]
        self.assertLessEqual(len(state),256)
        self.assertNotIn(state,google.states)
        reply = {"refresh_token":"test","scope":" ".join(google.SCOPES["calendar"])}
        with patch.object(google,"request",AsyncMock(return_value=reply)) as send, \
             patch.object(google,"vault",AsyncMock()):
            with self.assertRaises(HTTPException):
                await google.exchange(db,uuid4(),state,"invalid")
            self.assertTrue((await google.exchange(db,uid,state,"ok"))["connected"])
            send.assert_awaited_once()
            verifier = send.await_args.kwargs["data"]["code_verifier"]
            challenge = google.b64(google.sha256(verifier.encode()).digest())
            self.assertEqual(challenge,params["code_challenge"][0])

    async def test_production_setup_with_mock_supabase(self):
        from backend.models.config import DESK_MIGRATION
        async def check(path):
            return {"/auth/v1/settings": {"external": {"email": True}},
                    "/rest/v1/rpc/pa_schema_version": DESK_MIGRATION}[path]
        client = await self.client({
            "VERCEL": "1", "VERCEL_PROJECT_PRODUCTION_URL": "project.example.test",
            "SUPABASE_URL": "https://project.supabase.co",
            "SUPABASE_ANON_KEY": fixture_key("anon")
        })
        db = client._transport.app.state.db
        with patch.object(db, "call", side_effect=check):
            result = await client.get("/api/setup")
        self.assertEqual(result.status_code, 200)
        status = result.json()
        self.assertTrue(status["hosted"] and status["ready"] and status["desk_ready"])
        self.assertEqual(status["schema"]["state"], "ready")
        self.assertEqual(status["auth"]["state"], "ready")
        self.assertFalse(status["ai_configured"])
        self.assertNotIn("key", status)
