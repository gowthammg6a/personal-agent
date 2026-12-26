"""Short-lived, authenticated envelopes for requests handled by different workers."""
from base64 import urlsafe_b64encode
import hmac
import json

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException


def _cipher(config, uid, purpose):
    key = config.oauth_encryption_key.get_secret_value()
    if len(key) < 32:
        raise HTTPException(503, "Set a strong OAUTH_ENCRYPTION_KEY in Vercel and redeploy.")
    scope = f"pa:hosted:v1:{purpose}:{uid}:{config.app_origin}:{config.supabase_url}"
    return Fernet(urlsafe_b64encode(hmac.digest(key.encode(), scope.encode(), "sha256")))


def seal(config, uid, purpose, payload):
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return _cipher(config, uid, purpose).encrypt(raw.encode()).decode("ascii")


def unseal(config, uid, purpose, value, ttl):
    try:
        return json.loads(_cipher(config, uid, purpose).decrypt(value or "", ttl=ttl))
    except (InvalidToken, ValueError, TypeError):
        raise HTTPException(403 if purpose == "google" else 409,
                            "This request expired or changed. Start again.") from None
