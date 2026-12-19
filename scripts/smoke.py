"""Read-only release checks for a running server. Requires Python 3.11+ only."""
import argparse
import json
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("origin", nargs="?", default="http://127.0.0.1:8000")
    parser.add_argument("--production", action="store_true")
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    url = urlsplit(origin)
    if (not url.hostname or url.username or url.password or url.query or url.fragment or url.path
        or (url.scheme != "https" and (args.production or url.scheme != "http" or url.hostname not in {"localhost","127.0.0.1"}))):
        parser.error("Use an HTTPS origin or a local development URL.")
    client = build_opener(NoRedirect)

    def fetch(path, status=200):
        try:
            response = client.open(origin + path, timeout=20)
        except HTTPError as e:
            response = e
        with response as result:
            if result.status != status:
                raise ValueError(f"{path} returned HTTP {result.status}, expected {status}")
            return result.headers, result.read(1024 * 1024)

    head, page = fetch("/")
    if b'<title>Personal Agent</title>' not in page:
        raise ValueError("Unexpected homepage")
    if args.production:
        if not head.get("Content-Security-Policy") or not head.get("Strict-Transport-Security"):
            raise ValueError("Check the production security headers and TLS proxy")
        fetch("/openapi.json",404)
        fetch("/docs",404)
    fetch("/api/desk",401)
    fetch("/api/workspace",401)
    _, raw = fetch("/api/health")
    health = json.loads(raw)
    if health != {"status":"ok","version":"1.0.0"}:
        raise ValueError("Health or version mismatch")
    print("Homepage, API, version and sign-in guards passed.")
    _, raw = fetch("/api/setup")
    setup = json.loads(raw)
    flags = ("ready","chat_ready","desk_ready","ai_configured")
    for flag in flags:
        print(flag, bool(setup.get(flag)))
    print("AI check indicates key presence only. Sign in and try one message to verify access.")
    return 0 if all(setup.get(flag) for flag in flags) else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (URLError,ValueError,OSError) as exc:
        raise SystemExit(f"Check failed. {exc}") from None
