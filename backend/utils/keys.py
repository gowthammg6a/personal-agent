"""Identify a browser-safe key format. Authorization is checked by Supabase itself."""

import base64
import binascii
import json
import re


def is_public_key(value: str) -> bool:
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{16,300}", value):
        return True
    if not re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", value, re.ASCII) or len(value) > 4096:
        return False
    try:
        payload = value.split(".")[1]
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return isinstance(data, dict) and data.get("role") == "anon"
    except (ValueError, binascii.Error, RecursionError):
        return False
