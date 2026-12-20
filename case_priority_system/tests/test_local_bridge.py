"""Synthetic bridge tests: no cloud credentials, existing cases or model calls."""
import os
import tempfile
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from case_priority_system import app as module, workspace_auth
from case_priority_system.cloud_app import local_only
from case_priority_system.scripts.courtroom_manager import CourtroomManager


class LocalBridgeTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, ANAVAYA_DEPLOYMENT="local",
                              ANAVAYA_ORIGIN="https://pc.example",
                              ANAVAYA_ADDITIONAL_ORIGINS="https://cloud.example")
        self.env.start()
        self.verify = patch.object(workspace_auth, "verify_token", return_value=int(time.time()) + 300)
        self.verify.start()
        self.client = TestClient(module.app)
        self.headers = {"Origin": "https://cloud.example", "Authorization": "Bearer fixture"}

    def tearDown(self):
        self.verify.stop()
        self.env.stop()

    def test_origin_and_login_required(self):
        url = "/api/local/capabilities"
        self.assertEqual(self.client.get(url).status_code, 401)
        for origin in ("https://evil.example", "https://cloud.example.evil", "null"):
            response = self.client.get(url, headers={**self.headers, "Origin": origin})
            self.assertEqual(response.status_code, 403)

    def test_cloud_cannot_enable_local_features(self):
        for url in ("/api/local/capabilities", "/api/local/case-chat", "/api/local/court/rooms", "/local-session"):
            self.assertTrue(local_only(url))
        with patch.dict(os.environ, ANAVAYA_DEPLOYMENT="cloud"):
            self.assertEqual(self.client.get("/api/local/capabilities", headers=self.headers).status_code, 403)

    def test_snapshot_chat_uses_pc_model_without_registry_lookup(self):
        with patch.object(module.requests, "post") as post, patch.object(module.case_manager, "get_case", side_effect=AssertionError("must not read local case")):
            post.return_value.json.return_value = {"message": {"content": "Recorded facts only."}}
            response = self.client.post("/api/local/case-chat", headers=self.headers, json={
                "case_id": "ANV-2099-9999", "case_title": "Cloud-only case", "dossier": "Synthetic cloud record.",
                "recorded_priority": "High", "message": "Summarize", "history": []})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["reply"], "Recorded facts only.")
            prompt = post.call_args.kwargs["json"]["messages"][0]["content"]
            self.assertIn("Synthetic cloud record.", prompt)
            self.assertIn("not by the LLM", prompt)
        response = self.client.post("/api/local/case-chat", headers=self.headers, json={
            "case_id": "id", "case_title": "title", "dossier": "x" * 60001, "message": "hello"})
        self.assertEqual(response.status_code, 422)

    def test_room_persists_snapshot_without_linking_local_case(self):
        with tempfile.TemporaryDirectory() as directory:
            manager = CourtroomManager(directory)
            with patch.object(module, "courtroom_manager", manager):
                response = self.client.post("/api/local/court/rooms", headers=self.headers, json={
                    "case_id": "ANV-2099-9999", "case_title": "Cloud title", "created_by": "Fixture",
                    "dossier": "Cloud evidence snapshot"})
            self.assertEqual(response.status_code, 200, response.text)
            room = manager.get_room(response.json()["room_id"])
            self.assertFalse(room.case_id)
            self.assertEqual(room.case_context["case_id"], "ANV-2099-9999")
            reloaded = CourtroomManager(directory).get_room(room.room_id)
            self.assertEqual(reloaded.case_context["evidence_links"], "Cloud evidence snapshot")
            with patch.object(module.case_manager, "get_case", side_effect=AssertionError("no PC lookup")):
                self.assertEqual(manager.refresh_case_context(room.room_id, module.case_manager), room.case_context)

    def test_session_handoff_validates_parent_destination_and_nonce(self):
        query = {"parent_origin": "https://cloud.example", "next": "/court/fixture-123", "nonce": "12345678-1234-1234-1234-123456789abc"}
        response = self.client.get("/local-session", params=query)
        self.assertEqual(response.status_code, 200)
        self.assertIn("event.source !== window.opener", response.text)
        self.assertIn("event.origin !== config.parent", response.text)
        self.assertIn("frame-ancestors 'none'", response.headers["content-security-policy"])
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertNotIn("fixture", response.headers.get("set-cookie", ""))
        for changes in ({"parent_origin": "https://evil.example"}, {"next": "//evil.example"},
                        {"next": "/court/../api/cases"}, {"nonce": "<script>"}):
            self.assertEqual(self.client.get("/local-session", params={**query, **changes}).status_code, 400)
