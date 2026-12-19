# Workspace access

## Configure Supabase

1. In the same Supabase project used by /login, run [workspace_access.sql](../supabase/workspace_access.sql) in the SQL editor. Enable the Data API for the public schema. Under Authentication → Hooks, enable **Before User Created** and select public.anavaya_before_signup. This applies to direct Supabase signup calls as well as the form.
2. Under Authentication enable email/password signup and **Confirm email**. Disable anonymous and unused sign-in providers. Set the Site URL to the public app origin and allow the exact login callback URL, including /landing/login if using the subpath deployment. Keep the confirmation email template linked to the Supabase confirmation URL.
3. Configure custom SMTP for delivery to institutional and approved external inboxes. Supabase’s default mail service restricts recipients. Use a test account to check arrival and the confirmation return before opening registration. [Supabase SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp)
4. Anyone with an exact @drait.edu.in address can register. Other users select **Email an access request** and send the draft to yeshwanth9750@gmail.com. After reviewing the request, an administrator runs the following with the actual email, then tells the requester to register and check their inbox. Removing the row withdraws external workspace access on the next API request.

~~~sql
insert into anavaya_private.approved_email (email)
values (lower('approved.person@example.org')) on conflict do nothing;

-- To withdraw the approval
delete from anavaya_private.approved_email where email = 'approved.person@example.org';
~~~

## Google OAuth (`@drait.edu.in` SSO)

`/login` offers **Continue with Google (`@drait.edu.in`)** as the primary sign-in and sign-up flow, sending `hd=drait.edu.in` and `prompt=select_account` to Google. Because Google's `hd` parameter is only a chooser hint, the server-side allowlist in [workspace_access.sql](../supabase/workspace_access.sql) remains the authoritative gate:

- **New sign-ups:** Enable **Before User Created** (`public.anavaya_before_signup`) under Supabase → Authentication → Hooks so any non-`@drait.edu.in` account (outside `anavaya_private.approved_email`) is blocked before creation.
- **Session exchange:** `POST /api/auth/session` verifies the JWT through `public.anavaya_workspace_expiry()`. Any unauthorized account receives `403` and `/login` immediately calls `signOut()` so rejected sessions cannot persist.

To activate Google OAuth in the hosted project:

1. In [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → OAuth consent screen**, configure your app (Internal if only your Workspace org should see it, or External in Production if pre-approved staff `@gmail.com` accounts also use Google).
2. Under **Credentials → Create Credentials → OAuth client ID → Web application**, add your Supabase callback URL (`https://PROJECT.supabase.co/auth/v1/callback`) under **Authorized redirect URIs**.
3. In Supabase → **Authentication → Providers → Google**, toggle **Enabled**, paste the Google **Client ID** and **Client Secret**, and ensure every `/login` URL (e.g. `https://anavaya.runs-on.dev/login`, `https://127.0.0.1:8080/login`, and `/landing/login` if subpath-mounted) is listed under **Authentication → URL Configuration → Redirect URLs**.

## Staff OTP sign-in

Applying the SQL preapproves **yeshwanth9750@gmail.com**, **ssr16032006@gmail.com**, **rohitphadnis679@gmail.com**, and **saugatk000@gmail.com**. These staff accounts use OTP sign-in and have access to the shared workspace. In Supabase Authentication → Email Templates, set **Magic link or OTP** to [magic_link.html](../supabase/templates/magic_link.html) with the subject “Your Anavaya sign-in code”. Set **Confirm sign up** to [confirmation.html](../supabase/templates/confirmation.html) with the subject “Verify your Anavaya email”. Save both templates in the hosted project. The confirmation template sends a code for the staff accounts’ first login and a verification link for institutional and approved external registrations.

On the Login tab, enter an approved staff address, select **Email me a code**, then enter the OTP from the new email.

A verification link can sign the user in directly. If a link has expired or was already used, the login page displays the callback error and allows a password sign-in for institutional accounts. If credentials succeed but workspace access fails, the page displays the FastAPI error. Check the configured origin and API proxy if the message identifies either one.

## Configure the application

Use one trusted browser origin for login, dashboard, downloads and courtroom. Proxy /api and /ws to FastAPI. Serve built frontend assets in production. A static-only host needs the same-origin backend proxy and a working /login route. Use HTTPS for deployed origins. For local development run all commands from the repository root.

Set the following in the FastAPI process environment before launching it. The origin must exactly match the address in the browser. Loopback HTTP is supported for a local app without certificates. No unauthenticated development mode is enabled.

~~~powershell
$env:SUPABASE_URL = "https://PROJECT.supabase.co"
$env:SUPABASE_PUBLISHABLE_KEY = "sb_publishable_..."
$env:ANAVAYA_ORIGIN = "https://127.0.0.1:8080"
python case_priority_system/app.py
~~~

Set the following in the root .env.local or the Vite process environment. Build the dashboard after setting these values. Vite uses the local TLS certificates when present and proxies to the matching FastAPI listener.

~~~dotenv
VITE_SUPABASE_URL=https://PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_ACCESS_REQUEST_EMAIL=yeshwanth9750@gmail.com
VITE_APP_URL=/dashboard/index.html
VITE_LOGIN_PATH=/login
~~~

~~~powershell
npm run build
npm run dev
~~~

For a single-origin deployment serving the dashboard at / and the landing app under /landing/, set VITE_APP_URL=/ and VITE_LOGIN_PATH=/landing/login. Use the same HTTPS origin for courtroom invitations and sign in on each device before opening its invitation. Keep both project keys publishable. Server secrets and SMTP credentials belong outside the frontend build.

## Session and data boundary

FastAPI accepts an Authorization bearer access token. It sends that token over HTTPS to the configured project's PostgREST RPC, which verifies the JWT and checks the current Auth user, session, email confirmation and workspace eligibility. Missing or expired credentials receive 401, denied membership receives 403, and verifier outages fail closed. A browser exchanges its bearer token at POST /api/auth/session for expiring HttpOnly SameSite=Strict cookies scoped to /api and /ws. This also authenticates native download links, media requests and WebSocket handshakes. The dashboard renews cookies when Supabase refreshes its token. An existing socket ends at its original token expiry. Reopen the dashboard to renew the session before rejoining a long-running trial.

Membership grants access to the shared docket, including edits and deletion. Existing courtroom participant and judge checks still apply. The application has no per-case ownership policy. Page shells, static assets and published static legal reference data remain public. The model tree and precedent API responses require authorization. Local FastAPI docs and OpenAPI expose route descriptions; the cloud entry point blocks them. Local files, repository history, previous deployments, downloads and already-established peer-to-peer media sit outside FastAPI access control. Publish a fresh build and remove previous static snapshots from origins and CDN caches. Keep repository files and the Vite development server off public hosts.

## Protected live routes

All /api routes require authorization, including new routes added under that prefix. The session exchange additionally requires a bearer token and the configured browser origin. Cookie-authenticated mutations and WebSocket connections require that origin.

| Method | Path |
| --- | --- |
| POST | `/api/auth/session` |
| POST | `/api/ollama/warmup` |
| GET | `/api/ollama/status` |
| GET | `/api/network-info` |
| POST | `/api/upload` |
| GET | `/api/cases/{case_file}/report.pdf` |
| GET | `/api/cases` |
| DELETE | `/api/cases/{case_file}` |
| GET | `/api/tree` |
| GET | `/api/cases/{case_file}/decision-path` |
| POST | `/api/cases` |
| POST | `/api/cases/{case_id}/documents` |
| POST | `/api/cases/{case_id}/analyze` |
| GET | `/api/cases/{case_id}/case-analysis` |
| GET | `/api/delay-precedents` |
| GET | `/api/cases/{case_id}/case-insights` |
| GET | `/api/cases/{case_id}/bail-intelligence` |
| POST | `/api/cases/{case_id}/bail-intelligence/recompute` |
| POST | `/api/cases/{case_id}/bail-intelligence/corrections` |
| GET | `/api/cases/{case_id}/bail-report.pdf` |
| GET | `/api/cases/{case_id}/case-report.pdf` |
| GET | `/api/cases/{case_id}` |
| GET | `/api/case-registry` |
| GET | `/api/gpu-status` |
| GET | `/api/cases/{case_id}/documents/{doc_id}/download` |
| DELETE | `/api/cases/{case_id}/documents/{doc_id}` |
| POST | `/api/cases/{case_id}/sessions` |
| POST | `/api/cases/{case_id}/fact-check` |
| GET | `/api/cases/{case_id}/fact-check` |
| GET | `/api/cases/{case_id}/dossier` |
| POST | `/api/cases/{case_identifier}/chat` |
| GET | `/api/court/invite-info` |
| POST | `/api/court/correct-transcript` |
| GET | `/api/court/asr-status` |
| POST | `/api/court/analyze-emotion` |
| GET | `/api/court/rtc-config` |
| GET | `/api/court/turn-credentials` |
| POST | `/api/court/transcribe` |
| GET | `/api/court/rooms/{room_id}/audio/{filename}` |
| POST | `/api/court/rooms` |
| GET | `/api/court/rooms` |
| DELETE | `/api/court/rooms/{room_id}` |
| GET | `/api/court/rooms/{room_id}` |
| POST | `/api/court/rooms/{room_id}/face-summary` |
| POST | `/api/court/rooms/{room_id}/end` |
| POST | `/api/court/rooms/{room_id}/refresh-context` |
| POST | `/api/court/rooms/{room_id}/link-case` |
| GET | `/api/court/rooms/{room_id}/session-report.pdf` |
| GET | `/api/court/rooms/{room_id}/session-report` |
| GET | `/api/court/rooms/{room_id}/transcript` |
| GET | `/api/court/rooms/{room_id}/transcript.pdf` |
| WS | `/ws/court/{room_id}` |


## Public tunnel and page diagnostics

The remote launcher builds the landing application and runs the production Node server on loopback port 8084. The combined nginx listener forwards /landing/ to that HTTP server. Use the updated deploy/nginx-anavaya.conf when installing the nginx configuration. The launcher loads the publishable Supabase configuration from .env.local and sets the backend browser origin to the active ngrok URL.

The page loads an inline error handler before its application modules. Failed scripts or stylesheets, module-load rejections, and a startup timeout display a reload action and copyable diagnostics. Reports contain the page path, asset path, UTC timestamp, failure type, and the status from a fresh resource check. Query strings, fragments and credentials are excluded. The resource check describes the retry response, which can differ from the original failure. If nginx or ngrok cannot deliver any HTML, their own upstream error response applies.

## Vercel session routing

The Vercel server entry forwards /api requests to the server-only ANAVAYA_BACKEND_URL origin. Set this runtime variable to the Render backend for PC-independent case access; see [Cloud deployment](CLOUD_DEPLOYMENT.md). The local nginx launcher sets it to the active ngrok origin for local demos. The proxy also adds the ngrok warning-bypass header. FastAPI reads ANAVAYA_ADDITIONAL_ORIGINS as a comma-separated list of exact trusted origins. Configure preview domains explicitly before testing them. Supabase frontend variables must be available at build time. Never prefix the backend service role key with VITE_.
