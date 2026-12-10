# BERE — Bail Eligibility and Recommendation Engine Architecture & Reference

## 1. Executive Summary & Architectural Principle

**BERE (Bail Eligibility and Recommendation Engine)** extends **ANAVAYA** with an explainable, evidence-backed, deterministic multi-label bail applicability and detention intelligence engine:

> **The LLM extracts. The legal knowledge base informs. The deterministic rule engine evaluates. The system explains. The judiciary decides.**

BERE is strictly **decoupled** from:
- **CART Case Prioritisation** (`decision_tree_model.pkl`, `whole_case_analysis.py` priority assignment).
- **CHAKSHU** (`physio`, facial stress, gaze avoidance, micro-tremors). Neither BERE nor any downstream bail card consumes CHAKSHU signals or protected demographic attributes.

---

## 2. Existing Architecture Assessment & Integration Points

Inspecting the repository confirmed a unified case-centric Python backend and React + Astryx (`@astryxdesign/core`) frontend:
- **Case Persistence (`case_priority_system/scripts/case_manager.py`)**: `Case` persists `case_level: dict` to JSON under `case_priority_system/cases/<CASE_ID>.json`. Storing `bail_intelligence`, `bail_corrections`, and `bail_correction_history` inside `Case.case_level` preserves full backward compatibility with all existing cases and requires zero database migrations.
- **Whole-Case Pipeline (`case_priority_system/scripts/whole_case_analysis.py`)**: `analyze_case_whole(case)` now computes `bail_intelligence` via non-fatal hook while preserving existing human `bail_corrections` and attaches Section XIV to whole-case PDF dossiers.
- **Report Rendering (`case_priority_system/scripts/whole_case_report.py`)**: Renders MuPDF-compatible tables (`bail_intelligence_block`) inside both `<CASE_ID>_whole_case_report.pdf` (Section XIV) and standalone `<CASE_ID>_bail_applicability_report.pdf` (`save_bail_report_pdf`).
- **FastAPI Layer (`case_priority_system/app.py`)**: Existing `workspace_auth` HTTP middleware automatically secures all `/api/*` endpoints. BERE adds 4 authenticated endpoints before the static mount and embeds `bail_intelligence` in `GET /api/cases/{case_id}/case-insights`.
- **Frontend Workbench (`src/dashboard/`)**: Integrated alongside `Analysis`, `Decision Tree`, and `Courtroom` as `Bail Intelligence` (`BailIntelligenceTab.tsx`), using `@astryxdesign/core` tokens (`anavaya` institutional theme).

---

## 3. Data Flow Pipeline

```
Case Documents (PDF/text excerpts + analysis metadata)
  │
  ▼  extractor.py (20+ structured parameters, provenance, conflict detection,
  │                optional verbatim-grounded Ollama JSON extraction, human overrides)
  ▼
Structured Parameter Envelopes {value, status: extracted|unknown|conflicting, source_document, supporting_text}
  │
  ├──────────────────────────────────────┐
  ▼                                      ▼
detention_calculator.py              legal_kb.py (v1.1.0)
- BNSS s.531(2)(a) cutoff 2024-07-01 - 8 Bail Pathway Rules (LEGAL_RULES)
- First Remand Date anchoring        - 6 Special Act Overlays (NDPS, UAPA, PMLA, POCSO, SCST, JJ Act)
- 60/90/180/365d + Rakesh Kumar Paul - BNS/IPC Offence Classification Table
- Uday Mohanlal Acharya chronology   - State CrPC s.438 Legacy Alerts
- BNSS s.479 (1/3 vs 1/2, s.479(2))  - TF-IDF Legal Reference Retriever
  │                                      │
  └──────────────┬───────────────────────┘
                 ▼
          rule_engine.py (v1.0.0)
          - Independent multi-label evaluation across all 8 bail pathways
          - Special Act & JJ Act s.12 precedence
          - Exact 6-status output + Competent Authority + Missing Fields + Audit Trail
                 │
                 ▼
       API + BailIntelligenceTab UI + PDF Dossier
```

---

## 4. Schema Specifications

### 4.1 Extracted Parameter Schema (`extractor.py`)
Each extracted parameter wraps:
```json
{
  "label": "Date of First Remand",
  "value": "2025-09-02",
  "status": "extracted | unknown | conflicting",
  "source_document": "Certified First Remand Order Sheet",
  "supporting_text": "Produced before MM Delhi and remanded on 02.09.2025",
  "extracted_by": "deterministic_pattern | kb_classification | llm_grounded | human_correction:<actor>",
  "values_by_document": [...]
}
```
Covers all 20 required parameters: applicable BNS/IPC/special sections, offence nature, bailability, cognizability, min/max prescribed punishment (+ life/death flag), arrest/custody status, FIR/arrest/first remand dates, custody duration, investigation status, charge sheet status & date, previous convictions, pending criminal cases, accused age, medical conditions, pending bail applications, previous bail orders, FIR & accused territorial jurisdictions, reasonable apprehension of arrest, special statutory restrictions, and tampering/intimidation/absconding allegations.

### 4.2 Legal Rule Schema (`legal_kb.py`)
```json
{
  "rule_id": "BERE-RULE-BNSS-187-3",
  "bail_type": "Default / Statutory Bail",
  "pathway_key": "default_bail",
  "statute": "Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS)",
  "section": "Section 187(3)",
  "legacy_crpc_equivalent": "CrPC Section 167(2)",
  "effective_date": "2024-07-01",
  "jurisdiction": "All India",
  "nature": "Statutory Entitlement",
  "competent_authority": "...",
  "eligibility_conditions": [...],
  "disqualifying_conditions": [...],
  "exceptions": [...],
  "precedents": [{"case_name": "...", "citation": "...", "court": "...", "principle": "..."}],
  "source_url": "https://www.indiacode.nic.in/...",
  "last_verified": "2026-12-10",
  "legal_review_status": "verified_primary | requires_legal_review"
}
```

### 4.3 Multi-Label Applicability Statuses (`rule_engine.py`)
1. `Potential Statutory Entitlement`
2. `Available for Judicial Consideration`
3. `Conditionally Applicable`
4. `Not Applicable`
5. `Insufficient Information`
6. `Legal Verification Required`

---

## 5. Known Limitations & Unresolved Legal Verification Requirements

1. **Offence Table Scope**: `OFFENCE_CLASSIFICATION_TABLE` in `legal_kb.py` covers core IPC 1860 / BNS 2023 penal provisions and common Special Act patterns; less common local/minor enactments or unparsed state-amended First Schedule variants remain `unknown` (yielding `Insufficient Information`) until explicitly stated in the docket text or verified by a Judicial Officer via the Corrections panel.
2. **State-Specific Amendments**: Legacy CrPC Section 438 carried state-specific amendments/repeals in jurisdictions such as Uttar Pradesh (Act 4 of 2019), Uttarakhand, and Odisha prior to `2024-07-01`. Where proceedings predate BNSS commencement (`BNSS s.531(2)(a)`) or registration dates are missing in flagged states, BERE abstains to `Legal Verification Required` rather than auto-approving anticipatory bail.
3. **BNSS s.187(3)(i) Interpretive Nuance**: For offences carrying "up to 10 years" imprisonment without a mandatory 10-year minimum, BERE applies *Rakesh Kumar Paul v. State of Assam* (2017) 15 SCC 67 (60-day default bail cutoff) and explicitly documents the ongoing statutory interpretation note under BNSS s.187(3)(i) ("ten years or more") for judicial verification.
4. **Offline Legal Retrieval**: Legal KB retrieval uses deterministic TF-IDF over curated statutory and Supreme Court entries in `legal_kb.py` rather than live external legal API queries; periodic legal review (`legal_review_status`) is required as new High Court/Supreme Court rulings emerge.
5. **Institutional Boundary**: BERE never assigns bail approval probabilities or predicts judicial exercise of discretion. Final authority rests solely with the competent judicial officer.
