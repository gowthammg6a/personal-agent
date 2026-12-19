# Deployment · Phase 12

## Local Windows installation

Unga personal laptop-la mattum use panna public server thevai illa. [Windows setup](../README.md) complete pannunga. `py start.py` starts one Uvicorn worker on `127.0.0.1:8000`. Open the app on this computer while the terminal is running. Stopping the server stops chat and API access. Optional database Cron runs independently.

In another PowerShell window in the same folder run the following commands.

```powershell
.\.venv\Scripts\python.exe -m scripts.check_setup
py scripts\smoke.py
```

These read-only checks verify server version, sign-in guards and setup flags. Sign in and send one prompt to verify the Gemini key. Use the real-account checklist in [Testing](TESTING.md). The package includes a prebuilt UI. No separate frontend server is needed.

## Private HTTPS hosting

A public deployment requires an operator-controlled host, a domain and account credentials. None are provisioned by this ZIP. The template targets a single Linux host with Docker Engine and the Compose plugin. Budget for hosting and domain charges if applicable. Use a separate staging Supabase project first.

1. Set your DNS hostname to the server address. Allow inbound TCP 80 and 443 for Caddy, and separately secure your administrative access. Keep 8000 private. Do not expose the development launcher.
2. Copy the extracted project to a protected folder on the server. Keep secrets off public repositories and out of images. Create a private server `.env` from `.env.example`. Use the same backend keys described in [Integrations](INTEGRATIONS.md) for the target project. On Linux restrict the file to the owner with `chmod 600 .env`.
3. Replace the example hostname below with the actual name. Keep the allowlist to your own verified Supabase UUID or a comma-separated list of intended members. Configure Supabase Auth to disable open registration after your intended users are created. The HTTP allowlist alone cannot restrict direct Supabase signups or Data API use.

```dotenv
PUBLIC_HOST=agent.example.com
APP_ORIGIN=https://agent.example.com
APP_ENV=production
APP_TIMEZONE=Asia/Kolkata
ALLOWED_USER_IDS=replace-with-the-intended-user-uuid
```

4. Follow the SQL sequence in the [README](../README.md) for this target. Update Supabase Site URL and allow `https://agent.example.com/` and `https://agent.example.com/?reset=1`. For Google plugin access, register `https://agent.example.com/google/callback` and set GOOGLE_REDIRECT_URI to that exact value or leave it empty. Supabase Google login still uses the Supabase callback.
5. On the deployment host run these commands from the extracted root. Use a current Compose implementation. The quiet validation avoids printing resolved secrets.

```sh
docker compose config --quiet
docker compose build agent
docker compose up -d
docker compose ps
docker compose exec -T agent python -m scripts.check_setup
```

6. The image builds React using Node 24. FastAPI runs under a non-root account with a read-only filesystem and temporary storage. Caddy handles TLS, HSTS and streaming. It needs DNS and port reachability to obtain certificates. Check `docker compose logs --tail 50 proxy` locally if certificates fail. Do not publish logs or OAuth callback URLs.
7. On your laptop run this check with the real HTTPS name, then complete the live checks in [Testing](TESTING.md).

```powershell
py scripts\smoke.py https://agent.example.com --production
```

## Operational boundaries

- Keep one application worker and one replica. OAuth states, approvals, request throttles and active generations live in process memory. A restart invalidates outstanding reviews. In this template Uvicorn ignores forwarded client headers and the API rate limit is shared behind the proxy. Configure trusted proxy boundaries and a distributed store before scaling.
- Production mode requires HTTPS and a valid Supabase configuration. OpenAPI docs are disabled and the response CSP permits the configured Supabase HTTPS and WebSocket hosts. The proxy disables response buffering and caps bodies at 10 MiB. If you use a different host allow streaming and at least 120 seconds for long responses.
- Monitor `/api/health` for liveness and `/api/setup` less frequently for Auth and schema health. Watch 429/5xx responses, resource use, Storage quotas and Cron run history. Avoid logging tokens, request bodies or OAuth query strings. Use origin-only CORS. Keep API credentials in a server secret manager or a protected env file.
- Enable [optional Cron](INTEGRATIONS.md) if inbox entries must be created when nobody is online. Check one scheduled event with the browser closed. A sleeping or unavailable database can delay processing. No automatic email notifications are configured.
- Keep versioned backups of Supabase records, Storage objects and the encryption key separately. Verify restoration on a different project with sanitized data. Browser exports are user records, not a complete service backup. Check current usage limits for all chosen providers.

## Upgrade and rollback

Before applying changes, keep the previous ZIP, image tag, protected environment, database backup and Storage copy. If online, pause writes during migration. Test in staging, then update the application and repeat the smoke checks. If a deployment fails, stop the new container and restart a known-compatible previous build with its matching environment. Check its schema-version support first. Phase 3 may reject the new version. Avoid downgrading the version function by hand. Restore a verified backup to a separate project for recovery, reconcile later changes, then explicitly update configuration. Preserve the Caddy volumes. `docker compose down` stops the stack without deleting those named volumes.

## Verification status for this package

Production HTTP configuration, response headers, rate limiting and access checks were exercised using an in-process Python server. Local startup and the compiled UI were exercised with Uvicorn and a headless Chromium browser. The container runtime, DNS, public certificate, hosted Supabase, live OAuth, external delivery and backup recovery require a deployment environment. Run the checklist above before sharing access.
