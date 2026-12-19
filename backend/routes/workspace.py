import re
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from backend.models.workspace import Preferences, Workspace

router = APIRouter(prefix="/api", tags=["Workspace"])


def bearer(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))]):
    if not credentials or not re.fullmatch(r"[a-zA-Z0-9._-]{10,8192}", credentials.credentials):
        raise HTTPException(401, "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})
    return credentials.credentials


@router.get("/workspace", response_model=Workspace)
async def read_workspace(request: Request, token: Annotated[str, Depends(bearer)]):
    """Verify the session with Supabase Auth and read only the caller's preferences."""
    return await request.app.state.db.workspace(token)


@router.patch("/workspace", response_model=Workspace)
async def update_workspace(data: Preferences, request: Request, token: Annotated[str, Depends(bearer)]):
    """Atomically save the signed-in user's name and language."""
    return await request.app.state.db.workspace(token, data)
