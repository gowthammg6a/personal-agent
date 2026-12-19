"""Read-only connectivity checks. Run python -m scripts.check_setup from the root."""
import asyncio

import httpx
from pydantic import ValidationError

from backend.models.config import Settings
from backend.services.supabase import Supabase


async def main():
    try:
        settings = Settings()
    except ValidationError as exc:
        for issue in exc.errors(include_input=False, include_url=False):
            print(f"{issue['loc']}: {issue['msg']}")
        return 2
    async with httpx.AsyncClient(timeout=7, follow_redirects=False, trust_env=False) as client:
        results = await Supabase(settings, client).setup()
    for key in ("auth", "schema"):
        print(f"{key:8} {results[key]['state']:8} {results[key]['detail']}")
    print("Workspace upgrade installed" if results["desk_ready"] else "Apply the workspace SQL upgrade")
    print("Chat SQL installed" if results["chat_ready"] else "Chat SQL upgrade required")
    print("Gemini key present, not tested" if results["ai_configured"] else "GEMINI_API_KEY is missing")
    print("Run supabase/tests/verify.sql to check database privileges.")
    return 0 if all(results[k] for k in ("ready", "chat_ready", "desk_ready", "ai_configured")) else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
