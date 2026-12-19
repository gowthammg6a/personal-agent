"""Test-only loopback server. Responses in this module are fixtures."""
import asyncio, uvicorn
from backend.main import create_app
from tests.test_api import config
app=create_app(config(supabase_url='http://127.0.0.1:54321',gemini_api_key='fixture',allowed_user_ids='',supabase_service_role_key='',google_client_id='',tavily_api_key=''))
async def stream(*args):
    if 'test tool' in args[2].message:
        yield {"tool":"create_task","args":{"title":"Model task","priority":"1"}}
        return
    yield 'Fixture **Markdown** '+chr(128161)+' தமிழ்'
    await asyncio.sleep(0.35)
    if 'halt' in args[2].message:
        await asyncio.sleep(20)
    yield '\n\n```python\nprint(3)\n```\n\n[blocked](javascript:broken) ![external](https://example.invalid/a.jpg)'
    yield {'tokens':132}
old=app.router.lifespan_context
from contextlib import asynccontextmanager
@asynccontextmanager
async def lifespan(app):
    async with old(app):
        app.state.streams.provider=stream
        yield
app.router.lifespan_context=lifespan
uvicorn.run(app,host='127.0.0.1',port=8090)
