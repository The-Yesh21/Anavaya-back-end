"""Render entry point: private durable case API, no local AI/courtroom services."""
import asyncio
import importlib
import json
import logging
import os
import tempfile

from .cloud_storage import SnapshotStore

logger = logging.getLogger(__name__)


async def settled(operation):
    """Finish background filesystem work before cancellation releases the lock."""
    task = asyncio.create_task(operation)
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        await task
        raise


def local_only(path):
    return (path.startswith(("/api/local/", "/local-session", "/api/court/", "/api/ollama/", "/ws/", "/court/", "/companion"))
            or path in ("/api/network-info", "/api/gpu-config")
            or path.endswith(("/chat", "/sessions", "/fact-check")))


class CloudWorkspace:
    def __init__(self, store=None, inner=None):
        self.store = store
        self.inner = inner
        self.module = None
        self.lock = asyncio.Lock()
        self.ready = False

    def clear_caches(self):
        if self.module is not None:
            self.module._invalidate_excel_cache()
            manager = self.module.case_manager
            if manager is not None:
                with manager._lock:
                    manager._cases.clear()
                    manager._index_cache = {"mtime": 0.0, "index": {}}

    async def reply(self, send, status, detail, **metadata):
        body = json.dumps({"detail": detail, **metadata}).encode()
        await send({"type": "http.response.start", "status": status,
                    "headers": [(b"content-type", b"application/json"),
                                (b"cache-control", b"no-store")]})
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            while True:
                event = await receive()
                if event["type"] == "lifespan.startup":
                    try:
                        os.environ["ANAVAYA_DEPLOYMENT"] = "cloud"
                        os.environ["ANAVAYA_USE_LLM"] = "0"
                        self.store = self.store or SnapshotStore(
                            "case_priority_system", os.environ["SUPABASE_URL"],
                            os.environ.get("SUPABASE_SECRET_KEY") or os.environ["SUPABASE_SERVICE_ROLE_KEY"])
                        await asyncio.to_thread(self.store.refresh)
                        if self.inner is None:
                            self.module = importlib.import_module("case_priority_system.app")
                            self.inner = self.module.app
                        self.ready = True
                        await send({"type": "lifespan.startup.complete"})
                    except Exception:
                        logger.exception("Cloud workspace startup failed")
                        await send({"type": "lifespan.startup.failed", "message": "Durable workspace initialization failed"})
                        return
                elif event["type"] == "lifespan.shutdown":
                    await send({"type": "lifespan.shutdown.complete"})
                    return
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        path = scope["path"]
        if path == "/healthz":
            await self.reply(send, 200 if self.ready else 503, "ready" if self.ready else "unavailable",
                             revision=os.getenv("RENDER_GIT_COMMIT", ""),
                             api_contract={"precomputed_extractions": 1})
            return
        if local_only(path):
            await self.reply(send, 403, "This feature runs on the local Anavaya server only.")
            return
        if not path.startswith("/api/"):
            await self.reply(send, 404, "Open the workspace through the Vercel frontend.")
            return
        if not self.ready:
            await self.reply(send, 503, "Workspace storage is unavailable. Please retry shortly.")
            return
        async with self.lock:
            # Serialize filesystem access and defer responses until durable commit.
            # Spool large PDF responses to disk instead of retaining them in RAM.
            with tempfile.SpooledTemporaryFile(max_size=256 * 1024) as body:
                start = None

                async def capture(message):
                    nonlocal start
                    if message["type"] == "http.response.start":
                        start = message
                    elif message["type"] == "http.response.body":
                        body.write(message.get("body", b""))

                try:
                    if await settled(asyncio.to_thread(self.store.refresh)):
                        self.clear_caches()
                    await settled(self.inner(scope, receive, capture))
                    if start is None:
                        raise RuntimeError("API returned no response")
                    if start["status"] < 400:
                        await settled(asyncio.to_thread(self.store.commit))
                    else:
                        await settled(asyncio.to_thread(self.store.restore, self.store.version, self.store.manifest))
                        self.clear_caches()
                except (Exception, asyncio.CancelledError) as error:
                    # Commit may have succeeded despite a network timeout. Restore
                    # the authoritative head; never acknowledge an uncertain write.
                    self.ready = False
                    try:
                        version, manifest = await asyncio.to_thread(self.store.read_head)
                        await asyncio.to_thread(self.store.restore, version, manifest)
                        self.clear_caches()
                        self.ready = True
                    except Exception:
                        logger.exception("Workspace recovery failed; restart required")
                    if isinstance(error, asyncio.CancelledError):
                        raise
                    logger.exception("Workspace operation failed")
                    await self.reply(send, 503, "Workspace storage could not confirm the operation. Refresh before retrying.")
                    return
                await send(start)
                body.seek(0)
                while chunk := body.read(64 * 1024):
                    await send({"type": "http.response.body", "body": chunk, "more_body": True})
                await send({"type": "http.response.body", "body": b""})


app = CloudWorkspace()
