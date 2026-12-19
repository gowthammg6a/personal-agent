# Personal Agent architecture

Version 1.0.0 · Single-server personal workspace · [Windows setup and 12 phase walkthrough](../README.md)

## Request path

```mermaid
flowchart TD
  UI["React browser"] -->|Sign in| Auth["Supabase Auth"]
  UI -->|Bearer token| API["FastAPI"]
  API -->|Verify session| Auth
  API -->|User token| DB["PostgreSQL and RLS"]
  API -->|Private files| Files["Supabase Storage"]
  API -->|Approved context| AI["Gemini SDK"]
  AI -->|Tool proposal| Gate["Server validation and review"]
  Gate -->|Show plan| UI
  UI -->|Approve exact plan| Gate
  Gate -->|Owned writes| DB
  Gate -->|Approved requests| Providers["Google, weather and search APIs"]
  Cron["Optional Supabase Cron"] -->|Due notifications| DB
  DB -->|Realtime tasks and notifications| UI
```

## Source map

| Phase | Main files under the project root |
| --- | --- |
| 1 · Setup | `start.py`, `backend/main.py`, `backend/models/config.py`, `backend/routes/setup.py`, `frontend/src/pages/Setup.jsx`, `supabase/migrations/20261218000100_personal_agent.sql` |
| 2 · Auth and interface | `frontend/src/main.jsx`, `frontend/src/pages/Account.jsx`, `frontend/src/pages/Chat.jsx`, `backend/routes/workspace.py`, `backend/services/supabase.py` |
| 3 · Gemini and history | `backend/agents/gemini.py`, `backend/routes/chat.py`, `backend/services/streaming.py`, `frontend/src/hooks/useChat.js`, `supabase/migrations/20261218000200_chat.sql` |
| 4 · Tools and memory | `backend/tools/catalog.py`, `backend/tools/engine.py`, `backend/routes/desk.py`, `supabase/migrations/20261218000300_workspace.sql` |
| 5 · Google | `backend/plugins/google.py` and `frontend/src/hooks/useDesk.js` |
| 6 · Plugin controls | `frontend/src/pages/Desk.jsx`, `frontend/src/components/DeskForms.jsx`, `frontend/src/pages/desk.css` |
| 7 · Files | `backend/services/attachments.py` and `backend/services/documents.py` |
| 8 · Planning | `frontend/src/pages/Desk.jsx`, `frontend/src/services/desk.js`, workspace SQL and `supabase/enable_cron.sql` |
| 9 · Voice, web and weather | `frontend/src/components/Orb.jsx`, `frontend/src/pages/Desk.jsx` and `backend/plugins/information.py` |
| 10 · Study and finance | `frontend/src/pages/Desk.jsx`, `backend/routes/desk.py` and `backend/tools/engine.py` |
| 11 · Guardrails and checks | `backend/middleware/guards.py`, `backend/utils/keys.py`, `supabase/tests/verify.sql`, `tests/` and `frontend/tests/` |
| 12 · Deployment | `Dockerfile`, `.dockerignore`, `compose.yaml`, `Caddyfile`, `scripts/check_setup.py` and `scripts/smoke.py` |

## Database

All 21 application tables have UUID keys, timestamps and owner isolation. The provisioning trigger creates profile and settings rows on signup. The SQL files are the authoritative definitions. Use migrations in order. The `pa_schema_version()` function identifies the installed application version even after a manual SQL Editor installation.

| Group | Tables | Boundaries |
| --- | --- | --- |
| Identity | profiles, user_settings | Auth user owns a profile and one settings record. |
| Conversations | conversations, messages | Owner and conversation IDs scope every message. A request ID associates the question and answer. |
| Approved memory | personal_memories | Approval timestamp, content, category and optional vector fields. |
| Planning | tasks, reminders, automations, automation_runs | Completion can create a new occurrence. Unique run keys avoid duplicates. |
| Knowledge | notes, documents, document_chunks | Private path uses owner and document UUID. Parts include ordinal and optional page. |
| Connections | connected_apps, private.oauth_credentials | Owner sees connection metadata. Only privileged server operations can use the encrypted grant store. |
| History | tool_execution_logs, activity_logs | Request ID, tool name, payload digest and status. Treat account-visible logs as operational history. |
| Finance | incomes, expenses, budgets, savings_goals | Decimal INR. Categories, monthly budgets and tracked goals. No banking access. |
| Delivery | notifications | In-app inbox with deduplication keys and read timestamps. |

## Identity and authorization

FastAPI verifies tokens against the configured Auth service, rejects anonymous sessions, checks any application allowlist and forwards the user token for normal database and Storage calls. Public browser configuration includes just the public URL and browser-safe key. The Google credential vault and self-service account deletion require an optional server admin credential.

Read operations use RLS. Write procedures derive auth.uid(), set a fixed search path and constrain target IDs, owners and columns. Owner-scoped procedures can also be called directly by their authenticated owner. Review controls guard assistant and provider execution. A row in the user's action history alone cannot authorize an action, and is not independently tamper-proof evidence. Keep Supabase signup restricted for a private deployment.

## Conversation and tools

1. The app requests text sharing consent per account and tab. It separately prompts for attachments or supplied references. Gemini receives the selected mode, language, time, bounded history and approved context. The seven modes use one configured model.
2. `pa_chat_begin` locks the conversation and creates the question and streaming answer together. The SDK receives up to ten complete exchanges within a 24,000-character history budget, plus up to twelve short older-question excerpts. This is an extractive recap that avoids another API call. There is no shared cache of personal responses.
3. The server streams newline-delimited JSON. It caps output, retries transient server errors only before visible output, handles quota errors and saves partial output on interruption. Stop cannot recall text already sent. A later write can recover a stale streaming row. Edit and regenerate copy an earlier prefix into a separate conversation.
4. The native Gemini declarations are filtered by enabled memory and connected providers. Automatic SDK tool execution is disabled. An attachment, selected document or reference turn receives no tool declarations. External content cannot approve an operation. For ordinary chat, validate a single proposal, resolve exact targets, derive the owner from Auth and display the final arguments for review.
5. The server keeps an immutable proposal in memory and an audit digest in PostgreSQL. A decision must match the user, ticket, digest and five-minute deadline. The server consumes the ticket once. The database must accept the transition before the operation proceeds. Stored row timestamps guard against stale changes. Calendar modifications carry the current ETag.
6. Results are shown in a separate receipt. A review reference appears in the chat. Status is written on a best-effort basis. Crashes or timeouts can leave a running or unknown status. Check the provider before retrying. External writes are never automatically repeated.
7. Google uses authorization-code OAuth with PKCE and an expiring state bound to the user. Refresh tokens use AES-GCM with a unique nonce and authenticated user/provider context. The server refreshes access as needed. Pending authorizations and reviews are discarded on restart. Use one worker.

## Documents and memory

The chat attachment path is transient. The Documents library validates a saved upload separately in a short-lived parser process. It reserves a pending object, stores the original privately and marks it ready with extracted parts. An interrupted upload may leave a pending record for removal. Deletion removes bytes through Storage before removing metadata. No uploaded program is executed.

For a question, the API selects up to six overlapping parts per document by keyword relevance. Overview requests sample across longer texts. Images are re-encoded for Gemini. The answer includes the source labels supplied to the model. These labels identify context, not independent verification of each statement. Review the original. Text retrieval uses lexical ranking, so synonyms and mixed-language questions can miss passages. The schema includes pgvector support but no remote embedding service is required or called. Approved memory similarly uses at most six entries of up to 500 characters.

## Scheduling and extension

While signed in, the browser calls `pa_tick` on open and approximately once per minute. Optional Cron runs the same private worker for all owners. Transactions use locked rows, unique occurrence keys and missed-run catch-up. Hosted clients subscribe to task and notification changes with their user session. Realtime is an enhancement. Refresh from the database if a connection is interrupted.

For a new GitHub, Notion, Sheets or Docs connector add an explicit provider constraint migration, minimum scopes, an API adapter with fixed destinations, strict field declarations and reviewed operations. Add the card and tests only after implementing the provider. Include disconnect, refusal, expired grants, ownership and uncertain-delivery tests. These extra connectors are outside this release.
