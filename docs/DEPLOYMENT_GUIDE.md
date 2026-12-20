# Anavaya — Production & Exhibition Deployment Guide

## 1. Process Topology
- **FastAPI Core**: `https://127.0.0.1:8000` (Backend API & WebRTC signaling)
- **Nginx Reverse Proxy**: `http://127.0.0.1:8083` (Origin gateway combining static files & API)
- **Vite Landing Dev Server**: `http://127.0.0.1:8084` (SSR / React landing page)
- **Ngrok Public Tunnel**: TLS tunnel exposing port 8083 for mobile & external access

## 2. Launching Stack
Execute from the repository root:
```powershell
powershell -ExecutionPolicy Bypass -File deploy\start-anavaya.ps1
```

The dashboard includes an inline connection notice before its JavaScript bundle loads.
It reports browser offline status, warns about browser-estimated slow connections while
loading, and shows a neutral connection/server-delay message after eight seconds.
It does not run a bandwidth test or treat sign-in/server errors as proof of slow internet.
Successful loading clears the warning; Reload page retries only when the user selects it.

## 3. Deployed dashboard with PC-only chat and courtroom

Keep Vercel's `ANAVAYA_BACKEND_URL` pointing to the persistent Render workspace API.
Login, OTP, docket, uploads, deletion and Decision Tree analysis continue through that API.
Do not replace it with your PC address to enable chat. Do not expose Ollama port 11434.

Run the launcher above on the PC, then open the deployed dashboard's connection panel.
Enter the **ngrok origin for Anavaya**, for example
`https://overreach-headrest-gosling.ngrok-free.dev`, under **Local Anavaya server (ngrok)**
and choose **Connect Local Server**. Do not append `/landing`, `/dashboard`, `/api` or `/court`.
Only connect a server you control: the signed-in browser sends its Supabase bearer token
to this server and sends selected case context when using its local features.
The origin is saved only after an authenticated capability check succeeds. Old unverified
GPU URL overrides are ignored; reconnect once after upgrading. Disconnect clears this
browser's selection and does not change any server's global Ollama settings.

The PC must use the same `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as production.
The launcher reads the corresponding `VITE_` publishable values from `.env.local`.
It sets `ANAVAYA_DEPLOYMENT=local`, `ANAVAYA_ORIGIN` to the ngrok origin, and
`ANAVAYA_ADDITIONAL_ORIGINS` to the two configured production dashboard origins.
For a manual launch, set those variables explicitly. Allow only exact dashboard origins;
preview deployments need their own approved origin and a backend restart. A service-role
key is not needed on the PC for this connection, and must never be put in a `VITE_` value.

Routes and data flow:

| Route | Location and protection |
| --- | --- |
| `GET/POST /api/local/capabilities` | PC; existing Supabase membership verification plus exact allowed browser Origin. Browser uses POST, including on the PC origin. |
| `POST /api/local/case-chat` | PC; same checks. Receives a bounded cloud dossier, question and up to six history turns; calls the PC's Ollama. No local case import or priority assignment. |
| `POST /api/local/court/rooms` | PC; same checks. Persists a labelled cloud dossier snapshot in the local trial room without linking the cloud ID to a PC case. Reopen a new room for a fresh cloud snapshot. |
| `GET/DELETE /api/court/rooms[/{room_id}]` | PC when connected; existing workspace authentication and room checks remain in effect. |
| `POST /api/ollama/warmup` | PC when connected; existing workspace authentication. |
| `GET /local-session` | Public, non-sensitive handoff shell; validates parent origin, nonce and `/court/{id}` destination. No case data or session is returned here. |
| `POST /api/auth/session` | PC; existing bearer and Origin checks establish HttpOnly, Secure, SameSite=Strict cookies in a top-level local tab. |
| `/court/{id}`, `/ws/court/{id}`, `/api/court/*` | Local courtroom page, authenticated signaling and existing processing/participant permissions. Audio, transcription and courtroom processing stay on the PC. |

The courtroom handoff validates both windows' exact origins, window source and nonce.
Tokens are passed through `postMessage` to the selected PC origin, never through URLs,
invite links or new browser storage. Allow the room tab to open. An ngrok browser warning
may need to be accepted before the handoff; reopen the room if the 30-second exchange expires.
Shared invite links do not contain credentials: another participant still needs an approved
workspace session on the local origin, for example by opening the room from their connected
dashboard. This change does not add anonymous courtroom access.

Render continues to deny local AI/courtroom paths, the new `/api/local/*` routes,
`/local-session` and `/api/gpu-config`. Existing same-origin PC case-chat and GPU configuration
API routes remain authenticated for local development. Separate case-session/fact-check
dashboard tools are not redirected by this connection. The bridge uses dossier text, not a
copy of original PDFs. If the PC/tunnel is offline, the persistent cloud docket still works;
local features cannot run. The Decision Tree alone continues to assign priority.
