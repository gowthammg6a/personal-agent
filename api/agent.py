"""Vercel function. Configuration errors leave only the setup checks online."""
import os

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from backend.models.config import Settings


def make_app():
    # A local .env file must never change the hosted runtime or its origins.
    domain = os.getenv("VERCEL_PROJECT_PRODUCTION_URL") or os.getenv("VERCEL_URL")
    origin = os.getenv("APP_ORIGIN") or (f"https://{domain}" if domain else "")
    try:
        config = Settings(_env_file=None, app_origin=origin, app_env="production", vercel=True)
    except ValidationError:
        app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

        @app.get("/api/health")
        async def health():
            return {"status": "ok", "ready": False}

        @app.get("/api/setup")
        async def setup():
            return {"ready": False, "hosted": True, "configuration_required": True,
                    "auth": {"state": "missing"}, "schema": {"state": "waiting"},
                    "ai_configured": False, "timezone": "Asia/Kolkata"}

        @app.api_route("/api/{path:path}", methods=["GET", "POST", "PATCH", "PUT", "DELETE"])
        async def unavailable():
            return JSONResponse({"detail": "Review the production settings in Vercel."}, 503)

        return app
    from backend.main import create_app
    return create_app(config)


app = make_app()
