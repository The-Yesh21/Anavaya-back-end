"""Case-level PDF report for the whole-case analysis.

Renders one printable PDF per CASE (ANV-YYYY-NNNN) summarising the analysis
over ALL evidence: merged features, the deterministic merge rules with their
provenance, the corroboration map, per-document priorities, and the case-level
constitutional opinion. Reuses the styling helpers from generate_case_report.

Everything rendered here is deterministic output from the pipeline — the LLM
extracted per-document features upstream only; the merge, the Decision Tree
priority and the constitutional analysis are rule-based.
"""

from __future__ import annotations

import os
import sys
from datetime import datetime

_scripts_dir = os.path.dirname(os.path.abspath(__file__))
if _scripts_dir not in sys.path:
    sys.path.insert(0, _scripts_dir)
if os.path.abspath(os.path.join(_scripts_dir, "..", "..")) not in sys.path:
    sys.path.insert(0, os.path.abspath(os.path.join(_scripts_dir, "..", "..")))

from generate_case_report import (  # noqa: E402
    CSS,
    PRIORITY_THEME,
    chip,
    doctrines_block,
    esc,
    hero_header,
    legal_notice_box,
    md_paragraphs,
    priority_badge,
    render_pdf,
    rights_block,
    section,
    summary_box,
)

try:
    from case_priority_system.scripts.delay_precedents import get_delay_precedents
except ImportError:
    from delay_precedents import get_delay_precedents

REPORTS_DIR = os.path.join("case_priority_system", "reports")

_NARRATIVE_KEYS = ("main_parties", "case_category", "crime_type",
                   "severity", "vulnerability", "influence", "plain_summary")


def delay_precedents_block(precedents):
    if not precedents:
        return "<p>No specific delay-cost precedents recorded.</p>"
    items = []
    for p in precedents:
        items.append(
            f'<div style="margin-bottom:12px;padding:10px 12px;background:#F9FAFB;border-left:4px solid #B45309;border-radius:3px;">'
            f'<div style="font-size:12px;font-weight:bold;color:#1F2937;">{esc(p.get("case_title", ""))} '
            f'<span style="font-size:10px;font-weight:normal;color:#6B7280;background:#E5E7EB;padding:1px 5px;border-radius:3px;">{esc(p.get("citation", ""))}</span></div>'
            f'<div style="font-size:11px;color:#92400E;font-weight:bold;margin:2px 0;">Cost of Delay: {esc(p.get("cost_category", ""))} · {esc(p.get("delay_period", ""))}</div>'
            f'<div style="font-size:11px;color:#374151;margin-top:3px;"><strong>Factual Delay:</strong> {esc(p.get("factual_delay", ""))}</div>'
            f'<div style="font-size:11px;color:#374151;margin-top:2px;"><strong>Toll / Consequence:</strong> {esc(p.get("human_or_economic_toll", ""))}</div>'
            f'<div style="font-size:11px;color:#1E3A8A;margin-top:2px;"><strong>Judicial Ruling:</strong> {esc(p.get("judicial_ruling", ""))}</div>'
            f'<div style="font-size:11px;color:#4B5563;font-style:italic;margin-top:3px;">{esc(p.get("priority_mandate", ""))}</div>'
            f'</div>'
        )
    return "".join(items)


def bail_intelligence_block(bail_intel) -> str:
    """Render all 12 BERE report sections cleanly using MuPDF-safe HTML tables and lists."""
    if not bail_intel or not isinstance(bail_intel, dict):
        return "<p>Bail Intelligence (BERE) assessment not yet computed for this case.</p>"

    ov = bail_intel.get("overview") or {}
    det = bail_intel.get("detention_analysis") or {}
    proc = det.get("procedural_framework") or {}
    pathways = bail_intel.get("pathways") or []
    params = bail_intel.get("extracted_parameters") or {}
    missing = bail_intel.get("missing_information") or []
    limits = bail_intel.get("limitations_and_verification") or []
    safeguards = bail_intel.get("ethical_safeguards") or []
    refs = bail_intel.get("retrieved_references") or []

    # 1. Overview & Applicable Legal Framework
    framework_html = (
        f"<p><strong>Applicable Procedural Framework:</strong> {esc(str(proc.get('applicable_code', 'Unknown')))}<br>"
        f"<strong>Transition / Savings Basis:</strong> {esc(str(proc.get('savings_rule', '')))}<br>"
        f"<strong>Special Statutes Engaged:</strong> {esc(', '.join(ov.get('special_statutes_active') or []) or 'None detected')}<br>"
        f"<strong>Summary Counts:</strong> {ov.get('statutory_entitlements_count', 0)} Potential Statutory Entitlement(s), "
        f"{ov.get('discretionary_available_count', 0)} Discretionary / Conditional Remedy(ies), "
        f"{ov.get('verification_required_count', 0)} Legal Verification Required, "
        f"{ov.get('insufficient_info_count', 0)} Insufficient Information</p>"
    )

    # 2. Extracted Case Parameters Table
    param_rows = []
    for k, p in params.items():
        if not isinstance(p, dict):
            continue
        val = p.get("value")
        val_str = ", ".join(str(x) for x in val) if isinstance(val, list) else ("Unknown" if val is None else str(val))
        st = str(p.get("status") or "unknown")
        src = str(p.get("source_document") or "—")
        snip = str(p.get("supporting_text") or "")[:140]
        param_rows.append(
            f"<tr>"
            f"<td>{esc(str(p.get('label') or k))}</td>"
            f"<td><strong>{esc(val_str)}</strong></td>"
            f"<td>{esc(st.upper())}</td>"
            f"<td>{esc(src)}</td>"
            f"<td>{esc(snip)}</td>"
            f"</tr>"
        )
    params_table = (
        "<table class='merge-table'><thead><tr>"
        "<th>Parameter</th><th>Value</th><th>Status</th><th>Source Document</th><th>Supporting Excerpt</th>"
        "</tr></thead><tbody>" + ("".join(param_rows) or "<tr><td colspan='5'>No parameters extracted.</td></tr>") + "</tbody></table>"
    )

    # 3. Bail Pathways Table + Statutory/Discretionary Details & Citations
    pw_rows = []
    pw_details = []
    td_style = "vertical-align:top;padding:6px 8px;border-bottom:1px solid #E5E1D9;"
    for pw in pathways:
        cites = "; ".join(c.get("title", "") for c in (pw.get("verified_citations") or [])[:3])
        rests = "; ".join(pw.get("statutory_restrictions") or []) or "None triggered on current record"
        pw_rows.append(
            f"<tr>"
            f"<td style='{td_style}'><strong>{esc(str(pw.get('bail_type', '')))}</strong><br><span style='font-size:10px;color:#6B7280;'>{esc(str(pw.get('nature', '')))}</span></td>"
            f"<td style='{td_style}'><strong>{esc(str(pw.get('status', '')))}</strong></td>"
            f"<td style='{td_style}'>{esc(str(pw.get('governing_section', '')))}</td>"
            f"<td style='{td_style}'>{esc(str(pw.get('competent_authority', '')))}</td>"
            f"</tr>"
        )
        pw_details.append(
            f"<p><strong>{esc(str(pw.get('bail_type', '')))} [{esc(str(pw.get('status', '')))}]:</strong> "
            f"{esc(str(pw.get('reason', '')))}<br>"
            f"<em>Restrictions/Exceptions:</em> {esc(rests)}<br>"
            f"<em>Verified References:</em> {esc(cites)}</p>"
        )

    pathways_table = (
        "<table class='merge-table'><thead><tr>"
        "<th>Bail Pathway</th><th>Applicability Status</th><th>Governing Provision</th><th>Competent Judicial Authority</th>"
        "</tr></thead><tbody>" + ("".join(pw_rows) or "<tr><td colspan='4'>No pathways evaluated.</td></tr>") + "</tbody></table>"
    )

    # 4. Detention Calculation & Chronology
    custody_days_str = f"{det.get('custody_days')} days ({det.get('custody_basis', 'unknown')})" if det.get("custody_days") is not None else "Unknown"
    deadline_str = (
        f"{det.get('effective_investigation_deadline_days')} days ({det.get('deadline_statute', '')})"
        if det.get("effective_investigation_deadline_days") is not None
        else "Unknown"
    )
    det_html = (
        f"<p><strong>Detention &amp; Default Bail Summary:</strong> Custody Duration: {esc(custody_days_str)} | "
        f"Investigation Deadline: {esc(deadline_str)} | "
        f"Statutory Deadline Date: {esc(str(det.get('statutory_deadline_date') or 'Unresolved'))} ({esc(str(det.get('deadline_date_status', '')))})<br>"
        f"<strong>Default Bail Finding:</strong> {esc(str(det.get('default_bail_explanation', '')))}<br>"
        f"<strong>Undertrial Release (BNSS s.479 / CrPC s.436A):</strong> {esc(str(det.get('undertrial_explanation', '')))}</p>"
    )
    tl_rows = "".join(
        f"<tr><td>{esc(str(ev.get('label', '')))}</td>"
        f"<td>{esc(str(ev.get('date') or 'Unresolved'))}</td>"
        f"<td>{esc(str(ev.get('status', '')).upper())}</td>"
        f"<td>{esc(str(ev.get('detail', '')))}</td></tr>"
        for ev in (det.get("timeline_events") or [])
    )
    if tl_rows:
        det_html += (
            "<table class='merge-table'><thead><tr>"
            "<th>Milestone</th><th>Date</th><th>Date Status</th><th>Methodology Note</th>"
            "</tr></thead><tbody>" + tl_rows + "</tbody></table>"
        )

    # 5. Missing Info, Verified References, Limitations & Judicial Safeguards
    miss_html = (
        "<p><strong>Missing / Conflicting Information:</strong> "
        + (", ".join(esc(str(m.get("label", ""))) + f" ({esc(str(m.get('status', '')))})" for m in missing) or "None — core parameters extracted.")
        + "</p>"
    )
    refs_html = (
        "<p><strong>Retrieved Knowledge Base Provisions (Version " + esc(str(bail_intel.get("kb_version", ""))) + "):</strong> "
        + ("; ".join(f"{esc(str(r.get('rule_id', '')))}: {esc(str(r.get('statute', '')))} {esc(str(r.get('section', '')))}" for r in refs) or "Standard statutory KB applied.")
        + "</p>"
    )
    limits_html = (
        "<p><strong>Limitations &amp; Judicial Verification Requirements:</strong><br>"
        + "<br>".join(f"- {esc(str(l))}" for l in (limits + safeguards))
        + "</p>"
    )

    return (
        framework_html
        + "<h4 style='margin:8px 0 4px;'>Multi-Label Bail Applicability Matrix</h4>"
        + pathways_table
        + "<h4 style='margin:8px 0 4px;'>Statutory &amp; Discretionary Reasoning</h4>"
        + "".join(pw_details)
        + "<h4 style='margin:8px 0 4px;'>Detention Calculations &amp; Custody Chronology</h4>"
        + det_html
        + "<h4 style='margin:8px 0 4px;'>Extracted Case Parameters &amp; Document Traceability</h4>"
        + params_table
        + miss_html
        + refs_html
        + limits_html
    )


def build_whole_case_report_html(case_id, title, features, priority, analysis,
                                 merge_info=None, corroboration=None,
                                 per_doc=None, computed_at="", case_gist="",
                                 bail_intelligence=None) -> str:
    """Full HTML for the whole-case report (same look as per-document reports)."""
    now = computed_at or datetime.now().strftime("%d %B %Y, %H:%M")
    theme = PRIORITY_THEME.get(priority, PRIORITY_THEME["Medium"])

    merge_info = merge_info or {}
    corroboration = corroboration or {}
    per_doc = per_doc or []

    # Only the model-facing keys are merged features; anything else in the
    # dict (corroboration blobs etc.) is dropped from the chips row.
    features = {k: v for k, v in (features or {}).items() if k in _NARRATIVE_KEYS}

    parties = features.get("main_parties", "Unknown")
    summary = features.get("plain_summary", "Summary unavailable.")
    category = features.get("case_category", "N/A")
    crime_type = features.get("crime_type", "N/A")
    severity = features.get("severity", "N/A")
    vulnerability = features.get("vulnerability", "N/A")
    influence = features.get("influence", "N/A")

    rights = analysis.get("constitutional_rights_engaged", [])
    state_duty = analysis.get("state_duty_analysis", "N/A")
    rules_applied = analysis.get("priority_rules_detailed", "N/A")
    opinion = analysis.get("state_perspective_opinion", "N/A")
    balancing = analysis.get("balancing_analysis", "N/A")
    doctrines = analysis.get("applicable_doctrines", [])

    # ---- per-document breakdown table ---------------------------------
    doc_rows = "".join(
        f"<tr>"
        f"<td>{esc(d.get('filename', ''))}</td>"
        f"<td>{esc(d.get('doc_type', ''))}</td>"
        f"<td><strong>{esc(d.get('priority') or 'Not analysed')}</strong></td>"
        f"</tr>"
        for d in per_doc
    ) or "<tr><td colspan='3'>No analysed documents.</td></tr>"

    # ---- merge rules table ---------------------------------------------
    merge_rows = ""
    for field_name in ("case_category", "crime_type", "severity",
                       "vulnerability", "influence"):
        info = merge_info.get(field_name)
        if not info:
            continue
        sources = ", ".join(info.get("sources", [])[:3]) or "—"
        merge_rows += (
            f"<tr>"
            f"<td>{esc(field_name.replace('_', ' ').title())}</td>"
            f"<td><strong>{esc(str(info.get('value', '')))}</strong></td>"
            f"<td>{esc(info.get('rule', ''))}</td>"
            f"<td>{esc(sources)}</td>"
            f"</tr>"
        )
    if not merge_rows:
        merge_rows = "<tr><td colspan='4'>Merge provenance unavailable.</td></tr>"

    def _str_date(d) -> str:
        if isinstance(d, (tuple, list)) and len(d) == 3:
            try:
                return f"{int(d[0]):04d}-{int(d[1]):02d}-{int(d[2]):02d}"
            except (ValueError, TypeError):
                return str(d)
        return str(d)

    # ---- corroboration map ---------------------------------------------
    corr_lines: list[str] = []
    for pair in corroboration.get("pairs", []):
        corr_lines.append(
            f"<li><strong>{esc(pair.get('a', ''))}</strong> ↔ "
            f"<strong>{esc(pair.get('b', ''))}</strong> — shared "
            f"{esc(', '.join(str(s) for s in pair.get('shared', [])))}."
            + (f" Dates: {esc(', '.join(_str_date(d) for d in pair.get('shared_dates', [])))}." if pair.get("shared_dates") else "")
            + (f" Places: {esc(', '.join(str(p) for p in pair.get('shared_places', [])))}." if pair.get("shared_places") else "")
            + (f" Parties: {esc(', '.join(str(p) for p in pair.get('shared_parties', [])))}." if pair.get("shared_parties") else "")
            + "</li>"
        )
    for s in corroboration.get("standalone", []):
        corr_lines.append(
            f"<li><strong>{esc(s.get('filename', ''))}</strong> "
            f"({esc(s.get('doc_type', ''))}) stands alone — no shared date, "
            "place or party with any other document on record.</li>"
        )
    corr_html = (
        "<ul>" + "".join(corr_lines) + "</ul>"
        if corr_lines
        else "<p>Not enough analysed documents to cross-compare yet.</p>"
    )

    body = "".join([
        hero_header(
            "REPUBLIC OF INDIA · JUDICIAL AUTOMATION &amp; TRIAGE SYSTEM",
            "Comprehensive Whole-Case Admissibility &amp; Priority Synthesis Dossier",
            "Unified case adjudication over all admitted evidentiary documents: deterministic cross-document feature merge → CART Decision Tree verdict → Rule-based constitutional justification under the Constitution of India.",
            f"Case Docket: <strong>{esc(case_id)}</strong> · Admitted Evidence: <strong>{len(per_doc)} Document{'s' if len(per_doc) != 1 else ''}</strong> · Generated: {esc(now)}",
            priority,
        ),

        section(
            "I. Factual Dispute Synopsis (What the Dispute Is About)",
            summary_box(esc(case_gist)) if case_gist
            else "<p>No per-document summaries were available to distil a case "
                 "description from.</p>",
            accent=theme["accent"],
        ),

        section(
            "II. Litigating Parties Across Whole Case",
            f'<p style="font-size:13px;color:#111827;"><strong>{esc(parties)}</strong></p>',
        ),

        section(
            "III. Comprehensive Whole-Case Factual Narrative",
            summary_box(esc(summary)),
        ),

        section(
            "IV. Merged Classification & Priority Tier (Combined Evidence)",
            '<div class="chips">'
            + chip("Legal Category", category)
            + chip("Case Type", crime_type)
            + chip("Injury Severity", severity)
            + chip("Vulnerability Tier", vulnerability)
            + chip("Influence Metric", influence)
            + chip("Whole-Case Priority", priority)
            + "</div>",
        ),

        section(
            "V. Evidentiary Corroboration & Cross-Document Concordance Matrix",
            corr_html,
            accent=theme["accent"],
        ),

        section(
            "VI. Admitted Document Inventory & Individual Priorities",
            "<table class='merge-table'><thead><tr>"
            "<th>Admitted Document</th><th>Evidence Type</th><th>Document Priority</th>"
            "</tr></thead><tbody>" + doc_rows + "</tbody></table>",
            keep_together=len(per_doc) <= 12,
        ),

        section(
            "VII. Deterministic Merge Provenance (Auditable Feature Attribution)",
            "<table class='merge-table'><thead><tr>"
            "<th>Feature</th><th>Merged Value</th><th>Deterministic Rule</th><th>Driven By Evidence</th>"
            "</tr></thead><tbody>" + merge_rows + "</tbody></table>"
            + "<p style='color:#4B5563;'><em>Deterministic intake merge, executed prior to Decision Tree "
            "evaluation — the CART Decision Tree alone determined the case priority tier above.</em></p>",
            keep_together=True,
        ),

        section(
            "VIII. Constitutional Provisions & Fundamental Rights Engaged (Case Level)",
            rights_block(rights),
            accent=theme["accent"],
        ),

        section("IX. Statutory Duty & Judicial Obligation Analysis", md_paragraphs(state_duty)),

        section(
            "X. Deterministic CART Decision Tree Rules Applied",
            md_paragraphs(rules_applied),
        ),

        section("XI. Sovereign State Perspective & Public Interest Analysis", md_paragraphs(opinion)),

        section("XII. Fundamental Rights Balancing & Proportionality Test", md_paragraphs(balancing)),

        section(
            "XIII. Landmark Precedents on Systemic Delay &amp; Human/Economic Toll",
            delay_precedents_block(get_delay_precedents(priority, category, crime_type, severity, case_title=title, case_text=case_gist)),
            accent="#B45309",
        ),

        section(
            "XIV. Bail Intelligence &amp; Legal Applicability Assessment (BERE)",
            bail_intelligence_block(bail_intelligence),
            accent="#1E3A8A",
        ),

        legal_notice_box(
            "<strong>STATUTORY DISCLAIMER &amp; JUDICIAL ADVISORY NOTICE:</strong> "
            "This document is an automated evidentiary intake and whole-case priority synthesis compiled by the "
            "<strong>Anavaya Judicial Intelligence System</strong> solely for court calendar scheduling and triage "
            "assistance under the Constitution of India. It does not constitute substantive legal advice, an interim "
            "injunction, or a final judicial decree. The sovereign authority to determine admissibility, trial sequence, "
            "and judicial relief resides exclusively with the Presiding Judge and the competent bench."
        ),

    ])

    return (
        "<html><head><meta charset='utf-8'></head>"
        f"<body>{body}</body></html>"
    )


def save_whole_case_report(case_id, title, features, priority, analysis,
                           merge_info=None, corroboration=None, per_doc=None,
                           computed_at="", reports_dir=REPORTS_DIR,
                           case_gist="", bail_intelligence=None) -> str:
    """Render the whole-case PDF and return its path."""
    os.makedirs(reports_dir, exist_ok=True)
    out_path = os.path.join(reports_dir, f"{case_id}_whole_case_report.pdf")
    html = build_whole_case_report_html(
        case_id, title, features, priority, analysis,
        merge_info=merge_info, corroboration=corroboration,
        per_doc=per_doc, computed_at=computed_at, case_gist=case_gist,
        bail_intelligence=bail_intelligence,
    )
    clean_doc_title = f"{case_id} · {title}" if title else case_id
    return render_pdf(html, out_path, priority=priority, doc_title=clean_doc_title)


def save_bail_report_pdf(case_id: str, title: str, bail_intelligence: dict,
                         reports_dir: str = REPORTS_DIR) -> str:
    """Render standalone BERE Bail Applicability & Detention Intelligence PDF."""
    os.makedirs(reports_dir, exist_ok=True)
    out_path = os.path.join(reports_dir, f"{case_id}_bail_applicability_report.pdf")
    ov = (bail_intelligence or {}).get("overview") or {}
    now = str((bail_intelligence or {}).get("evaluated_at") or datetime.now().strftime("%d %B %Y, %H:%M"))[:19].replace("T", " ")
    banner_html = (
        '<table class="hero-table" style="width:100%;border-spacing:0;margin:0 0 12px 0;">'
        '<tr><td class="page-header">'
        '<div class="kicker">REPUBLIC OF INDIA · ANAVAYA BERE ENGINE</div>'
        f'<h1>Bail Applicability Report — {esc(title)}</h1>'
        '<div class="sub">Deterministic Multi-Label Statutory &amp; Precedent Analysis under BNSS 2023 / CrPC 1973 and Special Acts (Decoupled from CART Priority &amp; CHAKSHU)</div>'
        f'<div class="meta-row">Case Docket: <strong>{esc(case_id)}</strong> · Procedural Code: <strong>{esc(str(ov.get("procedural_code", "Unknown")))}</strong> · Generated: {esc(now)} UTC</div>'
        '</td></tr>'
        '<tr><td style="background:#956B25;color:#ffffff;font-family:Helvetica,Arial,sans-serif;'
        'font-weight:bold;font-size:10.5px;letter-spacing:1.5px;padding:7px 24px;'
        'border-bottom:4px solid #C9A227;">'
        'DETERMINISTIC BAIL INTELLIGENCE ADVISORY (NON-PREDICTIVE JUDICIAL AID)</td></tr>'
        '</table>'
    )
    body = "\n".join([
        banner_html,
        section(
            "BERE Bail Intelligence, Detention Calculation & Statutory Traceability",
            bail_intelligence_block(bail_intelligence),
            accent="#956B25",
        ),
        legal_notice_box(
            "<strong>JUDICIAL VERIFICATION NOTICE (BERE):</strong> This report assists judicial review by "
            "mapping extracted facts against verified Indian statutory provisions and precedents. It does not "
            "predict bail outcomes or substitute for sovereign judicial discretion."
        ),
    ])
    html = f"<html><head><meta charset='utf-8'></head><body>{body}</body></html>"
    return render_pdf(html, out_path, priority="Medium", doc_title=f"{case_id} · Bail Applicability Report")
