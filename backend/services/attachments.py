"""Validate and sanitize a single inline attachment. Never write uploads to disk."""
from base64 import b64decode
from binascii import Error
from io import BytesIO
from pathlib import Path

from fastapi import HTTPException
from PIL import Image, ImageOps

from backend.models.chat import Attachment


def prepare(item: Attachment | None):
    if item is None:
        return None
    try:
        raw = b64decode(item.data, validate=True)
    except (ValueError, Error):
        raise HTTPException(422, "Invalid file encoding.") from None
    if not raw or len(raw) > 3 * 1024 * 1024:
        raise HTTPException(413, "Use a non-empty file up to 3 MB.")
    ext = Path(item.name).suffix.lower()
    if ext in {".txt", ".md", ".csv", ".py", ".json"}:
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeError:
            raise HTTPException(422, "Save the text file as UTF-8.") from None
        if len(text) > 32000 or "\0" in text or not text.strip():
            raise HTTPException(422, "Use a non-empty text file up to 32,000 characters.")
        return ("text/plain", text)
    if ext == ".pdf" and raw.startswith(b"%PDF-") and b"%%EOF" in raw[-2048:]:
        return ("application/pdf", raw)
    expected = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG"}.get(ext)
    if expected:
        try:
            with Image.open(BytesIO(raw), formats=[expected]) as original:
                if original.width*original.height > 12000000 or getattr(original, "n_frames", 1) != 1:
                    raise ValueError()
                original.load()
                image = ImageOps.exif_transpose(original).convert("RGB")
                image.thumbnail((2048, 2048))
                result = BytesIO()
                image.save(result, format="JPEG", quality=89)
                return ("image/jpeg", result.getvalue())
        except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
            raise HTTPException(422, "Use a valid static JPG or PNG up to 12 megapixels.") from None
    raise HTTPException(422, "Supported files are PDF, JPG, PNG, TXT, MD, CSV, PY and JSON.")
