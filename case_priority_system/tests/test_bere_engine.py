"""Comprehensive test & benchmark evaluation suite for BERE (Bail Eligibility & Recommendation Engine).

Validates:
- All 16 reference legal scenarios in tests/fixtures/bere_reference_cases.json
- BNSS vs CrPC transitions (s.531(2)(a)), state s.438 legacy alerts, UAPA K.A. Najeeb,
  NDPS s.36A(4) extensions, JJ Act s.12 override, Rakesh Kumar Paul, Uday Mohanlal Acharya,
  BNSS s.479(1)-(3) 1/3 vs 1/2 & s.479(2) bars, Priya Indoria interstate transit bail
- Deterministic reproducibility, ethical non-discrimination safeguards, and CART decoupling
- Real FastAPI API routes (/bail-intelligence, /recompute, /corrections, /bail-report.pdf)
- Quantitative benchmark evaluation metrics (Precision, Recall, F1, Latency, Abstention)
"""

from __future__ import annotations

from datetime import date
import json
import os
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import fitz

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from fastapi import HTTPException  # noqa: E402
from case_priority_system.app import (  # noqa: E402
    BailCorrectionItem,
    BailCorrectionsRequest,
    app,
    get_case_bail_intelligence,
    get_case_bail_report_pdf,
    get_case_insights,
    recompute_case_bail_intelligence,
    update_case_bail_corrections,
)
from case_priority_system.scripts.bere.detention_calculator import (  # noqa: E402
    calculate_detention_analysis,
)
from case_priority_system.scripts.bere.extractor import (  # noqa: E402
    extract_case_bail_parameters,
)
from case_priority_system.scripts.bere.rule_engine import (  # noqa: E402
    STATUS_CONDITIONALLY_APPLICABLE,
    STATUS_INSUFFICIENT_INFO,
    STATUS_JUDICIAL_CONSIDERATION,
    STATUS_LEGAL_VERIFICATION,
    STATUS_NOT_APPLICABLE,
    STATUS_STATUTORY_ENTITLEMENT,
    VALID_APPLICABILITY_STATUSES,
    evaluate_bail_pathways,
)
from case_priority_system.scripts.bere.service import (  # noqa: E402
    apply_bail_corrections,
    evaluate_case_bail,
    evaluate_parameters_dict,
)
from case_priority_system.scripts.case_manager import (  # noqa: E402
    Case,
    CaseDocument,
    CaseSession,
)
from case_priority_system.scripts.whole_case_report import (  # noqa: E402
    save_bail_report_pdf,
    save_whole_case_report,
)

FIXTURE_PATH = os.path.join(
    os.path.dirname(__file__), "fixtures", "bere_reference_cases.json"
)

POSITIVE_APPLICABLE_STATUSES = {
    STATUS_STATUTORY_ENTITLEMENT,
    STATUS_JUDICIAL_CONSIDERATION,
    STATUS_CONDITIONALLY_APPLICABLE,
}


class TestBEREEngineAndBenchmark(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(FIXTURE_PATH, "r", encoding="utf-8") as f:
            cls.reference_cases = json.load(f)

    def test_reference_cases_benchmark_and_metrics(self):
        """Evaluate all 16 curated Indian criminal law fixtures & compute genuine metrics."""
        tp = fp = fn = tn = 0
        exact_status_matches = 0
        total_pathways = 0
        statute_correct = 0
        statute_total = 0
        deadline_correct = 0
        deadline_total = 0
        citation_valid_pathways = 0
        explainable_pathways = 0
        latencies_ms = []

        for ref in self.reference_cases:
            eval_date = date.fromisoformat(ref["evaluation_date"])
            t0 = time.perf_counter()
            params = extract_case_bail_parameters(ref["documents"], use_llm=False)
            detention = calculate_detention_analysis(params, evaluation_date=eval_date)
            report = evaluate_bail_pathways(
                params,
                detention,
                case_id=ref["case_id"],
                evaluated_at="2026-12-10T00:00:00+00:00",
            )
            latencies_ms.append((time.perf_counter() - t0) * 1000.0)

            predicted = {p["pathway_key"]: p["status"] for p in report["pathways"]}
            expected = ref["expected_statuses"]

            for key, exp_status in expected.items():
                got_status = predicted[key]
                total_pathways += 1
                if got_status == exp_status:
                    exact_status_matches += 1
                else:
                    self.fail(
                        f"{ref['case_id']} pathway '{key}' expected '{exp_status}', got '{got_status}'. "
                        f"Reason: {next(p['reason'] for p in report['pathways'] if p['pathway_key'] == key)}"
                    )

                exp_pos = exp_status in POSITIVE_APPLICABLE_STATUSES
                got_pos = got_status in POSITIVE_APPLICABLE_STATUSES
                if exp_pos and got_pos:
                    tp += 1
                elif not exp_pos and got_pos:
                    fp += 1
                elif exp_pos and not got_pos:
                    fn += 1
                else:
                    tn += 1

            for pw in report["pathways"]:
                self.assertIn(pw["status"], VALID_APPLICABILITY_STATUSES)
                cites = pw.get("verified_citations") or []
                if cites and all(c.get("source_url") for c in cites):
                    citation_valid_pathways += 1
                if pw.get("reason") and pw.get("competent_authority") and pw.get("governing_section"):
                    explainable_pathways += 1

            statute_total += 1
            if detention["procedural_framework"]["applicable_code"].startswith(ref["expected_procedural_prefix"]):
                statute_correct += 1

            deadline_total += 1
            if detention["effective_investigation_deadline_days"] == ref["expected_deadline_days"]:
                deadline_correct += 1

            self.assertEqual(statute_correct, statute_total, f"Statute mismatch on {ref['case_id']}")
            self.assertEqual(deadline_correct, deadline_total, f"Deadline mismatch on {ref['case_id']}")

        precision = tp / (tp + fp) if (tp + fp) else 1.0
        recall = tp / (tp + fn) if (tp + fn) else 1.0
        f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 1.0
        exact_acc = exact_status_matches / total_pathways
        citation_acc = citation_valid_pathways / total_pathways
        explainability_rate = explainable_pathways / total_pathways
        false_eligibility_rate = fp / (fp + tn) if (fp + tn) else 0.0
        false_non_applicability_rate = fn / (tp + fn) if (tp + fn) else 0.0
        avg_latency_ms = sum(latencies_ms) / len(latencies_ms)

        print(
            f"\n[BERE Benchmark Metrics | N={len(self.reference_cases)} cases | {total_pathways} pathways]\n"
            f"  Multi-label Precision={precision:.4f}, Recall={recall:.4f}, F1={f1:.4f}\n"
            f"  Exact 6-Status Accuracy={exact_acc:.4f}, Statutory Mapping={statute_correct}/{statute_total}, "
            f"Detention Calc={deadline_correct}/{deadline_total}\n"
            f"  Citation Correctness={citation_acc:.4f}, Explainability={explainability_rate:.4f}\n"
            f"  False Eligibility={false_eligibility_rate:.4f}, False Non-Applicability={false_non_applicability_rate:.4f}\n"
            f"  Avg Latency={avg_latency_ms:.3f} ms/case"
        )

        self.assertGreaterEqual(f1, 0.99)
        self.assertEqual(exact_acc, 1.0)
        self.assertEqual(citation_acc, 1.0)
        self.assertEqual(explainability_rate, 1.0)
        self.assertEqual(false_eligibility_rate, 0.0)
        self.assertEqual(false_non_applicability_rate, 0.0)

    def test_special_provisions_and_nuances(self):
        """Test UAPA K.A. Najeeb prolonged custody, NDPS s.36A(4) extension, Legacy CrPC s.438 alerts, and unverified arrest date."""
        # 1. UAPA prolonged custody >3 yrs (1200 days) engages K.A. Najeeb exception note
        uapa_rep = evaluate_parameters_dict(
            {
                "applicable_sections": ["UAPA s.18"],
                "special_statutes": ["UAPA"],
                "bailable_classification": "non_bailable",
                "custody_status": "in_custody",
                "fir_date": "2022-05-01",
                "first_remand_date": "2022-05-02",
                "charge_sheet_status": "filed",
                "charge_sheet_date": "2022-09-15",
                "statutory_extension_days": 90,
                "statutory_extension_verified": True,
                "life_or_death": True,
            },
            evaluation_date=date(2025, 10, 1),
        )
        reg = next(p for p in uapa_rep["pathways"] if p["pathway_key"] == "regular_bail")
        self.assertEqual(reg["status"], STATUS_CONDITIONALLY_APPLICABLE)
        self.assertTrue(any("K.A. Najeeb" in s for s in reg["eligibility_conditions"]["satisfied"]))
        self.assertEqual(uapa_rep["detention_analysis"]["effective_investigation_deadline_days"], 180)

        # 2. NDPS Commercial Quantity valid extension 180 -> 300 days
        ndps_rep = evaluate_parameters_dict(
            {
                "applicable_sections": ["NDPS s.22"],
                "special_statutes": ["NDPS"],
                "ndps_quantity_category": "commercial",
                "bailable_classification": "non_bailable",
                "custody_status": "in_custody",
                "fir_date": "2025-01-01",
                "first_remand_date": "2025-01-02",
                "charge_sheet_status": "not_filed",
                "statutory_extension_days": 120,
                "statutory_extension_verified": True,
            },
            evaluation_date=date(2025, 8, 1),  # 211 days elapsed < 300 extended ceiling
        )
        self.assertEqual(ndps_rep["detention_analysis"]["effective_investigation_deadline_days"], 300)
        db_ndps = next(p for p in ndps_rep["pathways"] if p["pathway_key"] == "default_bail")
        self.assertEqual(db_ndps["status"], STATUS_NOT_APPLICABLE)

        # 3. Legacy Uttar Pradesh pre-2024 CrPC s.438 alert triggers Legal Verification Required
        up_docs = [
            {
                "doc_id": "up1",
                "title": "UP_Pre2024_FIR.pdf",
                "text": "FIR dated 2023-06-15 registered in Uttar Pradesh u/s 302 IPC. Accused is not yet arrested and seeks anticipatory bail.",
            }
        ]
        up_params = extract_case_bail_parameters(up_docs)
        up_det = calculate_detention_analysis(up_params, evaluation_date=date(2025, 1, 1))
        up_rep = evaluate_bail_pathways(up_params, up_det, case_id="UP-PRE2024")
        ab_up = next(p for p in up_rep["pathways"] if p["pathway_key"] == "anticipatory_bail")
        self.assertEqual(ab_up["status"], STATUS_LEGAL_VERIFICATION)

        # 4. Bare arrest date without first_remand_date must NOT blindly trigger statutory entitlement
        arr_only = evaluate_parameters_dict(
            {
                "applicable_sections": ["BNS 318"],
                "bailable_classification": "non_bailable",
                "max_punishment_years": 7,
                "custody_status": "in_custody",
                "arrest_date": "2025-08-01",
                "first_remand_date": None,
                "charge_sheet_status": "not_filed",
            },
            evaluation_date=date(2025, 10, 15),
        )
        self.assertEqual(arr_only["detention_analysis"]["custody_basis"], "estimated_from_arrest_date")
        db_arr = next(p for p in arr_only["pathways"] if p["pathway_key"] == "default_bail")
        self.assertEqual(db_arr["status"], STATUS_LEGAL_VERIFICATION)

    def test_reproducibility_and_ethical_safeguards(self):
        """Identical inputs produce identical deterministic output; CHAKSHU & bias fields cannot alter outcomes."""
        base_case = Case(
            case_id="ANV-2099-0001",
            title="Test Ethical Isolation",
            created_at="2025-10-01T00:00:00",
            created_by="Tester",
            source="AUTO_ID",
            documents=[
                CaseDocument(
                    doc_id="doc1",
                    filename="FIR.pdf",
                    doc_type="FIR",
                    path="",
                    uploaded_at="2025-10-01T00:00:00",
                    analysis={
                        "text_excerpt": (
                            "FIR dated 2025-08-15 registered in Maharashtra u/s 318(4) BNS. "
                            "Accused is in judicial custody since first remand on 2025-08-16. Charge sheet not filed."
                        )
                    },
                )
            ],
            sessions=[
                CaseSession(
                    session_id="s1",
                    started_at="2025-09-01",
                    physio={"score": 12.0, "verdict": "High Stress", "gaze_avoidance": 19, "twitches": 14},
                )
            ],
        )

        fixed_ts = "2026-12-10T10:00:00+00:00"
        fixed_dt = date(2025, 10, 10)
        run1 = evaluate_case_bail(base_case, evaluation_date=fixed_dt, evaluated_at=fixed_ts)
        run2 = evaluate_case_bail(base_case, evaluation_date=fixed_dt, evaluated_at=fixed_ts)
        self.assertEqual(json.dumps(run1, sort_keys=True), json.dumps(run2, sort_keys=True))

        # Now inject severe CHAKSHU micro-tremors & demographic text unrelated to statutes
        biased_case = Case(
            case_id="ANV-2099-0001",
            title="Test Ethical Isolation",
            created_at="2025-10-01T00:00:00",
            created_by="Tester",
            source="AUTO_ID",
            documents=[
                CaseDocument(
                    doc_id="doc1",
                    filename="FIR.pdf",
                    doc_type="FIR",
                    path="",
                    uploaded_at="2025-10-01T00:00:00",
                    analysis={
                        "text_excerpt": (
                            "FIR dated 2025-08-15 registered in Maharashtra u/s 318(4) BNS. "
                            "Accused is in judicial custody since first remand on 2025-08-16. Charge sheet not filed. "
                            "Note: Facial gaze avoidance high, political figure background."
                        )
                    },
                )
            ],
            sessions=[
                CaseSession(
                    session_id="s1",
                    started_at="2025-09-01",
                    physio={"score": 99.0, "verdict": "Deceptive Tremor", "gaze_avoidance": 99},
                )
            ],
        )
        run_biased = evaluate_case_bail(biased_case, evaluation_date=fixed_dt, evaluated_at=fixed_ts)
        self.assertEqual(
            [(p["pathway_key"], p["status"]) for p in run1["pathways"]],
            [(p["pathway_key"], p["status"]) for p in run_biased["pathways"]],
        )

    def test_integrated_fir_extraction_victim_guard_and_cache_invalidation(self):
        """Regression tests for real docket FIR formats, victim clinical records, and stale cache invalidation."""
        fir_case = Case(
            case_id="ANV-2099-9992",
            title="State of Maharashtra v. Accused — Pediatric ICU Extortion",
            created_at="2026-10-15T00:00:00",
            created_by="Clerk",
            source="AUTO_ID",
            documents=[
                CaseDocument(
                    doc_id="p1",
                    filename="Exhibit_P01_FIR_CR_2026.pdf",
                    doc_type="FIR",
                    path="",
                    uploaded_at="2026-10-15T00:00:00",
                    analysis={
                        "text_excerpt": (
                            "FORM NO. IIF-I — INTEGRATED FIRST INFORMATION REPORT\n"
                            "MAHARASHTRA STATE POLICE • BANDRA DIVISION\n"
                            "Recorded under Section 173 Bharatiya Nagarik Suraksha Sanhita (BNSS), 2023\n"
                            "FIR No: 412/2026\nDate & Time: 14-OCT-2026 21:45 IST\n"
                            "Acts & Sections: BNS 140(2), 308(2),\n61(2) & IT Act Sec 66\n"
                            "Victim Master Aarav Sharma suffers from severe post-operative myocarditis."
                        )
                    },
                ),
                CaseDocument(
                    doc_id="p2",
                    filename="Exhibit_P02_Pediatric_ICU.pdf",
                    doc_type="Medical",
                    path="",
                    uploaded_at="2026-10-15T00:00:00",
                    analysis={
                        "text_excerpt": (
                            "EMERGENCY CLINICAL RECORD\n"
                            "Patient Name: Master Aarav Sharma\nWard / Bed: PICU Bed 04\n"
                            "Critical post-operative state following emergency surgery."
                        )
                    },
                ),
                CaseDocument(
                    doc_id="d1",
                    filename="Exhibit_D01_Defence.pdf",
                    doc_type="Other",
                    path="",
                    uploaded_at="2026-10-15T00:00:00",
                    analysis={
                        "text_excerpt": (
                            "Bar Council of Maharashtra & Goa: MAH/1089/2012\n"
                            "The Defence prays for immediate quashing of coercive warrants against accused."
                        )
                    },
                ),
            ],
            case_level={
                # Simulate stale cached engine version from earlier build
                "bail_intelligence": {"engine_version": "bere-engine-1.0.0+kb-1.1.0", "overview": {"applicable_count": 0}}
            },
        )
        rep = evaluate_case_bail(fir_case, evaluation_date=date(2026, 10, 20), evaluated_at="2026-10-20T10:00:00Z")
        ep = rep["extracted_parameters"]
        self.assertEqual(ep["fir_date"]["value"], "2026-10-14")
        self.assertIn("BNSS 2023", rep["overview"]["procedural_code"])
        self.assertEqual(ep["applicable_sections"]["value"], ["BNS 140(2)", "BNS 308(2)", "BNS 61(2)"])
        self.assertEqual(ep["fir_jurisdiction"]["value"], "Maharashtra")
        self.assertEqual(ep["custody_status"]["value"], "pre_arrest")
        self.assertTrue(ep["apprehension_of_arrest"]["value"])
        self.assertEqual(ep["medical_conditions"]["status"], "unknown")
        self.assertGreaterEqual(rep["overview"]["applicable_count"], 2)

        # Verify stale cached version is automatically invalidated by GET handler
        from case_priority_system.scripts.bere.rule_engine import BERE_ENGINE_VERSION
        with patch("case_priority_system.app.case_manager.get_case", return_value=fir_case), \
             patch("case_priority_system.app.case_manager._persist"):
            refreshed = get_case_bail_intelligence("ANV-2099-9992")
            self.assertEqual(refreshed["engine_version"], BERE_ENGINE_VERSION)
            self.assertGreaterEqual(refreshed["overview"]["applicable_count"], 2)


class TestBEREApiAndPdfIntegration(unittest.TestCase):
    def test_api_endpoints_corrections_and_pdf_export(self):
        # Verify all 4 BERE endpoints are registered cleanly under /api/ auth scope
        route_paths = {getattr(r, "path", "") for r in app.routes}
        self.assertIn("/api/cases/{case_id}/bail-intelligence", route_paths)
        self.assertIn("/api/cases/{case_id}/bail-intelligence/recompute", route_paths)
        self.assertIn("/api/cases/{case_id}/bail-intelligence/corrections", route_paths)
        self.assertIn("/api/cases/{case_id}/bail-report.pdf", route_paths)

        with tempfile.TemporaryDirectory() as tmpdir:
            sample_case = Case(
                case_id="ANV-2099-9991",
                title="BERE API Integration Matter",
                created_at="2026-01-01T00:00:00",
                created_by="Clerk",
                source="AUTO_ID",
                documents=[
                    CaseDocument(
                        doc_id="d1",
                        filename="FIR_Cheating.pdf",
                        doc_type="FIR",
                        path="",
                        uploaded_at="2026-01-01T00:00:00",
                        analysis={
                            "text_excerpt": (
                                "FIR dated 2025-09-01 in Delhi u/s 318(4) BNS. "
                                "Accused is in judicial custody. Charge sheet not filed."
                            )
                        },
                    )
                ],
            )

            with patch("case_priority_system.app.case_manager.get_case", return_value=sample_case), \
                 patch("case_priority_system.app.case_manager._persist"), \
                 patch("case_priority_system.scripts.whole_case_report.REPORTS_DIR", tmpdir):

                # 1. GET /bail-intelligence handler evaluates cleanly
                data = get_case_bail_intelligence("ANV-2099-9991")
                self.assertEqual(len(data["pathways"]), 8)
                db_pw = next(p for p in data["pathways"] if p["pathway_key"] == "default_bail")
                self.assertEqual(db_pw["status"], STATUS_INSUFFICIENT_INFO)

                # 2. POST /recompute handler refreshes cleanly
                recomputed = recompute_case_bail_intelligence("ANV-2099-9991")
                self.assertEqual(len(recomputed["pathways"]), 8)

                # 3. GET /case-insights includes bail_intelligence
                insights = get_case_insights("ANV-2099-9991")
                self.assertIn("bail_intelligence", insights)
                self.assertEqual(len(insights["bail_intelligence"]["pathways"]), 8)

                # 4. POST /corrections without supporting evidence raises HTTP 400
                with self.assertRaises(HTTPException) as ctx:
                    update_case_bail_corrections(
                        "ANV-2099-9991",
                        BailCorrectionsRequest(
                            updates=[BailCorrectionItem(parameter="first_remand_date", value="2025-09-02")]
                        ),
                    )
                self.assertEqual(ctx.exception.status_code, 400)

                # 5. POST /corrections with supporting document updates Default Bail entitlement!
                updated = update_case_bail_corrections(
                    "ANV-2099-9991",
                    BailCorrectionsRequest(
                        updates=[
                            BailCorrectionItem(
                                parameter="first_remand_date",
                                value="2025-09-02",
                                supporting_document="Certified First Remand Order Sheet",
                                supporting_text="Produced before MM Delhi and remanded on 02.09.2025",
                            )
                        ],
                        editor="Hon. Duty Magistrate",
                    ),
                )
                self.assertTrue(len(updated.get("correction_history", [])) >= 1)
                self.assertEqual(updated["extracted_parameters"]["first_remand_date"]["status"], "extracted")

                # 6. GET /bail-report.pdf & whole-case PDF with Section XIV
                file_resp = get_case_bail_report_pdf("ANV-2099-9991")
                self.assertEqual(file_resp.media_type, "application/pdf")
                self.assertTrue(os.path.exists(file_resp.path))
                with fitz.open(file_resp.path) as pdf_doc:
                    self.assertGreaterEqual(len(pdf_doc), 1)
                    full_text = "\n".join(p.get_text("text") for p in pdf_doc)
                    self.assertIn("Bail Applicability Report", full_text)
                    self.assertIn("Multi-Label Bail Applicability Matrix", full_text)

                whole_pdf_path = save_whole_case_report(
                    sample_case.case_id,
                    sample_case.title,
                    {"case_category": "Economic", "crime_type": "Non-Violent", "severity": "Moderate"},
                    "Medium",
                    {"constitutional_rights_engaged": [], "state_duty_analysis": "Standard"},
                    reports_dir=tmpdir,
                    bail_intelligence=updated,
                )
                with fitz.open(whole_pdf_path) as wdoc:
                    w_text = "\n".join(p.get_text("text") for p in wdoc)
                    self.assertIn("Bail Intelligence", w_text)


if __name__ == "__main__":
    unittest.main()
