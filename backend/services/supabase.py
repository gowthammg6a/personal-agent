"""Small adapter over the Auth and PostgREST APIs. Owner requests always use the user token."""

import asyncio
from uuid import UUID

import httpx
from fastapi import HTTPException
from pydantic import ValidationError

from backend.models.config import CHAT_MIGRATION, DESK_MIGRATION, MIGRATION, Settings
from backend.models.workspace import Preferences, Workspace


class Supabase:
    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.config = settings
        self.client = client

    async def call(self, path: str, token: str = "", body: dict | None = None):
        if not self.config.configured:
            raise HTTPException(503, "Configure Supabase and restart the API.")
        headers = {"apikey": self.config.supabase_anon_key.get_secret_value()}
        if token:
            headers["Authorization"] = "Bearer " + token
        try:
            async with asyncio.timeout(8):
                response = await self.client.request(
                    "GET" if body is None else "POST", self.config.supabase_url + path,
                    headers=headers, json=body,
                )
        except (httpx.HTTPError, TimeoutError) as exc:
            raise HTTPException(503, "Supabase is unreachable. Check the URL and network.") from exc
        if response.status_code in (401, 403):
            if token:
                raise HTTPException(401, "Session rejected. Sign in again.")
            raise HTTPException(503, "Supabase rejected the project key.")
        if response.status_code == 429:
            raise HTTPException(429, "Supabase rate limit reached. Wait and retry.")
        if response.status_code==409 and path.endswith(("pa_write","pa_doc","pa_audit")):
            raise HTTPException(409,"This entry changed or already exists. Refresh before retrying.")
        if response.status_code == 409:
            raise HTTPException(409, "Duplicate request or a response is running. Reopen the chat before retrying.")
        if response.status_code == 413:
            raise HTTPException(413, "This chat reached its length limit. Start another chat.")
        if response.status_code == 404 and path.startswith("/rest/v1/rpc/pa_chat"):
            raise HTTPException(404, "Check the chat SQL upgrade and the selected conversation.")
        if response.status_code == 404:
            raise HTTPException(503, "Check the migration and Data API configuration.")
        if not response.is_success:
            raise HTTPException(502, "Supabase could not complete the request.")
        try:
            return response.json()
        except ValueError as exc:
            raise HTTPException(502, "Unexpected Supabase response.") from exc

    async def check(self, path: str):
        if not self.config.configured:
            return {"state": "missing", "detail": "Add both Supabase values to .env."}
        try:
            result = await self.call(path)
            if path == "/auth/v1/settings":
                if not isinstance(result, dict) or not isinstance(result.get("external"), dict):
                    raise HTTPException(502, "Unexpected Auth settings.")
                if not result["external"].get("email"):
                    raise HTTPException(503, "Enable the Email provider in Supabase Auth.")
                return {"state":"ready","detail":"Email provider available","google":bool(result["external"].get("google"))}
            else:
                if result not in (MIGRATION,CHAT_MIGRATION,DESK_MIGRATION):
                    raise HTTPException(503, "Unexpected schema version. Check your project.")
                detail = "Version " + result
            return {"state": "ready", "detail": detail, "version": result}
        except HTTPException as exc:
            return {"state": "error", "detail": exc.detail}

    async def setup(self):
        auth, schema = await asyncio.gather(
            self.check("/auth/v1/settings"), self.check("/rest/v1/rpc/pa_schema_version")
        )
        return {
            "auth": auth, "schema": schema, "timezone": self.config.app_timezone,
            "chat_ready": schema.get("version") in (CHAT_MIGRATION, DESK_MIGRATION),
            "desk_ready":schema.get("version")==DESK_MIGRATION,
            "ai_configured":bool(self.config.gemini_api_key.get_secret_value()),
            "model":self.config.gemini_model,
            "ready": auth["state"] == schema["state"] == "ready",
        }

    async def identity(self, token: str) -> UUID:
        # Never authorize from a locally decoded token or from a browser-supplied identity.
        user = await self.call("/auth/v1/user", token)
        try:
            uid = UUID(str(user["id"]))
        except (ValueError, KeyError, TypeError) as exc:
            raise HTTPException(401, "Invalid session.") from exc
        if user.get("is_anonymous") or user.get("role") != "authenticated":
            raise HTTPException(403, "A registered account is required.")
        allowed=self.config.allowed_user_ids.strip()
        if allowed and str(uid) not in {x.strip() for x in allowed.split(",")}:
            raise HTTPException(403,"This account is outside the workspace allowlist.")
        return uid

    async def workspace(self, token: str, preferences: Preferences | None = None) -> Workspace:
        uid = await self.identity(token)
        if preferences is None:
            data = await self.call("/rest/v1/rpc/pa_workspace", token)
        else:
            data = await self.call("/rest/v1/rpc/pa_save_workspace", token, {
                "p_display_name": preferences.display_name, "p_language": preferences.language,
            })
        try:
            result = Workspace.model_validate(data)
        except ValidationError as exc:
            raise HTTPException(502, "Workspace unavailable. Check the provisioning trigger.") from exc
        if result.user_id != uid:
            raise HTTPException(403, "Workspace identity mismatch.")
        if preferences and (result.display_name, result.language) != (
            preferences.display_name, preferences.language
        ):
            raise HTTPException(502, "Could not confirm the saved values. Reload your profile.")
        return result
