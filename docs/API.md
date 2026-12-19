# Personal Agent API · 1.0.0

Default base URL is http://127.0.0.1:8000. Run the server and open [/docs](http://127.0.0.1:8000/docs) for the interactive OpenAPI schema. The documentation endpoint is disabled in production. The Vite development server proxies /api to this backend.

| Request | Auth | Result |
| --- | --- | --- |
| GET /api/health | Public | Liveness only, with status and version. |
| GET /api/setup | Public | Auth and schema results with state and detail, plus ready, timezone, chat_ready, desk_ready, ai_configured, model and auth.google when available. A failed dependency is reported in a 200 JSON response. |
| GET /api/config | Public | Only the validated public URL and publishable or legacy anon key. Returns 503 when absent. |
| GET /api/migration | Public | SQL text for manual review. Does not run the SQL. |
| GET /api/workspace | User bearer token | Reads the caller's profile after checking the token with Supabase Auth. |
| PATCH /api/workspace | User bearer token | Updates the display name and language together, then compares returned values with the request. |

## Public checks in Windows PowerShell

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health"
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/setup" | ConvertTo-Json -Depth 5
```

The ready flag requires email Auth and a known base or upgraded version. Chat history needs chat_ready. For new replies ai_configured must also be true. This only indicates key presence. These checks do not prove email delivery, permissions, vector retrieval quality or Storage availability. Run supabase/tests/verify.sql separately.

## Protected calls

The React client uses Supabase's JavaScript SDK for registration, verification redirects, login, refresh and local logout. Send the access token via `Authorization: Bearer <access-token>` over HTTPS outside loopback. Never include a user ID, password or service key in the request body. The API verifies the token via Auth's user endpoint, then forwards the same user token to owner-scoped PostgREST functions. No JWT secret is needed. ALLOWED_USER_IDS can additionally restrict authenticated application routes. Use the profile form for a live check to keep tokens out of command history.

Example PATCH request body, application/json, up to 4 KB with Content-Length

```json
{"display_name":"Gowtham","language":"ta-en"}
```

The name must be printable with 1–80 characters after trimming. Language accepts en, ta or ta-en. Extra keys are rejected. GET and PATCH return user_id, display_name, language and timezone. User IDs come from the verified session. A missing or inconsistent record is treated as failure.

| HTTP status | Action |
| --- | --- |
| 401 or 403 | Sign in again. Anonymous sessions and identity mismatches are rejected. |
| 413 or 422 | Correct the request size, fields or values. |
| 429 | Wait before retrying. The local API allows 150 calls per client IP per minute per process. |
| 502 or 503 | Check the project, API keys, migrations, permissions and network. Reload the saved profile before retrying a write. |

A sign-out removes the current browser session. Previously issued access tokens can remain valid until expiry. Use short token lifetimes appropriate to your deployment. Google credentials and optional self-service deletion use server-only privileged operations. The user cannot provide the target account ID.

## Chat API

`GET /api/migration?chat=true` serves the public, reviewable chat SQL text. All routes in the following table require the registered user's bearer token.

| Method and path | Use |
| --- | --- |
| GET /api/chats?q=python&offset=0 | Search titles and messages, 50 chats per page. Response includes items and more. Empty q lists all, pinned first. |
| GET /api/chats/{chat_id}?before=40 | Fetch up to 40 messages with sequence numbers below before, in ascending order. Omit before for the newest page. |
| PATCH /api/chats/{chat_id} | Send action and value. For rename use a trimmed title of 1–160 characters. For pin use the string "true" or "false". For delete use the selected chat UUID as value and add confirmed set to true. |
| POST /api/chats/stream | Submit a new question and receive newline-delimited JSON. Include Content-Length. Maximum encoded request size is 4,400,000 bytes. |
| POST /api/chats/stop/{request_id} | Send an empty JSON object. Cancels only a matching live job for the caller. Wait for the stream's final event to see whether partial output was saved. |

Each turn uses a new random request UUID. Use a new chat UUID for the first turn and reuse the same chat UUID for follow-ups. Replace both IDs in this example.

```json
{
  "request_id": "3f6cc3da-12d3-43b1-b8e1-25e1509a5325",
  "chat_id": "2e0fa292-8b14-4fbd-886c-077a809d38cf",
  "message": "Show a Python loop with a short explanation.",
  "mode": "study",
  "share_with_gemini": true
}
```

Use 1–12,000 characters and one mode from general, study, coding, research, productivity, finance and creative. Send only after consent. For attachments add an object named attachment with name and data. Supply raw Base64 without a data URL prefix. The decoded file limit is 3 MiB. See README.md for formats. To branch, set source_id to the original conversation, before_id to the chosen user-message UUID and chat_id to a new UUID.

The response type is application/x-ndjson. A start event gives chat_id and title. A delta event contains text. Ignore ping events. The end event includes status (complete, stopped or error), saved, message and optional token count. An HTTP 200 alone does not guarantee completion. If the stream closes without end, reopen the conversation. Preserve visible text when saved is false.

Each chat holds at most 200 turns. One generation per account, eight attempts per minute per account and 32 simultaneous jobs per process are application limits. A duplicate or active request returns 409. Generation allows up to 4,096 output tokens. Upstream 500, 502, 503 and 504 responses have at most two retries, only before visible output. A Gemini 429 becomes an error event. No fallback model is called. Search, exports and history do not invoke Gemini.

## Agent requests

`GET /api/migration?workspace=true` returns the workspace upgrade text. `desk_ready` indicates the expected latest version. For tool support put `"agent":true` in a chat payload. For selected documents use `document_ids` with up to two UUIDs. For text to summarize use `reference` up to 24,000 characters. Attachments, reference text or saved document IDs suppress tool declarations on that turn. Avoid resending account data as ordinary instructions.

A `preparing` event announces the proposed tool. A `review` event includes **text** for the conversation and **data** with ticket, hash, expires_in and the exact normalized plan. Finish the stream before approving. The browser shows the plan separately. Chat text cannot establish that an external action ran. Only show a success receipt after a successful decision response.

## Workspace API

All `/api/desk` calls require the user bearer token. Use JSON POST bodies with Content-Length up to 100,000 bytes unless marked as an upload. Never embed credentials in URLs or request bodies. The Google callback forwards a one-use code and state in the body.

| Request | Input and behavior |
| --- | --- |
| GET /api/desk?kinds=tasks,notes | Comma-separated protected collections. Default is user_settings,connected_apps,notifications. Includes google_ready, admin_ready and web_search capability labels. |
| POST /api/desk/review | Send name and args to obtain a five-minute plan. No proposed write occurs here. Resolving replies and event edits can read the referenced provider item. |
| POST /api/desk/decision | Submit the original ticket, hash and a boolean approve. Refusal marks it denied. A changed, expired or already-used ticket returns 409. A success result is specific to the tool. |
| POST /api/desk/connect | Send provider from gmail, calendar, drive, weather, web_search. Google returns an authorization URL. Others enable the provider. |
| POST /api/desk/oauth | Send state and code after the Google redirect. The browser route GET /google/callback serves the app and the frontend removes the code from the URL. |
| POST /api/desk/tick | Send `{}`. Process the signed-in user's due reminders and scheduled reports. Returns delivered count. |
| GET /api/desk/export | Profile, account records, conversations, messages and file metadata as JSON. Blob downloads are separate. No vault ciphertext or tokens. |
| POST /api/desk/upload?name=lesson.txt | Raw bytes, application/octet-stream, 10 MiB maximum. URL-encode the base filename. Creates private content and returns its id. |
| GET /api/desk/documents/{id} | Read extracted parts for an owned document. Add `?download=true` for the private original. |
| POST /api/desk/quiz | JSON with topic (2–200 characters) and share_with_gemini set to true. Returns questions with four choices, a zero-based correct index and an explanation. |

Example review request for a single expense

```json
{"name":"add_expense","args":{"category":"Food","amount":"250.00"}}
```

A decision takes **only** the returned ticket, hash and approval. To test cancellation copy the returned values into this example.

```json
{"ticket":"<returned UUID>","hash":"<returned 64-character digest>","approve":false}
```

The strict field specifications are in `backend/tools/catalog.py`. For manual forms use `name=record` with `args.kind` and `args.fields`. Updates include the record's id and its exact updated_at string as stamp. A deletion additionally sends delete set to true. Use `name=disconnect` with args.provider to remove a connection. Account deletion is available only in the manual review flow and requires the exact verification phrase, no Google apps, no stored documents and a server admin key. These operations are unavailable to Gemini.

Read collections in batches of 100 via pa_board. A collection that reaches 10,000 entries triggers a size error. For larger projects use a verified database export and review memory limits. The application is designed for a small personal workspace.

For a 409 reload current data. For a 422 correct the payload. For a 429 wait for the indicated reset. A timeout, interrupted stream or a failed provider response can leave an uncertain outcome. Consult the affected service before attempting any further write.
