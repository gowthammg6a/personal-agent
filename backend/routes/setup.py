from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import PlainTextResponse

from backend.models.config import CHAT_MIGRATION, DESK_MIGRATION, MIGRATION, ROOT

router = APIRouter(prefix="/api", tags=["Installation"])


@router.get("/health")
async def health():
    """Process liveness only. No database calls."""
    return {"status": "ok", "version": "1.0.0"}


@router.get("/setup")
async def setup(request: Request):
    """Check email Auth settings and the installed schema version independently."""
    result = await request.app.state.db.setup()
    if request.app.state.config.vercel:
        result["hosted"] = True
    return result


@router.get("/config")
async def public_config(request: Request):
    """A strict allowlist of browser-safe values. Never serialize the settings object."""
    settings = request.app.state.config
    if not settings.configured:
        raise HTTPException(503, "Supabase is not configured.")
    return {
        "url": settings.supabase_url,
        "key": settings.supabase_anon_key.get_secret_value(),
    }


@router.get("/migration", response_class=PlainTextResponse)
def migration(chat: bool = False, workspace: bool = False):
    """Read the packaged SQL for manual review. This endpoint does not execute SQL."""
    name = f"{CHAT_MIGRATION}_chat.sql" if chat else f"{MIGRATION}_personal_agent.sql"
    if workspace:
        name = f"{DESK_MIGRATION}_workspace.sql"
    path = ROOT / "supabase" / "migrations" / name
    if not path.is_file():
        raise HTTPException(404, "Open the SQL file in supabase/migrations.")
    return path.read_text(encoding="utf-8")
