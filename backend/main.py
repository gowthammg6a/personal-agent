import os
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.middleware.guards import RequestGuard
from backend.models.config import ROOT, Settings
from backend.routes import setup, workspace, chat, desk
from backend.services.streaming import Streams
from backend.services.supabase import Supabase


def create_app(settings: Settings | None = None, transport=None) -> FastAPI:
    config = settings or Settings()

    @asynccontextmanager
    async def lifespan(app):
        async with httpx.AsyncClient(
            timeout=7, follow_redirects=False, transport=transport, trust_env=False
        ) as client:
            app.state.db = Supabase(config, client)
            app.state.streams = Streams()
            try:
                yield
            finally:
                await app.state.streams.close()

    dev = config.app_env != "production"
    app = FastAPI(title="PERSONAL AGENT", version="1.0.0", lifespan=lifespan,
                  docs_url="/docs" if dev else None, redoc_url=None,
                  openapi_url="/openapi.json" if dev else None)
    app.state.config = config
    # Some ASGI hosts send HTTP requests without a lifespan startup event.
    # Initialize once on first use in that case, before yielding to another request.
    if config.vercel:
        @app.middleware("http")
        async def hosted_startup(request, call_next):
            if not hasattr(app.state, "db"):
                client = httpx.AsyncClient(
                    timeout=7, follow_redirects=False, transport=transport, trust_env=False
                )
                app.state.db = Supabase(config, client)
                app.state.streams = Streams()
            return await call_next(request)
    app.middleware("http")(RequestGuard())
    app.add_middleware(CORSMiddleware, allow_origins=[config.app_origin],
                       allow_methods=["GET", "PATCH", "POST"], allow_headers=["Content-Type", "Authorization"])

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, _exc):
        if _request.url.path.startswith("/api/desk"):
            return JSONResponse({"detail":"Check the required fields, format and size."},422)
        if _request.url.path.startswith("/api/chats"):
            return JSONResponse({"detail":"Check the message (1–12,000 characters), attachment, mode and consent."},422)
        return JSONResponse({"detail": "Enter a name of 1–80 characters and a valid language."}, 422)

    app.include_router(setup.router)
    app.include_router(workspace.router)
    app.include_router(chat.router)
    app.include_router(desk.router)
    dist = ROOT / "frontend" / "dist"
    if (dist / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/google/callback",include_in_schema=False)
        @app.get("/", include_in_schema=False)
        def index():
            return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})
    return app


# The hosted entrypoint supplies its own production settings.
if os.getenv("VERCEL") != "1":
    app = create_app()
