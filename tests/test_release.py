"""Production configuration, release surface and simultaneous requests."""
import asyncio
from uuid import uuid4
from unittest import IsolatedAsyncioTestCase

import httpx
from fastapi import HTTPException

from backend.main import create_app
from backend.services.streaming import Streams
from tests.test_api import config, AUTH, UID


class ReleaseTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        def fixture(request):
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200,json={"id":UID,"role":"authenticated"})
            raise AssertionError("Unexpected provider call")
        app = create_app(config(app_env="production", app_origin="https://assistant.example.test",
            allowed_user_ids=str(uuid4()), gemini_api_key="fixture-server-key",
            supabase_service_role_key="fixture-admin-key", google_client_secret="fixture-google-secret"),
            httpx.MockTransport(fixture))
        await self.enterAsyncContext(app.router.lifespan_context(app))
        self.client = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),base_url="https://assistant.example.test"))

    async def test_production_surface(self):
        for path in ("/docs","/openapi.json","/.env","/backend/main.py","/supabase/tests/verify.sql"):
            self.assertEqual((await self.client.get(path)).status_code,404)
        r = await self.client.get("/api/config")
        self.assertEqual(set(r.json()),{"url","key"})
        self.assertNotIn("fixture-",r.text)
        self.assertIn("frame-ancestors 'none'",r.headers["content-security-policy"])
        self.assertEqual(r.headers["cache-control"],"no-store")
        self.assertEqual((await self.client.get("/api/desk")).status_code,401)
        self.assertEqual((await self.client.get("/api/desk",headers=AUTH)).status_code,403)
        self.assertEqual((await self.client.get("/api/workspace",headers=AUTH)).status_code,403)

    async def test_concurrent_http_limit(self):
        responses=await asyncio.gather(*(self.client.get("/api/health") for _ in range(156)))
        codes=[r.status_code for r in responses]
        self.assertEqual(codes.count(200),150)
        self.assertEqual(codes.count(429),6)

    async def test_parallel_generation_limit_and_owner_lock(self):
        streams=Streams()
        owner=uuid4()
        streams.reserve(owner,uuid4())
        with self.assertRaises(HTTPException) as duplicate:
            streams.reserve(owner,uuid4())
        self.assertEqual(duplicate.exception.status_code,409)
        for _ in range(31):
            streams.reserve(uuid4(),uuid4())
        with self.assertRaises(HTTPException) as busy:
            streams.reserve(uuid4(),uuid4())
        self.assertEqual(busy.exception.status_code,429)
        await streams.close()
