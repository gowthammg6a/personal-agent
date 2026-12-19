# PERSONAL AGENT

**One Agent. Endless Possibilities.**  
Version 1.0.0 · Phases 1–12 · Windows 11

Chat, personal memory, tasks, reminders, notes, documents, Google apps, voice, web search, finance and study in one private workspace. React build, Python source, SQL, automated tests and hosting configuration are included. Your data stays in your configured Supabase project. Read the data sharing section before using private content.

## Already using Phase 3? Start here

**Same Supabase project use pannunga. Existing account-la sign in pannunga.** Pudhu account create panna thevai illa. Existing chats, profile retain aagura maadhiri upgrade design pannirukkom. Database change-ku munnadi backup eduthukkonga.

1. Old server PowerShell-la **Ctrl+C**. ZIP-ai **Extract All** panni oru pudhu folder-la open pannunga. `start.py` irukkura `Personal-Agent` folder dhaan project root. Old folder-ai safe-a vechukkonga.
2. Old project-la irukkura **.env** file mattum pudhu project root-ku copy pannunga. Already work aagura Supabase URL, public key, Gemini key and model appadiye irukkattum. Old `.venv` or `node_modules` copy panna vendam. File Explorer → View → Show → File name extensions enable panni `.env.txt` aagala-nu check pannunga.
3. Pudhu folder-la right-click → **Open in Terminal**. PowerShell-la indha command upgrade SQL-ai clipboard-ku copy pannum.

```powershell
Get-Content -Raw -Encoding UTF8 .\supabase\migrations\20261218000300_workspace.sql | Set-Clipboard
```

4. [Supabase dashboard](https://supabase.com/dashboard) → same project → **SQL Editor → New query**. Paste, review, **Run** once. Already chat work aana **indha oru SQL mattum** podhum. `Success. No rows returned` varalaam. CLI Migrations list empty-a irundhaalum SQL Editor-la `select public.pa_schema_version();` run panni verify pannalaam. Expected value `20261218000300`. Error vandha stop panni project and previous version check pannunga. Base SQL-ai repeat panna vendam.
5. PowerShell-la server start pannunga. First run-ku internet venum.

```powershell
py start.py
```

6. Terminal open-a vechuttu [Personal Agent](http://127.0.0.1:8000/) open pannunga. **Ctrl+F5 → Continue → Sign in**. If you prefer, double-click `Start-Windows.cmd` instead of step 5. Stop with **Ctrl+C**. Node.js is optional for this prebuilt release.
7. **Quick test**. Chat-la “Create a task called Revise Python for tomorrow at 6 PM IST” anuppunga. Sharing permission kaetta review pannunga. **Review action**-la title and time check panni **Approve**. **Tasks** open panni reload pannalum task irukka-nu paarunga. Plain text reply mattum vandha task save aagala. **Tasks → New task** moolama manual-a add pannalaam.

## Fresh installation or an older version

1. Install 64-bit [Python for Windows](https://www.python.org/downloads/windows/) 3.11 or later. Python 3.12 is the reference runtime. Extract into a short local folder. In PowerShell in the project root run the following commands.

```powershell
py --version
py start.py --setup-only
notepad.exe .env
```

2. [Supabase](https://supabase.com/dashboard)-la project open pannunga. Data API and Email provider enable pannunga. `SUPABASE_URL` = project HTTPS URL from Connect. `SUPABASE_ANON_KEY` = publishable key or legacy anon key from API Keys. Privileged keys indha field-la use panna koodadhu.
3. [AI Studio](https://aistudio.google.com/api-keys)-la unga project-oda Gemini key create panni `GEMINI_API_KEY` set pannunga. `GEMINI_MODEL` controls the model. Default `gemini-3.1-flash-lite`. Verify model access, free quota and tool support on your own project. App automatic-a paid model select pannaadhu. Save `.env` and close Notepad. Leave other optional credentials blank until you need them.
4. Supabase **Authentication → URL Configuration**-la local-only project-ku Site URL `http://127.0.0.1:8000/`. Add `http://127.0.0.1:8000/` and `http://127.0.0.1:8000/?reset=1` to Redirect URLs. Keep an existing hosted Site URL if shared. Use the same browser and origin to finish confirmation or password reset.
5. SQL Editor-la table-ku keezha irukkura correct sequence follow pannunga. Each file separate query-la review pannitu run pannunga. Files are in `supabase/migrations/`.

| Current project | Files to apply in order |
| --- | --- |
| Fresh, empty project | `20261218000100_personal_agent.sql` → `20261218000200_chat.sql` → `20261218000300_workspace.sql` |
| Phase 1, version ending in 0100 | `20261218000200_chat.sql` → `20261218000300_workspace.sql` |
| Phase 2–3, version ending in 0200 | `20261218000300_workspace.sql` |
| Version ending in 0300 | Already upgraded. Skip migrations. |

6. Run `supabase/tests/verify.sql` in SQL Editor. Expected result is `21 tables verified` with the latest version. Never paste `tests/supabase_fixture.sql` into a hosted database. It is only for the isolated test suite.
7. Run `py start.py`. Open [the app](http://127.0.0.1:8000/). **Continue → Create account** once. Open the latest confirmation email, then sign in. Display name and preferred language choose panni **Save profile → Open chat**. English, தமிழ் and Tanglish supported. See [Email help](frontend/EMAIL-HELP.md) for resend and rate limits.

## Try each phase

Same server-la ellaa screens-um irukku. Pudhu module-kku thani Python install thevai illa. Google plugins, extended web search and background schedules have optional setup in [Integrations](docs/INTEGRATIONS.md).

| Phase | Steps | Check |
| --- | --- | --- |
| 1 · Setup | Connection checks open pannunga. | Auth ready, schema `20261218000300`. |
| 2 · Account | Profile save pannitu sign out and sign in pannunga. | Name and language stay saved. |
| 3 · Gemini | Study mode-la Python lists explain panna sollunga. **Ctrl+K** use panni search pannunga. | Try stop, copy, pin and export. Edit or regenerate creates a new branch. |
| 4 · Agent and memory | Personal memory on panni “I prefer short Python examples” save pannunga. | Review → Cancel first, then approve a new request. Search, edit or delete the entry. |
| 5 · Google | Test account connect pannitu Gmail-la draft mattum create pannunga. Primary Calendar-la guest illaadha test event add pannunga. | Verify draft and event directly with the provider. No sends required for this check. |
| 6 · Plugins | Plugins-la Weather connect pannunga. City search pannitu disconnect pannunga. | Permission and available actions change. |
| 7 · Documents | Oru small TXT file upload pannunga. Select → Summarize → Send. | Compare source label with Read extracts. Try two files for comparison. |
| 8 · Productivity | Task, daily summary and future reminder set pannunga. | Check completion, next occurrence and notification inbox. |
| 9 · Voice and search | Mic allow pannitu Tamil or English-la pesunga. Search plugin-la oru topic try pannunga. | Check transcript, stop speaking, source and retrieval time. |
| 10 · Finance and study | “Add ₹250 as a food expense” send panni approve pannunga. Study-la quiz edunga. | Check month total, CSV export, score saved to notes and revision progress. |
| 11 · Privacy and tests | Settings → Export my data. Run [tests](docs/TESTING.md) with sample data. | Separate accounts should see separate records. |
| 12 · Deployment | Personal use-ku local launcher podhum. Hosting-ku [deployment steps](docs/DEPLOYMENT.md) follow pannunga. | Check health, sign-in, streaming and scheduler on your target host. |

## Data sharing and limits

- Supabase stores your profile, history, records and saved files. Gemini receives the approved prompt, recent conversation, older question excerpts and any selected context. Memory on pannina up to six saved facts may be included. Memory off pannina past chats delete aagaadhu.
- Chat paperclip accepts one PDF, JPG, PNG, TXT, MD, CSV, PY or JSON up to 3 MiB. Text limit 32,000 characters. File content is used for that turn. The filename and any text quoted in responses can stay in history. Reattach if needed.
- **Documents** saves originals in private Storage. PDF, DOCX, UTF-8 TXT/CSV, PNG or JPG up to 10 MiB. Static images up to 12 MP. Text PDFs up to 150 pages. Convert scanned or password-protected files first. Retrieval uses selected excerpts and source labels. Large summaries and translations can omit content. Check the source for important details.
- External actions show a review. Check the address, guests, exact amount, date and time. Only a backend result confirms execution. If the outcome is unknown, check the original service before retrying. Requests expire after five minutes. Settings → Action history shows the latest 50 entries.
- Notifications are in-app. The open app checks every minute. Optional Supabase Cron can create inbox entries while the app is closed. This package does not send background push alerts or reminder emails. Meetings use a scheduled reminder time and do not sync later event changes.
- Check [Gemini data terms](https://ai.google.dev/gemini-api/terms) and [usage pricing](https://ai.google.dev/gemini-api/docs/pricing) before sending private data. Keep keys, passwords and account codes out of prompts and exports. Never post `.env` or access links. Account export includes records and metadata. Download originals separately from Documents. No transfers or payments.

## Troubleshooting

| Symptom | Next action |
| --- | --- |
| `py` missing | Try `python --version` and `python start.py` using Python 3.11+. |
| Installation error | Run `py start.py --repair`. Check the first pip error. |
| Port 8000 busy or old screen | Stop old server, check current folder and restart. Verify [health](http://127.0.0.1:8000/api/health) shows `1.0.0`. Hard refresh. |
| Missing sidebar tools | Check [setup](http://127.0.0.1:8000/api/setup). `desk_ready` should be true. Check the correct project and workspace migration. |
| Email not confirmed or rate limited | [Email help](frontend/EMAIL-HELP.md). Waiting alone does not confirm the account. Open the latest valid link. |
| Gemini error or quota | Check the model ID, key and project usage. Restart after edits. Manual tasks, notes and finance work without AI. |
| Plugin says View setup | Follow [INTEGRATIONS.md](docs/INTEGRATIONS.md). A Gemini key alone cannot grant Google account access. |
| Pending document | Refresh first. If interrupted, remove the pending entry and upload again. Check private bucket policies with `verify.sql`. |
| Review expired | Reload and request a new review. For an uncertain external result, check the provider first. |

## Project reference

[Architecture and folder map](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Credentials](docs/INTEGRATIONS.md) · [Test plan](docs/TESTING.md) · [Deployment](docs/DEPLOYMENT.md) · [Third-party notices](docs/THIRD-PARTY-NOTICES.txt)
