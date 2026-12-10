"""Deterministic multi-label Bail Applicability Rule Engine for BERE.

Evaluates 8 Indian bail pathways independently and simultaneously:
  1. Bail for Bailable Offences (BNSS s.478 / CrPC s.436)
  2. Regular Bail (BNSS ss.480 & 483 / CrPC ss.437 & 439)
  3. Anticipatory Bail (BNSS s.482 / CrPC s.438)
  4. Default / Statutory Bail (BNSS s.187(3) / CrPC s.167(2))
  5. Undertrial Release (BNSS s.479 / CrPC s.436A)
  6. Interim Bail (Judicial precedents: Sukhwant Singh, Mukesh Kishanpuria)
  7. Medical Bail (BNSS s.480(1) Proviso, PMLA s.45(1) Proviso, Art. 21)
  8. Transit Anticipatory Bail (Priya Indoria, 2023 INSC 1008)

Guarantees:
- Deterministic identical output for identical verified inputs and KB version.
- Never outputs bail probabilities, approval percentages, or guilt/innocence findings.
- Absence of information -> 'Insufficient Information', never auto-rejection.
- Conflicting documents or unverified/state-divergent rules -> 'Legal Verification Required'.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from case_priority_system.scripts.bere.legal_kb import (
    BERE_KB_VERSION,
    LEGAL_RULES,
    SPECIAL_STATUTE_RULES,
    retrieve_legal_provisions,
)

BERE_ENGINE_VERSION = f"bere-engine-1.0.0+kb-{BERE_KB_VERSION}"

STATUS_STATUTORY_ENTITLEMENT = "Potential Statutory Entitlement"
STATUS_JUDICIAL_CONSIDERATION = "Available for Judicial Consideration"
STATUS_CONDITIONALLY_APPLICABLE = "Conditionally Applicable"
STATUS_NOT_APPLICABLE = "Not Applicable"
STATUS_INSUFFICIENT_INFO = "Insufficient Information"
STATUS_LEGAL_VERIFICATION = "Legal Verification Required"

VALID_APPLICABILITY_STATUSES = (
    STATUS_STATUTORY_ENTITLEMENT,
    STATUS_JUDICIAL_CONSIDERATION,
    STATUS_CONDITIONALLY_APPLICABLE,
    STATUS_NOT_APPLICABLE,
    STATUS_INSUFFICIENT_INFO,
    STATUS_LEGAL_VERIFICATION,
)

ETHICAL_SAFEGUARDS = [
    "Advisory legal-applicability aid only: never grants, denies, or predicts judicial bail decisions.",
    "Presumption of innocence preserved; allegations and extracted records are strictly separated from judicial findings.",
    "Excluded inputs: CHAKSHU behavioural/facial/emotion signals, caste, religion, ethnicity, economic status, and political influence are never used to restrict bail.",
]


def _p_val(params: dict[str, dict[str, Any]], key: str) -> Any:
    return (params.get(key) or {}).get("value")


def _p_status(params: dict[str, dict[str, Any]], key: str) -> str:
    return str((params.get(key) or {}).get("status") or "unknown")


def _param_ref(params: dict[str, dict[str, Any]], key: str) -> dict[str, Any]:
    p = params.get(key) or {}
    return {
        "parameter": key,
        "label": p.get("label") or key,
        "value": p.get("value"),
        "status": p.get("status") or "unknown",
        "source_document": p.get("source_document"),
        "supporting_text": p.get("supporting_text"),
    }


def _collect_conflicts(params: dict[str, dict[str, Any]], keys: list[str]) -> list[str]:
    return [k for k in keys if _p_status(params, k) == "conflicting"]


def _active_special_details(special_acts: list[str], ndps_qty: str) -> list[dict[str, Any]]:
    details = []
    for act in special_acts:
        code = act.upper()
        spec = SPECIAL_STATUTE_RULES.get(code)
        if not spec:
            continue
        details.append({
            "act_code": code,
            "act_name": spec["act_name"],
            "relevant_section": spec["sections"],
            "condition": spec["summary"],
            "ndps_quantity": ndps_qty if code == "NDPS" else None,
            "precedents": spec.get("precedents", []),
            "source_url": spec.get("source_url"),
            "legal_review_status": spec.get("legal_review_status"),
        })
    return details


def _check_judicial_authority_for_regular(
    life_or_death: bool,
    special_acts: list[str],
    is_juvenile: bool,
    proviso_relaxed: bool,
) -> str:
    if is_juvenile:
        return "Juvenile Justice Board (JJB) u/s 12 of Juvenile Justice Act, 2015"
    special_set = {s.upper() for s in special_acts}
    for sp in ("NDPS", "UAPA", "PMLA", "POCSO", "SCST"):
        if sp in special_set:
            return f"Designated Special Court ({sp} Act) or High Court"
    if life_or_death and not proviso_relaxed:
        return "Court of Session or High Court (BNSS s.483 / CrPC s.439; Magistrate restricted u/s 480(1)(i))"
    return "Jurisdictional Judicial Magistrate (BNSS s.480) or Court of Session / High Court (BNSS s.483)"


def evaluate_bail_pathways(
    params: dict[str, dict[str, Any]],
    detention: dict[str, Any],
    case_id: str = "CASE",
    evaluated_at: Optional[str] = None,
) -> dict[str, Any]:
    """Deterministically evaluate all 8 bail pathways and build full explainable output + audit trail."""
    timestamp = evaluated_at or datetime.now(timezone.utc).isoformat()
    rule_by_key = {r["pathway_key"]: r for r in LEGAL_RULES}

    special_acts: list[str] = [str(s) for s in (_p_val(params, "special_statutes") or []) if s]
    special_set = {s.upper() for s in special_acts}
    ndps_qty = str(_p_val(params, "ndps_quantity_category") or "unknown").lower()
    bailable_cls = str(_p_val(params, "bailable_classification") or "unknown").lower()
    custody_status = str(_p_val(params, "custody_status") or "unknown").lower()
    life_or_death = bool(_p_val(params, "life_or_death"))
    accused_age = _p_val(params, "accused_age")
    is_juvenile = (isinstance(accused_age, (int, float)) and accused_age < 18) or ("JJ_ACT" in special_set)
    is_child_under_16 = isinstance(accused_age, (int, float)) and accused_age < 16
    medical_cond = _p_val(params, "medical_conditions")
    has_medical = bool(medical_cond) and _p_status(params, "medical_conditions") == "extracted"
    proviso_relaxed = is_child_under_16 or is_juvenile or has_medical
    anticipatory_bar_482_4 = bool(_p_val(params, "anticipatory_bar_482_4"))
    indigent_waiver = bool(_p_val(params, "indigent_surety_waiver"))
    apprehension = bool(_p_val(params, "apprehension_of_arrest"))
    pending_apps = _p_val(params, "pending_bail_applications")
    interim_sought = bool(_p_val(params, "interim_relief_sought"))
    scst_no_pf = bool(_p_val(params, "scst_no_prima_facie"))
    fir_jur = _p_val(params, "fir_jurisdiction")
    acc_jur = _p_val(params, "accused_location_jurisdiction")
    state_alert = _p_val(params, "state_transitional_alert")
    risks = _p_val(params, "tampering_intimidation_absconding_risks") or []
    custody_days = detention.get("custody_days")

    proc_code = detention.get("procedural_framework", {}).get("applicable_code", "Unknown")
    is_crpc_or_unknown = proc_code.startswith("CrPC") or proc_code.startswith("Unknown")
    special_details = _active_special_details(special_acts, ndps_qty)

    # RAG retrieval query built strictly from extracted legal signals (explanatory context only)
    rag_query = " ".join([
        " ".join(_p_val(params, "applicable_sections") or []),
        " ".join(special_acts),
        bailable_cls,
        custody_status,
        detention.get("default_bail_trigger") or "",
        detention.get("undertrial_status") or "",
        str(medical_cond or ""),
        "interstate transit" if (fir_jur and acc_jur and fir_jur != acc_jur) else "",
    ])
    retrieved_refs = retrieve_legal_provisions(rag_query, top_k=5)

    evaluations: list[dict[str, Any]] = []
    audit_rules: list[dict[str, Any]] = []

    def add_evaluation(
        pathway_key: str,
        status: str,
        reason: str,
        satisfied: list[str],
        unsatisfied: list[str],
        unknown_conds: list[str],
        restrictions: list[str],
        required_docs: list[str],
        competent_authority: str,
        relevant_param_keys: list[str],
    ) -> None:
        rule = rule_by_key[pathway_key]
        if status not in VALID_APPLICABILITY_STATUSES:
            raise ValueError(f"Invalid BERE status: {status}")

        ev = {
            "rule_id": rule["rule_id"],
            "pathway_key": pathway_key,
            "bail_type": rule["bail_type"],
            "status": status,
            "governing_statute": rule["statute"],
            "governing_section": rule["section"],
            "legacy_crpc_equivalent": rule["legacy_crpc_equivalent"],
            "nature": rule["nature"],
            "reason": reason,
            "competent_authority": competent_authority,
            "eligibility_conditions": {
                "satisfied": satisfied,
                "unsatisfied": unsatisfied,
                "unknown": unknown_conds,
            },
            "statutory_restrictions": restrictions,
            "required_supporting_documents": required_docs,
            "relevant_parameters": [_param_ref(params, k) for k in relevant_param_keys],
            "verified_citations": [
                {
                    "title": f"{p['case_name']} {p['citation']}",
                    "court": p["court"],
                    "principle": p["principle"],
                    "source_url": rule["source_url"],
                }
                for p in rule.get("precedents", [])
            ] + [
                {
                    "title": f"{rule['statute']} — {rule['section']} ({rule['legacy_crpc_equivalent']})",
                    "court": "Statute",
                    "principle": f"Verified effective date: {rule['effective_date']}.",
                    "source_url": rule["source_url"],
                }
            ],
            "legal_review_status": rule["legal_review_status"],
            "detailed_reasoning": {
                "statutory_framework": f"{proc_code} ({rule['section']} / legacy {rule['legacy_crpc_equivalent']})",
                "exceptions_applicable": rule.get("exceptions", []),
                "special_act_impact": [d["condition"] for d in special_details if d["act_code"] != "JJ_ACT"],
            },
        }
        evaluations.append(ev)
        audit_rules.append({
            "rule_id": rule["rule_id"],
            "pathway_key": pathway_key,
            "status": status,
            "satisfied_conditions": satisfied,
            "unsatisfied_conditions": unsatisfied,
            "unknown_conditions": unknown_conds,
            "triggered_restrictions": restrictions,
        })

    # =========================================================================
    # 1. Bail for Bailable Offences (BNSS s.478 / CrPC s.436)
    # =========================================================================
    c1 = _collect_conflicts(params, ["bailable_classification", "applicable_sections"])
    if c1:
        add_evaluation(
            "bailable_offence", STATUS_LEGAL_VERIFICATION,
            f"Conflicting offence/bailability records found across documents ({', '.join(c1)}); cannot determine bailable entitlement without verifying FIR sections.",
            [], [], ["Resolve document contradiction on bailability"], [], ["Certified copy of FIR / Charge Memo"],
            rule_by_key["bailable_offence"]["competent_authority"],
            ["applicable_sections", "bailable_classification", "custody_status"],
        )
    elif is_juvenile and custody_status != "on_bail":
        sat = [f"Accused is a child (<18 years; age={accused_age}) attracting overriding JJ Act s.12 bail mandate."]
        add_evaluation(
            "bailable_offence", STATUS_STATUTORY_ENTITLEMENT,
            "Accused falls under Juvenile Justice Act, 2015 s.12, which mandates bail regardless of bailability unless the Juvenile Justice Board records one of three statutory safety exceptions.",
            sat, [], ["Confirm JJB social investigation report shows no s.12 proviso bar"],
            ["Juvenile Justice Act s.12 three statutory exceptions (association with criminal, moral/physical danger, ends of justice)."],
            ["Birth / School Age Certificate", "Juvenile Justice Board Production Memo"],
            "Juvenile Justice Board (JJB) u/s 12 JJ Act",
            ["accused_age", "special_statutes", "bailable_classification", "custody_status"],
        )
    elif bailable_cls == "bailable":
        sat = ["All charged offences on record are classified as Bailable."]
        if indigent_waiver:
            sat.append("Indigency / surety-inability flagged: Proviso to BNSS s.478(1) mandates bond without sureties after 1 week.")
        if custody_status == "pre_arrest":
            sat.append("Note: Pre-arrest stage — entitlement under s.478 matures immediately upon arrest, notice compliance, or appearance before Officer-in-Charge/Magistrate.")
        add_evaluation(
            "bailable_offence", STATUS_STATUTORY_ENTITLEMENT,
            "Charged offences are Bailable: accused holds an absolute statutory right to bail upon offering ready bail (or bond without sureties if indigent >7 days under BNSS s.478(1) Proviso).",
            sat, [], [] if custody_status != "unknown" else ["Confirm current arrest/appearance posture"],
            ["BNSS s.478(2) permits refusal only if accused previously breached bail-bond attendance conditions in the same matter."],
            ["Bail Bond & Solvent Surety Papers (waived after 1 week if indigent)"],
            rule_by_key["bailable_offence"]["competent_authority"],
            ["applicable_sections", "bailable_classification", "custody_status", "indigent_surety_waiver"],
        )
    elif bailable_cls in {"non_bailable", "mixed"}:
        add_evaluation(
            "bailable_offence", STATUS_NOT_APPLICABLE,
            "Composite accusation includes at least one Non-Bailable offence; bail as of right under BNSS s.478 / CrPC s.436 is not available.",
            [], ["Offences alleged are Non-Bailable"], [], [], [],
            rule_by_key["bailable_offence"]["competent_authority"],
            ["applicable_sections", "bailable_classification"],
        )
    else:
        add_evaluation(
            "bailable_offence", STATUS_INSUFFICIENT_INFO,
            "Applicable statutory sections and bailable/non-bailable classification are not present in extracted records.",
            [], [], ["Applicable BNS/IPC/Special sections and Schedule I bailability classification"], [],
            ["FIR / Remand Report specifying charged penal sections"],
            rule_by_key["bailable_offence"]["competent_authority"],
            ["applicable_sections", "bailable_classification"],
        )

    # =========================================================================
    # 2. Regular Bail (BNSS ss.480 & 483 / CrPC ss.437 & 439)
    # =========================================================================
    c2 = _collect_conflicts(params, ["custody_status", "bailable_classification"])
    if c2:
        add_evaluation(
            "regular_bail", STATUS_LEGAL_VERIFICATION,
            f"Conflicting records on {', '.join(c2)}; verify arrest/remand status before evaluating post-arrest regular bail.",
            [], [], ["Resolve custody / bailability conflict"], [], ["Latest Court Order Sheet / Remand Warrant"],
            _check_judicial_authority_for_regular(life_or_death, special_acts, is_juvenile, proviso_relaxed),
            ["custody_status", "bailable_classification", "applicable_sections"],
        )
    elif custody_status == "pre_arrest":
        add_evaluation(
            "regular_bail", STATUS_NOT_APPLICABLE,
            "Accused is not currently arrested or in custody; post-arrest Regular Bail u/s 480/483 cannot be invoked prior to arrest or surrender (consider Anticipatory Bail u/s 482).",
            [], ["Accused is in custody or surrendered"], [], [], [],
            _check_judicial_authority_for_regular(life_or_death, special_acts, is_juvenile, proviso_relaxed),
            ["custody_status", "apprehension_of_arrest"],
        )
    elif custody_status == "on_bail":
        add_evaluation(
            "regular_bail", STATUS_NOT_APPLICABLE,
            "Accused is already enlarged on bail on record; fresh regular bail application is unnecessary unless bail is cancelled or custody recommences.",
            [], ["Accused currently in custody"], [], [], [],
            _check_judicial_authority_for_regular(life_or_death, special_acts, is_juvenile, proviso_relaxed),
            ["custody_status"],
        )
    elif custody_status == "unknown":
        add_evaluation(
            "regular_bail", STATUS_INSUFFICIENT_INFO,
            "Current arrest/custody status is unknown; verify whether accused is in custody (post-arrest Regular Bail) or apprehending arrest (Anticipatory Bail).",
            [], [], ["Arrest / Remand custody status"], [], ["Arrest Memo or First Remand Order"],
            _check_judicial_authority_for_regular(life_or_death, special_acts, is_juvenile, proviso_relaxed),
            ["custody_status", "arrest_date", "first_remand_date"],
        )
    elif bailable_cls == "bailable":
        add_evaluation(
            "regular_bail", STATUS_NOT_APPLICABLE,
            "All alleged offences are Bailable: mandatory bail under BNSS s.478 applies rather than discretionary non-bailable bail u/s 480/483.",
            [], ["Non-bailable offence required for ss.480/483"], [], [], [],
            rule_by_key["bailable_offence"]["competent_authority"],
            ["bailable_classification", "custody_status"],
        )
    else:
        # In custody & (non-bailable / mixed / unknown bailability)
        sat = ["Accused is in custody (post-arrest stage)."]
        restrictions: list[str] = []
        req_docs = ["FIR & Remand Papers", "Case Diary / Investigation Status Report"]
        unknown_conds: list[str] = []
        if risks:
            restrictions.extend(risks)
        if _p_val(params, "previous_bail_orders"):
            restrictions.append(f"Previous bail order history requires change-in-circumstances disclosure: {_p_val(params, 'previous_bail_orders')}")

        stringent_special = [sp for sp in ("NDPS", "UAPA", "PMLA", "POCSO") if sp in special_set]
        if is_juvenile:
            status_reg = STATUS_STATUTORY_ENTITLEMENT
            reason_reg = "Juvenile in conflict with law in custody: JJ Act s.12 mandates bail even in non-bailable offences unless statutory exceptions under s.12(1) proviso are established."
        elif stringent_special:
            # Check specific carve-outs (NDPS small/intermediate vs commercial; PMLA proviso; UAPA K.A. Najeeb)
            if stringent_special == ["NDPS"] and ndps_qty in {"small", "intermediate"}:
                status_reg = STATUS_JUDICIAL_CONSIDERATION
                reason_reg = f"Accused is in custody for non-commercial ({ndps_qty}) NDPS quantity; rigour of NDPS s.37 Twin Conditions does not apply."
            elif "PMLA" in special_set and proviso_relaxed and len(stringent_special) == 1:
                status_reg = STATUS_JUDICIAL_CONSIDERATION
                reason_reg = "PMLA s.45(1) First Proviso relaxes statutory Twin Conditions where accused is under 16, woman, or sick/infirm; available for Special Court discretion."
                restrictions.append("PMLA s.45(1) Proviso threshold applicability must be verified on record.")
            else:
                status_reg = STATUS_CONDITIONALLY_APPLICABLE
                for d in special_details:
                    if d["act_code"] in stringent_special:
                        restrictions.append(f"{d['act_code']} ({d['relevant_section']}): {d['condition']}")
                if "NDPS" in special_set and ndps_qty == "unknown":
                    unknown_conds.append("Verify NDPS contraband weight (small vs intermediate vs commercial) to check if s.37 Twin Conditions trigger.")
                    req_docs.append("FSL / Seizure Weight Panchnama")
                if "UAPA" in special_set and isinstance(custody_days, int) and custody_days >= 1095:
                    sat.append(f"Prolonged incarceration ({custody_days} days) engages Art. 21 K.A. Najeeb exception to s.43D(5).")
                reason_reg = (
                    f"Post-arrest Regular Bail is conditionally applicable subject to strict special statutory thresholds under {', '.join(stringent_special)} "
                    "(or statutory provisos / K.A. Najeeb Article 21 delay exception)."
                )
        else:
            status_reg = STATUS_JUDICIAL_CONSIDERATION
            max_y = _p_val(params, "max_punishment_years")
            if isinstance(max_y, (int, float)) and max_y <= 7 and not life_or_death:
                sat.append(f"Maximum term <=7 yrs ({max_y:g} yrs): Category A Arnesh Kumar / Satender Kumar Antil guidelines favour bail compliance review.")
            if life_or_death:
                restrictions.append("BNSS s.480(1)(i) restricts Magistrate where death/life offence prima facie exists unless First Proviso (child/woman/sick) applies; prefer Court of Session/High Court u/s 483.")
            reason_reg = (
                "Accused is in custody for non-bailable offence(s); discretionary Regular Bail u/s 480/483 BNSS (or CrPC s.437/439) "
                "is available for judicial consideration weighing gravity, custody duration, trial stage, and tampering/absconding safeguards."
            )
        add_evaluation(
            "regular_bail", status_reg, reason_reg, sat, [], unknown_conds, restrictions, req_docs,
            _check_judicial_authority_for_regular(life_or_death, special_acts, is_juvenile, proviso_relaxed),
            ["custody_status", "bailable_classification", "max_punishment_years", "special_statutes", "tampering_intimidation_absconding_risks"],
        )

    # =========================================================================
    # 3. Anticipatory Bail (BNSS s.482 / CrPC s.438)
    # =========================================================================
    c3 = _collect_conflicts(params, ["custody_status", "bailable_classification", "fir_jurisdiction"])
    auth3 = "Court of Session or High Court (BNSS s.482 / CrPC s.438)"
    if c3:
        add_evaluation(
            "anticipatory_bail", STATUS_LEGAL_VERIFICATION,
            f"Conflicting records across {', '.join(c3)}; resolve contradiction before assessing pre-arrest Anticipatory Bail.",
            [], [], ["Resolve document contradiction"], [], ["Verified FIR & Current Custody Status Report"],
            auth3, ["custody_status", "bailable_classification", "fir_jurisdiction"],
        )
    elif custody_status in {"in_custody", "on_bail"}:
        add_evaluation(
            "anticipatory_bail", STATUS_NOT_APPLICABLE,
            f"Accused is already {'in custody' if custody_status == 'in_custody' else 'on bail'}; pre-arrest Anticipatory Bail u/s 482 BNSS does not lie post-arrest.",
            [], ["Pre-arrest stage (not yet arrested)"], [], [], [],
            auth3, ["custody_status"],
        )
    elif bailable_cls == "bailable":
        add_evaluation(
            "anticipatory_bail", STATUS_NOT_APPLICABLE,
            "Anticipatory Bail u/s 482 BNSS is maintainable only for accusation of a non-bailable offence; all offences on record are Bailable.",
            [], ["Non-bailable accusation"], [], [], [],
            auth3, ["bailable_classification"],
        )
    elif is_juvenile:
        add_evaluation(
            "anticipatory_bail", STATUS_LEGAL_VERIFICATION,
            "Judicial split across High Courts regarding maintainability of s.482/s.438 Anticipatory Bail for a Child in Conflict with Law versus exclusive Juvenile Justice Board s.12 jurisdiction.",
            [f"Accused age/status reflects Juvenile ({accused_age})"], [], ["Verify jurisdictional High Court precedent on CCL anticipatory bail"],
            ["Conflicting High Court rulings require Chamber/Counsel legal verification."],
            ["Age Proof", "High Court Jurisdictional Precedent Note"],
            "High Court / JJB (subject to jurisdictional precedent check)",
            ["accused_age", "special_statutes", "custody_status"],
        )
    elif anticipatory_bar_482_4:
        add_evaluation(
            "anticipatory_bail", STATUS_NOT_APPLICABLE,
            "Expressly barred under BNSS s.482(4) / CrPC s.438(4) (aggravated/minor sexual offences under BNS ss.65 / 70(2) / equivalent IPC provisions).",
            [], ["Not barred by BNSS s.482(4)"], [], ["Mandatory statutory bar u/s 482(4) BNSS"], [],
            auth3, ["applicable_sections", "anticipatory_bar_482_4"],
        )
    elif state_alert and is_crpc_or_unknown:
        add_evaluation(
            "anticipatory_bail", STATUS_LEGAL_VERIFICATION,
            f"Jurisdictional procedural alert ({fir_jur}): {state_alert}",
            [], [], ["Verify proceeding cutoff against 2024-07-01 & State CrPC s.438 amendments"],
            [state_alert], ["FIR Date Record", "State Amendment Statutory Text"],
            auth3, ["fir_jurisdiction", "fir_date", "state_transitional_alert"],
        )
    elif custody_status == "unknown" and not apprehension:
        add_evaluation(
            "anticipatory_bail", STATUS_INSUFFICIENT_INFO,
            "Custody status and reasonable apprehension of arrest are unknown; verify accused is not already in custody and faces imminent arrest for a non-bailable offence.",
            [], [], ["Pre-arrest status and reasonable apprehension of arrest"], [],
            ["Copy of FIR / Notice u/s 35 BNSS (41A CrPC) or Non-Bailable Warrant"],
            auth3, ["custody_status", "apprehension_of_arrest", "bailable_classification"],
        )
    else:
        sat3 = ["Pre-arrest stage / reasonable apprehension of arrest established."]
        rest3: list[str] = []
        if "SCST" in special_set:
            rest3.append(
                "SC/ST (PoA) Act s.18 & s.18A bar Anticipatory Bail EXCEPT where complaint fails to disclose a prima facie SC/ST offence (Prathvi Raj Chauhan (2020) 4 SCC 727)."
            )
            if scst_no_pf:
                sat3.append("Complaint noted on record as lacking prima facie SC/ST ingredients.")
            status3 = STATUS_CONDITIONALLY_APPLICABLE
            reason3 = "SC/ST Act s.18 statutory bar is triggered; Anticipatory Bail lies only in the narrow Prathvi Raj Chauhan exception where no prima facie SC/ST offence is made out."
        elif special_set & {"UAPA", "NDPS", "PMLA"}:
            status3 = STATUS_CONDITIONALLY_APPLICABLE
            for d in special_details:
                if d["act_code"] in {"UAPA", "NDPS", "PMLA"}:
                    rest3.append(f"{d['act_code']} {d['relevant_section']}: {d['condition']}")
            reason3 = "Anticipatory Bail is conditionally maintainable subject to strict satisfaction of special statutory twin conditions / prima facie bars."
        else:
            status3 = STATUS_JUDICIAL_CONSIDERATION
            reason3 = "Anticipatory Bail u/s 482 BNSS / s.438 CrPC is available for judicial consideration by the Court of Session or High Court having jurisdiction over the FIR."
        add_evaluation(
            "anticipatory_bail", status3, reason3, sat3, [], [], rest3,
            ["FIR Copy", "Grounds showing Reasonable Apprehension of Arrest", "Cooperation Undertaking"],
            auth3, ["custody_status", "apprehension_of_arrest", "bailable_classification", "special_statutes"],
        )

    # =========================================================================
    # 4. Default / Statutory Bail (BNSS s.187(3) / CrPC s.167(2))
    # =========================================================================
    c4 = _collect_conflicts(params, ["arrest_date", "first_remand_date", "charge_sheet_date", "charge_sheet_status", "bail_application_date"])
    trig = detention.get("default_bail_trigger")
    auth4 = "Jurisdictional Magistrate / Trial Court / Special Court monitoring remand"
    if c4:
        add_evaluation(
            "default_bail", STATUS_LEGAL_VERIFICATION,
            f"Chronological document conflicts detected on {', '.join(c4)}; verify court remand order sheet and charge-sheet filing endorsement.",
            [], [], ["Resolve remand / charge sheet date contradiction"], [], ["Certified Remand Order Sheet", "Filing Counter Timestamp"],
            auth4, ["first_remand_date", "arrest_date", "charge_sheet_date", "bail_application_date"],
        )
    elif custody_status in {"pre_arrest", "on_bail"}:
        add_evaluation(
            "default_bail", STATUS_NOT_APPLICABLE,
            "Statutory Default Bail u/s 187(3) BNSS / s.167(2) CrPC applies only to persons undergoing pre-trial detention in custody.",
            [], ["Pre-trial custody pending investigation"], [], [], [],
            auth4, ["custody_status"],
        )
    elif trig in {"deadline_elapsed_no_chargesheet", "indefeasible_right_accrued_before_chargesheet"}:
        sat4 = [detention["default_bail_explanation"]]
        add_evaluation(
            "default_bail", STATUS_STATUTORY_ENTITLEMENT,
            detention["default_bail_explanation"] + " Right is indefeasible and mandatory upon readiness to furnish bail (subject to no Special Court extension order).",
            sat4, [], [],
            [f"Computation under {detention['deadline_statute']} anchored from First Remand Date."],
            ["Certified First Remand Order", "Charge Sheet Non-Filing / Timestamp Report", "Bail Application Receipt"],
            auth4, ["first_remand_date", "charge_sheet_status", "charge_sheet_date", "bail_application_date", "custody_duration_days"],
        )
    elif trig in {"chargesheet_filed_within_time", "right_extinguished_by_subsequent_chargesheet", "within_investigation_period"}:
        add_evaluation(
            "default_bail", STATUS_NOT_APPLICABLE,
            detention["default_bail_explanation"],
            [], [detention["default_bail_explanation"]], [], [], [],
            auth4, ["first_remand_date", "charge_sheet_status", "charge_sheet_date", "custody_duration_days"],
        )
    elif trig in {"potential_elapsed_unverified_remand", "verify_application_before_belated_chargesheet", "chargesheet_filed_dates_incomplete"}:
        add_evaluation(
            "default_bail", STATUS_LEGAL_VERIFICATION,
            detention["default_bail_explanation"],
            [], [], detention.get("unresolved_requirements", []) or ["Verify First Remand Date and filing timestamps"],
            ["Arrest date alone cannot substitute for First Remand Date under Rakesh Kumar Paul / Chaganti Satyanarayana."],
            ["Certified First Remand Order", "E-Courts / Filing Counter Endorsement of Charge Sheet & Bail Application"],
            auth4, ["arrest_date", "first_remand_date", "charge_sheet_date", "bail_application_date"],
        )
    else:
        add_evaluation(
            "default_bail", STATUS_INSUFFICIENT_INFO,
            detention["default_bail_explanation"],
            [], [], detention.get("unresolved_requirements", []) or ["First remand date, punishment bounds, and charge-sheet status"], [],
            ["First Remand Order", "FIR Sections", "Investigation / Charge Sheet Status Report"],
            auth4, ["first_remand_date", "min_punishment_years", "max_punishment_years", "charge_sheet_status"],
        )

    # =========================================================================
    # 5. Undertrial Release (BNSS s.479 / CrPC s.436A)
    # =========================================================================
    c5 = _collect_conflicts(params, ["previous_convictions", "pending_criminal_cases", "max_punishment_years", "first_remand_date"])
    ut_status = detention.get("undertrial_status")
    auth5 = "Jurisdictional Trial Court (plus Jail Superintendent mandatory application duty u/s 479(3) BNSS)"
    if c5:
        add_evaluation(
            "undertrial_release", STATUS_LEGAL_VERIFICATION,
            f"Conflicting records on {', '.join(c5)}; verify antecedents and detention period.",
            [], [], ["Resolve antecedents/sentencing/custody contradiction"], [], ["SCRB/ICJS Antecedent Report", "Jail Custody Certificate"],
            auth5, ["previous_convictions", "pending_criminal_cases", "max_punishment_years"],
        )
    elif custody_status in {"pre_arrest", "on_bail"}:
        add_evaluation(
            "undertrial_release", STATUS_NOT_APPLICABLE,
            "Undertrial detention relief u/s 479 BNSS / s.436A CrPC applies only to undertrial prisoners undergoing continuing detention.",
            [], ["Undertrial custody"], [], [], [],
            auth5, ["custody_status"],
        )
    elif ut_status in {"excluded_capital_or_life", "excluded_multiple_pending_cases"}:
        rest5 = ["BNSS s.479(1) Third Proviso absolute ceiling: no person may be detained longer than 100% of maximum imprisonment."] if ut_status == "excluded_multiple_pending_cases" else []
        add_evaluation(
            "undertrial_release", STATUS_NOT_APPLICABLE,
            detention["undertrial_explanation"],
            [], [detention["undertrial_explanation"]], [], rest5, [],
            auth5, ["life_or_death", "pending_criminal_cases", "max_punishment_years"],
        )
    elif ut_status in {"threshold_satisfied", "maximum_sentence_cap_exceeded"}:
        sat5 = [detention["undertrial_explanation"], detention["procedural_framework"]["bnss_479_retrospective_note"]]
        add_evaluation(
            "undertrial_release", STATUS_STATUTORY_ENTITLEMENT,
            detention["undertrial_explanation"] + " Jail Superintendent must move written application before Court u/s 479(3) BNSS.",
            sat5, [], [],
            ["Court may record special reasons in writing for continued detention u/s 479(1) First/Second Proviso ONLY up to 100% max sentence cap (unless first-time 1/3 bond right applies)."],
            ["Jail Custody Period Certificate", "Criminal Antecedent Verification (Zero Prior Convictions / Single Case)"],
            auth5, ["custody_duration_days", "max_punishment_years", "previous_convictions", "pending_criminal_cases"],
        )
    elif ut_status == "threshold_not_yet_reached":
        add_evaluation(
            "undertrial_release", STATUS_NOT_APPLICABLE,
            detention["undertrial_explanation"],
            [], [detention["undertrial_explanation"]], [], [], [],
            auth5, ["custody_duration_days", "max_punishment_years", "previous_convictions"],
        )
    else:
        add_evaluation(
            "undertrial_release", STATUS_INSUFFICIENT_INFO,
            detention["undertrial_explanation"],
            [], [], ["Maximum prescribed sentence (years), prior conviction status, pending case count, and verified custody duration"], [],
            ["Charge Sheet / Framing of Charge Order", "Jail Custody Certificate", "Antecedents Report"],
            auth5, ["max_punishment_years", "previous_convictions", "pending_criminal_cases", "custody_duration_days"],
        )

    # =========================================================================
    # 6. Interim Bail (Sukhwant Singh / Mukesh Kishanpuria / Satender Antil)
    # =========================================================================
    c6 = _collect_conflicts(params, ["custody_status", "bailable_classification"])
    auth6 = "Court seized of main Regular or Anticipatory Bail Petition"
    if c6:
        add_evaluation(
            "interim_bail", STATUS_LEGAL_VERIFICATION,
            f"Conflicting records on {', '.join(c6)}; verify procedural posture before interim bail review.",
            [], [], ["Resolve conflict"], [], ["Main Bail Petition & Order Sheet"],
            auth6, ["custody_status", "pending_bail_applications"],
        )
    elif custody_status == "on_bail":
        add_evaluation(
            "interim_bail", STATUS_NOT_APPLICABLE,
            "Accused is already released on bail; interim bail does not arise.",
            [], ["Need for provisional release"], [], [], [],
            auth6, ["custody_status"],
        )
    elif bailable_cls == "bailable":
        add_evaluation(
            "interim_bail", STATUS_NOT_APPLICABLE,
            "Charged offences are Bailable where absolute bail u/s 478 BNSS applies directly without needing temporary interim relief.",
            [], ["Non-bailable discretionary context"], [], [], [],
            auth6, ["bailable_classification"],
        )
    elif custody_status == "unknown" and not pending_apps and not interim_sought:
        add_evaluation(
            "interim_bail", STATUS_INSUFFICIENT_INFO,
            "Custody/pre-arrest stage and pendency of a substantive bail petition are unknown.",
            [], [], ["Pending bail petition status or custody/apprehension posture"], [],
            ["Copy of pending Bail Application or Case Status"],
            auth6, ["custody_status", "pending_bail_applications"],
        )
    else:
        sat6 = []
        if pending_apps:
            sat6.append("Pending substantive bail application noted on record.")
        if has_medical:
            sat6.append("Documented medical grounds may support urgent interim relief pending final hearing.")
        if custody_status == "pre_arrest" and (anticipatory_bar_482_4 or "SCST" in special_set):
            add_evaluation(
                "interim_bail", STATUS_CONDITIONALLY_APPLICABLE,
                "Interim pre-arrest protection is strictly conditional on overcoming the statutory anticipatory bail bar (SC/ST s.18 or BNSS s.482(4)).",
                sat6, [], [], ["Main pre-arrest bar must first be addressed prima facie (Prathvi Raj Chauhan)."],
                ["Main Bail Petition", "Supporting Exigency Proof"], auth6,
                ["custody_status", "pending_bail_applications", "special_statutes"],
            )
        else:
            sat6.append("Under Sukhwant Singh (2009) 7 SCC 559, any Court competent to grant regular bail possesses implied power to grant interim bail pending final disposal.")
            add_evaluation(
                "interim_bail", STATUS_JUDICIAL_CONSIDERATION,
                "Discretionary Interim Bail is available for judicial consideration pending disposal of main bail proceedings, record/verification production, or verified exigent circumstances.",
                sat6, [], [],
                ["Temporary time-bound bond; automatically merges/expires on final disposal of main bail petition."],
                ["Substantive Bail Application", "Proof of Urgent Necessity (if medical/bereavement/record wait)"],
                auth6, ["custody_status", "pending_bail_applications", "medical_conditions"],
            )

    # =========================================================================
    # 7. Medical Bail (BNSS s.480(1) Proviso / PMLA s.45(1) Proviso / Art. 21)
    # =========================================================================
    auth7 = _check_judicial_authority_for_regular(life_or_death, special_acts, is_juvenile, True)
    if _p_status(params, "medical_conditions") == "conflicting":
        add_evaluation(
            "medical_bail", STATUS_LEGAL_VERIFICATION,
            "Conflicting medical assessments found across documents; independent Jail Medical Board evaluation required.",
            [], [], ["Resolve conflicting medical certificates"], [], ["Independent Medical Board Report"],
            auth7, ["medical_conditions", "custody_status"],
        )
    elif custody_status == "on_bail":
        add_evaluation(
            "medical_bail", STATUS_NOT_APPLICABLE,
            "Accused is already on bail outside custody.",
            [], ["In custody / awaiting detention"], [], [], [],
            auth7, ["custody_status"],
        )
    elif has_medical:
        sat7 = [f"Documented medical condition on record: {medical_cond}"]
        rest7 = ["Court typically verifies via Prison Medical Officer / Government Medical Board whether adequate treatment is unavailable inside custody."]
        if "PMLA" in special_set:
            sat7.append("PMLA s.45(1) First Proviso expressly exempts 'sick or infirm' persons from s.45 Twin Conditions.")
        if life_or_death:
            sat7.append("BNSS s.480(1) First Proviso permits bail even in capital/life offences for sick or infirm persons.")
        add_evaluation(
            "medical_bail", STATUS_JUDICIAL_CONSIDERATION,
            "Documented serious medical condition engages statutory sick/infirm provisos (BNSS s.480(1) / PMLA s.45(1) / Art. 21 right to health) for judicial consideration.",
            sat7, [], [], rest7,
            ["Jail Medical Officer Report", "Specialist Hospital Diagnostic & Treatment Records"],
            auth7, ["medical_conditions", "custody_status", "special_statutes"],
        )
    else:
        add_evaluation(
            "medical_bail", STATUS_INSUFFICIENT_INFO,
            "No verified medical records or health screening reports are present in the docket; absence of records does not rule out medical relief if jail/hospital documentation is produced.",
            [], [], ["Documented medical condition and Prison Medical Officer verification"], [],
            ["Jail Medical Report / Specialist Medical Records (if medical grounds are invoked)"],
            auth7, ["medical_conditions", "custody_status"],
        )

    # =========================================================================
    # 8. Transit Anticipatory Bail (Priya Indoria, 2023 INSC 1008)
    # =========================================================================
    c8 = _collect_conflicts(params, ["fir_jurisdiction", "accused_location_jurisdiction", "custody_status"])
    auth8 = (
        f"High Court or Court of Session having jurisdiction over accused's location ({acc_jur or 'Residence State'}) "
        "for limited transitory relief to approach FIR-State Court"
    )
    if c8:
        add_evaluation(
            "transit_anticipatory_bail", STATUS_LEGAL_VERIFICATION,
            f"Conflicting territorial jurisdiction or custody data ({', '.join(c8)}); verify FIR State and accused's location.",
            [], [], ["Resolve territorial/custody conflict"], [], ["FIR Jurisdiction Copy", "Residence/Location Proof"],
            auth8, ["fir_jurisdiction", "accused_location_jurisdiction", "custody_status"],
        )
    elif custody_status in {"in_custody", "on_bail"}:
        add_evaluation(
            "transit_anticipatory_bail", STATUS_NOT_APPLICABLE,
            f"Accused is already {'in custody' if custody_status == 'in_custody' else 'on bail'}; pre-arrest Transit Anticipatory Bail applies only prior to arrest.",
            [], ["Pre-arrest stage"], [], [], [],
            auth8, ["custody_status"],
        )
    elif bailable_cls == "bailable":
        add_evaluation(
            "transit_anticipatory_bail", STATUS_NOT_APPLICABLE,
            "Offences are Bailable; pre-arrest Anticipatory/Transit protection is unnecessary under BNSS s.478.",
            [], ["Non-bailable accusation"], [], [], [],
            auth8, ["bailable_classification"],
        )
    elif anticipatory_bar_482_4:
        add_evaluation(
            "transit_anticipatory_bail", STATUS_NOT_APPLICABLE,
            "Expressly barred by BNSS s.482(4) / CrPC s.438(4).",
            [], ["No s.482(4) bar"], [], ["Mandatory statutory prohibition u/s 482(4) BNSS."], [],
            auth8, ["anticipatory_bar_482_4"],
        )
    elif fir_jur and acc_jur:
        if str(fir_jur).strip().lower() != str(acc_jur).strip().lower():
            sat8 = [
                f"Interstate divergence identified: FIR registered in {fir_jur}, whereas accused resides / is located in {acc_jur}.",
                "Priya Indoria v. State of Karnataka (2023 INSC 1008) affirms limited Transit Anticipatory Bail jurisdiction across High Courts/Sessions Courts.",
            ]
            rest8 = [
                "Mandatory notice must be issued to the Investigating Officer & Public Prosecutor of the FIR State before final grant (interim relief possible in extreme urgency).",
                "Applicant must demonstrate genuine compelling reason preventing immediate approach to the FIR-State Court.",
            ]
            if "SCST" in special_set:
                status8 = STATUS_CONDITIONALLY_APPLICABLE
                rest8.append("SC/ST Act s.18 prima facie bar applies concurrently (Prathvi Raj Chauhan).")
                reason8 = f"Interstate conflict ({fir_jur} FIR vs {acc_jur} location) attracts Priya Indoria Transit Bail, subject to SC/ST s.18 threshold."
            else:
                status8 = STATUS_JUDICIAL_CONSIDERATION
                reason8 = f"FIR is registered in {fir_jur} while accused is located in {acc_jur}: time-limited Transit Anticipatory Bail is available for consideration by {acc_jur} Courts under Priya Indoria guidelines."
            add_evaluation(
                "transit_anticipatory_bail", status8, reason8, sat8, [], [], rest8,
                ["FIR Copy from Foreign State", "Proof of Residence/Presence in Local State", "Notice Affidavit to Foreign State IO"],
                auth8, ["fir_jurisdiction", "accused_location_jurisdiction", "custody_status", "apprehension_of_arrest"],
            )
        else:
            add_evaluation(
                "transit_anticipatory_bail", STATUS_NOT_APPLICABLE,
                f"FIR jurisdiction and accused's location are both in {fir_jur}; ordinary Anticipatory Bail u/s 482 BNSS before local Sessions/High Court applies rather than interstate Transit Bail.",
                [], [f"Interstate jurisdiction mismatch (both in {fir_jur})"], [], [], [],
                auth8, ["fir_jurisdiction", "accused_location_jurisdiction"],
            )
    else:
        add_evaluation(
            "transit_anticipatory_bail", STATUS_INSUFFICIENT_INFO,
            "Both FIR State and accused's present State must be verified to assess interstate Transit Anticipatory Bail under Priya Indoria.",
            [], [], ["FIR State jurisdiction and/or accused residence/location State"], [],
            ["FIR Jurisdiction Details", "Accused Residence / Location Affidavit"],
            auth8, ["fir_jurisdiction", "accused_location_jurisdiction"],
        )

    # =========================================================================
    # Aggregate Overview, Missing / Conflicting Params & Audit Trail
    # =========================================================================
    statutory_entitlements = [e["bail_type"] for e in evaluations if e["status"] == STATUS_STATUTORY_ENTITLEMENT]
    discretionary_pathways = [
        e["bail_type"] for e in evaluations
        if e["status"] in {STATUS_JUDICIAL_CONSIDERATION, STATUS_CONDITIONALLY_APPLICABLE}
    ]
    verification_required = [e["bail_type"] for e in evaluations if e["status"] == STATUS_LEGAL_VERIFICATION]
    insufficient_pathways = [e["bail_type"] for e in evaluations if e["status"] == STATUS_INSUFFICIENT_INFO]

    missing_or_conflicting: list[dict[str, Any]] = []
    # Prioritize core 20 extraction keys forMissing Info panel clarity
    core_keys = [
        "applicable_sections", "bailable_classification", "cognizable_classification",
        "min_punishment_years", "max_punishment_years", "custody_status",
        "fir_date", "arrest_date", "first_remand_date", "custody_duration_days",
        "investigation_status", "charge_sheet_status", "charge_sheet_date",
        "previous_convictions", "pending_criminal_cases", "accused_age",
        "medical_conditions", "pending_bail_applications", "previous_bail_orders",
        "fir_jurisdiction", "accused_location_jurisdiction", "apprehension_of_arrest",
        "special_statutes", "tampering_intimidation_absconding_risks",
    ]
    for k in core_keys:
        p = params.get(k)
        if not p:
            continue
        if p["status"] in {"unknown", "conflicting"}:
            missing_or_conflicting.append({
                "parameter": k,
                "label": p["label"],
                "status": p["status"],
                "current_value": p.get("value"),
                "supporting_text": p.get("supporting_text"),
            })

    limitations = [
        "Statutory state amendments (especially legacy CrPC s.438 variations where BNSS s.531(2)(a) transition applies) require jurisdictional confirmation by local counsel/bench.",
        "BERE identifies legally available bail remedies and statutory constraints; judicial discretion under Article 21 and factual merits remain exclusively with the competent Court.",
    ]
    if is_juvenile:
        limitations.insert(0, "Juvenile Justice Act, 2015 s.12 overrides ordinary BNSS/CrPC bail classifications; verify certified age proof before Juvenile Justice Board.")
    if special_details:
        limitations.append("Special legislation overrides ordinary bail rules; verify threshold satisfaction (e.g. NDPS s.37, UAPA s.43D(5), PMLA s.45, SC/ST s.18) from complete case diary.")

    overview = {
        "total_pathways_evaluated": len(evaluations),
        "applicable_count": len(statutory_entitlements) + len(discretionary_pathways),
        "statutory_entitlements_count": len(statutory_entitlements),
        "statutory_entitlements": statutory_entitlements,
        "discretionary_available_count": len(discretionary_pathways),
        "discretionary_available": discretionary_pathways,
        "verification_required_count": len(verification_required),
        "verification_required": verification_required,
        "insufficient_info_count": len(insufficient_pathways),
        "insufficient_info_pathways": insufficient_pathways,
        "missing_or_conflicting_count": len(missing_or_conflicting),
        "procedural_code": proc_code,
        "juvenile_override_active": is_juvenile,
        "special_statutes_active": special_acts,
    }

    audit_trail = {
        "case_id": case_id,
        "engine_version": BERE_ENGINE_VERSION,
        "kb_version": BERE_KB_VERSION,
        "evaluated_at": timestamp,
        "input_parameters": params,
        "evaluated_rules": audit_rules,
        "retrieved_legal_references": retrieved_refs,
        "ethical_safeguards_enforced": ETHICAL_SAFEGUARDS,
    }

    return {
        "engine_version": BERE_ENGINE_VERSION,
        "kb_version": BERE_KB_VERSION,
        "evaluated_at": timestamp,
        "overview": overview,
        "extracted_parameters": params,
        "special_statutes_detail": special_details,
        "detention_analysis": detention,
        "pathways": evaluations,
        "retrieved_references": retrieved_refs,
        "missing_information": missing_or_conflicting,
        "limitations_and_verification": limitations,
        "ethical_safeguards": ETHICAL_SAFEGUARDS,
        "audit_trail": audit_trail,
    }
