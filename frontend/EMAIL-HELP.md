# Personal Agent · Email confirmation

Install the complete release using [the main Windows guide](../README.md). This version includes the previous confirmation fix.

1. PowerShell-la new project folder open panni `py start.py` run pannunga. Local server running-la irukkanum.
2. [Open Personal Agent](http://127.0.0.1:8000/). **Continue** click pannunga. Existing account-na original email and password use panni sign in try pannunga.
3. **Email not confirmed** vandha latest confirmation mail same browser-la open pannunga. Expired link-na cooldown mudinja piragu **Resend confirmation email** once click pannunga. Resend-ku password thevai illai. **Create account** thirumba click panna vendam.
4. Verification mudinja piragu automatic login aagala-na original email and password use pannunga.

## If it still fails

- Supabase Dashboard → Authentication → Users. Check the exact email address in the project configured in your .env. After verification, refresh the user details and check the email confirmation status.
- Authentication → URL Configuration → Redirect URLs. Add http://127.0.0.1:8000/ for local testing. Use the same origin and browser for the request and the return link.
- An accepted resend request does not prove delivery. Check Spam. The browser delays repeated requests for 60 seconds. The provider can enforce longer restrictions. If the built-in provider reports an email limit, allow an hour before making another request.
- Supabase's default email service is intended for project team addresses. Other recipients may need custom SMTP. Do not give people project access just to test email.
- If a mail scanner consumes the link, check Supabase Auth logs. Never share confirmation links, codes, cookies, passwords or private keys. Keep email verification enabled.

## Local checks

From the extracted project root with Node installed, run `node --test frontend/tests/confirmation.test.mjs`.
The updated source and prebuilt interface are included. The browser is already built.

[Supabase resend](https://supabase.com/docs/reference/javascript/auth-resend) · [Email sending](https://supabase.com/docs/guides/auth/auth-smtp) · [Rate limits](https://supabase.com/docs/guides/auth/rate-limits) · [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow)
