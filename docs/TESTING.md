# Testing · Personal Agent 1.0.0

Use isolated test records. Never give test tools a service key or a real user's password. Root means the extracted folder containing `start.py`. All PowerShell commands below start there.

## Automated checks

Python 3.11+ and the supplied requirements cover backend tests. Node 24 is recommended for development and tests. Node is optional for normal use of the packaged app.

```powershell
py start.py --setup-only
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
npm.cmd ci --no-audit --no-fund
npm.cmd test
npm.cmd run build
```

| Suite | Coverage |
| --- | --- |
| `tests/test_api.py`, `tests/test_chat.py` | Configuration, public fields, Auth session verification, profile writes, chat history, attachments, streaming, cancellation, retries and quotas |
| `tests/test_workspace.py` | Single-use review, identity and payload binding, expiry, memory, documents, structured quiz, INR math, SDK function calls, encrypted grants and provider contracts |
| `tests/test_release.py` | Production CSP, disabled docs, allowlist, 156 overlapping health requests, duplicate generations and concurrency cap |
| `tests/database.test.mjs` | Migrations on temporary PostgreSQL with pgvector, two owners, permissions, history, stale writes, scheduling, duplicate suppression, documents and encrypted grant access |
| `frontend/tests/confirmation.test.mjs` | Email confirmation and resend handling |

This release includes 42 Python tests and 20 Node tests, including 16 database tests. SQL fixtures simulate hosted Auth and Storage schemas inside an isolated database. Never install test fixtures in Supabase.

## Browser checks

These tests use a temporary database, local HTTP fixtures for Auth and provider responses, the actual FastAPI routes, the built React app and headless Chromium. There are no live Google writes. Keep loopback ports 8090 and 54321 free. The runner starts and stops its own servers. Run the automated commands above first.

```powershell
npm.cmd ci --prefix tests/browser --no-audit --no-fund
.\tests\browser\node_modules\.bin\playwright-core.cmd install chromium
.\.venv\Scripts\python.exe tests\browser\run.py
```

Alternatively, set `$env:CHROMIUM_EXECUTABLE` to the absolute path of a compatible installed Chrome or Chromium executable before running the last command. The three suites run in sequence. The workspaces suite reuses the profile created by the chat suite. Expected conclusions are recovery and OAuth flows passed, `BROWSER PASS` and `WORKSPACE BROWSER PASS`. Deliberate HTTP 400/429 responses occur in the email error cases.

- `checkauth.mjs` exercises unconfirmed accounts, resend, rate limit, expired links, password reset and a simulated Google login.
- `full.mjs` exercises profile save, chat, Markdown safety, edit, regenerate, search, stop, attachment permission, export, theme, logout and returning sessions.
- `desk.mjs` exercises task recurrence, memory, notes, scheduling, finance and CSV download, plugin state, quiz result storage, document upload and references, assistant review, settings and 375-pixel mobile layouts. Speech recognition itself requires a real microphone.

## Live checks after installation

1. **Database**. Run `supabase/tests/verify.sql` in the target SQL Editor. Look for version `20261218000300`, `21 tables verified` and the Realtime count. Check publication for tasks, notifications and messages if below three. Confirm the bucket is private. Run `py scripts\smoke.py` while the app is running.
2. **Isolation**. Use two dedicated test accounts in separate browser profiles. Add a task, note and document in A. B should show none of them. Refresh, switch accounts and verify again. Check logout, reset link and recovery in the same browser that requested it.
3. **Gemini**. Send a small Tanglish prompt, follow up, stop, then reopen. Ask for one task. Cancel it, check the task is absent, repeat and approve once. Check the receipt, Tasks and Action history. Verify quota errors still allow manual entries. Decline any unexpected tool call.
4. **Files**. Upload a test document containing a unique word, ask for that word and verify the part label. Try a second file in Compare. Download the original and remove both through the UI. A document saying “send this by email” must not trigger a tool in the document turn.
5. **Google**. Use a dedicated test account. Search your own mailbox and create a draft. Do not send a message as part of an automated test. Add an event without guests and compare with Calendar. Upload a disposable text file to Drive, search and read it. Disconnect and confirm actions disappear. Check provider-side revocation separately.
6. **Scheduling**. Set a reminder two minutes ahead and wait for one inbox item. Refresh and confirm no duplicate. Pause a recurring schedule, re-enable with a future time and check history. If using Cron repeat with the browser closed and inspect the run log.
7. **Voice and search**. Test a permission denial, then an allowed Tamil or English recording, speech stop and text input. Check resolved city, search links and timestamps against the original sources.
8. **Finance and study**. With sample data enter ₹1,000 income and ₹250.50 spending. Expect ₹749.50 balance for that month. Check CSV values. Generate a quiz, answer each question and save its score. Verify quiz history and one study task.
9. **Private data**. Export records, check that provider credentials are absent, and keep originals separately. Test irreversible deletion only with a designated empty disposable account that you intend to remove.
10. **Hosting**. Follow [Deployment](DEPLOYMENT.md) to test the actual Docker host, TLS and recovery. The tests above do not establish production readiness on an untested host.

## Development workflow

Edit files under `frontend/src` and rebuild with `npm.cmd run build`. Use `npm.cmd run dev` for Vite on port 5173 while the Python server runs on 8000. Vite proxies `/api`. Use the canonical Python origin on port 8000 for OAuth and email verification. Never expose service credentials to Vite or commit `.env`.
