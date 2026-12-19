"""No account, network, or real credentials are used by these tests."""
import base64
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from pydantic import ValidationError

from backend.main import create_app
from backend.middleware.guards import RequestGuard
from backend.models.config import MIGRATION, ROOT, Settings
from backend.utils.keys import is_public_key


def fixture_key(role):
    payload = base64.urlsafe_b64encode(json.dumps({"role": role}).encode()).decode().rstrip("=")
    return f"header.{payload}.test"


def config(**overrides):
    values = dict(supabase_url="https://project.supabase.co", supabase_anon_key=fixture_key("anon"),
                  app_origin="http://127.0.0.1:5173", app_env="test", app_timezone="Asia/Kolkata",
                  gemini_api_key="", gemini_model="gemini-3.1-flash-lite")
    return Settings(_env_file=None, **{**values, **overrides})


UID = "351f9f80-61e4-43e9-8872-89048c7fdc09"
AUTH = {"Authorization": "Bearer " + fixture_key("authenticated")}


class ConfigurationTests(unittest.TestCase):
    def test_public_keys_only(self):
        self.assertTrue(is_public_key(fixture_key("anon")))
        self.assertTrue(is_public_key("sb_publishable_" + "a" * 30))
        for value in ("sb_secret_" + "a"*25, fixture_key("service_role"), fixture_key("authenticated"),
                      "malformed.jwt.data", "token", "sb_publishable_bad\nkey"):
            with self.assertRaises(ValidationError) as caught:
                config(supabase_anon_key=value)
            self.assertNotIn(value, str(caught.exception))

    def test_no_arbitrary_hosts_or_open_cors(self):
        for value in ("http://project.supabase.co", "https://project.supabase.co.other.org",
                      "https://project.supabase.co/path", "https://user:password@project.supabase.co"):
            with self.assertRaises(ValidationError):
                config(supabase_url=value)
        with self.assertRaises(ValidationError):
            config(app_origin="*")
        with self.assertRaises(ValidationError):
            config(app_env="production")
        with self.assertRaises(ValidationError):
            config(app_timezone="Wrong/Zone")

    def test_limiter_is_bounded_and_resets(self):
        guard = RequestGuard(limit=1)
        self.assertTrue(guard.allowed("local", 0))
        self.assertFalse(guard.allowed("local", 1))
        self.assertTrue(guard.allowed("other", 1))
        self.assertTrue(guard.allowed("local", 60))


class ApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.calls = []
        self.replies = {
            "/auth/v1/settings": (200, {"external":{"email":True}}),
            "/rest/v1/rpc/pa_schema_version": (200, MIGRATION),
            "/auth/v1/user": (200, {"id":UID, "role":"authenticated", "is_anonymous":False}),
            "/rest/v1/rpc/pa_workspace": (200, {"user_id":UID, "display_name":"", "language":"en",
                                                "timezone":"Asia/Kolkata"}),
            "/rest/v1/rpc/pa_save_workspace": (200, {"user_id":UID, "display_name":"Gowtham",
                                                     "language":"ta-en", "timezone":"Asia/Kolkata"})
        }
        self.client = await self.open(config())

    async def open(self, settings):
        def handler(request):
            self.calls.append(request)
            self.assertEqual(request.headers["apikey"], settings.supabase_anon_key.get_secret_value())
            result = self.replies[request.url.path]
            if isinstance(result, Exception):
                raise result
            status, data = result
            return httpx.Response(status, json=data)
        app = create_app(settings, httpx.MockTransport(handler))
        await self.enterAsyncContext(app.router.lifespan_context(app))
        return await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://unit.local"))

    async def test_unconfigured_still_starts(self):
        client = await self.open(config(supabase_url="",supabase_anon_key=""))
        self.assertEqual((await client.get("/api/health")).status_code, 200)
        setup = (await client.get("/api/setup")).json()
        self.assertFalse(setup["ready"])
        self.assertEqual(setup["auth"]["state"], "missing")
        self.assertEqual((await client.get("/api/config")).status_code, 503)
        self.assertEqual(self.calls, [])

    async def test_setup_requires_both_services(self):
        self.assertTrue((await self.client.get("/api/setup")).json()["ready"])
        self.replies["/rest/v1/rpc/pa_schema_version"] = (200, "old")
        data = (await self.client.get("/api/setup")).json()
        self.assertFalse(data["ready"])
        self.assertEqual(data["schema"]["state"], "error")
        self.replies["/auth/v1/settings"] = (200, {"external":{"email":False}})
        self.assertEqual((await self.client.get("/api/setup")).json()["auth"]["state"],"error")

    async def test_downstream_errors_redacted(self):
        for result in [(401, "sensitive"), (429, "sensitive"), (404, "sensitive"),
                       (500, "sensitive"), httpx.ReadTimeout("sensitive")]:
            self.replies["/auth/v1/settings"] = result
            response = await self.client.get("/api/setup")
            self.assertNotIn("sensitive", response.text)
            self.assertFalse(response.json()["ready"])

    async def test_public_allowlist_and_cache(self):
        with patch.dict("os.environ", {"SUPABASE_SERVICE_ROLE_KEY":"never-echo", "GEMINI_API_KEY":"private"}):
            client = await self.open(config())
            response = await client.get("/api/config")
            self.assertEqual(set(response.json()), {"url","key"})
            self.assertNotIn("never-echo",response.text)
            self.assertEqual(response.headers["cache-control"],"no-store")
            self.assertEqual((await client.get("/.env")).status_code,404)

    async def test_anonymous_and_expired_sessions_stop_before_data_api(self):
        self.assertEqual((await self.client.get("/api/workspace")).status_code,401)
        self.assertFalse(self.calls)
        self.replies["/auth/v1/user"] = (401, {"message":"secret failure"})
        self.assertEqual((await self.client.get("/api/workspace", headers=AUTH)).status_code,401)
        self.replies["/auth/v1/user"] = (200, {"id":UID,"role":"authenticated","is_anonymous":True})
        self.assertEqual((await self.client.get("/api/workspace", headers=AUTH)).status_code,403)
        self.assertTrue(all(r.url.path == "/auth/v1/user" for r in self.calls))

    async def test_valid_session_forwarded_and_wrong_user_rejected(self):
        result = await self.client.get("/api/workspace", headers=AUTH)
        self.assertEqual(result.json()["user_id"],UID)
        self.assertEqual(len(self.calls),2)
        for req in self.calls:
            self.assertEqual(req.headers["authorization"], AUTH["Authorization"])
        self.replies["/rest/v1/rpc/pa_workspace"][1]["user_id"]="00000000-0000-4000-8000-000000000001"
        self.assertEqual((await self.client.get("/api/workspace", headers=AUTH)).status_code,403)

    async def test_validated_write_and_confirmation(self):
        payload = {"display_name":" Gowtham ", "language":"ta-en"}
        for fields in [{"user_id":UID},{"language":"unknown"},{"display_name":" "},{"display_name":"a"*81}]:
            result = await self.client.patch("/api/workspace", headers=AUTH, json={**payload, **fields})
            self.assertEqual(result.status_code,422)
        self.assertFalse(self.calls)
        response = await self.client.patch("/api/workspace", headers=AUTH, json=payload)
        self.assertEqual(response.status_code,200)
        self.assertEqual(json.loads(self.calls[-1].content),
                         {"p_display_name":"Gowtham","p_language":"ta-en"})
        self.replies["/rest/v1/rpc/pa_save_workspace"][1]["display_name"]="old"
        response = await self.client.patch("/api/workspace",headers=AUTH,json=payload)
        self.assertEqual(response.status_code,502)
        huge = await self.client.patch("/api/workspace",headers=AUTH,json={"name":"x"*4096})
        self.assertEqual(huge.status_code,413)

    async def test_migration_and_cors(self):
        response = await self.client.get("/api/migration")
        sql = next((ROOT / "supabase" / "migrations").glob("*_personal_agent.sql"))
        self.assertEqual(response.text, Path(sql).read_text(encoding="utf-8"))
        for origin, code in [(config().app_origin,200), ("https://other.example",400)]:
            response = await self.client.options("/api/workspace", headers={
                "Origin":origin, "Access-Control-Request-Method":"PATCH",
                "Access-Control-Request-Headers":"authorization,content-type"})
            self.assertEqual(response.status_code,code)
