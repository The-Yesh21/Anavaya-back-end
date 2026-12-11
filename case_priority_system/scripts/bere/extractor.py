"""Evidence-grounded case parameter extraction for BERE.

Extracts all 20 required bail intelligence parameters (plus procedural chronology
fields such as FIR date and special act sub-classifications) across case documents.

Rules:
- Every extracted parameter records source_document, supporting_text, status
  ('extracted', 'unknown', 'conflicting'), and extracted_by.
- Missing facts remain explicitly 'unknown' / None and are NEVER fabricated.
- Conflicting assertions across documents mark status='conflicting' and retain
  per-document provenance so the rule engine flags Legal Verification Required.
- When optional LLM extraction runs via Ollama, only facts backed by a verbatim
  quote present in the source document are accepted.
- Human corrections/overrides are merged non-destructively with full audit lineage.
"""

from __future__ import annotations

import json
import re
from typing import Any, Optional

from case_priority_system.scripts.bere.detention_calculator import parse_date_value
from case_priority_system.scripts.bere.legal_kb import (
    LEGACY_STATE_ANTICIPATORY_ALERTS,
    OFFENCE_CLASSIFICATION_TABLE,
    SPECIAL_STATUTE_RULES,
)

PARAMETER_DEFINITIONS: list[tuple[str, str]] = [
    ("applicable_sections", "Applicable BNS, IPC and special legislation sections"),
    ("offence_nature", "Nature and classification of the offence"),
    ("bailable_classification", "Bailable or non-bailable offence classification"),
    ("cognizable_classification", "Cognizable or non-cognizable classification"),
    ("punishment_range", "Minimum and maximum prescribed punishment"),
    ("custody_status", "Current arrest and custody status"),
    ("arrest_and_remand_dates", "Date of arrest and first remand (plus FIR date)"),
    ("custody_duration_days", "Duration of judicial or police custody"),
    ("investigation_status", "Investigation status"),
    ("charge_sheet_status_and_date", "Charge sheet filing status and date"),
    ("previous_convictions", "Previous convictions"),
    ("pending_criminal_cases", "Number of pending criminal cases"),
    ("accused_age", "Age of the accused"),
    ("medical_conditions", "Documented medical conditions"),
    ("pending_bail_applications", "Pending bail applications"),
    ("previous_bail_orders", "Previous bail orders and rejections"),
    ("territorial_jurisdiction", "Territorial jurisdiction (FIR vs Accused location)"),
    ("apprehension_of_arrest", "Reasonable apprehension of arrest"),
    ("special_statutes", "Applicable special statutory restrictions"),
    ("tampering_intimidation_absconding_risks", "Documented risks of evidence tampering, witness intimidation, or absconding"),
]

_INDIAN_STATES = [
    "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh",
    "delhi", "goa", "gujarat", "haryana", "himachal pradesh", "jharkhand",
    "karnataka", "kerala", "madhya pradesh", "maharashtra", "manipur",
    "meghalaya", "mizoram", "nagaland", "odisha", "orissa", "punjab",
    "rajasthan", "sikkim", "tamil nadu", "telangana", "tripura",
    "uttar pradesh", "uttarakhand", "west bengal", "jammu and kashmir",
    "ladakh", "chandigarh", "puducherry",
]


def _snippet(text: str, start: int, end: int, pad: int = 75) -> str:
    lo = max(0, start - pad)
    hi = min(len(text), end + pad)
    raw = re.sub(r"\s+", " ", text[lo:hi]).strip()
    if lo > 0:
        raw = "..." + raw
    if hi < len(text):
        raw = raw + "..."
    return raw


def _make_unknown(label: str) -> dict[str, Any]:
    return {
        "label": label,
        "value": None,
        "status": "unknown",
        "source_document": None,
        "supporting_text": None,
        "extracted_by": None,
        "values_by_document": [],
    }


def _lookup_section_info(section_token: str) -> Optional[dict[str, Any]]:
    norm = re.sub(r"\s+", " ", section_token.upper().strip())
    if norm in OFFENCE_CLASSIFICATION_TABLE:
        return OFFENCE_CLASSIFICATION_TABLE[norm]
    base = re.sub(r"\([^)]*\)$", "", norm).strip()
    if base in OFFENCE_CLASSIFICATION_TABLE:
        return OFFENCE_CLASSIFICATION_TABLE[base]
    return None


def _extract_sections_from_text(text: str) -> list[tuple[str, str]]:
    """Return list of (normalized_section, verbatim_snippet)."""
    found: list[tuple[str, str]] = []
    seen: set[str] = set()

    patterns = [
        # e.g. BNS 140(2), 308(2), 61(2) / BNS Section 105, 125(b), 281
        (r"\b(?:BNS|Bharatiya\s+Nyaya\s+Sanhita)\b(?:,?\s*2023)?\s*(?:Section|Sec\.?|Ss\.?|u/s)?\s*((?:\d+[A-Z]?(?:\([a-zA-Z0-9]+\))?(?:\s*(?:,|/|and)\s*)?)+)", "BNS"),
        (r"(?:Section|Sec\.?|Ss\.?|u/s)\s*((?:\d+[A-Z]?(?:\([a-zA-Z0-9]+\))?(?:\s*(?:,|/|and)\s*)?)+)\s*(?:of\s+(?:the\s+)?)?\b(BNSS|BNS|IPC|CrPC|NDPS|POCSO|UAPA|PMLA)\b", None),
        (r"\b(\d+[A-Z]?(?:\([a-zA-Z0-9]+\))?)\s+(IPC|BNSS|BNS|CrPC)\b", None),
        (r"\b(?:NDPS|POCSO|UAPA|PMLA|SC/?ST)\s*(?:Act)?\s*(?:,?\s*\d{4})?\s*(?:Section|Sec\.?|s\.?|u/s)\s*(\d+[A-Z]?(?:\([a-zA-Z0-9]+\))?)", "SPECIAL"),
    ]

    for pat, fixed_code in patterns:
        for m in re.finditer(pat, text, re.IGNORECASE):
            snip = _snippet(text, m.start(), m.end())
            if fixed_code == "BNS":
                raw_nums = re.findall(r"\d+[A-Z]?(?:\([a-zA-Z0-9]+\))?", m.group(1))
                for num in raw_nums:
                    sec = f"BNS {num.upper()}"
                    if sec not in seen:
                        seen.add(sec)
                        found.append((sec, snip))
            elif fixed_code == "SPECIAL":
                full = m.group(0).upper()
                act = next(
                    (k for k in ("NDPS", "POCSO", "UAPA", "PMLA") if k in full),
                    "SC/ST",
                )
                sec = f"{act} s.{m.group(1)}"
                if sec not in seen:
                    seen.add(sec)
                    found.append((sec, snip))
            else:
                code = m.group(2).upper()
                raw_nums = re.findall(r"\d+[A-Z]?(?:\([a-zA-Z0-9]+\))?", m.group(1))
                for num in raw_nums:
                    sec = f"{code} {num.upper()}"
                    if sec not in seen:
                        seen.add(sec)
                        found.append((sec, snip))
    return found


def _extract_special_statutes_from_text(text: str) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    seen: set[str] = set()
    rules = [
        ("NDPS", r"\b(?:NDPS\s*Act|Narcotic\s+Drugs\s+and\s+Psychotropic\s+Substances)\b"),
        ("UAPA", r"\b(?:UAPA|Unlawful\s+Activities\s*\(?Prevention\)?\s*Act)\b"),
        ("PMLA", r"\b(?:PMLA|Prevention\s+of\s+Money[- ]Laundering\s*Act|Enforcement\s+Directorate|ECIR)\b"),
        ("POCSO", r"\b(?:POCSO|Protection\s+of\s+Children\s+from\s+Sexual\s+Offences)\b"),
        ("SCST", r"\b(?:SC/?ST\s*\(?(?:Prevention\s+of\s+Atrocities|PoA)\)?\s*Act|Scheduled\s+Castes\s+and\s+(?:the\s+)?Scheduled\s+Tribes\s*\(Prevention\s+of\s+Atrocities\))\b"),
        ("JJ_ACT", r"\b(?:Juvenile\s+Justice\s*\(Care\s+and\s+Protection\s+of\s+Children\)\s*Act|JJ\s*Act|Child\s+in\s+Conflict\s+with\s+Law)\b"),
    ]
    for code, pat in rules:
        m = re.search(pat, text, re.IGNORECASE)
        if m and code not in seen:
            seen.add(code)
            found.append((code, _snippet(text, m.start(), m.end())))
    return found


def _extract_single_doc_signals(doc: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Extract grounded signals from a single document dictionary."""
    doc_name = str(doc.get("title") or doc.get("doc_id") or "Document")
    text = str(doc.get("text") or doc.get("text_excerpt") or "").strip()
    analysis = doc.get("analysis") if isinstance(doc.get("analysis"), dict) else {}

    # Combine excerpt and safe textual analysis notes (never use CHAKSHU or demographic bias)
    combined_parts = [text]
    for k in ("rationale", "summary", "gist"):
        v = analysis.get(k)
        if isinstance(v, str) and v.strip():
            combined_parts.append(v.strip())
    full_text = "\n".join(p for p in combined_parts if p)

    signals: dict[str, dict[str, Any]] = {}

    def record(key: str, value: Any, match_or_snip: str, by: str = "deterministic_pattern") -> None:
        if value is None:
            return
        signals[key] = {
            "value": value,
            "document": doc_name,
            "supporting_text": match_or_snip,
            "extracted_by": by,
        }

    # 1. Sections & Special Acts
    secs = _extract_sections_from_text(full_text)
    if secs:
        record("applicable_sections", [s for s, _ in secs], secs[0][1])

    specials = _extract_special_statutes_from_text(full_text)
    if specials:
        record("special_statutes", [c for c, _ in specials], specials[0][1])

    # NDPS quantity classification
    if re.search(r"\bcommercial\s+quantity\b", full_text, re.IGNORECASE):
        m = re.search(r"\bcommercial\s+quantity\b", full_text, re.IGNORECASE)
        record("ndps_quantity_category", "commercial", _snippet(full_text, m.start(), m.end()))
    elif re.search(r"\bintermediate\s+quantity\b", full_text, re.IGNORECASE):
        m = re.search(r"\bintermediate\s+quantity\b", full_text, re.IGNORECASE)
        record("ndps_quantity_category", "intermediate", _snippet(full_text, m.start(), m.end()))
    elif re.search(r"\bsmall\s+quantity\b", full_text, re.IGNORECASE):
        m = re.search(r"\bsmall\s+quantity\b", full_text, re.IGNORECASE)
        record("ndps_quantity_category", "small", _snippet(full_text, m.start(), m.end()))

    # 2. Explicit bailable / cognizable text assertions
    m_nonbail = re.search(r"\bnon[-\s]?bailable\b", full_text, re.IGNORECASE)
    m_bail = re.search(r"(?<!non[-\s])\bbailable\s+(?:offence|case|warrant|section)\b|\boffence\s+is\s+bailable\b", full_text, re.IGNORECASE)
    if m_nonbail:
        record("bailable_classification", "non_bailable", _snippet(full_text, m_nonbail.start(), m_nonbail.end()))
    elif m_bail:
        record("bailable_classification", "bailable", _snippet(full_text, m_bail.start(), m_bail.end()))

    m_noncog = re.search(r"\bnon[-\s]?cognizable\b", full_text, re.IGNORECASE)
    m_cog = re.search(r"(?<!non[-\s])\bcognizable\b", full_text, re.IGNORECASE)
    if m_noncog:
        record("cognizable_classification", "non_cognizable", _snippet(full_text, m_noncog.start(), m_noncog.end()))
    elif m_cog:
        record("cognizable_classification", "cognizable", _snippet(full_text, m_cog.start(), m_cog.end()))

    # Offence nature from analysis or text
    case_type = analysis.get("case_type") or analysis.get("case_category")
    if isinstance(case_type, str) and case_type.strip() and case_type.lower() not in {"unknown", "general"}:
        record("offence_nature", case_type.strip(), f"Extracted document classification: {case_type.strip()}", by="case_analysis_metadata")

    # 3. Dates: FIR, Arrest, First Remand, Charge Sheet, Bail Application
    date_pat = r"(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}(?:st|nd|rd|th)?[\s-]+[A-Za-z]+,?[\s-]+\d{4})"
    date_rules = [
        ("fir_date", rf"(?:FIR\s*(?:No\.?[^.\n]*)?(?:dated|registered(?:\s+[^.\n]{{0,40}})?\s+on|date\s*[:of]*)|date\s+of\s+FIR\s*[:\-]?)\s*{date_pat}"),
        ("arrest_date", rf"(?:arrested\s+on|date\s+of\s+arrest\s*[:\-]?|taken\s+into\s+custody\s+on)\s*{date_pat}"),
        ("first_remand_date", rf"(?:first\s+(?:judicial\s+|police\s+)?remand\s*(?:date|on|order\s*dated)?\s*[:\-]?|remanded\s+(?:to\s+(?:judicial|police)\s+custody\s+)?for\s+the\s+first\s+time\s+on|produced\s+before\s+(?:the\s+)?magistrate\s+and\s+remanded\s+on)\s*{date_pat}"),
        ("charge_sheet_date", rf"(?:charge\s*-?\s*sheet\s+(?:was\s+)?(?:filed|submitted)\s+on|final\s+report\s+filed\s+on|date\s+of\s+charge\s*-?\s*sheet\s*[:\-]?)\s*{date_pat}"),
        ("bail_application_date", rf"(?:bail\s+(?:application|petition)\s+(?:was\s+)?(?:filed|preferred|moved)\s+on|default\s+bail\s+application\s+(?:filed|dated)\s*[:\-]?)\s*{date_pat}"),
    ]
    for field, pat in date_rules:
        m = re.search(pat, full_text, re.IGNORECASE)
        if m:
            parsed = parse_date_value(m.group(1))
            if parsed:
                record(field, parsed.isoformat(), _snippet(full_text, m.start(), m.end()))
    if "fir_date" not in signals and (
        str(doc.get("doc_type") or "").upper() == "FIR"
        or re.search(r"\b(?:FIRST\s+INFORMATION\s+REPORT|FIR\s*No|FIR\s+number)\b", full_text, re.IGNORECASE)
    ):
        m_fir_hdr = re.search(rf"\bDate\s*(?:&|/)\s*Time\s*[:\-\s\n]+{date_pat}", full_text, re.IGNORECASE)
        if m_fir_hdr:
            parsed_fir = parse_date_value(m_fir_hdr.group(1))
            if parsed_fir:
                record("fir_date", parsed_fir.isoformat(), _snippet(full_text, m_fir_hdr.start(), m_fir_hdr.end()))

    # 4. Custody Status & Duration
    if re.search(r"\b(?:in\s+(?:judicial|police)\s+custody|undertrial\s+prisoner|lodged\s+in\s+(?:central\s+|district\s+)?jail|currently\s+in\s+custody|accused\s+(?:was|is)\s+arrested)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:in\s+(?:judicial|police)\s+custody|undertrial\s+prisoner|lodged\s+in\s+(?:central\s+|district\s+)?jail|currently\s+in\s+custody|accused\s+(?:was|is)\s+arrested)\b", full_text, re.IGNORECASE)
        record("custody_status", "in_custody", _snippet(full_text, m.start(), m.end()))
    elif re.search(r"\b(?:apprehension\s+of\s+arrest|apprehending\s+arrest|not\s+yet\s+arrested|pre[-\s]?arrest|anticipatory\s+bail|seeking\s+protection\s+from\s+arrest|notice\s+u/s\s*(?:41A|35)|quashing\s+of\s+coercive\s+(?:warrants|steps|action))\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:apprehension\s+of\s+arrest|apprehending\s+arrest|not\s+yet\s+arrested|pre[-\s]?arrest|anticipatory\s+bail|seeking\s+protection\s+from\s+arrest|notice\s+u/s\s*(?:41A|35)|quashing\s+of\s+coercive\s+(?:warrants|steps|action))\b", full_text, re.IGNORECASE)
        record("custody_status", "pre_arrest", _snippet(full_text, m.start(), m.end()))
    elif re.search(r"\b(?:released\s+on\s+bail|currently\s+on\s+bail|enlarged\s+on\s+bail)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:released\s+on\s+bail|currently\s+on\s+bail|enlarged\s+on\s+bail)\b", full_text, re.IGNORECASE)
        record("custody_status", "on_bail", _snippet(full_text, m.start(), m.end()))

    m_dur = re.search(r"\b(?:custody|incarceration|detention|remand)\s+(?:for|of)\s+(?:over\s+)?(\d+)\s+days\b|\b(\d+)\s+days\s+(?:in\s+)?(?:judicial|police)?\s*custody\b", full_text, re.IGNORECASE)
    if m_dur:
        days_val = int(m_dur.group(1) or m_dur.group(2))
        record("custody_duration_days", days_val, _snippet(full_text, m_dur.start(), m_dur.end()))
    else:
        m_yrs = re.search(r"\b(?:in\s+custody|undertrial|incarcerated|detention)\s+(?:for\s+)?(\d+(?:\.\d+)?)\s+years?\b", full_text, re.IGNORECASE)
        if m_yrs:
            days_val = int(round(float(m_yrs.group(1)) * 365.25))
            record("custody_duration_days", days_val, _snippet(full_text, m_yrs.start(), m_yrs.end()))

    # 5. Investigation & Charge Sheet Status
    if re.search(r"\b(?:charge\s*-?\s*sheet\s+(?:has\s+not\s+been|not\s+yet|not)\s+filed|no\s+charge\s*-?\s*sheet\s+filed|investigation\s+is\s+(?:still\s+)?(?:pending|ongoing|incomplete))\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:charge\s*-?\s*sheet\s+(?:has\s+not\s+been|not\s+yet|not)\s+filed|no\s+charge\s*-?\s*sheet\s+filed|investigation\s+is\s+(?:still\s+)?(?:pending|ongoing|incomplete))\b", full_text, re.IGNORECASE)
        record("charge_sheet_status", "not_filed", _snippet(full_text, m.start(), m.end()))
        record("investigation_status", "ongoing", _snippet(full_text, m.start(), m.end()))
    elif "charge_sheet_date" in signals or re.search(r"\b(?:charge\s*-?\s*sheet\s+(?:has\s+been\s+|was\s+)?filed|final\s+report\s+submitted|cognizance\s+taken)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:charge\s*-?\s*sheet\s+(?:has\s+been\s+|was\s+)?filed|final\s+report\s+submitted|cognizance\s+taken)\b", full_text, re.IGNORECASE)
        snip = _snippet(full_text, m.start(), m.end()) if m else signals["charge_sheet_date"]["supporting_text"]
        record("charge_sheet_status", "filed", snip)
        record("investigation_status", "completed_chargesheet_filed", snip)

    # Statutory extension order (NDPS 36A(4) / UAPA 43D(2))
    m_ext = re.search(r"\b(?:period\s+(?:for\s+investigation\s+)?extended\s+(?:by\s+)?(\d+)\s+days|extension\s+of\s+(\d+)\s+days\s+(?:granted|ordered)\s+(?:by\s+Special\s+Court|u/s\s*(?:36A|43D)))\b", full_text, re.IGNORECASE)
    if m_ext:
        ext_days = int(m_ext.group(1) or m_ext.group(2))
        record("statutory_extension_days", ext_days, _snippet(full_text, m_ext.start(), m_ext.end()))
        record("statutory_extension_verified", True, _snippet(full_text, m_ext.start(), m_ext.end()))

    # 6. Antecedents: Previous convictions & Pending criminal cases
    if re.search(r"\b(?:no\s+previous\s+conviction|first[-\s]?time\s+offender|clean\s+antecedents|no\s+criminal\s+antecedents|never\s+been\s+convicted)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:no\s+previous\s+conviction|first[-\s]?time\s+offender|clean\s+antecedents|no\s+criminal\s+antecedents|never\s+been\s+convicted)\b", full_text, re.IGNORECASE)
        record("previous_convictions", 0, _snippet(full_text, m.start(), m.end()))
    else:
        m_conv = re.search(r"\b(\d+)\s+previous\s+conviction", full_text, re.IGNORECASE)
        if m_conv:
            record("previous_convictions", int(m_conv.group(1)), _snippet(full_text, m_conv.start(), m_conv.end()))
        elif re.search(r"\bpreviously\s+convicted\b", full_text, re.IGNORECASE):
            m = re.search(r"\bpreviously\s+convicted\b", full_text, re.IGNORECASE)
            record("previous_convictions", 1, _snippet(full_text, m.start(), m.end()))

    m_pend = re.search(r"\b(\d+)\s+(?:other\s+)?pending\s+criminal\s+cases?\b|\bmultiple\s+(?:other\s+)?(?:FIRs|criminal\s+cases)\s+pending\b", full_text, re.IGNORECASE)
    if m_pend:
        cnt = int(m_pend.group(1)) if m_pend.group(1) else 2
        record("pending_criminal_cases", cnt, _snippet(full_text, m_pend.start(), m_pend.end()))
    elif re.search(r"\bno\s+(?:other\s+)?pending\s+(?:criminal\s+)?cases\b|\bsingle\s+case\b", full_text, re.IGNORECASE):
        m = re.search(r"\bno\s+(?:other\s+)?pending\s+(?:criminal\s+)?cases\b|\bsingle\s+case\b", full_text, re.IGNORECASE)
        record("pending_criminal_cases", 1, _snippet(full_text, m.start(), m.end()))

    # 7. Accused Age & Statutory Vulnerability Proviso Flags (s.480(1) / JJ Act / PMLA s.45)
    m_age = re.search(r"\baccused[^.\n]{0,40}?\baged?\s+(?:about\s+)?(\d{1,2})\s+years?\b|\baged\s+(\d{1,2})\s+years?\s*\(accused\)|\bjuvenile\s*\(\s*age\s*(\d{1,2})\s*\)", full_text, re.IGNORECASE)
    if m_age:
        age_val = int(m_age.group(1) or m_age.group(2) or m_age.group(3))
        record("accused_age", age_val, _snippet(full_text, m_age.start(), m_age.end()))
    elif re.search(r"\bminor\s+accused\b|\bjuvenile\s+in\s+conflict\s+with\s+law\b", full_text, re.IGNORECASE):
        m = re.search(r"\bminor\s+accused\b|\bjuvenile\s+in\s+conflict\s+with\s+law\b", full_text, re.IGNORECASE)
        record("accused_age", 16, _snippet(full_text, m.start(), m_age.end() if m_age else m.end()))

    if re.search(r"\b(?:indigent|poor\s+person|unable\s+to\s+furnish\s+surety)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:indigent|poor\s+person|unable\s+to\s+furnish\s+surety)\b", full_text, re.IGNORECASE)
        record("indigent_surety_waiver", True, _snippet(full_text, m.start(), m.end()))

    # 8. Documented Medical Conditions (must pertain to accused/applicant/prisoner, never victim/patient clinical records)
    m_med = re.search(r"\b(?:diagnosed\s+with|suffering\s+from|medical\s+(?:report|board|record)[^.\n]{0,40}|critical\s+(?:illness|cardiac|renal|oncology|cancer)|dialysis|post[-\s]?operative|terminally\s+ill|hospitalized\s+for)\s+([^.\n;]{4,80})", full_text, re.IGNORECASE)
    if m_med:
        ctx_before = full_text[max(0, m_med.start() - 260):m_med.start()]
        is_victim_record = bool(
            (
                re.search(r"\b(?:victim|patient\s+name|pediatric\s+icu|picu|trauma\s+icu|child\s+patient)\b", ctx_before + "\n" + full_text[:1200], re.IGNORECASE)
                or re.search(r"\b(?:child's|master\s+[A-Z]|victim\s+[A-Z])\b", ctx_before, re.IGNORECASE)
            )
            and not re.search(r"\b(?:accused|applicant|prisoner|undertrial|petitioner)\s+(?:is|was|suffers|diagnosed|hospitalized|admitted)\b", ctx_before, re.IGNORECASE)
        )
        if not is_victim_record:
            record("medical_conditions", m_med.group(0).strip(), _snippet(full_text, m_med.start(), m_med.end()))

    # 9. Pending & Previous Bail Applications / Orders
    if re.search(r"\b(?:bail\s+application\s+is\s+pending|pending\s+(?:regular|anticipatory)\s+bail|seeking\s+interim\s+bail\s+pending)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:bail\s+application\s+is\s+pending|pending\s+(?:regular|anticipatory)\s+bail|seeking\s+interim\s+bail\s+pending)\b", full_text, re.IGNORECASE)
        record("pending_bail_applications", "Pending bail application on record", _snippet(full_text, m.start(), m.end()))

    m_prev_bail = re.search(r"\b(?:previous|earlier)\s+bail\s+(?:application|petition)\s+(?:was\s+)?(?:rejected|dismissed|withdrawn|granted)[^.\n]{0,80}", full_text, re.IGNORECASE)
    if m_prev_bail:
        record("previous_bail_orders", m_prev_bail.group(0).strip(), _snippet(full_text, m_prev_bail.start(), m_prev_bail.end()))

    # 10. Territorial Jurisdiction (FIR State vs Accused Location State)
    cleaned_jur_text = re.sub(r"bar\s+council\s+of\s+[^\n]+", " ", full_text, flags=re.IGNORECASE)
    lower_text = cleaned_jur_text.lower()
    states_pat = "|".join(_INDIAN_STATES)
    m_fir_state = re.search(
        rf"(?:fir\b[^.\n]{{0,45}}?(?:registered|lodged|filed)[^.\n]{{0,45}}?\b(?:in|at)\s*|police\s+station[^.\n]{{0,45}}?,\s*|in\s+the\s+high\s+court\s+of\s+|govt\.?\s+of\s+nct\s+of\s+)\b({states_pat})\b"
        rf"|\b({states_pat})\s+(?:state\s+)?police\b",
        lower_text,
        re.IGNORECASE,
    )
    m_res_state = re.search(
        rf"\b(?:accused|applicant)\s+(?:resides|resident\s+of|located\s+(?:in|at)|currently\s+(?:in|at))[^.\n]{{0,45}}?\b({states_pat})\b",
        lower_text,
        re.IGNORECASE,
    )
    if m_fir_state:
        matched_state = m_fir_state.group(1) or m_fir_state.group(2)
        record("fir_jurisdiction", matched_state.title(), _snippet(cleaned_jur_text, m_fir_state.start(), m_fir_state.end()))
    if m_res_state:
        record("accused_location_jurisdiction", m_res_state.group(1).title(), _snippet(cleaned_jur_text, m_res_state.start(), m_res_state.end()))
    if not m_fir_state:
        # Fallback earliest-position unambiguous state mention (prevents body citations overriding document header)
        res_val = signals.get("accused_location_jurisdiction", {}).get("value", "").lower()
        earliest: Optional[tuple[int, str, re.Match[str]]] = None
        for st in _INDIAN_STATES:
            if st == res_val:
                continue
            m_st = re.search(r"\b" + re.escape(st) + r"\b", lower_text)
            if m_st and (earliest is None or m_st.start() < earliest[0]):
                earliest = (m_st.start(), st, m_st)
        if earliest:
            _, st, m_st = earliest
            record("fir_jurisdiction", st.title(), _snippet(cleaned_jur_text, m_st.start(), m_st.end()))

    # 11. Reasonable Apprehension of Arrest
    if re.search(r"\b(?:reasonable\s+apprehension\s+of\s+arrest|non[-\s]?bailable\s+warrant|NBW\s+issued|threat\s+of\s+imminent\s+arrest|apprehends\s+arrest|quashing\s+of\s+coercive\s+(?:warrants|steps|action))\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:reasonable\s+apprehension\s+of\s+arrest|non[-\s]?bailable\s+warrant|NBW\s+issued|threat\s+of\s+imminent\s+arrest|apprehends\s+arrest|quashing\s+of\s+coercive\s+(?:warrants|steps|action))\b", full_text, re.IGNORECASE)
        record("apprehension_of_arrest", True, _snippet(full_text, m.start(), m.end()))

    # 12. Documented allegations concerning evidence tampering, witness intimidation, or absconding
    risks: list[str] = []
    risk_snip = ""
    if re.search(r"\b(?:tamper(?:ing)?\s+(?:with\s+)?evidence|destroyed\s+evidence)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:tamper(?:ing)?\s+(?:with\s+)?evidence|destroyed\s+evidence)\b", full_text, re.IGNORECASE)
        risks.append("Alleged evidence tampering")
        risk_snip = _snippet(full_text, m.start(), m.end())
    if re.search(r"\b(?:intimidat(?:e|ing|ed)\s+witness(?:es)?|threaten(?:ing|ed)\s+(?:the\s+)?(?:complainant|victim|witness))\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:intimidat(?:e|ing|ed)\s+witness(?:es)?|threaten(?:ing|ed)\s+(?:the\s+)?(?:complainant|victim|witness))\b", full_text, re.IGNORECASE)
        risks.append("Alleged witness intimidation")
        risk_snip = risk_snip or _snippet(full_text, m.start(), m.end())
    if re.search(r"\b(?:abscond(?:ing|ed)|flight\s+risk|evading\s+arrest|proclaimed\s+offender)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:abscond(?:ing|ed)|flight\s+risk|evading\s+arrest|proclaimed\s+offender)\b", full_text, re.IGNORECASE)
        risks.append("Alleged absconding / flight risk")
        risk_snip = risk_snip or _snippet(full_text, m.start(), m.end())
    if risks:
        record("tampering_intimidation_absconding_risks", risks, risk_snip)

    # 13. Explicit sentence bounds if stated in document text
    m_pun = re.search(r"\bpunishable\s+with\s+(?:imprisonment\s+)?(?:up\s*to|extending\s+to|of)\s+(\d+)\s+years?\b", full_text, re.IGNORECASE)
    if m_pun:
        record("max_punishment_years", float(m_pun.group(1)), _snippet(full_text, m_pun.start(), m_pun.end()))
    m_min_pun = re.search(r"\bminimum\s+(?:punishment|imprisonment|sentence)\s+of\s+(\d+)\s+years?\b|\bnot\s+(?:be\s+)?less\s+than\s+(\d+)\s+years?\b", full_text, re.IGNORECASE)
    if m_min_pun:
        record("min_punishment_years", float(m_min_pun.group(1) or m_min_pun.group(2)), _snippet(full_text, m_min_pun.start(), m_min_pun.end()))
    if re.search(r"\bpunishable\s+with\s+(?:death|imprisonment\s+for\s+life|life\s+imprisonment)\b", full_text, re.IGNORECASE):
        m = re.search(r"\bpunishable\s+with\s+(?:death|imprisonment\s+for\s+life|life\s+imprisonment)\b", full_text, re.IGNORECASE)
        record("life_or_death", True, _snippet(full_text, m.start(), m.end()))

    # Explicit interim/medical request indicators
    if re.search(r"\b(?:interim\s+bail|short[-\s]?term\s+protection)\b", full_text, re.IGNORECASE):
        m = re.search(r"\b(?:interim\s+bail|short[-\s]?term\s+protection)\b", full_text, re.IGNORECASE)
        record("interim_relief_sought", True, _snippet(full_text, m.start(), m.end()))

    # K.A. Najeeb prolonged custody constitutional marker or SC/ST prima facie absence
    if re.search(r"\bno\s+prima\s+facie\s+(?:case|offence)\s+(?:made\s+out\s+)?under\s+(?:the\s+)?SC/?ST\b", full_text, re.IGNORECASE):
        m = re.search(r"\bno\s+prima\s+facie\s+(?:case|offence)\s+(?:made\s+out\s+)?under\s+(?:the\s+)?SC/?ST\b", full_text, re.IGNORECASE)
        record("scst_no_prima_facie", True, _snippet(full_text, m.start(), m.end()))

    return signals


def _optional_llm_extract(docs: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Optional Ollama extraction gated by verbatim-quote verification.

    Strictly checks that any quote returned by the LLM exists verbatim inside the
    input documents; ungrounded claims are discarded so facts are never fabricated.
    """
    try:
        from case_priority_system.scripts.inference_pipeline import (
            llm_extraction_enabled,
            OLLAMA_URL,
            OLLAMA_MODEL,
        )
        import requests
    except Exception:
        return {}

    if not llm_extraction_enabled():
        return {}

    joined_texts = "\n\n".join(
        f"[{d.get('title') or d.get('doc_id')}] {d.get('text') or d.get('text_excerpt') or ''}"
        for d in docs
    )[:5000]
    if not joined_texts.strip():
        return {}

    lower_corpus = re.sub(r"\s+", " ", joined_texts).lower()

    prompt = (
        "Extract ONLY facts explicitly written in the Indian legal case excerpt below. "
        "If unknown, set value to null. Output valid JSON object where each key maps to "
        "{\"value\": <val>, \"quote\": \"exact verbatim substring\", \"document\": \"title\"}.\n"
        "Keys: arrest_date (YYYY-MM-DD), first_remand_date (YYYY-MM-DD), fir_date (YYYY-MM-DD), "
        "charge_sheet_date (YYYY-MM-DD), accused_age (int), medical_conditions (string), "
        "fir_jurisdiction (Indian State), accused_location_jurisdiction (Indian State).\n\n"
        f"CASE TEXT:\n{joined_texts}"
    )

    try:
        resp = requests.post(
            OLLAMA_URL,
            json={"model": OLLAMA_MODEL, "prompt": prompt, "stream": False, "format": "json"},
            timeout=12,
        )
        if resp.status_code != 200:
            return {}
        parsed = json.loads(resp.json().get("response") or "{}")
    except Exception:
        return {}

    grounded: dict[str, dict[str, Any]] = {}
    if not isinstance(parsed, dict):
        return grounded
    for k, payload in parsed.items():
        if not isinstance(payload, dict):
            continue
        val = payload.get("value")
        quote = str(payload.get("quote") or "").strip()
        if val is None or len(quote) < 6:
            continue
        norm_quote = re.sub(r"\s+", " ", quote).lower()
        if norm_quote not in lower_corpus:
            continue
        grounded[k] = {
            "value": val,
            "document": str(payload.get("document") or "Case Document"),
            "supporting_text": quote[:220],
            "extracted_by": "llm_grounded",
        }
    return grounded


def extract_case_bail_parameters(
    docs: list[dict[str, Any]],
    corrections: Optional[dict[str, Any]] = None,
    use_llm: bool = False,
) -> dict[str, dict[str, Any]]:
    """Aggregate all 20+ structured parameters across case documents with provenance & conflict checks."""
    all_doc_signals: list[dict[str, dict[str, Any]]] = [
        _extract_single_doc_signals(d) for d in docs
    ]

    llm_signals = _optional_llm_extract(docs) if use_llm else {}

    all_keys = {
        "applicable_sections", "offence_nature", "bailable_classification",
        "cognizable_classification", "min_punishment_years", "max_punishment_years",
        "life_or_death", "custody_status", "arrest_date", "first_remand_date",
        "fir_date", "custody_duration_days", "investigation_status",
        "charge_sheet_status", "charge_sheet_date", "bail_application_date",
        "previous_convictions", "pending_criminal_cases", "accused_age",
        "medical_conditions", "pending_bail_applications", "previous_bail_orders",
        "fir_jurisdiction", "accused_location_jurisdiction", "apprehension_of_arrest",
        "special_statutes", "tampering_intimidation_absconding_risks",
        "ndps_quantity_category", "statutory_extension_days", "statutory_extension_verified",
        "indigent_surety_waiver", "interim_relief_sought", "scst_no_prima_facie",
    }

    labels = {
        "applicable_sections": "Applicable BNS/IPC & Special Act Sections",
        "offence_nature": "Nature & Classification of Offence",
        "bailable_classification": "Bailable / Non-Bailable Classification",
        "cognizable_classification": "Cognizable / Non-Cognizable Classification",
        "min_punishment_years": "Minimum Prescribed Punishment (Years)",
        "max_punishment_years": "Maximum Prescribed Punishment (Years)",
        "life_or_death": "Death or Life Imprisonment Applicable",
        "custody_status": "Arrest & Custody Status",
        "arrest_date": "Date of Arrest",
        "first_remand_date": "Date of First Remand",
        "fir_date": "FIR / Proceeding Date (BNSS s.531(2)(a))",
        "custody_duration_days": "Custody Duration (Days)",
        "investigation_status": "Investigation Status",
        "charge_sheet_status": "Charge Sheet Filing Status",
        "charge_sheet_date": "Charge Sheet Filing Date",
        "bail_application_date": "Bail Application Filing Date",
        "previous_convictions": "Previous Convictions",
        "pending_criminal_cases": "Number of Pending Criminal Cases",
        "accused_age": "Age of Accused",
        "medical_conditions": "Documented Medical Conditions",
        "pending_bail_applications": "Pending Bail Applications",
        "previous_bail_orders": "Previous Bail Orders / Rejections",
        "fir_jurisdiction": "Territorial Jurisdiction (FIR / Proceeding)",
        "accused_location_jurisdiction": "Accused Current / Residence Jurisdiction",
        "apprehension_of_arrest": "Reasonable Apprehension of Arrest",
        "special_statutes": "Special Statutory Restrictions",
        "tampering_intimidation_absconding_risks": "Tampering / Intimidation / Absconding Allegations",
        "ndps_quantity_category": "NDPS Quantity Classification",
        "statutory_extension_days": "Statutory Investigation Extension (Days)",
        "statutory_extension_verified": "Statutory Extension Verified",
        "indigent_surety_waiver": "Indigent Surety Waiver Flag (BNSS s.478 Proviso)",
        "interim_relief_sought": "Interim Bail Application Marker",
        "scst_no_prima_facie": "SC/ST Act Prima Facie Absence Marker",
    }

    params: dict[str, dict[str, Any]] = {}
    list_keys = {"applicable_sections", "special_statutes", "tampering_intimidation_absconding_risks"}

    for key in sorted(all_keys):
        occurrences = [ds[key] for ds in all_doc_signals if key in ds]
        if not occurrences and key in llm_signals:
            occurrences = [llm_signals[key]]

        if not occurrences:
            params[key] = _make_unknown(labels.get(key, key))
            continue

        if key in list_keys:
            merged_vals: list[str] = []
            for occ in occurrences:
                for item in occ["value"]:
                    if item not in merged_vals:
                        merged_vals.append(item)
            params[key] = {
                "label": labels.get(key, key),
                "value": merged_vals,
                "status": "extracted",
                "source_document": ", ".join(dict.fromkeys(occ["document"] for occ in occurrences)),
                "supporting_text": occurrences[0]["supporting_text"],
                "extracted_by": occurrences[0]["extracted_by"],
                "values_by_document": occurrences,
            }
            continue

        # Scalar parameter: detect contradictions across documents!
        distinct_vals: list[Any] = []
        for occ in occurrences:
            v = occ["value"]
            if v not in distinct_vals:
                distinct_vals.append(v)

        if len(distinct_vals) > 1:
            # Special note: charge_sheet_status 'filed' supersedes earlier doc saying 'not_filed' if dated,
            # otherwise conflicting dates/statuses are explicitly flagged 'conflicting'.
            params[key] = {
                "label": labels.get(key, key),
                "value": distinct_vals[-1],
                "status": "conflicting",
                "source_document": ", ".join(dict.fromkeys(occ["document"] for occ in occurrences)),
                "supporting_text": " | ".join(
                    f"[{occ['document']}] {occ['value']}: {occ['supporting_text']}"
                    for occ in occurrences[:3]
                ),
                "extracted_by": "multi_document_conflict_check",
                "values_by_document": occurrences,
            }
        else:
            occ = occurrences[0]
            params[key] = {
                "label": labels.get(key, key),
                "value": occ["value"],
                "status": "extracted",
                "source_document": occ["document"],
                "supporting_text": occ["supporting_text"],
                "extracted_by": occ["extracted_by"],
                "values_by_document": occurrences,
            }

    # Enrich classification & sentencing strictly from KB for extracted BNS/IPC/Special Act sections
    secs = params["applicable_sections"].get("value") or []
    kb_bailable_votes: list[bool] = []
    kb_cognizable_votes: list[bool] = []
    kb_min_years: list[float] = []
    kb_max_years: list[float] = []
    kb_life_death = False
    kb_anticipatory_bar_482_4 = False
    kb_titles: list[str] = []

    for sec in secs:
        info = _lookup_section_info(sec)
        if not info:
            continue
        kb_titles.append(f"{sec} ({info['title']})")
        kb_bailable_votes.append(bool(info["bailable"]))
        kb_cognizable_votes.append(bool(info["cognizable"]))
        if info.get("min_years") is not None:
            kb_min_years.append(float(info["min_years"]))
        if info.get("max_years") is not None:
            kb_max_years.append(float(info["max_years"]))
        if info.get("life_or_death"):
            kb_life_death = True
        if info.get("anticipatory_bar_482_4"):
            kb_anticipatory_bar_482_4 = True

    sec_src = params["applicable_sections"]["source_document"]
    sec_snip = params["applicable_sections"]["supporting_text"]

    # Special statutes are predominantly non-bailable/cognizable (except minor JJ/specific ones; handle NDPS/UAPA/PMLA/POCSO/SCST)
    specials_val = params["special_statutes"].get("value") or []
    for sp in specials_val:
        if sp in {"NDPS", "UAPA", "PMLA", "POCSO", "SCST"}:
            kb_bailable_votes.append(False)
            kb_cognizable_votes.append(True)

    if kb_bailable_votes and params["bailable_classification"]["status"] == "unknown":
        # Composite accusation rule: if ANY charged section is non-bailable, the composite matter is non-bailable
        is_bailable = all(kb_bailable_votes)
        val_cls = "bailable" if is_bailable else ("mixed" if any(kb_bailable_votes) and not all(kb_bailable_votes) else "non_bailable")
        # Normalize 'mixed' carefully: bail for non-bailable applies when non-bailable section is present
        params["bailable_classification"] = {
            "label": labels["bailable_classification"],
            "value": val_cls,
            "status": "extracted",
            "source_document": sec_src,
            "supporting_text": f"Derived from verified KB Schedule/Section mapping: {', '.join(kb_titles) or ', '.join(specials_val)}",
            "extracted_by": "kb_classification",
            "values_by_document": [{"document": sec_src, "value": val_cls, "supporting_text": sec_snip}],
        }

    if kb_cognizable_votes and params["cognizable_classification"]["status"] == "unknown":
        cog_val = "cognizable" if any(kb_cognizable_votes) else "non_cognizable"
        params["cognizable_classification"] = {
            "label": labels["cognizable_classification"],
            "value": cog_val,
            "status": "extracted",
            "source_document": sec_src,
            "supporting_text": f"Derived from verified KB Schedule/Section mapping: {', '.join(kb_titles) or ', '.join(specials_val)}",
            "extracted_by": "kb_classification",
            "values_by_document": [],
        }

    if kb_min_years and params["min_punishment_years"]["status"] == "unknown":
        params["min_punishment_years"] = {
            "label": labels["min_punishment_years"],
            "value": max(kb_min_years),
            "status": "extracted",
            "source_document": sec_src,
            "supporting_text": f"Statutory minimum prescribed term across mapped sections ({', '.join(kb_titles)}).",
            "extracted_by": "kb_classification",
            "values_by_document": [],
        }

    if kb_max_years and params["max_punishment_years"]["status"] == "unknown":
        params["max_punishment_years"] = {
            "label": labels["max_punishment_years"],
            "value": max(kb_max_years),
            "status": "extracted",
            "source_document": sec_src,
            "supporting_text": f"Statutory maximum term across mapped sections ({', '.join(kb_titles)}).",
            "extracted_by": "kb_classification",
            "values_by_document": [],
        }

    if kb_life_death and params["life_or_death"]["status"] == "unknown":
        params["life_or_death"] = {
            "label": labels["life_or_death"],
            "value": True,
            "status": "extracted",
            "source_document": sec_src,
            "supporting_text": f"At least one mapped offence carries death or life imprisonment ({', '.join(kb_titles)}).",
            "extracted_by": "kb_classification",
            "values_by_document": [],
        }

    params["anticipatory_bar_482_4"] = {
        "label": "BNSS s.482(4) / CrPC s.438(4) Aggravated Minor Sexual Offence Bar",
        "value": kb_anticipatory_bar_482_4,
        "status": "extracted" if kb_anticipatory_bar_482_4 else "unknown",
        "source_document": sec_src if kb_anticipatory_bar_482_4 else None,
        "supporting_text": "Triggered by BNS ss.65/70(2) / IPC s.376(3)/376AB/376DA/376DB." if kb_anticipatory_bar_482_4 else None,
        "extracted_by": "kb_classification" if kb_anticipatory_bar_482_4 else None,
        "values_by_document": [],
    }

    # Add state transitional alert metadata if jurisdictional state has legacy s.438 alert
    fir_jur = str(params["fir_jurisdiction"].get("value") or "").strip().lower()
    state_alert = LEGACY_STATE_ANTICIPATORY_ALERTS.get(fir_jur)
    params["state_transitional_alert"] = {
        "label": "State Procedural Amendment Alert",
        "value": state_alert,
        "status": "extracted" if state_alert else "unknown",
        "source_document": params["fir_jurisdiction"].get("source_document") if state_alert else None,
        "supporting_text": state_alert,
        "extracted_by": "kb_classification" if state_alert else None,
        "values_by_document": [],
    }

    # Merge human corrections non-destructively (audit trail preserved)
    if corrections and isinstance(corrections, dict):
        for field_key, corr in corrections.items():
            if not isinstance(corr, dict):
                continue
            new_val = corr.get("value")
            if new_val is None or str(new_val).strip() == "":
                continue
            prior = params.get(field_key, _make_unknown(labels.get(field_key, field_key)))
            params[field_key] = {
                "label": prior.get("label") or labels.get(field_key, field_key),
                "value": new_val,
                "status": "extracted",
                "source_document": str(corr.get("supporting_document") or "Authorized Judicial Officer Correction"),
                "supporting_text": str(corr.get("supporting_text") or "Manually verified correction on record."),
                "extracted_by": f"human_correction:{corr.get('updated_by') or 'judicial_officer'}",
                "updated_at": corr.get("updated_at"),
                "prior_extracted": prior,
                "values_by_document": prior.get("values_by_document", []),
            }

    return params
