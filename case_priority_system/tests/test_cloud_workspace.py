import asyncio
import hashlib
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from case_priority_system.cloud_storage import SnapshotStore, valid_path
from case_priority_system.cloud_app import CloudWorkspace


class DurableFixture:
    def __init__(self):
        self.version = 0
        self.files = {}
        self.objects = {}
        self.fail = False

    def request(self, method, url, **kwargs):
        if self.fail:
            raise RuntimeError("Storage unavailable")
        response = Mock(status_code=200)
        if url.endswith("anavaya_snapshot_read"):
            response.json.return_value = {"version": self.version, "files": self.files.copy()}
        elif url.endswith("anavaya_snapshot_commit"):
            payload = kwargs["json"]
            if payload["expected_version"] != self.version:
                response.json.return_value = None
            else:
                self.version += 1
                self.files = payload["new_files"].copy()
                response.json.return_value = self.version
        elif method == "POST":
            self.objects[url.rsplit("/", 1)[-1]] = kwargs["data"].read()
        else:
            response.iter_content.return_value = [self.objects[url.rsplit("/", 1)[-1]]]
        return response


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.remote = DurableFixture()
        self.store = SnapshotStore(self.root, "https://example.supabase.co", "server-fixture")
        self.store.session = self.remote
        self.store.refresh()

    def test_restart_restores_files_and_deletions(self):
        case = self.root / "cases" / "ANV-2026-0001.json"
        case.parent.mkdir()
        case.write_bytes(b'{"title":"fixture"}')
        self.store.commit()
        other = SnapshotStore(self.root, "https://example.supabase.co", "server-fixture")
        other.session = self.remote
        case.write_bytes(b"ephemeral disk corruption")
        replace = os.replace

        def same_filesystem_replace(source, target):
            self.assertTrue(Path(source).is_relative_to(self.root))
            replace(source, target)

        with patch("case_priority_system.cloud_storage.os.replace", side_effect=same_filesystem_replace):
            other.refresh()
        self.assertEqual(case.read_bytes(), b'{"title":"fixture"}')
        case.unlink()
        other.commit()
        case.write_bytes(b"stale")
        self.store.refresh()
        self.assertFalse(case.exists())

    def test_failed_upload_never_publishes_manifest(self):
        (self.root / "case_results.xlsx").write_bytes(b"fixture")
        self.remote.fail = True
        with self.assertRaises(RuntimeError):
            self.store.commit()
        self.assertEqual(self.remote.version, 0)
        self.assertEqual(self.remote.files, {})

    def test_stale_writer_cannot_overwrite_and_corruption_cannot_restore(self):
        self.remote.version = 1
        (self.root / "case_results.xlsx").write_bytes(b"fixture")
        with self.assertRaisesRegex(RuntimeError, "Concurrent"):
            self.store.commit()
        self.assertEqual(self.remote.files, {})
        digest = hashlib.sha256(b"good").hexdigest()
        self.remote.objects[digest] = b"bad"
        with self.assertRaisesRegex(ValueError, "integrity"):
            self.store.restore(2, {"case_results.xlsx": digest})
        self.assertEqual((self.root / "case_results.xlsx").read_bytes(), b"fixture")

    def test_manifest_rejects_traversal_and_local_only_data(self):
        for name in ("../secret.pdf", "cases/../../secret.json", "/cases/a.json",
                     "cases\\a.json", "courtrooms/a.json", "case_documents/a.exe", "cases/./a.json"):
            self.assertFalse(valid_path(name), name)
        self.remote.files = {"../secret.pdf": "0" * 64}
        with self.assertRaises(ValueError):
            self.store.read_head()

    def test_secret_api_key_is_not_used_as_a_bearer_jwt(self):
        modern = SnapshotStore(self.root, "https://example.supabase.co", "sb_secret_fixture")
        self.assertEqual(modern.session.headers["apikey"], "sb_secret_fixture")
        self.assertNotIn("Authorization", modern.session.headers)
        legacy = SnapshotStore(self.root, "https://example.supabase.co", "legacy-jwt-fixture")
        self.assertEqual(legacy.session.headers["Authorization"], "Bearer legacy-jwt-fixture")


class CloudBoundaryTests(unittest.IsolatedAsyncioTestCase):
    async def test_commit_happens_before_success_and_failures_are_closed(self):
        order = []
        store = Mock(version=1, manifest={})
        store.refresh.return_value = False
        store.commit.side_effect = lambda: order.append("durable")

        async def inner(scope, receive, send):
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"case data"})

        cloud = CloudWorkspace(store, inner)
        cloud.ready = True
        events = []

        async def receive():
            return {"type": "http.request", "body": b""}

        async def send(event):
            events.append(event)
            order.append("client")

        await cloud({"type": "http", "path": "/api/cases"}, receive, send)
        self.assertEqual(order[0], "durable")
        self.assertEqual(events[0]["status"], 200)
        store.commit.side_effect = RuntimeError("failed")
        store.read_head.return_value = (1, {})
        events.clear()
        await cloud({"type": "http", "path": "/api/cases"}, receive, send)
        self.assertEqual(events[0]["status"], 503)
        self.assertNotIn(b"case data", b"".join(e.get("body", b"") for e in events))

    async def test_local_features_and_static_paths_never_reach_cloud_app(self):
        inner = Mock()
        cloud = CloudWorkspace(Mock(), inner)
        cloud.ready = True
        for path in ("/api/court/rooms", "/api/cases/ANV-2026-0001/chat", "/api/ollama/status",
                     "/api/cases/ANV-2026-0001/fact-check", "/courtroom.html", "/docs",
                     "/api/local/capabilities", "/api/local/case-chat", "/api/local/court/rooms",
                     "/api/gpu-config", "/local-session"):
            events = []

            async def send(event):
                events.append(event)

            await cloud({"type": "http", "path": path}, None, send)
            self.assertIn(events[0]["status"], (403, 404))
        inner.assert_not_called()


if __name__ == "__main__":
    unittest.main()
