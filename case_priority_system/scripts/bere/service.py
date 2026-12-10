"""Service orchestration layer for BERE (Bail Eligibility & Recommendation Engine).

Collects document texts & analysis metadata from an ANAVAYA Case object (or raw
document list), preserves human corrections inside `case.case_level['bail_corrections']`,
runs evidence extraction -> detention calculator -> deterministic rule engine,
and returns reproducible, evidence-backed Bail Intelligence reports.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
import os
from typing import Any, Optional

from case_priority_system.scripts.bere.detention_calculator import calculate_detention_analysis
from case_priority_system.scripts.bere.extractor import extract_case_bail_parameters
from case_priority_system.scripts.bere.rule_engine import (
    BERE_ENGINE_VERSION,
    evaluate_bail_pathways,
)

MAX_DOC_CHARS = 18000


def _read_document_text_fallback(path: str) -> str:
    """Safely extract plain text from a persisted case document path when needed."""
    if not path or not os.path.isfile(path):
        return ""
    ext = os.path.splitext(path)[1].lower()
    if ext in {".txt", ".md", ".csv", ".json", ".log"}:
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as f:
                return f.read(MAX_DOC_CHARS)
        except Exception:
            return ""
    if ext == ".pdf":
        try:
            import fitz  # PyMuPDF already used in ANAVAYA

            chunks: list[str] = []
            total = 0
            with fitz.open(path) as doc:
                for page in doc:
                    txt = page.get_text("text") or ""
                    if txt:
                        chunks.append(txt)
                        total += len(txt)
                        if total >= MAX_DOC_CHARS:
                            break
            return "\n".join(chunks)[:MAX_DOC_CHARS]
        except Exception:
            return ""
    return ""


def _collect_case_doc_payloads(case: Any) -> list[dict[str, Any]]:
    payloads: list[dict[str, Any]] = []
    for d in getattr(case, "documents", []) or []:
        analysis = getattr(d, "analysis", None) or {}
        text = str(
            analysis.get("full_text")
            or analysis.get("extracted_text")
            or analysis.get("text_excerpt")
            or analysis.get("ocr_text")
            or ""
        ).strip()
        if not text:
            text = _read_document_text_fallback(getattr(d, "path", "") or "")
        payloads.append({
            "doc_id": getattr(d, "doc_id", None),
            "title": getattr(d, "filename", None) or getattr(d, "doc_id", "Document"),
            "doc_type": getattr(d, "doc_type", "Other"),
            "text": text[:MAX_DOC_CHARS],
            "analysis": analysis,
        })

    # Fallback: if a case has whole-case summary/narrative but minimal document excerpts
    case_level = getattr(case, "case_level", None) or {}
    merged = case_level.get("merged_features") or {}
    if not any(p["text"] for p in payloads) and merged.get("plain_summary"):
        payloads.append({
            "doc_id": "case_summary",
            "title": getattr(case, "title", "Case Record"),
            "doc_type": "Merged Summary",
            "text": str(merged.get("plain_summary") or ""),
            "analysis": merged,
        })
    return payloads


def evaluate_parameters_dict(
    raw_params: dict[str, Any],
    case_id: str = "SYNTHETIC-TEST",
    evaluation_date: Optional[date] = None,
    evaluated_at: Optional[str] = None,
) -> dict[str, Any]:
    """Direct deterministic evaluation helper from pre-structured parameter values (for testing & rule verification)."""
    wrapped: dict[str, dict[str, Any]] = {}
    for k, v in raw_params.items():
        if isinstance(v, dict) and "status" in v and "value" in v:
            wrapped[k] = v
        else:
            wrapped[k] = {
                "label": k.replace("_", " ").title(),
                "value": v,
                "status": "unknown" if v is None else "extracted",
                "source_document": "Structured Input" if v is not None else None,
                "supporting_text": f"Provided value: {v}" if v is not None else None,
                "extracted_by": "direct_parameter_input" if v is not None else None,
                "values_by_document": [],
            }
    detention = calculate_detention_analysis(wrapped, evaluation_date=evaluation_date)
    report = evaluate_bail_pathways(
        wrapped,
        detention,
        case_id=case_id,
        evaluated_at=evaluated_at,
    )
    return report


def evaluate_case_bail(
    case: Any,
    corrections: Optional[dict[str, Any]] = None,
    use_llm: bool = False,
    evaluation_date: Optional[date] = None,
    evaluated_at: Optional[str] = None,
) -> dict[str, Any]:
    """Run full BERE pipeline on an ANAVAYA Case object."""
    case_level = getattr(case, "case_level", None) or {}
    active_corrections = (
        corrections
        if corrections is not None
        else (case_level.get("bail_corrections") or {})
    )
    docs = _collect_case_doc_payloads(case)
    params = extract_case_bail_parameters(
        docs,
        corrections=active_corrections,
        use_llm=use_llm,
    )
    detention = calculate_detention_analysis(params, evaluation_date=evaluation_date)
    report = evaluate_bail_pathways(
        params,
        detention,
        case_id=getattr(case, "case_id", "CASE"),
        evaluated_at=evaluated_at,
    )
    report["case_identification"] = {
        "case_id": getattr(case, "case_id", None),
        "title": getattr(case, "title", None),
        "created_at": getattr(case, "created_at", None),
        "document_count": len(docs),
        "documents_inspected": [d["title"] for d in docs],
        "human_corrections_count": len(active_corrections),
    }
    report["human_corrections"] = active_corrections
    return report


def apply_bail_corrections(
    case: Any,
    updates: list[dict[str, Any]],
    editor: str = "Judicial Officer",
    use_llm: bool = False,
    evaluation_date: Optional[date] = None,
) -> dict[str, Any]:
    """Validate, record with supporting evidence, and recompute BERE report after authorized corrections."""
    if not isinstance(case.case_level, dict):
        case.case_level = {}
    existing = dict(case.case_level.get("bail_corrections") or {})
    now_iso = datetime.now(timezone.utc).isoformat()

    history = list(case.case_level.get("bail_correction_history") or [])
    for item in updates:
        if not isinstance(item, dict):
            continue
        param = str(item.get("parameter") or "").strip()
        if not param:
            continue
        val = item.get("value")
        doc_ref = str(item.get("supporting_document") or "").strip()
        note = str(item.get("supporting_text") or "").strip()
        if not doc_ref and not note:
            raise ValueError(f"Supporting document reference or evidence note is required for '{param}'.")
        record = {
            "parameter": param,
            "value": val,
            "supporting_document": doc_ref or "Judicial Officer Verification",
            "supporting_text": note or "Verified on judicial record",
            "updated_by": editor,
            "updated_at": now_iso,
        }
        existing[param] = record
        history.append(record)

    case.case_level["bail_corrections"] = existing
    case.case_level["bail_correction_history"] = history
    report = evaluate_case_bail(
        case,
        corrections=existing,
        use_llm=use_llm,
        evaluation_date=evaluation_date,
    )
    report["correction_history"] = history
    case.case_level["bail_intelligence"] = report
    return report
