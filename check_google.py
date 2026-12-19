"""Read-only Google setup diagnostic. Prints status only, never credential values."""
import os
from pathlib import Path
import sys


def supplied(value):
    value = value.strip()
    return bool(value) and not value.upper().startswith(("PASTE_", "YOUR_", "REPLACE_", "<"))


def check(settings):
    origin = settings.app_origin
    redirect = settings.google_redirect_uri
    tests = [
        ("GOOGLE_CLIENT_ID", supplied(settings.google_client_id)
         and settings.google_client_id.endswith(".apps.googleusercontent.com")),
        ("GOOGLE_CLIENT_SECRET", supplied(settings.google_client_secret.get_secret_value())),
        ("SUPABASE_SERVICE_ROLE_KEY", supplied(settings.supabase_service_role_key.get_secret_value())
         and not settings.supabase_service_role_key.get_secret_value().startswith("sb_publishable_")),
        ("OAUTH_ENCRYPTION_KEY", supplied(settings.oauth_encryption_key.get_secret_value())
         and len(settings.oauth_encryption_key.get_secret_value()) >= 32),
        ("APP_ORIGIN matches localhost:8000", origin == "http://localhost:8000"),
        ("GOOGLE_REDIRECT_URI matches APP_ORIGIN", redirect in ("", origin + "/google/callback")),
    ]
    for name, passed in tests:
        print(("OK     " if passed else "CHECK  ") + name)
    print("App Google setup flag: " + ("READY" if settings.google_ready else "NOT READY"))
    return all(passed for _, passed in tests)


def main():
    root = Path(__file__).resolve().parent
    if not (root / "backend/models/config.py").is_file():
        print("Copy check_google.py into G:\\Personal-Agent next to start.py, then run it again.")
        return 2
    os.chdir(root)
    print("Google setup check - credential values are hidden.")
    print("Project .env file: " + ("FOUND" if (root / ".env").is_file() else "MISSING"))
    if (root / ".env.txt").is_file():
        print("CHECK  A file named .env.txt exists. The app reads .env.")
    try:
        from backend.models.config import Settings
        from pydantic import ValidationError
    except ImportError:
        print("Use the project's Python: .\\.venv\\Scripts\\python.exe check_google.py")
        return 2
    try:
        settings = Settings()
    except ValidationError as error:
        for issue in error.errors(include_input=False, include_url=False):
            print("CHECK  Invalid setting " + ".".join(str(x) for x in issue["loc"]))
        print("No credential values were displayed.")
        return 2
    passed = check(settings)
    fields = {"APP_ORIGIN", "GOOGLE_REDIRECT_URI", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
              "OAUTH_ENCRYPTION_KEY", "SUPABASE_SERVICE_ROLE_KEY"}
    for name in sorted({name.upper() for name in os.environ} & fields):
        print("NOTE   Terminal environment overrides .env for " + name)
    if passed:
        print("Configuration checks passed. Credentials have not been tested against Google or Supabase.")
        print("Stop the old server with Ctrl+C, run py start.py from this folder, then press Ctrl+F5 in the browser.")
    else:
        print("CHECK rows identify missing, placeholder or mismatched settings. Share this output, not your .env.")
    return 0 if passed else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        raise SystemExit("Check could not finish. Run with the project .venv Python. No credential values were displayed.") from None
