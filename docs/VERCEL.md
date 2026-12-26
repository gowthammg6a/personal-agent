# Restore the Personal Agent API on Vercel

This update fits the existing `gowthammg6a/personal-agent` repository at commit `553f15d`. It adds a Python function and routes requests to it. The Vite frontend still builds into `frontend/dist`. Keep the existing Supabase project and its data.

## 1. Check the existing project

- In Vercel, select the project whose Production domain is **personal-agent-g1.vercel.app**. Confirm that its Git source is **gowthammg6a/personal-agent** and its Production branch is **main**.
- Keep the framework **Vite**, the root at **./**, and the output directory at **frontend/dist**. The included `vercel.json` sets the build and output directory.
- Go to **Settings → Environment Variables**. Choose **Production** and check the entries below. Keep existing correct values. Never upload your `.env` file, use a `VITE_` prefix for server secrets, or paste keys into chat.

| Name | Purpose and value |
| --- | --- |
| `SUPABASE_URL` | Required for sign-in. Use the original Supabase project URL, such as `https://PROJECT-REF.supabase.co`. |
| `SUPABASE_ANON_KEY` | Required for sign-in. Use the publishable or legacy anon key from the same project. Never use a secret or service-role key in this field. |
| `ALLOWED_USER_IDS` | For private access, use your user UID from **Supabase → Authentication → Users**. An empty value allows any registered user of the project to use the agent API. |
| `GEMINI_API_KEY` | Required for AI replies. Use your Google AI Studio key. |
| `OAUTH_ENCRYPTION_KEY` | Used for action approvals and Google connections. Keep a secure existing value if configured. For a new setup generate a private random value of at least 32 characters. |

If you need a new encryption key, run the following command in Windows PowerShell. It copies the generated value to your clipboard. Paste it into the Vercel field and store it securely. Rotating an existing key can require reconnecting Google accounts.

```powershell
py -c "import secrets; print(secrets.token_urlsafe(32))" | Set-Clipboard
```

Vercel supplies the production hostname automatically. If you already set `APP_ORIGIN`, remove any localhost override or set it to `https://personal-agent-g1.vercel.app` with no trailing slash.

## 2. Apply the update when you are ready to deploy

1. Extract the ZIP on Windows. Open the extracted folder until you see `vercel.json` beside `api` and `backend`.
2. In the [existing repository](https://github.com/gowthammg6a/personal-agent), open the top level on main, where `package.json` and `requirements.txt` already exist. Choose **Add file → Upload files**.
3. Drag the extracted contents together into the upload area, preserving the subfolders. The archive contains only the changed files. Do not upload the outer folder, the ZIP itself, or your local credentials.
4. Review the file paths before committing. Check for `api/agent.py` and `vercel.json` at the correct level. If main has changed since `553f15d`, review overlapping edits before replacing files.
5. A commit to the linked production branch normally starts a deployment. If you prefer to review the update first, commit to a new branch, then merge when ready. If automatic builds are disabled, deploy the new commit manually.

## 3. Verify

- Open [the health check](https://personal-agent-g1.vercel.app/api/health). Look for JSON with `"status":"ok"`.
- Open [the setup check](https://personal-agent-g1.vercel.app/api/setup). If it returns `"ready":true`, open [Personal Agent](https://personal-agent-g1.vercel.app/) and select **Recheck**, then **Continue**.
- `"configuration_required":true` means the API is running but its production settings are incomplete or invalid. Check the two Supabase variables and HTTPS origin, then redeploy the updated commit after saving.
- A 404 means you should check the active domain, the deployment commit, the project root and the presence of the Python function. A 500 means you should check the function's runtime logs. Keep tokens and secrets out of screenshots.
- If sign-in links redirect to localhost, open **Supabase → Authentication → URL Configuration**. For this production app, use `https://personal-agent-g1.vercel.app` as Site URL and allow `https://personal-agent-g1.vercel.app/` and `https://personal-agent-g1.vercel.app/?reset=1` as redirects. Retain any localhost redirects you still need.
- If your existing workspace already works locally, skip the database migrations. The API route fix does not need new SQL.

The hosted app limits document uploads to 4 MiB. Action approvals expire after five minutes. Google integrations require their own OAuth configuration and the `/google/callback` redirect. See [the integration guide](INTEGRATIONS.md).
