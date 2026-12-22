# Cloud case workspace

Deployed and verified on 2026-12-14: [workspace](https://anavaya.runs-on.dev),
[alternate Vercel domain](https://app-lyart-one-58.vercel.app), and
[Render readiness](https://anavaya-api.onrender.com/healthz).
[PR #63](https://github.com/The-Yesh21/Anavaya-back-end/pull/63) merged as
`d5840dd`; both services deployed that release from `main`. Supabase's signup hook
is enabled. The private import contains eight cases and 263 files. A fresh owner
OTP session opened all eight cases after the new Render instance restored them,
and the authenticated whole-case dossier downloaded as a valid 235,714-byte PDF.
Anonymous Vercel docket and Supabase snapshot reads returned 401; local-only
cloud routes returned 403. No browser console errors were recorded in that test.

The deployment is Vercel (frontend and same-origin API proxy), Render (Python
FastAPI, free compute), and Supabase (Auth, private Storage and Postgres manifest).
The PC is unnecessary for cloud sign-in and the case docket. Supabase sends and
verifies OTPs; Python authorizes the resulting session through the existing
JWT-verifying workspace RPC. The Decision Tree alone assigns priority. Cloud
uploads use deterministic feature extraction with `ANAVAYA_USE_LLM=0`.
Cloud uploads accept searchable PDFs. Image OCR remains available on the local
server; existing image evidence is retained by the persistence adapter.

## Configuration

Run commands from the repository root. Apply `supabase/workspace_access.sql` and
then `supabase/cloud_storage.sql` in the existing Supabase project's SQL editor.
The latter creates the private `anavaya-workspace` bucket and a versioned manifest
in `anavaya_private.workspace_snapshot`. Only the server's service role can call
the snapshot RPCs. No browser Storage policies are added.

Use `render.yaml` or create a Docker web service with:

| Setting | Value |
| --- | --- |
| Dockerfile | `deploy/Dockerfile.api` |
| Root/build context | repository root |
| Compute | Free, 512 MB |
| Health check | `/healthz` |
| Auto deploy | Off; deploy reviewed commits manually |
| Workers/instances | Exactly one each |
| `SUPABASE_URL` | existing project's HTTPS URL |
| `SUPABASE_PUBLISHABLE_KEY` | existing publishable key for JWT verification |
| `SUPABASE_SECRET_KEY` | server-only `sb_secret_...` key for persistence |
| `ANAVAYA_ORIGIN` | `https://anavaya.runs-on.dev` |
| `ANAVAYA_ADDITIONAL_ORIGINS` | `https://app-lyart-one-58.vercel.app` |

Store the service role key only in Render's secret environment and the ignored
local migration file, never Git, logs, chat, or a `VITE_` variable. Vercel needs
`ANAVAYA_BACKEND_URL=https://YOUR-SERVICE.onrender.com` as a **server runtime**
variable. Keep the existing `VITE_SUPABASE_URL` and
`VITE_SUPABASE_PUBLISHABLE_KEY`; those two are intentionally public. Redeploy
Vercel after configuring the backend origin. There is no hardcoded ngrok fallback.
`SUPABASE_SERVICE_ROLE_KEY` is accepted as a compatibility alias for an existing
legacy server JWT. Prefer a modern secret key for new deployments.

## Release checks for local GPU extractions

Vercel and Render are separate deployments. This service is configured for manual
deploys; deploying the frontend alone does not update the case API. When the API
contract changes, deploy the corresponding `main` revision on Render too.

The cloud image must include `case_priority_system/local_bridge.py`: the main
FastAPI module imports its route registration even though cloud guards reject the
local-only routes. Missing this file prevents the updated service from starting.

After deploying, inspect `/healthz` on the Render service. Check both readiness
and `revision`; the updated API also advertises
`api_contract.precomputed_extractions = 1`. A plain `{"detail":"ready"}` from an
older release does not prove that the service accepts PC-generated extractions.

`POST /api/cases` accepts `precomputed_features` and `precomputed_meta` with the
uploaded document. The API normalizes and tunes those fields against the source,
runs its own Decision Tree and records the extraction mode. Re-analysis accepts
the selected PC's extractions too. Render keeps `ANAVAYA_USE_LLM=0`: Ollama and
the model remain on the PC. A creation response with a successful local extraction
should report `case_level.summary_mode = "local_llm"` for its initial document.

Existing cases saved with an extractive fallback need an explicit re-analysis
with the local server connected; a deployment does not rewrite stored cases.

## One-time case import

Populate the ignored `.env.cloud.local` with the server credential, pause local
case edits for the import, and run:

```powershell
python -m case_priority_system.cloud_storage --env-file .env.cloud.local
```

The importer refuses an already initialized cloud workspace. It copies the
current registry, documents, workbook, decision graphs and PDF reports to a
temporary staging directory, normalizes Windows relative paths for Linux, and
publishes one snapshot. Local files stay unchanged. Courtroom rooms and recordings
are excluded. The local and cloud workspaces become separate after this import;
subsequent local edits are not synchronized automatically.

## Persistence and operational limits

Render's filesystem is a disposable cache. Startup verifies and restores the
manifest's files before becoming healthy. Case requests run serially. Successful
responses, including downloads, wait until any changed files reach private
Supabase Storage and Postgres publishes their complete manifest atomically.
Updates compare the previous manifest version to prevent a stale worker from
overwriting a newer workspace. Errors restore authoritative state and clear
application caches; recovery failure makes health checks fail until restart.

Use one worker and one instance. This compatibility adapter is intended for the
small shared docket, not high concurrency. Old unreferenced content objects are
retained; monitor Supabase storage and bandwidth quotas and back up the manifest
and private bucket together. A private bucket is not a backup policy. Do not
delete objects based solely on filename or age.

The free Render service sleeps after 15 idle minutes and may take about a minute
(longer when restoring files) to start. Its 512 MB memory limit and monthly free
hours still apply. A free Supabase Cron health check is configured as described
below; paid compute is not enabled. The login
shows a wake-up message and **Retry opening workspace** reuses the verified
Supabase session. Free compute cannot provide an always-on availability promise.
[Render free service limits](https://render.com/docs/free)

### Free periodic health check

Apply `supabase/backend_health_check.sql` as the Supabase project administrator.
It enables `pg_cron` and `pg_net` and upserts the named job
`anavaya-backend-health`, running `GET https://anavaya-api.onrender.com/healthz`
every five minutes. Each request has a 90-second timeout and no API key, session,
or case data. The job runs in hosted Supabase even when the PC is off. The script
includes read-only inspection queries and a command to pause the job.

Enabled on 2026-12-14 as job ID 1. Automatic requests at 20:30 and 20:35 IST
returned HTTP 200 with no timeout, in addition to the initial manual test. A
separate warmed readiness request completed in 0.84 seconds. This measures
readiness, not case analysis or end-to-end login latency.

This is best effort, not an availability guarantee. Render can restart a free
service, Supabase can become unavailable, and Render's **750 free instance hours
per workspace per calendar month are shared with its other free services**.
Keeping this API running continuously uses about 720 hours in a 30-day month or
744 hours in a 31-day month. Check the Render billing usage page before relying
on free hours for multiple services. No paid upgrade is authorized.

The SQL job's successful run means the asynchronous HTTP request was queued.
Check `net._http_response` separately for HTTP 200 and `timed_out = false`.
Response records expire after six hours by default; cron execution history is
retained until cleaned up. The health job does not delete any records.

### OTP email latency

The frontend calls Supabase `auth.signInWithOtp` directly. Render is contacted
after verification to exchange the Supabase session for workspace cookies.
Keeping Render warm reduces the post-verification wait; it does not speed up
SMTP delivery. The hosted project currently uses Gmail SMTP, and Supabase shows
its personal-email-provider deliverability warning. Inspect Auth `/otp` status
and duration separately from the recipient's inbox arrival time. A successful
Auth response does not prove when the email reached the inbox.

For consistent transactional email delivery, configure a suitable SMTP provider
with the user's verified sender and credentials. Preserve the existing OTP and
institutional confirmation templates. Do not replace SMTP credentials or change
provider billing without the user's authorization.

## Local features and route boundary

The cloud entry point exposes only `/api/*` and a public `/healthz` readiness
response. Existing workspace authentication protects all allowed API routes.
All websocket connections are refused. The following paths return local-only
errors and are never forwarded to the PC:

- `/api/court/*`, `/api/ollama/*`, `/api/network-info`
- `/api/cases/{id}/chat`, `/api/cases/{id}/sessions`, `/api/cases/{id}/fact-check`
- `/court/*`, `/companion*`, `/ws/*`

Static paths, FastAPI docs and OpenAPI are unavailable at the cloud backend.
Vercel may still serve static courtroom page shells; processing and signaling
are disabled in the cloud. Use the existing local server for courtroom and chat.
The nginx launcher explicitly sets `ANAVAYA_BACKEND_URL` to its local tunnel for
its production Node process. Vite development continues to use its loopback
proxy. Local credentials and exact browser-origin checks remain required.

Membership still grants access to the shared docket, including edits and
deletion. There is no per-case ownership model. Previously downloaded files,
repository history and previous deployments remain outside this API boundary.

## Release checks

Check cloud `/healthz`, anonymous API denial, and local-only route denial. Then
sign in through Vercel, verify the OTP, open the docket and a document download.
Check case creation/upload and deterministic analysis. Restart the Render
service and confirm the same case, document and report return. Check cold-start
retry after idle sleep. Do not claim deployment complete from a health check
alone; OTP delivery needs the user's mailbox and an actual verified session.
