"""Cloud release checks without credentials, live cases or generated reports."""
import ast
from contextlib import ExitStack
import io
import json
import os
from pathlib import Path
import shlex
import tempfile
import time
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
import pymupdf

from case_priority_system import app as module, workspace_auth
from case_priority_system.cloud_app import CloudWorkspace
from case_priority_system.scripts.case_manager import CaseManager


class CloudPackagingTests(unittest.TestCase):
    def test_image_includes_relative_runtime_imports(self):
        supplied = set()
        for line in Path("deploy/Dockerfile.api").read_text(encoding="utf-8").splitlines():
            if not line.startswith("COPY "):
                continue
            parts = shlex.split(line)[1:]
            for source in parts[:-1]:
                if source.endswith(".py") and parts[-1] == "/app/case_priority_system/":
                    supplied.add(Path(source).stem)
        for name in ("app", "cloud_app", "local_bridge"):
            tree = ast.parse(Path(f"case_priority_system/{name}.py").read_text(encoding="utf-8-sig"))
            for node in ast.walk(tree):
                if isinstance(node, ast.ImportFrom) and node.level == 1:
                    dependencies = [node.module.split(".")[0]] if node.module else [alias.name for alias in node.names]
                    for dependency in dependencies:
                        with self.subTest(module=name, dependency=dependency):
                            self.assertIn(dependency, supplied)


class CloudReadinessTests(unittest.IsolatedAsyncioTestCase):
    @patch.dict(os.environ, RENDER_GIT_COMMIT="release-fixture")
    async def test_readiness_identifies_revision_and_extraction_contract(self):
        cloud = CloudWorkspace(Mock(), Mock())
        events = []

        async def send(event):
            events.append(event)

        for ready, status in ((False, 503), (True, 200)):
            cloud.ready = ready
            events.clear()
            await cloud({"type": "http", "path": "/healthz"}, None, send)
            self.assertEqual(events[0]["status"], status)
            payload = json.loads(events[1]["body"])
            self.assertEqual(payload["revision"], "release-fixture")
            self.assertEqual(payload["api_contract"]["precomputed_extractions"], 1)


class PrecomputedExtractionTests(unittest.TestCase):
    def test_cloud_creation_retains_pc_summary_and_uses_server_priority(self):
        summary = "Ravi reports an assault by Mohan. Ravi asks for protection and investigation."
        with tempfile.TemporaryDirectory() as directory, ExitStack() as stack:
            manager = CaseManager(str(Path(directory) / "cases"), str(Path(directory) / "documents"))
            stack.enter_context(patch.dict(os.environ, ANAVAYA_DEPLOYMENT="cloud", ANAVAYA_USE_LLM="0"))
            stack.enter_context(patch.object(module, "case_manager", manager))
            stack.enter_context(patch.object(module, "_append_case_documents_to_excel"))
            stack.enter_context(patch.object(workspace_auth, "verify_token", return_value=int(time.time()) + 600))
            stack.enter_context(patch("case_priority_system.scripts.inference_pipeline.call_ollama_api", side_effect=AssertionError("Cloud must not call Ollama")))
            predict = stack.enter_context(patch("case_priority_system.scripts.inference_pipeline.predict_priority", return_value="High"))
            stack.enter_context(patch("case_priority_system.scripts.inference_pipeline.build_decision_path_graph", return_value=("", "")))
            stack.enter_context(patch("case_priority_system.scripts.generate_case_report.save_case_report", return_value=""))
            stack.enter_context(patch("case_priority_system.scripts.whole_case_report.save_whole_case_report", return_value=""))
            with pymupdf.open() as pdf:
                page = pdf.new_page()
                page.insert_text((72, 72), summary)
                data = pdf.tobytes()
            response = TestClient(module.app).post("/api/cases", headers={"Authorization": "Bearer fixture"},
                files={"fir_file": ("fixture.pdf", io.BytesIO(data), "application/pdf")},
                data={"case_title": "Synthetic cloud extraction test", "extraction_mode": "local_llm",
                      "precomputed_features": json.dumps({"plain_summary": summary, "main_parties": "Ravi, Mohan", "crime_type": "Violent", "severity": "Major", "vulnerability": "Medium", "influence": "Low", "priority": "Low"}),
                      "precomputed_meta": json.dumps({"used_llm": True, "extraction_mode": "local_llm", "model": "fixture-local-model"})})
            self.assertEqual(response.status_code, 200, response.text)
            result = response.json()
            case = manager.get_case(result["case_id"])
            self.assertEqual(case.documents[0].analysis["plain_summary"], summary)
            self.assertEqual(case.documents[0].analysis["_extraction_mode"], "local_llm")
            self.assertEqual(result["case_level"]["summary_mode"], "local_llm")
            self.assertEqual(case.documents[0].priority, "High")
            self.assertEqual(result["aggregate_priority"], "High")
            self.assertGreaterEqual(predict.call_count, 2)
