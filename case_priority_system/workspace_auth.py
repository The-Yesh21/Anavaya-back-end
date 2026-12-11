"""Verify workspace membership with the configured project's JWT-verifying Data API."""
import asyncio
import os
import time
from urllib.parse import urlsplit

import requests
from fastapi import HTTPException
from starlette.requests import HTTPConnection

COOKIE = "anavaya_access"


def browser_origin():
    return os.environ.get("ANAVAYA_ORIGIN", "").rstrip("/")


def browser_origins():
    origins = [browser_origin()]
    origins.extend(os.environ.get("ANAVAYA_ADDITIONAL_ORIGINS", "").split(","))
    return [origin.strip().rstrip("/") for origin in origins if origin.strip()]


def require_origin(connection):
    origin = connection.headers.get("origin", "")
    parts = urlsplit(origin)
    local = parts.hostname in {"localhost", "127.0.0.1", "::1"}
    if (origin not in browser_origins() or
            not (parts.scheme == "https" or (local and parts.scheme == "http"))):
        raise HTTPException(403, "Browser origin is not configured or allowed.")


def verify_token(token):
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
    if urlsplit(url).scheme != "https" or not key:
        raise HTTPException(503, "Workspace authorization is not configured.")
    try:
        result = requests.post(
            url + "/rest/v1/rpc/anavaya_workspace_expiry",
            headers={"apikey": key, "Authorization": "Bearer " + token},
            json={}, timeout=5, allow_redirects=False,
        )
        if result.status_code == 401:
            raise HTTPException(401, "Sign in again.")
        if result.status_code == 403:
            raise HTTPException(403, "Workspace access denied.")
        if result.status_code != 200:
            raise ValueError("Authorization service unavailable")
        expiry = result.json()
        if expiry is None:
            raise HTTPException(403, "A verified, approved email is required.")
        if type(expiry) is not int:
            raise ValueError("Invalid authorization response")
        if expiry <= time.time():
            raise HTTPException(401, "Sign in again.")
        return expiry
    except (requests.RequestException, ValueError) as exc:
        raise HTTPException(503, "Workspace authorization is unavailable.") from exc


async def authorize(connection: HTTPConnection, *, bearer_only=False):
    header = connection.headers.get("authorization")
    if header is not None:
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer":
            token = ""
    else:
        token = "" if bearer_only else connection.cookies.get(COOKIE, "")
        if token and (connection.scope["type"] == "websocket" or
                      connection.scope.get("method") not in {"GET", "HEAD"}):
            require_origin(connection)
    if not token or len(token) > 8192 or not token.isascii() or not token.isprintable() or " " in token:
        raise HTTPException(401, "Sign in to access the workspace.")
    return token, await asyncio.to_thread(verify_token, token)
