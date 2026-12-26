from collections import OrderedDict, deque
from time import monotonic

from fastapi import Request
from fastapi.responses import JSONResponse


class RequestGuard:
    """Bounded per-process limiter for one development server."""

    def __init__(self, limit=150):
        self.limit = limit
        self.buckets = OrderedDict()

    def allowed(self, peer: str, now: float) -> bool:
        bucket = self.buckets.setdefault(peer, deque())
        self.buckets.move_to_end(peer)
        if len(self.buckets) > 4096:
            self.buckets.popitem(last=False)
        while bucket and bucket[0] <= now - 60:
            bucket.popleft()
        if len(bucket) >= self.limit:
            return False
        bucket.append(now)
        return True

    async def __call__(self, request: Request, call_next):
        peer = request.client.host if request.client else "unknown"
        path = request.url.path
        limit = 4_400_000 if path == "/api/chats/stream" else 4096
        if path.startswith("/api/desk/"):
            limit = 10_485_760 if path == "/api/desk/upload" else 100_000
            if request.app.state.config.vercel:
                if path == "/api/desk/upload":
                    limit = 4 * 1024 * 1024
                elif path == "/api/desk/decision":
                    limit = 150_000
        if request.url.path.startswith("/api/") and not self.allowed(peer, monotonic()):
            response = JSONResponse({"detail": "Too many requests. Retry in a minute."},
                                    429, headers={"Retry-After": "60"})
        elif request.method in ("POST", "PATCH") and (
            not request.headers.get("content-length", "").isdigit()
            or len(request.headers["content-length"]) > 8
            or int(request.headers["content-length"]) > limit
            or "transfer-encoding" in request.headers
        ):
            response = JSONResponse({"detail": "Request too large or missing Content-Length."}, 413)
        else:
            response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(self), geolocation=()"
        if request.app.state.config.app_env == "production":
            url = request.app.state.config.supabase_url
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; "
                "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                f"connect-src 'self' {url} {url.replace('https://','wss://')}; object-src 'none'; form-action 'self'"
            )
        return response
