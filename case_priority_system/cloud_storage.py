"""Durable snapshots for the legacy filesystem API. Single worker only.

Private content-addressed Storage objects hold bytes. A Postgres compare-and-swap
publishes the complete manifest only after every object exists. Supabase remains
the source of truth; Render's filesystem is a disposable working copy.
"""
import hashlib
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import tempfile
from concurrent.futures import ThreadPoolExecutor

import requests

BUCKET = "anavaya-workspace"
DIRECTORIES = ("cases", "case_documents", "decision_graphs", "reports")


def valid_path(name):
    path = PurePosixPath(name)
    if "\\" in name or path.is_absolute() or any(p in (".", "..") for p in name.split("/")):
        return False
    if name == "case_results.xlsx":
        return True
    if len(path.parts) < 2:
        return False
    suffixes = {"cases": {".json"}, "case_documents": {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tiff"},
                "decision_graphs": {".md", ".dot"}, "reports": {".pdf"}}
    return path.parts[0] in suffixes and path.suffix.lower() in suffixes[path.parts[0]]


class SnapshotStore:
    def __init__(self, root, url, key):
        self.root = Path(root)
        self.url = url.rstrip("/")
        if not self.url.startswith("https://") or not key:
            raise ValueError("Supabase HTTPS URL and server-only secret key are required")
        self.session = requests.Session()
        self.session.headers.update({"apikey": key})
        # Modern secret keys are API keys, not bearer JWTs. The gateway maps
        # apikey to service_role. Legacy service_role JWTs also need Authorization.
        if not key.startswith("sb_secret_"):
            self.session.headers["Authorization"] = "Bearer " + key
        self.version = None
        self.manifest = {}

    def _call(self, method, path, **kwargs):
        response = self.session.request(method, self.url + path, timeout=(10, 90),
                                        allow_redirects=False, **kwargs)
        if not 200 <= response.status_code < 300:
            # Do not expose credentials, case data or Supabase response bodies.
            raise RuntimeError(f"Durable workspace storage failed ({response.status_code})")
        return response

    def read_head(self):
        value = self._call("POST", "/rest/v1/rpc/anavaya_snapshot_read", json={}).json()
        if not isinstance(value, dict) or type(value.get("version")) is not int:
            raise ValueError("Workspace storage migration is missing or invalid")
        manifest = value.get("files")
        if not isinstance(manifest, dict) or any(
            not valid_path(name) or not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{64}", digest)
            for name, digest in manifest.items()
        ):
            raise ValueError("Invalid durable workspace manifest")
        return value["version"], manifest

    def files(self):
        for directory in DIRECTORIES:
            base = self.root / directory
            if base.exists():
                for path in sorted(base.rglob("*")):
                    if path.is_file() and not path.is_symlink() and valid_path(path.relative_to(self.root).as_posix()):
                        yield path
        if (self.root / "case_results.xlsx").is_file():
            yield self.root / "case_results.xlsx"

    def restore(self, version, manifest):
        # Verify every object before changing the live working copy.
        # Render mounts /tmp separately: staging beside the workspace is required
        # for atomic os.replace to stay on the same filesystem.
        self.root.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix=".restore-", dir=self.root) as temporary:
            staging = Path(temporary)
            def download(item):
                name, digest = item
                existing = self.root / name
                if existing.is_file():
                    with existing.open("rb") as source:
                        if hashlib.file_digest(source, "sha256").hexdigest() == digest:
                            return
                path = staging / name
                path.parent.mkdir(parents=True, exist_ok=True)
                response = self._call("GET", f"/storage/v1/object/{BUCKET}/{digest}", stream=True)
                hashed = hashlib.sha256()
                with path.open("wb") as output:
                    for chunk in response.iter_content(1024 * 1024):
                        hashed.update(chunk)
                        output.write(chunk)
                if hashed.hexdigest() != digest:
                    raise ValueError("Durable workspace object failed integrity check")
            # Bound startup latency without holding the entire docket in memory.
            # Request headers are immutable; the pool shares the HTTP connection pool.
            with ThreadPoolExecutor(max_workers=4) as downloads:
                list(downloads.map(download, manifest.items()))
            for path in list(self.files()):
                if path.relative_to(self.root).as_posix() not in manifest:
                    path.unlink()
            for name in manifest:
                if not (staging / name).exists():
                    continue
                target = self.root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                os.replace(staging / name, target)
        self.version, self.manifest = version, manifest

    def refresh(self):
        version, manifest = self.read_head()
        if version == self.version:
            return False
        self.restore(version, manifest)
        return True

    def commit(self):
        manifest = {}
        known = set(self.manifest.values())
        for path in self.files():
            name = path.relative_to(self.root).as_posix()
            with path.open("rb") as source:
                digest = hashlib.file_digest(source, "sha256").hexdigest()
            manifest[name] = digest
            if digest not in known:
                with path.open("rb") as source:
                    self._call("POST", f"/storage/v1/object/{BUCKET}/{digest}", data=source,
                               headers={"content-type": "application/octet-stream", "x-upsert": "true"})
                known.add(digest)
        if manifest == self.manifest:
            return
        value = self._call("POST", "/rest/v1/rpc/anavaya_snapshot_commit",
                           json={"expected_version": self.version, "new_files": manifest}).json()
        if type(value) is not int:
            raise RuntimeError("Concurrent workspace update; retry after refresh")
        self.version, self.manifest = value, manifest


def seed():
    """Explicit one-time import; refuses to overwrite an existing cloud workspace."""
    store = SnapshotStore("case_priority_system", os.environ["SUPABASE_URL"],
                          os.environ.get("SUPABASE_SECRET_KEY") or os.environ["SUPABASE_SERVICE_ROLE_KEY"])
    version, files = store.read_head()
    if version != 0 or files:
        raise RuntimeError("Cloud workspace already initialized; import refused")
    store.version, store.manifest = version, files
    # Import a staging copy; never alter the running local workspace.
    with tempfile.TemporaryDirectory() as temporary:
        staging = Path(temporary)
        originals = {}
        for path in store.files():
            with path.open("rb") as source:
                originals[path] = hashlib.file_digest(source, "sha256").hexdigest()
            target = staging / path.relative_to(store.root)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)
        for path in (staging / "cases").glob("*.json"):
            value = json.loads(path.read_bytes())
            for doc in value.get("documents", []):
                name = doc.get("path", "").replace("\\", "/")
                if not name.startswith("case_priority_system/case_documents/") or not Path(name).is_file():
                    raise ValueError(f"Missing or unsupported document path in {path.name}; import refused")
                doc["path"] = name

            def normalize_paths(item):
                if isinstance(item, dict):
                    return {k: normalize_paths(v) for k, v in item.items()}
                if isinstance(item, list):
                    return [normalize_paths(v) for v in item]
                if isinstance(item, str) and item.replace("\\", "/").startswith("case_priority_system/"):
                    return item.replace("\\", "/")
                return item

            path.write_text(json.dumps(normalize_paths(value), ensure_ascii=False, indent=2), encoding="utf-8")
        for path, digest in originals.items():
            with path.open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != digest:
                    raise RuntimeError("Local workspace changed during import; pause local edits and retry")
        if set(originals) != set(store.files()):
            raise RuntimeError("Local workspace changed during import; pause local edits and retry")
        store.root = staging
        store.commit()
    print(f"Imported {len(store.manifest)} workspace files at version {store.version}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Import the local docket into an empty cloud workspace")
    parser.add_argument("--env-file", help="Ignored server-only credentials file; values are never printed")
    args = parser.parse_args()
    if args.env_file:
        for line in Path(args.env_file).read_text(encoding="utf-8-sig").splitlines():
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            name, separator, value = line.partition("=")
            name = name.strip()
            if not separator or name not in {"SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"}:
                raise ValueError("Unsupported cloud credentials entry")
            os.environ[name] = value.strip().strip('"').strip("'")
    seed()
