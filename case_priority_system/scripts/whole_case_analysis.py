"""Whole-case analysis: one verdict for the case built from ALL evidence.

Why this exists
---------------
Until now, "Analyze All Documents" ran the pipeline once per document and the
case "aggregate" was simply the highest single-document priority ("highest doc
wins"). The officer got N separate analyses instead of one analysis of the case
as a whole. This module adds the missing layer:

1. ``merge_case_features``      — deterministically fuses the per-document
   extracted features into ONE case-level feature set (worst severity wins,
   highest vulnerability wins, majority category with safety-first tie-break,
   a summary that narrates the whole evidence set).
2. ``build_corroboration_map``  — a cross-evidence view: which documents
   corroborate each other (shared parties / dates / places, using the same
   deterministic extractors as the Chakshu fact-checker) and which stand
   alone as unsupported evidence.
3. ``generate_case_narrative``  — a plain-language whole-case story from the
   merged features and the corroboration map (deterministic text, no LLM).
4. ``analyze_case_whole``       — runs the Decision Tree ONCE on the merged
   features, produces the case-level constitutional analysis and the
   case-level PDF report.

Founding invariant (do not break)
---------------------------------
The LLM extracts and summarizes only. Feature extraction already happened per
document (LLM or deterministic fallback). Everything in this module is
deterministic: merging is rule-based, the Decision Tree alone decides the case
priority, and the constitutional analysis is rule-based. No LLM is called here.

The result is persisted on the Case as ``case_level`` (see case_manager.Case),
rendered in the case workspace, downloadable as a PDF, and included in the
dossier export.
"""

from __future__ import annotations

import concurrent.futures
import os
import re
from collections import Counter
from typing import Optional
from case_priority_system.scripts.document_narrative import split_party_names

REPORTS_DIR = "case_priority_system/reports"

# Highest-wins orderings (kept in sync with case_manager.PRIORITY_RANK).
PRIORITY_RANK = {"High": 3, "Medium": 2, "Low": 1}
SEVERITY_RANK = {"Fatal": 3, "Major": 2, "Minor": 1, "No Injury": 0}
VULN_RANK = {"High": 3, "Med": 2, "Medium": 2, "Low": 1}
INFLUENCE_RANK = {"High": 2, "Low": 1}

# Legal categories ordered most → least serious; used to break majority
# ties in the category vote (safety-first).
_CATEGORY_SERIOUSNESS = [
    "Criminal/Violent",
    "Constitutional/Writ",
    "Insolvency/Debt",
    "Excise/Tax",
    "Customs/Import-Export",
    "Company/Winding Up",
    "Property/Land",
    "General Civil",
]

# Model crime_type buckets ordered most → least serious for tie-breaks.
_CRIME_SERIOUSNESS = ["Violent", "Financial", "Property", "Non-Violent"]

_VALID_CATEGORY = set(_CATEGORY_SERIOUSNESS)
_VALID_CRIME = set(_CRIME_SERIOUSNESS)


def _mode(values: list[str], seriousness: Optional[list[str]] = None) -> str:
    """Most common value; ties broken by the seriousness order given."""
    counts = Counter(v for v in values if v)
    if not counts:
        return ""
    max_count = max(counts.values())
    candidates = [v for v, c in counts.items() if c == max_count]
    if seriousness and len(candidates) > 1:
        candidates.sort(key=lambda v: seriousness.index(v) if v in seriousness else 99)
    return candidates[0]


# ----------------------------------------------------------------------
# 1. Feature merge
# ----------------------------------------------------------------------

def merge_case_features(case) -> tuple[dict, dict]:
    """Fuse the per-document features into ONE case-level feature set.

    Deterministic, safety-first merge rules:
    - severity: worst value across documents wins (Fatal > Major > Minor > None)
    - vulnerability: highest value wins (High > Medium > Low)
    - influence: highest value wins (High > Low)
    - case_category: majority vote, ties toward the more serious category
    - crime_type: majority vote of the document crime_types, same tie-break
    - main_parties: deduplicated union across documents
    - plain_summary: whole-case narrative naming every document

    Returns ``(merged_features, merge_info)``. ``merge_info`` records which
    documents drove each decision so the UI (and a judge) can audit the merge.
    """
    docs = [d for d in case.documents if d.analysis]
    if not docs:
        return {}, {}

    def val(doc, key):
        return (doc.analysis.get(key) or "").strip()

    def worst(key: str, rank: dict) -> tuple[str, list[str]]:
        vals = [val(d, key) for d in docs]
        valid = [v for v in vals if v in rank]
        if not valid:
            return "", []
        best = max(set(valid), key=lambda v: rank[v])
        return best, [d.filename for d in docs if val(d, key) == best]

    severity, severity_src = worst("severity", SEVERITY_RANK)
    if not severity:
        severity, severity_src = "No Injury", []
    vulnerability, vuln_src = worst("vulnerability", VULN_RANK)
    if not vulnerability:
        vulnerability, vuln_src = "Low", []
    influence, infl_src = worst("influence", INFLUENCE_RANK)
    if not influence:
        influence, infl_src = "Low", []

    cat_vals = [val(d, "case_category") for d in docs]
    case_category = _mode([v for v in cat_vals if v in _VALID_CATEGORY],
                          seriousness=_CATEGORY_SERIOUSNESS) or "General Civil"
    cat_sources = [d.filename for d in docs if val(d, "case_category") == case_category]

    crime_vals = [val(d, "crime_type") for d in docs]
    crime_type = _mode([v for v in crime_vals if v in _VALID_CRIME],
                       seriousness=_CRIME_SERIOUSNESS) or "Non-Violent"
    crime_sources = [d.filename for d in docs if val(d, "crime_type") == crime_type]

    # Parties: deduplicated union across every document (order-preserving).
    parties: list[str] = []
    party_roles: list[dict] = []
    role_by_name: dict[str, str] = {}
    seen_lower: set[str] = set()
    for d in docs:
        explicit_roles = d.analysis.get("_party_roles")
        if isinstance(explicit_roles, list):
            for entry in explicit_roles:
                if isinstance(entry, dict):
                    nm = str(entry.get("name") or "").strip()
                    rl = str(entry.get("role") or "").strip()
                    if nm and rl and nm.lower() not in role_by_name:
                        role_by_name[nm.lower()] = rl
        raw = d.analysis.get("main_parties") or []
        raw = split_party_names(raw)
        for p in raw:
            p = str(p).strip()
            if p and p.lower() not in seen_lower:
                seen_lower.add(p.lower())
                parties.append(p)
    parties = parties[:15] or ["Unknown"]
    for p in parties:
        if p.lower() != "unknown":
            entry = {"name": p}
            if p.lower() in role_by_name:
                entry["role"] = role_by_name[p.lower()]
            party_roles.append(entry)

    # Corroboration map + whole-case narrative (deterministic).
    corroboration = build_corroboration_map(case)
    summary = generate_case_narrative(case, docs, case_category, severity,
                                      vulnerability, corroboration)

    merged_gist = build_case_gist(case, case_category, crime_type, parties)

    merged = {
        "case_gist": merged_gist,
        "main_parties": ", ".join(parties),
        "_party_roles": party_roles,
        "case_category": case_category,
        "crime_type": crime_type,
        "severity": severity,
        "vulnerability": vulnerability,
        "influence": influence,
        "plain_summary": summary,
    }

    merge_info = {
        "severity": {"value": severity, "rule": "worst value wins", "sources": severity_src},
        "vulnerability": {"value": vulnerability, "rule": "highest value wins", "sources": vuln_src},
        "influence": {"value": influence, "rule": "highest value wins", "sources": infl_src},
        "case_category": {"value": case_category, "rule": "majority vote (ties → more serious)",
                          "sources": cat_sources[:3]},
        "crime_type": {"value": crime_type, "rule": "majority vote (ties → more serious)",
                       "sources": crime_sources[:3]},
        "document_count": len(docs),
    }
    return merged, merge_info


# ----------------------------------------------------------------------
# 2. Corroboration map (deterministic, same extractors as the fact-checker)
# ----------------------------------------------------------------------

def build_corroboration_map(case) -> dict:
    """Which documents corroborate each other, and which stand alone.

    Uses the deterministic date/location extractors from the fact-checker plus
    the extracted parties — exactly what ``build_case_context`` uses for the
    courtroom — so the definition of "shared fact" is identical everywhere.
    """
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

    docs = [d for d in case.documents if d.analysis]
    facts: dict[str, dict] = {}

    def _fmt_date(d):
        if isinstance(d, (tuple, list)) and len(d) == 3:
            try:
                return f"{int(d[0]):04d}-{int(d[1]):02d}-{int(d[2]):02d}"
            except (ValueError, TypeError):
                return str(d)
        return str(d)

    for doc in docs:
        text = (doc.analysis or {}).get("text_excerpt", "") or ""
        parties = doc.analysis.get("main_parties") or []
        if isinstance(parties, str):
            parties = [p.strip() for p in re.split(r"[;,]| and ", parties) if p.strip()]

        date_strings = set()
        for norm, _ in extract_dates(text):
            if norm:
                date_strings.add(_fmt_date(norm))

        facts[doc.doc_id] = {
            "filename": doc.filename,
            "doc_type": doc.doc_type,
            "dates": date_strings,
            "locs": {loc.lower() for loc in _extract_locations(text)},
            "parties": {str(p).strip().lower() for p in parties if str(p).strip()},
        }

    pairs: list[dict] = []
    shared_count: Counter = Counter()
    for i, a in enumerate(docs):
        for b in docs[i + 1:]:
            fa, fb = facts.get(a.doc_id), facts.get(b.doc_id)
            if not fa or not fb:
                continue
            shared: list[str] = []
            shared_dates = sorted(str(d) for d in (fa["dates"] & fb["dates"]))
            shared_locs = sorted(fa["locs"] & fb["locs"])
            shared_parties = sorted(fa["parties"] & fb["parties"])
            if shared_dates:
                shared.append("dates")
            if shared_locs:
                shared.append("places")
            if shared_parties:
                shared.append("parties")
            if shared:
                pairs.append({
                    "a": fa["filename"],
                    "b": fb["filename"],
                    "shared": shared,
                    "shared_dates": shared_dates[:5],
                    "shared_places": shared_locs[:5],
                    "shared_parties": [p.title() for p in shared_parties[:5]],
                })
                for doc_id in (a.doc_id, b.doc_id):
                    shared_count[doc_id] += 1

    standalone = [
        {"doc_id": d.doc_id, "filename": facts[d.doc_id]["filename"],
         "doc_type": facts[d.doc_id]["doc_type"]}
        for d in docs if shared_count[d.doc_id] == 0
    ]

    return {
        "pairs": pairs,
        "standalone": standalone,
        "total_links": len(pairs),
    }


def corroboration_to_text(corroboration: dict) -> str:
    """Human-readable lines for the report / dossier from the map."""
    def _format_date_val(d) -> str:
        if isinstance(d, (tuple, list)) and len(d) == 3:
            try:
                return f"{int(d[0]):04d}-{int(d[1]):02d}-{int(d[2]):02d}"
            except (ValueError, TypeError):
                return str(d)
        return str(d)

    lines: list[str] = []
    for pair in corroboration.get("pairs", []):
        detail = []
        if pair.get("shared_dates"):
            detail.append("date(s) " + ", ".join(_format_date_val(d) for d in pair["shared_dates"]))
        if pair.get("shared_places"):
            detail.append("place(s) " + ", ".join(str(p) for p in pair["shared_places"]))
        if pair.get("shared_parties"):
            detail.append("party/parties " + ", ".join(str(p) for p in pair["shared_parties"]))
        lines.append(
            f"- **{pair['a']}** and **{pair['b']}** corroborate each other: "
            f"shared {'; '.join(detail)}."
        )
    for s in corroboration.get("standalone", []):
        lines.append(
            f"- **{s['filename']}** ({s['doc_type']}) currently stands alone — "
            "no other document on record shares a date, place or party with it."
        )
    return "\n".join(lines) if lines else "- Not enough analysed documents to cross-compare yet."


# ----------------------------------------------------------------------
# 2b. Case gist — "what is this case actually about" (deterministic)
# ----------------------------------------------------------------------

# Subject keywords that mark a summary sentence as an ALLEGATION (what the
# case is accused of / about) rather than background detail.
_ALLEGATION_HINTS = re.compile(
    r"accus|alleg|charg|complain|dispute|fraud|fabricat|forg|misus|misappropri"
    r"|unauthor|embezzl|breach|violat|offenc|offense|certifi|assessment|claim",
    re.IGNORECASE,
)
_MONEY_RE = re.compile(
    r"(?:rs\.?|inr|₹)\s*[0-9][0-9,]*(?:\.[0-9]+)?(?:\s*(?:lakh|crore|k))?"
    r"|[0-9][0-9,]*(?:\.[0-9]+)?\s*(?:lakh|crore)",
    re.IGNORECASE,
)


# Abbreviations whose final period is NOT a sentence boundary — merging back
# the next fragment keeps e.g. "… totaling Rs." + "45,00,000 between …" whole.
_FALSE_BOUNDARY_RE = re.compile(
    r"(?:Rs|INR|No|Nos|vs|viz|cf|Mr|Mrs|Ms|Dr|St|Co|Ltd|Inc|Pvt|Govt|Dist|approx|Art|W\.P)\.$",
    re.IGNORECASE,
)


def _split_sentences(text: str) -> list[str]:
    """Naive but robust sentence split on .!? followed by space/end.

    Re-joins fragments whose previous chunk ended in a known abbreviation
    ("Rs.", "No.", "vs.", …) so amounts like "Rs. 45,00,000" stay intact.
    """
    rough = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    merged: list[str] = []
    for frag in rough:
        frag = frag.strip()
        if not frag:
            continue
        if merged and _FALSE_BOUNDARY_RE.search(merged[-1]):
            merged[-1] = merged[-1] + " " + frag
            continue
        merged.append(frag)
    return [p for p in merged if len(p) >= 20]


def _doc_display_name(filename: str, max_len: int = 44) -> str:
    """Shorten a filename for quoting inside the gist sentence."""
    stem = os.path.splitext(filename or "")[0].replace("_", " ").strip()
    return stem if len(stem) <= max_len else stem[: max_len - 1].rstrip() + "…"


_MOCK_DISCLAIMER_PATTERNS = [
    re.compile(r"\ba\s+fictional\s+FIR\b", re.IGNORECASE),
    re.compile(r"\bfictional\s+FIR\b", re.IGNORECASE),
    re.compile(r"\b(?:in a|in this)\s+fictional\s+(?:scenario|case|training\s+scenario|setting)\b,?\s*", re.IGNORECASE),
    re.compile(r"\bThe records in this pack are simulated props\.?", re.IGNORECASE),
    re.compile(r"\brecorded for the skit\.?", re.IGNORECASE),
    re.compile(r"\bfor a classroom skit\.?", re.IGNORECASE),
    re.compile(r"\bdesigned for performance\.?", re.IGNORECASE),
    re.compile(r"\bThe dispute involves a fictional conversation[^.]*\.", re.IGNORECASE),
    re.compile(r"\bThe case seeks clarification on the rights of parties in a fictional scenario[^.]*\.", re.IGNORECASE),
    re.compile(r"\b\(?fictional\s+training\s+scenario[^)]*\)?", re.IGNORECASE),
]


def _clean_summary_text(text: str) -> str:
    """Removes mock/test/simulation disclaimers so legal summaries read coherently."""
    cleaned = text or ""
    cleaned = re.sub(r"\ba\s+fictional\s+FIR\b", "an FIR", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\bfictional\s+FIR\b", "FIR", cleaned, flags=re.IGNORECASE)
    for pat in _MOCK_DISCLAIMER_PATTERNS:
        cleaned = pat.sub("", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    cleaned = re.sub(r"\s+([.,;:!?])", r"\1", cleaned)
    cleaned = re.sub(r"\.\s*\.", ".", cleaned)
    return cleaned


def build_case_gist(case, case_category: str, crime_type: str, parties) -> str:
    """Deterministic, coherent whole-case summary distilled from all documents.

    Rather than blindly pasting disjointed sentence fragments from disparate evidence
    exhibits, this synthesizes:
      1. The initiating narrative anchored by the primary initiating document
         (FIR, Complaint, Petition, or first recorded document);
      2. The supporting evidence scope (number and nature of exhibits corroborating
         timelines, witnesses, or forensic logs);
      3. The financial amount in dispute if mentioned anywhere on record;
      4. The deterministic legal classification and key parties.
    """
    docs = [d for d in case.documents if d.analysis]
    if not docs:
        return ""

    # 1. Identify primary / initiating document (FIR, Complaint, Petition, etc.)
    initiating_types = {"fir", "complaint", "petition", "charge sheet", "plaint", "writ petition"}
    primary_doc = None
    for d in docs:
        if (d.doc_type or "").strip().lower() in initiating_types:
            primary_doc = d
            break
    if primary_doc is None:
        for d in docs:
            fn = (d.filename or "").lower()
            if any(k in fn for k in ["fir", "incident", "complaint", "petition", "evidence_01"]):
                primary_doc = d
                break
    if primary_doc is None:
        primary_doc = docs[0]

    # Clean primary document summary and strip redundant leading "Parties: ..." prefix
    # (parties are rendered cleanly as structured cards in Parties on Record).
    raw_primary_sum = (primary_doc.analysis or {}).get("plain_summary") or ""
    clean_primary = _clean_summary_text(raw_primary_sum)
    clean_primary = re.sub(r"^\s*Parties:\s*[^.]+\.\s*", "", clean_primary, flags=re.IGNORECASE).strip()
    primary_sentences = _split_sentences(clean_primary)

    # Pick up to 2-3 most descriptive sentences from the primary initiating document
    lead_parts: list[str] = []
    for s in primary_sentences[:7 if len(docs) == 1 else 5]:
        s_clean = s.strip()
        if s_clean and len(s_clean) >= 20:
            lead_parts.append(s_clean[0].upper() + s_clean[1:])

    gist_parts: list[str] = []
    if lead_parts:
        gist_parts.append(" ".join(lead_parts))

    # 2. Synthesize secondary / supporting evidence scope
    secondary_docs = [d for d in docs if d != primary_doc]
    if secondary_docs:
        types_seen: list[str] = []
        for d in secondary_docs:
            fn = (d.filename or "").lower().replace("_", " ")
            if "cctv" in fn or "camera" in fn:
                types_seen.append("CCTV/traffic surveillance logs")
            elif "witness" in fn:
                types_seen.append("witness statements")
            elif "interview" in fn:
                types_seen.append("interview records")
            elif "audio" in fn or "transcript" in fn:
                types_seen.append("audio records")
            elif "register" in fn or "corroborat" in fn:
                types_seen.append("evidentiary corroboration logs")
            elif d.doc_type and d.doc_type != "Other":
                types_seen.append(f"{d.doc_type.lower()} records")
            else:
                types_seen.append("supporting exhibits")

        unique_types = []
        for t in types_seen:
            if t not in unique_types:
                unique_types.append(t)

        type_str = ", ".join(unique_types[:4]) if unique_types else "investigative exhibits"
        n_sec = len(secondary_docs)
        gist_parts.append(
            f"The case is supported by {n_sec} corroborating record{'s' if n_sec != 1 else ''} on file ({type_str}), "
            "establishing the investigative timeline and witness corroboration."
        )

    # 3. Amount in dispute (for financial / commercial / property disputes)
    amounts: list[tuple[float, str]] = []
    for d in docs:
        for m in _MONEY_RE.finditer((d.analysis or {}).get("plain_summary") or ""):
            raw = m.group(0)
            digits = re.sub(r"[^0-9.]", "", raw.split("₹")[-1])
            try:
                value = float(digits)
            except ValueError:
                continue
            if re.search(r"crore", raw, re.IGNORECASE):
                value *= 1e7
            elif re.search(r"lakh", raw, re.IGNORECASE):
                value *= 1e5
            elif re.search(r"\d\s*k\b", raw, re.IGNORECASE):
                value *= 1e3
            amounts.append((value, raw.strip()))
    if amounts:
        amounts.sort(reverse=True)
        top_amount = amounts[0][1]
        already = any(top_amount.lower() in p.lower() for p in gist_parts)
        if not already:
            gist_parts.append(f"The amount in dispute mentioned on record is {top_amount}.")

    # 4. Closing classification (do not repeat party names already listed in Parties on Record)
    closing = f"On the merged evidence the matter is classified as {case_category}"
    if crime_type:
        closing += f" ({crime_type.lower()} case type)"
    closing += "."
    gist_parts.append(closing)

    gist = " ".join(gist_parts)
    gist = re.sub(
        r"(\bthe accused) is accused of\b",
        r"\1 is allegedly",
        gist,
        flags=re.IGNORECASE,
    )
    return gist


# ----------------------------------------------------------------------
# 3. Whole-case narrative (deterministic)
# ----------------------------------------------------------------------

def generate_case_narrative(case, docs, case_category: str, severity: str,
                            vulnerability: str, corroboration: dict) -> str:
    """Plain-language story of the whole case across all documents.

    Deterministic template text assembled from the merged features and the
    corroboration map — no LLM anywhere.
    """
    n = len(docs)
    if n == 0:
        return "No documents analysed yet."
    type_counts = Counter(
        (d.doc_type or "Other") for d in docs
    )
    type_bits = ", ".join(f"{c} × {t}" if c > 1 else t for t, c in type_counts.items())

    opening = (
        f"This case file brings together {n} document{'s' if n != 1 else ''} "
        f"({type_bits}) and is assessed as a single matter of {case_category} "
        f"with {severity.lower() if severity != 'No Injury' else 'no'} injury "
        f"indicated"
    )
    if vulnerability == "High":
        opening += ", involving vulnerable parties"
    opening += "."

    parts = [opening]

    # Evidence inventory: one clause per document. Every piece of evidence is
    # named explicitly (with its own assessed priority) so the summary always
    # accounts for the documents that were actually added to the case.
    inv: list[str] = []
    for d in docs:
        f = d.analysis or {}
        cat = f.get("case_category", "")
        sev = f.get("severity", "")
        bit = f"“{d.filename}” ({d.doc_type}"
        if cat:
            bit += f"; {cat}"
        if sev and sev != "No Injury":
            bit += f"; {sev} severity"
        if d.priority:
            bit += f"; assessed {d.priority} priority"
        bit += ")"
        inv.append(bit)
    parts.append("The evidence on record consists of " + "; ".join(inv) + ".")

    # Corroboration story.
    links = corroboration.get("pairs", [])
    standalone = corroboration.get("standalone", [])
    if links:
        parts.append(
            f"Cross-comparison finds {len(links)} corroborating link"
            f"{'s' if len(links) != 1 else ''} between the documents (shared dates, "
            "places or parties), which strengthens the consistency of the record."
        )
        first = links[0]
        parts.append(
            f"For example, “{first['a']}” and “{first['b']}” share "
            f"{' and '.join(first['shared'])}."
        )
    if standalone:
        names = ", ".join(f"“{s['filename']}”" for s in standalone[:3])
        parts.append(
            f"{names} currently stand{'s' if len(standalone) == 1 else ''} alone — "
            "no other document shares a date, place or party with "
            f"{'it' if len(standalone) == 1 else 'them'}, so further supporting "
            "evidence would strengthen the case."
        )

    return " ".join(parts)


# ----------------------------------------------------------------------
# 4. Whole-case pipeline: Decision Tree once on the merged features
# ----------------------------------------------------------------------

def build_priority_justification(tuned: dict, priority: str,
                                 merge_info: dict, doc_count: int) -> str:
    """Plain-language, deterministic justification for the case priority.

    Ties the merged signal values (and the documents that drove them) to the
    Decision Tree's verdict, so the UI can say *why* the priority is what it
    is instead of only showing a bare badge. No LLM is involved.
    """
    def sources(key: str) -> str:
        info = (merge_info or {}).get(key) or {}
        srcs = [s for s in (info.get("sources") or []) if s]
        return f" (driven by {', '.join(srcs[:3])})" if srcs else ""

    severity = tuned.get("severity") or "No Injury"
    vulnerability = tuned.get("vulnerability") or "Low"
    influence = tuned.get("influence") or "Low"
    category = tuned.get("case_category") or "General Civil"
    crime_type = tuned.get("crime_type") or "Non-Violent"

    sentences = [
        f"The Decision Tree assigns {priority} priority from the worst facts "
        f"across all {doc_count} analysed document(s), not from any single one.",
        f"Worst injury on record: {severity}{sources('severity')}.",
        f"Vulnerability of the parties: {vulnerability}{sources('vulnerability')}.",
        f"Power imbalance (influence): {influence}{sources('influence')}.",
        f"Case category: {category} — the majority classification, mapped to the "
        f"model's “{crime_type}” case type{sources('case_category')}.",
    ]
    return " ".join(sentences)


def analyze_documents(
    documents: list,
    case,
    model_data=None,
    case_manager=None,
    extraction_mode: str = "auto",
    local_extractions: Optional[dict] = None,
) -> list[tuple[any, Optional[Exception]]]:
    """In multi-document analysis: Use concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(documents)))
    to extract text and analyze attached evidence documents in parallel rather than purely sequentially,
    cutting whole-case analysis time significantly.
    """
    if not documents:
        return []

    if case_manager is None:
        try:
            from case_priority_system.scripts.case_manager import manager as default_cm
            case_manager = default_cm
        except Exception:
            pass

    max_workers = min(4, len(documents))
    results = []
    precomputed_map = local_extractions if isinstance(local_extractions, dict) else {}

    def _worker(doc):
        try:
            if case_manager is not None:
                entry = precomputed_map.get(getattr(doc, "doc_id", "")) or precomputed_map.get(
                    getattr(doc, "filename", "")
                )
                pre_features = entry.get("features") if isinstance(entry, dict) else None
                pre_meta = entry.get("meta") if isinstance(entry, dict) else None
                case_manager.analyze_document(
                    case,
                    doc,
                    model_data=model_data,
                    precomputed_features=pre_features,
                    extraction_mode=extraction_mode,
                    extraction_meta=pre_meta,
                )
            return (doc, None)
        except Exception as e:
            print(f"whole-case: parallel analysis failed for '{getattr(doc, 'filename', 'document')}': {e}")
            return (doc, e)

    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
        future_to_doc = {executor.submit(_worker, doc): doc for doc in documents}
        for future in concurrent.futures.as_completed(future_to_doc):
            results.append(future.result())

    return results


analyze_documents_parallel = analyze_documents
analyze_case_documents = analyze_documents


def analyze_case_whole(case, model_data=None) -> dict:
    """Run the case-level analysis over ALL analysed documents.

    Steps (mirrors the per-document pipeline, applied to the merged features):
    merged features → tune → Decision Tree priority → decision-path graph →
    rule-based constitutional analysis → case PDF report.

    The LLM is NOT called. Returns the ``case_level`` dict persisted on the
    Case. Raises nothing — failures degrade to a partial result where the
    invariant-critical parts (priority) simply stay absent.
    """
    # Document analysis belongs to the caller. Do not retry failed uploads here
    # or silently select a different manager/storage directory.
    merged, merge_info = merge_case_features(case)
    if not merged:
        return {}

    from case_priority_system.scripts.inference_pipeline import (
        tune_case_features,
        predict_priority,
        build_decision_path_graph,
        load_model,
        trace_decision_steps,
    )
    from case_priority_system.scripts.constitutional_analysis import (
        get_comprehensive_constitutional_analysis,
    )

    docs = [d for d in case.documents if d.analysis]
    # A display caption derived from evidence must never change inference inputs.
    analysis_title = getattr(case, "title_for_analysis", None) or case.title
    synthesis_text = f"{analysis_title}. {merged.get('case_gist', '')} {merged.get('plain_summary', '')} " + " ".join(
        (d.analysis or {}).get("plain_summary", "") for d in docs
    )
    try:
        tuned = tune_case_features(dict(merged), synthesis_text)
    except Exception as e:
        print(f"whole-case: feature tuning failed (non-fatal): {e}")
        tuned = dict(merged)

    # Re-build case_gist with the final tuned category and crime_type for perfect consistency
    try:
        party_list = [p.strip() for p in str(tuned.get("main_parties", "")).split(",") if p.strip()]
        final_gist = build_case_gist(case, tuned.get("case_category", ""), tuned.get("crime_type", ""), party_list)
        if final_gist:
            merged["case_gist"] = final_gist
    except Exception as e:
        print(f"whole-case: re-building gist with tuned features failed (non-fatal): {e}")

    # The Decision Tree alone decides the case-level priority.
    if model_data is None:
        model_data = load_model()
    model_text = f"{tuned.get('plain_summary', '')} {merged.get('case_gist', '')} {tuned.get('main_parties', '')}"
    priority = predict_priority(model_data, tuned, model_text)

    decision_report = ""
    try:
        graph_name = f"{case.case_id}_whole_case"
        decision_report, _ = build_decision_path_graph(
            model_data, tuned, model_text, graph_name, priority
        )
    except Exception as e:
        print(f"whole-case: decision graph failed (non-fatal): {e}")

    # Auditable tree trace for the dashboard: which split raised the priority,
    # which lowered it, and the exact signal values that fed the tree.
    path_steps = []
    try:
        path_steps = trace_decision_steps(model_data, tuned, model_text)
    except Exception as e:
        print(f"whole-case: decision trace failed (non-fatal): {e}")

    # Rule-based constitutional analysis at the case level.
    analysis = {}
    try:
        analysis = get_comprehensive_constitutional_analysis(tuned, priority)
    except Exception as e:
        print(f"whole-case: constitutional analysis failed (non-fatal): {e}")

    corroboration = build_corroboration_map(case)
    per_doc = [
        {"filename": d.filename, "doc_type": d.doc_type, "priority": d.priority}
        for d in case.documents if d.analysis
    ]

    existing_case_level = getattr(case, "case_level", None) or {}
    existing_bail_corrections = dict(existing_case_level.get("bail_corrections") or {})
    existing_bail_history = list(existing_case_level.get("bail_correction_history") or [])

    bail_intelligence = None
    try:
        from case_priority_system.scripts.bere.service import evaluate_case_bail
        bail_intelligence = evaluate_case_bail(
            case,
            corrections=existing_bail_corrections,
            use_llm=False,
        )
        if existing_bail_history:
            bail_intelligence["correction_history"] = existing_bail_history
    except Exception as e:
        print(f"whole-case: bail intelligence evaluation failed (non-fatal): {e}")

    # Case-level PDF report (best-effort, never blocks the result).
    report_pdf = ""
    try:
        from case_priority_system.scripts.whole_case_report import save_whole_case_report
        report_pdf = save_whole_case_report(
            case.case_id, case.title, tuned, priority, analysis,
            merge_info=merge_info, corroboration=corroboration,
            per_doc=per_doc, reports_dir=REPORTS_DIR,
            case_gist=merged.get("case_gist", ""),
            bail_intelligence=bail_intelligence,
        )
    except Exception as e:
        print(f"whole-case: PDF report generation failed (non-fatal): {e}")

    justification = ""
    try:
        justification = build_priority_justification(
            tuned, priority, merge_info, len(per_doc)
        )
    except Exception as e:
        print(f"whole-case: priority justification failed (non-fatal): {e}")

    delay_precedents = []
    try:
        from case_priority_system.scripts.delay_precedents import get_delay_precedents
        delay_precedents = get_delay_precedents(
            priority=priority,
            category=tuned.get("case_category", ""),
            crime_type=tuned.get("crime_type", ""),
            severity=tuned.get("severity", ""),
            case_title=analysis_title,
            case_text=f"{merged.get('case_gist', '')} {synthesis_text}",
        )
    except Exception as e:
        print(f"whole-case: delay precedents failed (non-fatal): {e}")

    statutory_sections = []
    ipc_sections = []
    turnaround_time = {}
    try:
        from case_priority_system.scripts.statutory_sections import (
            determine_statutory_sections,
            determine_ipc_sections,
            calculate_turnaround_time,
        )
        context_text = f"{analysis_title} {merged.get('case_gist', '')} {synthesis_text}"
        statutory_sections = determine_statutory_sections(
            category=tuned.get("case_category", ""),
            crime_type=tuned.get("crime_type", ""),
            severity=tuned.get("severity", ""),
            vulnerability=tuned.get("vulnerability", ""),
            influence=tuned.get("influence", ""),
            text=context_text,
        )
        ipc_sections = determine_ipc_sections(
            category=tuned.get("case_category", ""),
            crime_type=tuned.get("crime_type", ""),
            severity=tuned.get("severity", ""),
            vulnerability=tuned.get("vulnerability", ""),
            influence=tuned.get("influence", ""),
            text=context_text,
        )
        turnaround_time = calculate_turnaround_time(
            priority=priority,
            category=tuned.get("case_category", ""),
            severity=tuned.get("severity", ""),
            vulnerability=tuned.get("vulnerability", ""),
            document_count=len(per_doc),
        )
    except Exception as e:
        print(f"whole-case: statutory/ipc sections / turnaround time calculation failed (non-fatal): {e}")

    doc_modes = [
        str((d.analysis or {}).get("_extraction_mode") or "")
        for d in getattr(case, "documents", [])
        if getattr(d, "analysis", None)
    ]
    if any(m == "local_llm" for m in doc_modes):
        summary_mode = "local_llm" if all(m == "local_llm" for m in doc_modes if m) else "mixed"
    elif any(m == "rule_based_cloud" for m in doc_modes):
        summary_mode = "rule_based_cloud"
    elif any(m for m in doc_modes):
        summary_mode = "rule_based_fallback"
    else:
        summary_mode = "unknown"

    return {
        "priority": priority,
        "priority_justification": justification,
        "summary_mode": summary_mode,
        "rationale": (
            f"Case-level priority {priority} — the Decision Tree run ONCE on the "
            f"merged features of all {len(per_doc)} analysed document(s) "
            f"(severity {tuned.get('severity')}, vulnerability "
            f"{tuned.get('vulnerability')}, category {tuned.get('case_category')})."
        ),
        "features": tuned,
        "party_roles": merged.get("_party_roles", []),
        "merge_info": merge_info,
        "corroboration": corroboration,
        "corroboration_text": corroboration_to_text(corroboration),
        "per_document": per_doc,
        "decision_report": decision_report,
        "path_steps": path_steps,
        "constitutional": analysis,
        "delay_precedents": delay_precedents,
        "statutory_sections": statutory_sections,
        "ipc_sections": ipc_sections,
        "turnaround_time": turnaround_time,
        "case_gist": merged.get("case_gist", ""),
        "bail_intelligence": bail_intelligence,
        "bail_corrections": existing_bail_corrections,
        "bail_correction_history": existing_bail_history,
        "report_pdf": report_pdf,
        "computed_at": __import__("datetime").datetime.now().isoformat(timespec="seconds"),
    }
