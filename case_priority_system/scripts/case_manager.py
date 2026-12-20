"""
Case-centric registry for the Anavaya "Create New Case" workflow.

A Case groups multiple documents (FIR, reports, statements, ...) under one
system-assigned case id. Every document is run through the existing Anavaya
pipeline (feature extraction -> decision tree priority -> constitutional
analysis -> PDF report), and the case exposes an *aggregate* priority with a
per-document breakdown (highest document priority wins, safety-first).

The manager also stores Chakshu (lie-detection) sessions: the speech-to-text
transcript, the physiological summary, and the hybrid fact-check report
produced by fact_checker.py.

The case's own verdict is the WHOLE-CASE analysis (``Case.case_level``): the
per-document features are merged deterministically and the Decision Tree runs
ONCE on the combined evidence — see scripts/whole_case_analysis.py.
``aggregate_priority`` (highest document wins) is kept for backwards
compatibility with the dashboard feed and courtroom context.

Design mirrors scripts/courtroom_manager.py: framework-agnostic, thread-safe,
persisted as one JSON file per case under case_priority_system/cases/, with
uploaded PDFs stored under case_priority_system/case_documents/{case_id}/.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import threading
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Optional

CASES_DIR = "case_priority_system/cases"
DOCUMENTS_DIR = "case_priority_system/case_documents"
INDEX_PATH = os.path.join(CASES_DIR, "_index.json")

# Document types a user may tag an uploaded file with.
DOC_TYPES = ("FIR", "Police Report", "Medical", "Statement", "Other")

# Highest-wins ordering used by the aggregate priority.
PRIORITY_RANK = {"High": 3, "Medium": 2, "Low": 1}

# Case ids are always system-assigned in the ANV-YYYY-NNNN format. Every
# public entry point validates against this before touching the filesystem
# (defence-in-depth against path traversal via the URL).
CASE_ID_RE = re.compile(r"^ANV-\d{4}-\d{4}$")

# How much document text we keep for fact-checking evidence.
TEXT_EXCERPT_CHARS = 12000


def _now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


@dataclass
class CaseDocument:
    """One uploaded evidence file attached to a case."""

    doc_id: str
    filename: str
    doc_type: str
    path: str
    uploaded_at: str
    # Filled by analyze_document(): extracted features + text_excerpt.
    analysis: dict = field(default_factory=dict)
    priority: Optional[str] = None
    decision_report: str = ""

    def to_dict(self) -> dict:
        d = asdict(self)
        return d


@dataclass
class CaseSession:
    """One Chakshu (lie-detection) session attached to a case."""

    session_id: str
    started_at: str
    physio: dict = field(default_factory=dict)
    transcript: list = field(default_factory=list)
    fact_check: Optional[dict] = None

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class Case:
    """A single case entity grouping documents, sessions and a fact-check."""

    case_id: str
    title: str
    created_at: str
    created_by: str
    source: str
    documents: list[CaseDocument] = field(default_factory=list)
    aggregate_priority: Optional[str] = None
    aggregate_rationale: str = ""
    # Whole-case analysis: the Decision Tree run ONCE on features merged
    # deterministically from ALL analysed documents (see
    # scripts/whole_case_analysis.py). This — not the highest document — is
    # the case's own verdict.
    case_level: dict = field(default_factory=dict)
    sessions: list[CaseSession] = field(default_factory=list)
    auto_title: Optional[bool] = None
    title_for_analysis: Optional[str] = None

    # ---- helpers -----------------------------------------------------

    def get_document(self, doc_id: str) -> Optional[CaseDocument]:
        for d in self.documents:
            if d.doc_id == doc_id:
                return d
        return None

    def to_dict(self) -> dict:
        return asdict(self)

    def summary(self) -> dict:
        """Lightweight view for the sidebar registry (no heavy analysis)."""
        return {
            "case_id": self.case_id,
            "title": self.title,
            "created_at": self.created_at,
            "created_by": self.created_by,
            "source": self.source,
            "aggregate_priority": self.aggregate_priority,
            "case_level_priority": (self.case_level or {}).get("priority"),
            "document_count": len(self.documents),
            "session_count": len(self.sessions),
            "documents": [
                {
                    "doc_id": d.doc_id,
                    "filename": d.filename,
                    "doc_type": d.doc_type,
                    "uploaded_at": d.uploaded_at,
                    "priority": d.priority,
                    "decision_report": d.decision_report,
                }
                for d in self.documents
            ],
        }


def _placeholder_title(title: str) -> bool:
    name = os.path.splitext((title or "").strip())[0] if re.search(
        r"\.(pdf|jpe?g|png|webp|bmp|tiff)$", title or "", re.I
    ) else (title or "").strip()
    return bool(re.fullmatch(
        r"(?:untitled(?: case)?(?: ANV-\d{4}-\d+)?|(?:e|doc(?:ument)?|exhibit|fir|case)?[ _-]*\d*|unknown|test|n/?a)",
        name, re.I,
    ))


class CaseManager:
    """Thread-safe registry of cases with disk persistence."""

    def __init__(self, cases_dir: str = CASES_DIR, documents_dir: str = DOCUMENTS_DIR):
        self.cases_dir = cases_dir
        self.documents_dir = documents_dir
        self._cases: dict[str, Case] = {}
        self._lock = threading.Lock()
        self._index_file = os.path.join(self.cases_dir, "_index.json")
        self._index_cache: dict = {"mtime": 0.0, "index": {}}
        os.makedirs(self.cases_dir, exist_ok=True)
        os.makedirs(self.documents_dir, exist_ok=True)

    # ---- case lifecycle ----------------------------------------------

    def create_case(self, title: str = "", created_by: str = "", source: str = "AUTO_ID", case_id: Optional[str] = None,
                    *, auto_title: Optional[bool] = None) -> Case:
        """Create an empty case. The case id is system-assigned or specified."""
        if case_id:
            if not self.valid_case_id(case_id):
                raise ValueError(f"Invalid case_id format: {case_id}")
            try:
                parts = case_id.split("-")
                if len(parts) == 3:
                    seq_num = int(parts[2])
                    with self._lock:
                        index_data = self._load_index()
                        if seq_num >= int(index_data.get("next_seq", 0)):
                            index_data["next_seq"] = seq_num
                            self._save_index(index_data)
            except Exception:
                pass
        else:
            case_id = self._new_case_id()
        case = Case(
            case_id=case_id,
            title=(title or "").strip() or f"Untitled Case {case_id}",
            created_at=_now_iso(),
            created_by=(created_by or "").strip() or "Officer",
            source=source if source in ("FIR_UPLOADED", "AUTO_ID") else "AUTO_ID",
            auto_title=_placeholder_title(title) if auto_title is None else auto_title,
        )
        with self._lock:
            if case_id in self._cases or os.path.exists(os.path.join(self.cases_dir, f"{case_id}.json")):
                raise ValueError(f"Case {case_id} already exists.")
            self._cases[case_id] = case
            self._persist(case)
        return case

    @staticmethod
    def valid_case_id(case_id: str) -> bool:
        """True when case_id matches the system-assigned format."""
        return bool(case_id) and bool(CASE_ID_RE.fullmatch(case_id))

    def get_case(self, case_id: str) -> Optional[Case]:
        """Active case by id, falling back to disk (survives restarts)."""
        if not self.valid_case_id(case_id):
            return None
        with self._lock:
            if case_id in self._cases:
                return self._cases[case_id]
        case = self._load(case_id)
        if case is not None:
            with self._lock:
                self._cases[case_id] = case
        return case

    def list_cases(self) -> list[dict]:
        """All cases: in memory plus any persisted on disk. Newest first."""
        with self._lock:
            seen: set[str] = set(self._cases.keys())
            out: list[dict] = [case.summary() for case in self._cases.values()]
            if os.path.isdir(self.cases_dir):
                for fname in os.listdir(self.cases_dir):
                    if not fname.endswith(".json") or fname == "_index.json":
                        continue
                    case_id = fname[:-5]
                    if case_id in seen:
                        continue
                    case = self._load(case_id)
                    if case is not None:
                        self._cases[case_id] = case
                        out.append(case.summary())
                        seen.add(case_id)
        out.sort(key=lambda c: c["created_at"], reverse=True)
        return out

    # ---- documents ---------------------------------------------------

    def add_document(self, case_id: str, file_obj, doc_type: str = "Other", filename: str | None = None) -> CaseDocument:
        """Save an uploaded file onto disk and attach it to the case.

        file_obj must expose .read() (e.g. an UploadFile). Raises ValueError
        when the case is missing or the file cannot be stored.
        """
        case = self.get_case(case_id)
        if case is None:
            raise ValueError(f"Case {case_id} not found.")
        if doc_type not in DOC_TYPES:
            doc_type = "Other"
        filename = os.path.basename(filename or getattr(file_obj, "name", "") or "document.pdf")
        safe_name = re.sub(r"[^A-Za-z0-9_.\-]+", "_", filename)[:80] or "document.pdf"

        doc_id = _new_id("d")
        case_dir = os.path.join(self.documents_dir, case_id)
        os.makedirs(case_dir, exist_ok=True)
        path = os.path.join(case_dir, f"{doc_id}_{safe_name}")

        data = file_obj.read()
        if not data:
            raise ValueError("Uploaded file is empty.")
        with open(path, "wb") as out:
            out.write(data)

        doc = CaseDocument(
            doc_id=doc_id,
            filename=filename,
            doc_type=doc_type,
            path=path,
            uploaded_at=_now_iso(),
        )
        with self._lock:
            case.documents.append(doc)
            self._persist(case)
        return doc

    def delete_document(self, case_id: str, doc_id: str) -> CaseDocument:
        """Remove a document from a case and delete its file from disk.

        Returns the removed CaseDocument on success. Raises ValueError if
        the case or document is not found. The caller should follow up with
        ``refresh_aggregate()`` to recompute the case priority.

        When the last document is removed the case is automatically deleted
        (its JSON + on-disk evidence directory are cleaned up) — there is no
        point in keeping an empty case around.
        """
        case = self.get_case(case_id)
        if case is None:
            raise ValueError(f"Case {case_id} not found.")
        doc = case.get_document(doc_id)
        if doc is None:
            raise ValueError(f"Document {doc_id} not found.")
        with self._lock:
            case.documents = [d for d in case.documents if d.doc_id != doc_id]
            self._persist(case)
        # Best-effort file removal (don't crash if already gone).
        try:
            if doc.path and os.path.exists(doc.path):
                os.remove(doc.path)
        except OSError:
            pass
        # Auto-delete the case when the last document goes away.
        if not case.documents:
            self.delete_case(case_id)
            return doc
        return doc

    def delete_case(self, case_id: str) -> Case:
        """Permanently remove a case: JSON registry, evidence directory, sessions.

        Raises ValueError when the case is not found. After this call the case
        no longer exists in memory or on disk.
        """
        case = self.get_case(case_id)
        if case is None:
            raise ValueError(f"Case {case_id} not found.")
        with self._lock:
            self._cases.pop(case_id, None)
        # Remove the persisted JSON.
        try:
            case_path = os.path.join(self.cases_dir, f"{case_id}.json")
            if os.path.exists(case_path):
                os.remove(case_path)
        except OSError:
            pass
        # Remove every uploaded document file + its directory.
        case_dir = os.path.join(self.documents_dir, case_id)
        if os.path.isdir(case_dir):
            for doc in case.documents:
                try:
                    if doc.path and os.path.exists(doc.path):
                        os.remove(doc.path)
                except OSError:
                    pass
            try:
                os.rmdir(case_dir)
            except OSError:
                pass  # directory not empty (shouldn't happen, but be safe)
        return case

    def analyze_document(
        self,
        case: Case,
        doc: CaseDocument,
        model_data=None,
        precomputed_features: Optional[dict] = None,
        extraction_mode: str = "auto",
        extraction_meta: Optional[dict] = None,
    ) -> CaseDocument:
        """Run one document through the full Anavaya pipeline.

        Mirrors app.upload_case steps: text -> features -> priority ->
        decision path -> constitutional analysis -> PDF report. The result is
        stored on the document record (features + text_excerpt) and persisted.
        When `precomputed_features` are supplied from the user's connected local
        GPU server, they are normalized and tuned against the server's document
        text, and priority is ALWAYS assigned by the server Decision Tree.
        """
        from case_priority_system.scripts.inference_pipeline import (
            extract_text_from_pdf,
            fast_extract_features,
            call_ollama_api,
            llm_extraction_enabled,
            normalize_llm_data,
            tune_case_features,
            predict_priority,
            build_decision_path_graph,
            load_model,
            OLLAMA_MODEL,
        )
        from case_priority_system.scripts.constitutional_analysis import (
            get_comprehensive_constitutional_analysis,
        )

        # Extract text: PDFs via PyMuPDF, images via the Qwen2.5-VL vision model.
        _IMAGE_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tiff')
        is_image = doc.filename.lower().endswith(_IMAGE_EXTS)
        extraction_model = None
        if is_image:
            try:
                from case_priority_system.scripts.image_ocr import (
                    extract_text_from_image,
                    no_text_message,
                    extraction_model as _extraction_model,
                )
            except ImportError:
                from scripts.image_ocr import (  # type: ignore
                    extract_text_from_image,
                    no_text_message,
                    extraction_model as _extraction_model,
                )
            text = extract_text_from_image(doc.path)
            extraction_model = _extraction_model(True)
            if not text.strip():
                raise ValueError(no_text_message(doc.filename))
        else:
            text = extract_text_from_pdf(doc.path)
            if not text.strip():
                raise ValueError(
                    f"'{doc.filename}' contains no extractable text. "
                    "Ensure it is a searchable (not scanned) PDF."
                )

        # Same GPU/LLM mode as the web upload path: when an NVIDIA GPU is
        # present (or ANAVAYA_USE_LLM=1), extract features with the local
        # Ollama LLM running on the GPU; otherwise fall back to the fast
        # deterministic rule-based extractor.
        #
        # For images the vision model is already resident in VRAM from the OCR
        # step, so reuse it for extraction rather than paying a model swap on
        # a 4 GB GPU. It is a full Qwen2.5 text model with a vision encoder.
        features = None
        used_mode = "rule_based_cloud" if os.getenv("ANAVAYA_DEPLOYMENT") == "cloud" else "rule_based_fallback"
        used_model = ""
        if isinstance(precomputed_features, dict) and precomputed_features:
            features = normalize_llm_data(precomputed_features)
            meta = extraction_meta if isinstance(extraction_meta, dict) else {}
            used_mode = str(meta.get("extraction_mode") or "local_llm")
            used_model = str(meta.get("model") or OLLAMA_MODEL)
        elif extraction_mode not in ("rule_based", "cloud_fast") and llm_extraction_enabled():
            features = call_ollama_api(text, model=extraction_model)
            if features:
                used_mode = "local_llm"
                used_model = str(extraction_model or OLLAMA_MODEL)
        if not features:
            features = fast_extract_features(text, doc.filename)
            if extraction_mode in ("rule_based", "cloud_fast"):
                used_mode = "rule_based_cloud" if os.getenv("ANAVAYA_DEPLOYMENT") == "cloud" else "rule_based"
        features = tune_case_features(features, text)
        features["_extraction_mode"] = used_mode
        if used_model:
            features["_extraction_model"] = used_model
        if model_data is None:
            model_data = load_model()

        model_text = f"{features.get('plain_summary', '')} {features.get('main_parties', '')}"
        priority = predict_priority(model_data, features, model_text)
        decision_report, _ = build_decision_path_graph(
            model_data, features, model_text, f"{case.case_id}_{doc.doc_id}_{doc.filename}", priority
        )

        # Constitutional analysis (deterministic, no LLM).
        analysis = get_comprehensive_constitutional_analysis(features, priority)

        # PDF report (fast path, no LLM) so the officer can download it.
        report_pdf = ""
        try:
            from case_priority_system.scripts.generate_case_report import save_case_report
            report_pdf = save_case_report(f"{case.case_id}_{doc.doc_id}_{doc.filename}", features, priority, analysis)
        except Exception as e:
            print(f"Case {case.case_id} report generation failed (non-fatal): {e}")

        self.attach_analysis(
            case.case_id, doc.doc_id,
            analysis=features,
            priority=priority,
            decision_report=decision_report,
            text_excerpt=text,
            constitutional=analysis,
            report_pdf=report_pdf,
        )
        return doc

    def attach_analysis(self, case_id: str, doc_id: str, analysis: dict, priority: str,
                        decision_report: str = "", text_excerpt: str = "",
                        constitutional: Optional[dict] = None, report_pdf: str = "") -> None:
        """Store a precomputed pipeline result on a document (used by app.upload_case
        so a single-PDF upload can also register into the case registry without
        re-running the analysis)."""
        case = self.get_case(case_id)
        if case is None:
            raise ValueError(f"Case {case_id} not found.")
        doc = case.get_document(doc_id)
        if doc is None:
            raise ValueError(f"Document {doc_id} not found.")
        with self._lock:
            doc.analysis = dict(analysis or {})
            if text_excerpt:
                doc.analysis["text_excerpt"] = text_excerpt[:TEXT_EXCERPT_CHARS]
            if constitutional:
                doc.analysis["_constitutional"] = dict(constitutional)
            if report_pdf:
                doc.analysis["report_pdf"] = report_pdf
            doc.priority = priority
            doc.decision_report = decision_report
            self._persist(case)

    def analyze_case(self, case_id: str, model_data=None) -> Case:
        """Analyse new/outdated documents on explicit request, then recompute the case.

        Two layers:
        1. per-document pipeline (unchanged) — each document still gets its own
           features, priority and report;
        2. whole-case analysis — features merged deterministically across ALL
           documents, Decision Tree run ONCE on the merged set. The case's own
           verdict comes from layer 2 (see whole_case_analysis.py).
        """
        case = self.get_case(case_id)
        if case is None:
            raise ValueError(f"Case {case_id} not found.")
        from case_priority_system.scripts.document_narrative import needs_document_analysis
        documents = [d for d in list(case.documents) if needs_document_analysis(d)]
        if documents:
            try:
                from case_priority_system.scripts.whole_case_analysis import analyze_documents
                analyze_documents(documents, case, model_data=model_data, case_manager=self)
            except Exception as e:
                for doc in documents:
                    try:
                        self.analyze_document(case, doc, model_data)
                    except Exception as doc_e:
                        print(f"Case {case_id}: analysis of '{doc.filename}' failed: {doc_e}")
        self.refresh_aggregate(case, model_data=model_data)
        return case

    def refresh_aggregate(self, case: Case, model_data=None) -> None:
        """Recompute a case's decision and persist it.

        A case's decision IS ``case_level``: the Decision Tree run ONCE on
        features merged deterministically across ALL its documents (see
        whole_case_analysis.py). ``aggregate_priority`` / ``aggregate_rationale``
        keep their field names for API + dashboard compatibility but now CARRY
        that case-level verdict, so every consumer (dashboard cards, case
        workspace, dossier, courtroom context) shows the whole-case decision
        instead of the highest single document.

        They fall back to highest-document-wins only when there is no case-level
        verdict (e.g. nothing analysed yet). The per-document priorities are kept
        in the rationale (and on each document) as auditable detail — they never
        decide the case.
        """
        with self._lock:
            self._assign_evidence_title(case)
        fallback_priority, fallback_rationale = self.compute_aggregate_priority(case)
        case_level = {}
        try:
            from case_priority_system.scripts.whole_case_analysis import analyze_case_whole
            case_level = analyze_case_whole(case, model_data=model_data)
        except Exception as e:
            print(f"Case {case.case_id}: whole-case analysis failed: {e}")
        with self._lock:
            if case_level and case_level.get("priority"):
                case.case_level = case_level
                case.aggregate_priority = case_level["priority"]
                case.aggregate_rationale = (
                    f"{(case_level.get('rationale') or '').strip()}"
                    " Per-document breakdown (detail only, not the decision): "
                    + self._document_breakdown(case)
                ).strip()
            else:
                case.case_level = {}
                case.aggregate_priority = fallback_priority
                case.aggregate_rationale = fallback_rationale
            self._persist(case)

    @staticmethod
    def _assign_evidence_title(case: Case) -> None:
        """Use extracted parties and matter type to name an untitled case."""
        if case.auto_title is False or case.title_for_analysis is not None:
            return
        if case.auto_title is None and not _placeholder_title(case.title):
            return
        leading_types = {"fir", "complaint", "petition", "plaint", "charge sheet"}
        documents = sorted(case.documents, key=lambda doc: doc.doc_type.lower() not in leading_types)
        for doc in documents:
            features = doc.analysis or {}
            parties = " ".join(str(features.get("main_parties") or "").split())
            if not parties or parties.casefold() in {"unknown", "unknown parties", "n/a", "none", "not mentioned", "not specified"}:
                continue
            category = str(features.get("case_category") or "").strip().replace("/", " & ")
            suffix = f" — {category}" if category and category != "N/A" else ""
            caption = re.sub(r"\s+(?:vs\.?|versus)\s+", " v. ", parties, flags=re.I)
            limit = 120 - len(suffix)
            if len(caption) > limit:
                caption = caption[:limit - 1].rstrip() + "…"
            case.title_for_analysis = case.title
            case.title = caption + suffix
            return

    @staticmethod
    def _document_breakdown(case: Case) -> str:
        """Per-document "file (Type): Low; …" detail — never the case decision."""
        parts = [
            f"{d.filename} ({d.doc_type}): {d.priority or 'not analysed'}"
            for d in case.documents
        ]
        return ("; ".join(parts) + ".") if parts else "no documents."

    @staticmethod
    def compute_aggregate_priority(case: Case) -> tuple[Optional[str], str]:
        """Legacy fallback: highest document priority wins.

        Only used when a case has no whole-case verdict yet (nothing analysed).
        """
        priorities = [d.priority for d in case.documents if d.priority]
        if not priorities:
            return None, "No documents analysed yet."
        best = max(priorities, key=lambda p: PRIORITY_RANK.get(p, 0))
        rationale = (
            f"Aggregate priority is {best} — the highest priority among the case "
            f"documents (safety-first: High > Medium > Low). Breakdown: "
            + CaseManager._document_breakdown(case)
        )
        return best, rationale

    # ---- sessions & fact-checking ------------------------------------

    def save_session(self, case_id: str, physio: dict | None = None, transcript: list | None = None) -> CaseSession:
        """Attach a completed Chakshu session (physio summary + transcript)."""
        case = self.get_case(case_id)
        if case is None:
            raise ValueError(f"Case {case_id} not found.")
        session = CaseSession(
            session_id=_new_id("s"),
            started_at=_now_iso(),
            physio=physio or {},
            transcript=transcript or [],
        )
        with self._lock:
            case.sessions.append(session)
            self._persist(case)
        return session

    def set_fact_check(self, case_id: str, session_id: str, report: dict) -> None:
        case = self.get_case(case_id)
        if case is None:
            raise ValueError(f"Case {case_id} not found.")
        with self._lock:
            for s in case.sessions:
                if s.session_id == session_id:
                    s.fact_check = report
                    break
            self._persist(case)

    # ---- export ------------------------------------------------------

    def export_markdown(self, case_id: str) -> Optional[str]:
        """Render the full case dossier (docs + sessions + fact-check) as Markdown."""
        case = self.get_case(case_id)
        if case is None:
            return None
        return case_to_markdown(case)

    # ---- case context (what the courtroom sees) ------------------------

    def build_case_context(self, case_id: str) -> Optional[dict]:
        """Build a compact, LLM-ready context snapshot of one case.

        The courtroom (and the session deception report) consume this to know
        what the case is about before the first word is spoken: the main
        parties, what every piece of collected evidence says (from the stored
        pipeline analysis), how the evidence corroborates each other, and the
        aggregate priority. Everything here is extracted from the analysed
        documents — the LLM never decides anything from it, it only reads it.
        """
        case = self.get_case(case_id)
        if case is None:
            return None

        parties: list[str] = []
        evidence: list[dict] = []
        fact_summary = {"contradicted": 0, "consistent": 0, "unverified": 0}

        for doc in case.documents:
            f = doc.analysis or {}
            summary = (f.get("plain_summary") or "").strip()
            mp = f.get("main_parties")
            if isinstance(mp, str):
                raw_parties = [x.strip() for x in mp.split(",") if x.strip()]
            elif isinstance(mp, (list, tuple)):
                raw_parties = [str(x).strip() for x in mp if str(x).strip()]
            else:
                raw_parties = []
            for p in raw_parties:
                if p and p.lower() not in {x.lower() for x in parties}:
                    parties.append(p)
            evidence.append({
                "doc_id": doc.doc_id,
                "filename": doc.filename,
                "doc_type": doc.doc_type,
                "priority": doc.priority,
                "category": f.get("case_category", ""),
                "severity": f.get("severity", ""),
                "summary": summary[:600],
            })

        # Chakshu fact-check totals, so the court knows what was already
        # established about the statements before the trial starts.
        for s in case.sessions:
            fc = s.fact_check or {}
            summ = fc.get("summary", {}) or {}
            for k in fact_summary:
                try:
                    fact_summary[k] += int(summ.get(k, 0) or 0)
                except (TypeError, ValueError):
                    pass

        # Evidence links: which documents share parties, dates or places.
        # Deterministic only — same extraction used by the fact-checker.
        try:
            from case_priority_system.scripts.fact_checker import (
                extract_dates,
                _extract_locations,
            )
        except ImportError:
            from scripts.fact_checker import (  # type: ignore
                extract_dates,
                _extract_locations,
            )

        doc_facts: dict[str, dict] = {}
        for doc in case.documents:
            text = (doc.analysis or {}).get("text_excerpt", "") or ""
            dates = {norm for norm, _ in extract_dates(text)}
            locs = {loc.lower() for loc in _extract_locations(text)}
            doc_facts[doc.doc_id] = {"dates": dates, "locs": locs}

        links: list[str] = []
        for i, a in enumerate(case.documents):
            for b in case.documents[i + 1:]:
                fa, fb = doc_facts.get(a.doc_id), doc_facts.get(b.doc_id)
                if not fa or not fb:
                    continue
                shared = []
                if fa["dates"] & fb["dates"]:
                    shared.append("dates")
                if fa["locs"] & fb["locs"]:
                    shared.append("places")
                def _get_parties(doc_analysis):
                    mp = (doc_analysis or {}).get("main_parties")
                    if isinstance(mp, str):
                        return {x.strip().lower() for x in mp.split(",") if x.strip()}
                    elif isinstance(mp, (list, tuple)):
                        return {str(x).strip().lower() for x in mp if str(x).strip()}
                    return set()

                if _get_parties(a.analysis) & _get_parties(b.analysis):
                    shared.append("parties")
                if shared:
                    links.append(
                        f"{a.filename} ↔ {b.filename}: shared {' and '.join(shared)}."
                    )
        if not links and len(case.documents) > 1:
            links.append(
                "No direct overlaps detected between the documents yet — each "
                "piece of evidence stands alone."
            )

        cl = case.case_level or {}
        cl_feats = cl.get("features", {}) or {}
        return {
            "case_id": case.case_id,
            "title": case.title,
            "created_at": case.created_at,
            "aggregate_priority": case.aggregate_priority,
            "aggregate_rationale": case.aggregate_rationale,
            "case_level_priority": cl.get("priority"),
            "case_level_rationale": cl.get("rationale", ""),
            "case_level_summary": cl_feats.get("plain_summary", ""),
            "case_level_features": {
                k: cl_feats.get(k, "") for k in (
                    "case_category", "crime_type", "severity",
                    "vulnerability", "influence",
                )
            },
            "parties": parties[:12],
            "evidence": evidence,
            "evidence_links": "\n".join(links),
            "fact_check_totals": fact_summary,
            "chakshu_sessions": len(case.sessions),
            "built_at": _now_iso(),
        }

    # ---- internals ---------------------------------------------------

    def _persist(self, case: Case) -> None:
        path = os.path.join(self.cases_dir, f"{case.case_id}.json")
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(case.to_dict(), f, indent=2, ensure_ascii=False)
        os.replace(tmp, path)

    def _load(self, case_id: str) -> Optional[Case]:
        path = os.path.join(self.cases_dir, f"{case_id}.json")
        if not os.path.exists(path):
            return None
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            return _case_from_dict(data)
        except (json.JSONDecodeError, KeyError, TypeError) as e:
            print(f"case_manager: failed to load {case_id}: {e}")
            return None

    def _load_index(self) -> dict:
        """Load _index.json with mtime-based in-memory caching.

        If unchanged, return a shallow copy of the cached dictionary rather
        than re-reading and parsing JSON from disk on every single case lookup.
        """
        if not os.path.exists(self._index_file):
            return {}
        try:
            mtime = os.path.getmtime(self._index_file)
            if self._index_cache["mtime"] == mtime and self._index_cache["index"]:
                return self._index_cache["index"].copy()
            with open(self._index_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            self._index_cache["mtime"] = mtime
            self._index_cache["index"] = data
            return data.copy()
        except Exception as e:
            return {}

    def _save_index(self, index_data: dict) -> None:
        """Save _index.json atomically and update the in-memory cache."""
        tmp = self._index_file + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(index_data, f, indent=2)
        os.replace(tmp, self._index_file)
        try:
            mtime = os.path.getmtime(self._index_file)
        except OSError:
            mtime = 0.0
        self._index_cache["mtime"] = mtime
        self._index_cache["index"] = index_data.copy()

    def _new_case_id(self) -> str:
        """ANV-YYYY-NNNN; sequence counter persisted in cases/_index.json."""
        with self._lock:
            index_data = self._load_index()
            seq = int(index_data.get("next_seq", 0))
            year = datetime.now().year
            while True:
                seq += 1
                if seq > 9999:
                    raise ValueError("Case ID sequence exhausted; migrate the ID format before creating more cases.")
                candidate = f"ANV-{year}-{seq:04d}"
                if candidate not in self._cases and not os.path.exists(os.path.join(self.cases_dir, f"{candidate}.json")):
                    break
            index_data["next_seq"] = seq
            self._save_index(index_data)
        return candidate


# ----------------------------------------------------------------------
# Markdown export
# ----------------------------------------------------------------------

def case_to_markdown(case: Case) -> str:
    lines: list[str] = []
    lines.append(f"# Case Dossier — {case.title}")
    lines.append("")
    lines.append(f"- **Case ID:** {case.case_id}")
    lines.append(f"- **Created:** {case.created_at}")
    lines.append(f"- **Created by:** {case.created_by}")
    lines.append(f"- **Source:** {case.source}")
    # The case's decision is the whole-case verdict (Decision Tree over ALL
    # evidence); per-document priorities appear only as detail below.
    lines.append(f"- **Case priority (whole-case verdict):** {case.aggregate_priority or 'Not analysed'}")
    if case.aggregate_rationale:
        lines.append(f"- **Rationale:** {case.aggregate_rationale}")
    lines.append("")

    cl = case.case_level or {}
    if cl:
        lines.append("## Whole-Case Analysis")
        lines.append("")
        feats = cl.get("features", {}) or {}
        if cl.get("case_gist"):
            lines.append(f"**About this case:** {cl['case_gist']}")
            lines.append("")
        lines.append(
            f"- **Whole-case priority:** **{cl.get('priority', 'N/A')}** "
            "(Decision Tree run once on the merged features of all documents)"
        )
        if cl.get("rationale"):
            lines.append(f"- **Basis:** {cl['rationale']}")
        if feats:
            lines.append(
                f"- Merged classification — Category: {feats.get('case_category', 'N/A')} | "
                f"Case type: {feats.get('crime_type', 'N/A')} | Severity: {feats.get('severity', 'N/A')} | "
                f"Vulnerability: {feats.get('vulnerability', 'N/A')} | Influence: {feats.get('influence', 'N/A')}"
            )
        if feats.get("main_parties"):
            lines.append(f"- **Parties across the case:** {feats['main_parties']}")
        if feats.get("plain_summary"):
            lines.append("")
            lines.append(f"**Whole-case narrative:** {feats['plain_summary']}")
        if cl.get("corroboration_text"):
            lines.append("")
            lines.append("**Corroboration map:**")
            lines.append(cl["corroboration_text"])
        merge_info = cl.get("merge_info", {}) or {}
        if merge_info:
            lines.append("")
            lines.append("**Merge rules applied (auditable):**")
            for field_name in ("case_category", "crime_type", "severity",
                               "vulnerability", "influence"):
                info = merge_info.get(field_name)
                if info:
                    lines.append(
                        f"- {field_name.replace('_', ' ').title()}: {info.get('value')} "
                        f"({info.get('rule')}; driven by {', '.join(info.get('sources', [])[:3]) or '—'})"
                    )
        con = cl.get("constitutional", {}) or {}
        if con.get("state_perspective_opinion"):
            lines.append("")
            lines.append("**Case-level constitutional opinion:**")
            lines.append(con["state_perspective_opinion"])
        lines.append("")

    if case.documents:
        lines.append("## Documents")
        lines.append("")
        for d in case.documents:
            lines.append(f"### {d.filename} ({d.doc_type})")
            lines.append("")
            lines.append(f"- Priority: **{d.priority or 'Not analysed'}**")
            f = d.analysis
            if f:
                lines.append(f"- Parties: {f.get('main_parties', 'Unknown')}")
                lines.append(f"- Category: {f.get('case_category', 'N/A')} | "
                             f"Severity: {f.get('severity', 'N/A')} | "
                             f"Vulnerability: {f.get('vulnerability', 'N/A')} | "
                             f"Influence: {f.get('influence', 'N/A')}")
                lines.append(f"- Summary: {f.get('plain_summary', '')}")
            lines.append("")

    if case.sessions:
        lines.append("## Chakshu Sessions")
        lines.append("")
        for s in case.sessions:
            lines.append(f"### Session {s.session_id} ({s.started_at})")
            physio = s.physio or {}
            lines.append(f"- Score: {physio.get('score', 'n/a')}% | "
                         f"Verdict: {physio.get('verdict', 'n/a')} | "
                         f"Blinks: {physio.get('blinks', 0)} | "
                         f"Gaze avoidance: {physio.get('gaze_avoidance', 0)} | "
                         f"Twitches: {physio.get('twitches', 0)}")
            for entry in s.transcript:
                role = entry.get("role", "?")
                text = entry.get("text", "")
                lines.append(f"- **{role}:** {text}")
            if s.fact_check:
                lines.append("")
                lines.append("### Fact-Check Report")
                summary = s.fact_check.get("summary", {})
                lines.append(
                    f"- Contradicted: {summary.get('contradicted', 0)} | "
                    f"Consistent: {summary.get('consistent', 0)} | "
                    f"Unverified: {summary.get('unverified', 0)} | "
                    f"Credibility index: {summary.get('credibility_index', 'n/a')}"
                )
                for v in s.fact_check.get("verdicts", []):
                    ev = v.get("evidence") or {}
                    lines.append(
                        f"- [{v.get('verdict', '?').upper()}] {v.get('claim', '')} "
                        f"— {ev.get('document', 'no evidence')}: {ev.get('excerpt', '')}"
                    )
            lines.append("")
    return "\n".join(lines).rstrip() + "\n"


# ----------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------

def _case_from_dict(data: dict) -> Case:
    documents = []
    for d in data.get("documents", []):
        documents.append(CaseDocument(
            doc_id=d["doc_id"],
            filename=d.get("filename", "document.pdf"),
            doc_type=d.get("doc_type", "Other"),
            path=d.get("path", ""),
            uploaded_at=d.get("uploaded_at", _now_iso()),
            analysis=d.get("analysis", {}),
            priority=d.get("priority"),
            decision_report=d.get("decision_report", ""),
        ))
    sessions = []
    for s in data.get("sessions", []):
        sessions.append(CaseSession(
            session_id=s.get("session_id", _new_id("s")),
            started_at=s.get("started_at", _now_iso()),
            physio=s.get("physio", {}),
            transcript=s.get("transcript", []),
            fact_check=s.get("fact_check"),
        ))

    return Case(
            case_id=data["case_id"],
            title=data.get("title", "Untitled Case"),
            created_at=data.get("created_at", _now_iso()),
            created_by=data.get("created_by", "Officer"),
            source=data.get("source", "AUTO_ID"),
            documents=documents,
            aggregate_priority=data.get("aggregate_priority"),
            aggregate_rationale=data.get("aggregate_rationale", ""),
            case_level=data.get("case_level", {}),
            sessions=sessions,
            auto_title=data.get("auto_title"),
            title_for_analysis=data.get("title_for_analysis"),
        )


# Module-level singleton used by app.py (same pattern as courtroom_manager).
manager = CaseManager()
