"""Authenticated browser bridge to PC-only features; never import cloud cases."""
import json
import os
import re
import secrets

from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from . import workspace_auth


class LocalChatRequest(BaseModel):
    case_id: str = Field(min_length=1, max_length=160)
    case_title: str = Field(min_length=1, max_length=500)
    recorded_priority: str = Field(default="Pending", max_length=20)
    dossier: str = Field(min_length=1, max_length=60000)
    message: str = Field(min_length=1, max_length=4000)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=6)


class LocalRoomRequest(BaseModel):
    case_id: str = Field(default="", max_length=160)
    case_title: str = Field(min_length=1, max_length=500)
    created_by: str = Field(min_length=1, max_length=150)
    dossier: str = Field(default="", max_length=60000)


def require_local(request):
    if os.getenv("ANAVAYA_DEPLOYMENT") == "cloud":
        raise HTTPException(403, "This feature runs on the local Anavaya server only.")
    workspace_auth.require_origin(request)


def register_routes(app, query_chat, gpu_status, room_manager):
    @app.api_route("/api/local/capabilities", methods=["GET", "POST"])
    def capabilities(request: Request):
        require_local(request)
        return {"service": "anavaya-local", "version": 1,
                "features": ["case-chat", "courtroom"], "gpu": gpu_status()}

    @app.post("/api/local/case-chat")
    async def case_chat(request: Request, payload: LocalChatRequest):
        require_local(request)
        if not payload.message.strip() or any(
            len(item.get("content", "")) > 4000 for item in payload.history
        ):
            raise HTTPException(422, "Message or history is invalid.")
        # Browser-supplied context is a snapshot, never an authoritative record.
        return await query_chat(payload.case_id, payload.case_title,
                                payload.recorded_priority, payload.dossier, payload)

    @app.post("/api/local/court/rooms")
    def create_room(request: Request, payload: LocalRoomRequest):
        require_local(request)
        manager = room_manager()
        if manager is None:
            raise HTTPException(503, "Courtroom manager not available.")
        snapshot = {
            "case_id": payload.case_id, "title": payload.case_title,
            "evidence_links": payload.dossier,
            "source": "browser-supplied cloud dossier snapshot",
            "evidence": [{"doc_id": "cloud-dossier-snapshot",
                          "filename": "Cloud case dossier snapshot (not an original exhibit)",
                          "doc_type": "Dossier snapshot", "summary": payload.dossier}],
        } if payload.dossier else {}
        # Deliberately unlinked: a cloud ID must not resolve to an unrelated PC case.
        room = manager.create_room(payload.case_title, payload.created_by,
                                   context_snapshot=snapshot)
        return room.to_dict()

    @app.get("/local-session", response_class=HTMLResponse)
    def session_page(parent_origin: str, next: str, nonce: str):
        if os.getenv("ANAVAYA_DEPLOYMENT") == "cloud":
            raise HTTPException(403, "Local server only.")
        if (parent_origin not in workspace_auth.browser_origins()
                or not re.fullmatch(r"/court/[A-Za-z0-9_-]{1,100}", next)
                or not re.fullmatch(r"[A-Za-z0-9-]{20,80}", nonce)):
            raise HTTPException(400, "Invalid local session handoff.")
        script_nonce = secrets.token_urlsafe(24)
        config = json.dumps(dict(parent=parent_origin, next=next, nonce=nonce)).replace("<", "\\u003c")
        html = """<!doctype html><meta charset="utf-8"><title>Anavaya local connection</title>
<p id="status">Authorising your local courtroomâ€¦</p>
<script nonce="SCRIPT_NONCE">
const config = CONFIG;
const status = document.getElementById('status');
let accepted = false;
const timer = setTimeout(() => { accepted = true; status.textContent = 'Connection timed out. Close this tab and open the room again from your dashboard.'; }, 30000);
window.addEventListener('message', async event => {
  if (accepted || event.origin !== config.parent || event.source !== window.opener ||
      event.data?.type !== 'anavaya-local-token' || event.data.nonce !== config.nonce ||
      typeof event.data.token !== 'string') return;
  accepted = true; clearTimeout(timer);
  try {
    const response = await fetch('/api/auth/session', { method: 'POST', redirect: 'error',
      headers: { Authorization: 'Bearer ' + event.data.token } });
    if (!response.ok) throw new Error('Sign-in was not accepted by the local server.');
    window.opener = null;
    location.replace(config.next);
  } catch { status.textContent = 'Local sign-in failed. Return to your dashboard and reconnect the local server.'; }
});
if (window.opener) window.opener.postMessage({ type: 'anavaya-local-ready', nonce: config.nonce }, config.parent);
else status.textContent = 'Open this room from the signed-in dashboard to connect securely.';
</script>""".replace("SCRIPT_NONCE", script_nonce).replace("CONFIG", config)
        return HTMLResponse(html, headers={
            "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": f"default-src 'none'; script-src 'nonce-{script_nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            "Cross-Origin-Opener-Policy": "unsafe-none",
        })
