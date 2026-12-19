# Credentials and connections

Project root-la `.env` file mattum edit pannunga. Idhu browser-la load aagaadhu. `notepad.exe .env` use pannalaam. Duplicate keys create panna vendam. Save pannitu terminal-la Ctrl+C, apram `py start.py`.

| Field | Where to get it or what to enter |
| --- | --- |
| SUPABASE_URL | Project → Connect → Project URL, e.g. `https://your-project.supabase.co` |
| SUPABASE_ANON_KEY | Project Settings → API Keys → publishable key. A legacy anon key is also accepted. This is the only browser key. |
| GEMINI_API_KEY | [Google AI Studio](https://aistudio.google.com/api-keys) → API keys. Required for AI chat and quizzes. |
| GEMINI_MODEL | Enter an available Gemini model ID with streaming, function calling and structured output. For images pick a multimodal model. Check [available models](https://ai.google.dev/gemini-api/docs/models) and your actual quota. |
| APP_ENV, APP_ORIGIN, APP_TIMEZONE | Local defaults are `development`, `http://127.0.0.1:8000` and `Asia/Kolkata`. Planner and reports use IST. Use [Deployment](DEPLOYMENT.md) for HTTPS. |
| ALLOWED_USER_IDS | Optional comma-separated user UUIDs from Supabase Authentication → Users. Restricts authenticated FastAPI calls. Also restrict registration in Supabase for a private hosted project. |
| SUPABASE_SERVICE_ROLE_KEY | Optional privileged secret from the same project's API Keys section, or legacy service_role key. Needed for Google credential storage and self-service account deletion. Treat this as full database access. Use only on a trusted backend. |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Google Cloud web OAuth client credentials for account plugins. Steps below. |
| GOOGLE_REDIRECT_URI | Leave empty to derive from APP_ORIGIN. If specified it must exactly equal `APP_ORIGIN/google/callback`. |
| OAUTH_ENCRYPTION_KEY | Generate a random secret locally using the command below. Use the same value across restarts. Store a protected backup. |
| TAVILY_API_KEY | Optional key from [Tavily](https://app.tavily.com/). Search uses Wikipedia only when this is blank. |
| PUBLIC_HOST | Only for the included Docker Compose hosting recipe. Enter the hostname without a protocol, path or slash. |

## Google sign-in

Email sign-in use pannina indha step skip pannalaam. Google sign-in and Gmail plugin are independent.

1. Open [Supabase Auth → Google](https://supabase.com/docs/guides/auth/social-login/auth-google). Copy the exact callback from your project's Google provider configuration. It usually ends with `/auth/v1/callback`.
2. Create a Web application client in [Google Cloud](https://console.cloud.google.com/auth/clients), configure consent and add the Supabase callback as a redirect URI.
3. Paste that client ID and secret in the Supabase Google provider. Enable the provider and refresh Personal Agent. Verify the app origin is in Supabase Redirect URLs.
4. Click **Continue with Google**. The project checks for a Supabase session and loads the matching profile.

## Gmail, Calendar and Drive plugins

**Google AI Studio key mattum Gmail access kudukkaadhu.** Connect only the apps you intend to use. Use a separate web client for the plugins to keep these redirect settings clear.

1. In [Google Cloud API Library](https://console.cloud.google.com/apis/library), choose a project and enable the **Gmail API**, **Google Calendar API** or **Google Drive API** that you need.
2. In Google Auth Platform set up branding, audience, test users and data access. Add your own test Google account when the consent app is in testing. Review the scopes in the table below. Some scopes can require Google verification or additional review before a public launch.
3. Create an OAuth client of type **Web application**. Add `http://127.0.0.1:8000/google/callback` as the exact local authorized redirect URI. For hosted use, add the exact HTTPS version on your domain. Keep scheme, host, port and path identical to the browser address.
4. Copy the client ID and client secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. Set `SUPABASE_SERVICE_ROLE_KEY` on that same trusted server. Keep the public auth key unchanged.
5. In a private PowerShell window run the following once. Copy its output into `OAUTH_ENCRYPTION_KEY`. Never send the output to anyone.

```powershell
py -c "import secrets; print(secrets.token_urlsafe(32))"
```

6. Restart the server. Sign in → **Plugins → Connect** next to one Google app. Choose the intended account. Review the real provider permissions and return in the same browser. Repeat per app. Finish each connection within ten minutes, without restarting the server. If the redirect fails, compare the full URI and try again.
7. Test the smallest action below. **Review** kaattura details padichuttu **Approve** pannunga. Cancel closes the request without committing the proposed change. Approvals expire in five minutes.

| App | Requested Google scopes | Safe first check and boundaries |
| --- | --- | --- |
| Gmail | `gmail.readonly` and `gmail.compose` | Search up to eight recent messages, read a test message or create a **draft** addressed to yourself. Replies and forwards use text only. HTML-only mail may show a short snippet. The app displays the resolved recipient before a send. Gmail acceptance does not establish delivery. |
| Calendar | `calendar.events` | Check one day or the next 14 days on the primary calendar, up to 50 events. Create a timed event without guests. Editing or deleting events with guests may send updates to them. Use personal test events only. |
| Drive | `drive.file` | Upload a small generated text file, then search and read it. Results cover files already authorized for this client, typically files created here. No unrestricted Drive listing or file picker. PDF, DOCX, text, CSV, authorized Google Docs or Sheets exports are supported. A read displays up to 24,000 characters. |

For reply, forward and calendar changes the backend may read the referenced item before review to display the recipient, original text or current event. It rechecks the connection before executing. The provider result appears in a dialog. **Prepare summary in chat** creates a new draft. Check the content before sending it to Gemini. Tool execution is disabled on that reference turn.

If a write times out, first check the original provider. Never retry a send based only on a missing receipt. Use **Disconnect** to remove the local encrypted grant. To withdraw the provider-side grant, also review [Google Account connections](https://myaccount.google.com/connections). This can affect other apps using the same OAuth client. If the encryption secret is lost, reconnect to create a fresh grant. Never copy tokens out of the database.

## Web, weather and voice

- **Plugins → Weather** sends a city name to [Open-Meteo](https://open-meteo.com/en/docs). Check the resolved place before relying on the five-day forecast.
- **Plugins → Web search** uses [MediaWiki search](https://www.mediawiki.org/wiki/API:Search) in English when no search key is present. Wikipedia-only results are limited for breaking news. With a [Tavily search key](https://docs.tavily.com/documentation/api-reference/endpoint/search), the app uses basic web search with up to five hits. Verify timestamps and links. Queries go to that provider. Keep personal details out.
- **Voice assistant** supports Tamil and English when the browser and installed voices allow it. Use loopback or HTTPS. Allow the microphone only when needed. Speech processing may use online browser services. You can type instead.
- Service quotas, free access, commercial use and consent review depend on each provider. This app has no paid fallback. Disable unused providers.

## Calendar, reminders and optional Cron

- All scheduled times use Asia/Kolkata. A scheduled alert or task summary appears in the **notification inbox**. Task deadlines and calendar events do not automatically create alerts. Use **New reminder** or **Remind 15 min before**. A copied reminder keeps its scheduled time even if the event later changes.
- App open-a irundha sign-in time-la and every 60 seconds due items check aagum. Without Cron, missed items are processed next time. A sleeping browser may delay checks.
- For checks while the browser is closed, enable [Supabase Cron](https://supabase.com/docs/guides/cron) in that project. Review `supabase/enable_cron.sql` and run it once as owner after the workspace upgrade. Verify the `personal-agent-due` job and run history in Cron. Database must remain available. An inbox entry is visible on your next visit. No system push, email or SMS is scheduled.
- Repeating overdue items advance to the next future slot after one catch-up notification. A failed scheduled report is paused and recorded in history. Inspect the failure, edit the next time into the future and enable it again. To stop the optional scheduler, run `select cron.unschedule('personal-agent-due');` as owner.

## Data controls

Use **Settings → Export my data**, then download any documents you need. Keep copies private. Before deleting your account remove all documents through Documents and disconnect Google plugins. Self-service deletion requires the server admin key and the exact phrase `DELETE MY ACCOUNT` plus a second confirmation. This is permanent in the application. External emails, events, files, downloaded copies and provider backups are separate. For a local installation without the admin key, the Supabase project owner can manage the account after confirming its exact user ID and clearing its Storage objects.

## Implementation references

[Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling) · [OAuth web server flow](https://developers.google.com/identity/protocols/oauth2/web-server) · [Gmail](https://developers.google.com/workspace/gmail/api/auth/scopes) · [Calendar](https://developers.google.com/workspace/calendar/api/auth) · [Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [Supabase Storage](https://supabase.com/docs/guides/storage/security/access-control)
