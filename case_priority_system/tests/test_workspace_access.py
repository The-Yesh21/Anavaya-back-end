"""Exercise the real routing boundary without reading or modifying a case."""
import asyncio
import os
import re
import time
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from case_priority_system.app import app
from case_priority_system import workspace_auth as auth


async def request(path, method="GET", headers=(), websocket=False, root_path=""):
    events = []
    scope = dict(type="websocket" if websocket else "http", method=method,
                 path=path, raw_path=path.encode(), root_path=root_path, query_string=b"",
                 scheme="https", headers=list(headers), http_version="1.1",
                 asgi={"version": "3.0", "spec_version": "2.4"})

    async def receive():
        await asyncio.Future()

    async def send(event):
        events.append(event)

    await asyncio.wait_for(app(scope, receive, send), 5)
    return events[0]


class WorkspaceBoundary(unittest.IsolatedAsyncioTestCase):
    async def test_all_live_routes_deny_anonymous_access(self):
        for route in app.routes:
            if route.path.startswith("/api/"):
                path = re.sub(r"\{[^}]+\}", "sample", route.path)
                for method in route.methods:
                    with self.subTest(path=path, method=method):
                        response = await request(path, method, [(b"origin", b"https://test.local")])
                        self.assertIn(response["status"], (401, 403))
            if route.path.startswith("/ws/"):
                response = await request("/ws/court/sample", websocket=True)
                self.assertEqual(response["type"], "websocket.close")

    async def test_proxy_prefix_keeps_case_registry_protected(self):
        response = await request("/workspace/api/case-registry", root_path="/workspace")
        self.assertEqual(response["status"], 401)

    @patch.dict(os.environ, ANAVAYA_ORIGIN="https://test.local")
    @patch.object(auth, "verify_token", return_value=int(time.time()) + 600)
    async def test_browser_exchange_requires_origin_and_bearer(self, verify):
        bearer = (b"authorization", b"Bearer test-token")
        origin = (b"origin", b"https://test.local")
        response = await request("/api/auth/session", "POST", [bearer, origin])
        self.assertEqual(response["status"], 204)
        cookies = [v for k, v in response["headers"] if k == b"set-cookie"]
        self.assertEqual(len(cookies), 2)
        for cookie in cookies:
            self.assertIn(b"HttpOnly", cookie)
            self.assertIn(b"Secure", cookie)
            self.assertIn(b"SameSite=strict", cookie)
        verify.assert_called_once_with("test-token")
        cookie = (b"cookie", b"anavaya_access=test-token")
        for path, headers, status in [
            ("/api/auth/session", [origin, cookie], 401),
            ("/api/auth/session", [bearer, (b"origin", b"https://other.local")], 403),
            ("/api/upload", [cookie], 403),
        ]:
            self.assertEqual((await request(path, "POST", headers))["status"], status)

    @patch.dict(os.environ, ANAVAYA_ORIGIN="https://test.local",
                ANAVAYA_ADDITIONAL_ORIGINS="https://production.example")
    @patch.object(auth, "verify_token", return_value=int(time.time()) + 600)
    async def test_additional_origin_requires_exact_match(self, verify):
        bearer = (b"authorization", b"Bearer test-token")
        for origin, expected in [
            (b"https://production.example", 204),
            (b"https://production.example.evil", 403),
            (b"https://preview.example", 403),
        ]:
            response = await request("/api/auth/session", "POST",
                                     [bearer, (b"origin", origin)])
            self.assertEqual(response["status"], expected)

    @patch.dict(os.environ, SUPABASE_URL="https://project.example", SUPABASE_PUBLISHABLE_KEY="key")
    @patch.object(auth.requests, "post")
    def test_project_verification(self, post):
        response = post.return_value
        expiry = int(time.time()) + 120
        response.status_code = 200
        response.json.return_value = expiry
        self.assertEqual(auth.verify_token("token"), expiry)
        args, kwargs = post.call_args
        self.assertEqual(args[0], "https://project.example/rest/v1/rpc/anavaya_workspace_expiry")
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer token")
        self.assertFalse(kwargs["allow_redirects"])
        for status, body, expected in [(401, {}, 401), (200, None, 403),
                                       (200, 1, 401), (200, True, 503), (502, {}, 503)]:
            response.status_code = status
            response.json.return_value = body
            with self.assertRaises(HTTPException) as error:
                auth.verify_token("token")
            self.assertEqual(error.exception.status_code, expected)
