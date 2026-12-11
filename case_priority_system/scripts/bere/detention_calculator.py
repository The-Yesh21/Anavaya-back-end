"""Deterministic detention, default bail, and undertrial release calculator.

Implements exact Indian statutory rules under:
- BNSS Section 531(2)(a) (CrPC 1973 vs BNSS 2023 applicability cutoff: 2024-07-01)
- BNSS Section 187(3) / CrPC Section 167(2) (Default Bail)
  with Rakesh Kumar Paul (2017) 15 SCC 67 & Uday Mohanlal Acharya (2001) 5 SCC 453
- BNSS Section 479(1)-(3) / CrPC Section 436A (Undertrial Release)
  with Re: Inhuman Conditions in 1382 Prisons (SC Order 23 Aug 2024) retrospective 1/3 rule
- Special Acts deadlines: NDPS s.36A(4) (180/365d) & UAPA s.43D(2) (90/180d)

Never assumes a blind 60/90-day cutoff or uses arrest date silently in place of
first remand date. Clearly distinguishes verified dates, statutory deadlines,
estimated dates, and unresolved procedural requirements.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
import re
from typing import Any, Optional

from case_priority_system.scripts.bere.legal_kb import BNSS_COMMENCEMENT_DATE

BNSS_COMMENCEMENT = date(2024, 7, 1)

_MONTHS = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def parse_date_value(raw: Any) -> Optional[date]:
    """Parse ISO, slash, hyphen, or named-month date strings deterministically."""
    if raw is None:
        return None
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    if isinstance(raw, datetime):
        return raw.date()

    text = str(raw).strip()
    if not text or text.lower() in {"unknown", "none", "null", "n/a", "na"}:
        return None

    # ISO YYYY-MM-DD (optionally with timestamp)
    m = re.search(r"\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b", text)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            pass

    # DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
    m = re.search(r"\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b", text)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        try:
            return date(y, mo, d)
        except ValueError:
            try:
                return date(y, d, mo)
            except ValueError:
                pass

    # DD Month YYYY or DD-MMM-YYYY (e.g. 15 July 2024, 14-OCT-2026)
    m = re.search(
        r"\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]+),?[\s-]+(\d{4})\b",
        text,
        re.IGNORECASE,
    )
    if m:
        mo = _MONTHS.get(m.group(2).lower())
        if mo:
            try:
                return date(int(m.group(3)), mo, int(m.group(1)))
            except ValueError:
                pass

    # Month DD, YYYY
    m = re.search(
        r"\b([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b",
        text,
        re.IGNORECASE,
    )
    if m:
        mo = _MONTHS.get(m.group(1).lower())
        if mo:
            try:
                return date(int(m.group(3)), mo, int(m.group(2)))
            except ValueError:
                pass

    return None


def determine_procedural_statute(
    fir_or_proceeding_date: Optional[date],
    arrest_date: Optional[date],
    first_remand_date: Optional[date],
    explicit_statutes: list[str],
) -> dict[str, Any]:
    """Determine BNSS 2023 vs CrPC 1973 applicability under BNSS s.531(2)(a)."""
    anchor_date = fir_or_proceeding_date or first_remand_date or arrest_date
    anchor_source = (
        "fir_or_proceeding_date"
        if fir_or_proceeding_date
        else ("first_remand_date" if first_remand_date else ("arrest_date" if arrest_date else "unknown"))
    )

    mentioned_bnss = any("BNSS" in s.upper() for s in explicit_statutes)
    mentioned_crpc = any("CRPC" in s.upper() for s in explicit_statutes)

    if anchor_date is not None:
        if anchor_date >= BNSS_COMMENCEMENT:
            return {
                "applicable_code": "BNSS 2023",
                "savings_rule": "BNSS commenced on 2024-07-01; FIR/proceeding on or after commencement date is governed by BNSS, 2023.",
                "transitional_conflict": mentioned_crpc and not mentioned_bnss,
                "anchor_date": anchor_date.isoformat(),
                "anchor_source": anchor_source,
                "bnss_479_retrospective_note": "BNSS s.479 undertrial thresholds apply prospectively under BNSS.",
            }
        return {
            "applicable_code": "CrPC 1973 (saved under BNSS s.531(2)(a))",
            "savings_rule": (
                f"Proceeding/FIR date ({anchor_date.isoformat()}) predates BNSS commencement ({BNSS_COMMENCEMENT_DATE}); "
                "saved under BNSS Section 531(2)(a) and governed by CrPC, 1973, except BNSS s.479 undertrial relief."
            ),
            "transitional_conflict": mentioned_bnss and not mentioned_crpc,
            "anchor_date": anchor_date.isoformat(),
            "anchor_source": anchor_source,
            "bnss_479_retrospective_note": (
                "Per Supreme Court order dated 2024-08-23 (In Re: Inhuman Conditions in 1382 Prisons), "
                "BNSS Section 479 (including the 1/3 first-time offender threshold) applies retrospectively "
                "to undertrials whose proceedings began prior to 2024-07-01."
            ),
        }

    if mentioned_bnss and not mentioned_crpc:
        return {
            "applicable_code": "BNSS 2023 (inferred from cited sections; date unverified)",
            "savings_rule": "Documents cite BNSS sections; FIR/remand dates unavailable to independently verify BNSS s.531(2)(a) cutoff.",
            "transitional_conflict": False,
            "anchor_date": None,
            "anchor_source": "cited_statute",
            "bnss_479_retrospective_note": "BNSS s.479 undertrial thresholds apply.",
        }
    if mentioned_crpc and not mentioned_bnss:
        return {
            "applicable_code": "CrPC 1973 (inferred from cited sections; date unverified)",
            "savings_rule": "Documents cite CrPC sections; FIR date unavailable to confirm pre-2024-07-01 savings under BNSS s.531(2)(a).",
            "transitional_conflict": False,
            "anchor_date": None,
            "anchor_source": "cited_statute",
            "bnss_479_retrospective_note": (
                "Even where CrPC applies under s.531(2)(a), BNSS s.479 retrospective undertrial relief applies per Supreme Court order dated 2024-08-23."
            ),
        }

    return {
        "applicable_code": "Unknown (verify FIR / remand date against 2024-07-01 cutoff)",
        "savings_rule": "Neither FIR/proceeding date nor procedural code citation was extracted; verify whether BNSS 2023 or CrPC 1973 (via BNSS s.531(2)(a)) applies.",
        "transitional_conflict": mentioned_bnss and mentioned_crpc,
        "anchor_date": None,
        "anchor_source": "unknown",
        "bnss_479_retrospective_note": "BNSS s.479 applies retrospectively to all eligible undertrials.",
    }


def _to_float_or_none(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    m = re.search(r"(\d+(?:\.\d+)?)", str(value))
    return float(m.group(1)) if m else None


def _to_int_or_none(value: Any) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    m = re.search(r"(\d+)", str(value))
    return int(m.group(1)) if m else None


def calculate_detention_analysis(
    params: dict[str, Any],
    evaluation_date: Optional[date] = None,
) -> dict[str, Any]:
    """Compute statutory investigation deadlines, custody durations, and timeline events.

    Args:
        params: Mapping of parameter_name -> raw value (either unwrapped or {value: ...}).
        evaluation_date: Fixed date for deterministic evaluation; defaults to date.today()
            when caller does not provide one.
    """
    def val(key: str) -> Any:
        entry = params.get(key)
        if isinstance(entry, dict) and "value" in entry:
            return entry.get("value")
        return entry

    eval_date = evaluation_date or date.today()
    arrest_date = parse_date_value(val("arrest_date"))
    first_remand_date = parse_date_value(val("first_remand_date"))
    fir_date = parse_date_value(val("fir_date"))
    charge_sheet_date = parse_date_value(val("charge_sheet_date"))
    bail_application_date = parse_date_value(val("bail_application_date"))

    custody_status_raw = str(val("custody_status") or "unknown").strip().lower()
    in_custody = custody_status_raw in {
        "in_custody",
        "judicial_custody",
        "police_custody",
        "remand",
        "undertrial",
        "arrested",
        "detained",
    }
    pre_arrest = custody_status_raw in {"pre_arrest", "not_arrested", "absconding_apprehension", "anticipatory_stage"}

    explicit_duration_days = _to_int_or_none(val("custody_duration_days"))
    min_years = _to_float_or_none(val("min_punishment_years"))
    max_years = _to_float_or_none(val("max_punishment_years"))
    life_or_death = bool(val("life_or_death"))
    special_acts = [str(s) for s in (val("special_statutes") or []) if s]
    explicit_sections = [str(s) for s in (val("applicable_sections") or []) if s]
    ndps_quantity = str(val("ndps_quantity_category") or "unknown").strip().lower()
    extension_days = _to_int_or_none(val("statutory_extension_days")) or 0
    extension_verified = bool(val("statutory_extension_verified"))
    charge_sheet_status = str(val("charge_sheet_status") or "unknown").strip().lower()
    investigation_status = str(val("investigation_status") or "unknown").strip().lower()
    prev_convictions = _to_int_or_none(val("previous_convictions"))
    pending_cases = _to_int_or_none(val("pending_criminal_cases"))

    statute_context = determine_procedural_statute(
        fir_or_proceeding_date=fir_date,
        arrest_date=arrest_date,
        first_remand_date=first_remand_date,
        explicit_statutes=explicit_sections + special_acts,
    )

    unresolved_requirements: list[str] = []
    methodology_steps: list[str] = []
    methodology_steps.append(
        f"Procedural statute determination: {statute_context['applicable_code']} ({statute_context['savings_rule']})"
    )

    # 1. Legally relevant custody duration (from FIRST REMAND DATE, not bare arrest date)
    custody_days: Optional[int] = None
    custody_basis = "unknown"
    remand_anchor: Optional[date] = None

    if first_remand_date is not None:
        remand_anchor = first_remand_date
        custody_days = max(0, (eval_date - first_remand_date).days)
        custody_basis = "verified_first_remand_date"
        methodology_steps.append(
            f"Custody period computed from first remand date ({first_remand_date.isoformat()}) to "
            f"evaluation date ({eval_date.isoformat()}) = {custody_days} day(s), consistent with Chaganti Satyanarayana & Rakesh Kumar Paul."
        )
    elif explicit_duration_days is not None:
        custody_days = max(0, explicit_duration_days)
        custody_basis = "extracted_document_duration"
        methodology_steps.append(
            f"Custody duration ({custody_days} day(s)) sourced from document record; first remand calendar date missing."
        )
        unresolved_requirements.append(
            "Verify exact first remand order date to anchor statutory default bail computation."
        )
    elif arrest_date is not None and in_custody:
        custody_days = max(0, (eval_date - arrest_date).days)
        custody_basis = "estimated_from_arrest_date"
        unresolved_requirements.append(
            "First remand date is unavailable; custody duration from arrest date is marked estimated only (cannot finalize s.187(3) / s.167(2) calculation without first remand record)."
        )
        methodology_steps.append(
            f"ESTIMATED custody duration from arrest date ({arrest_date.isoformat()}) = {custody_days} day(s); requires verified first remand date."
        )
    elif not pre_arrest:
        unresolved_requirements.append(
            "Arrest date, first remand date, and verified custody duration are missing."
        )

    # 2. Statutory investigation deadline (Default Bail)
    base_deadline_days: Optional[int] = None
    max_extended_days: Optional[int] = None
    deadline_statute = "BNSS Section 187(3) / CrPC Section 167(2)"
    deadline_note = ""

    upper_acts = {a.upper() for a in special_acts}
    if "NDPS" in upper_acts:
        if ndps_quantity == "commercial":
            base_deadline_days = 180
            max_extended_days = 365
            deadline_statute = "NDPS Act Section 36A(4) (reading BNSS s.187(3) / CrPC s.167(2))"
            deadline_note = (
                "Commercial quantity under NDPS Act carries a 180-day base investigation limit, "
                "extensible up to 1 year (365 days) only on specific Public Prosecutor report and Special Court order."
            )
        elif ndps_quantity in {"small", "intermediate"}:
            base_deadline_days = 60
            max_extended_days = 60
            deadline_statute = "NDPS Act r/w BNSS s.187(3) / CrPC s.167(2)"
            deadline_note = f"Non-commercial ({ndps_quantity}) NDPS offence (<10 years minimum) attracts 60-day investigation period."
        else:
            deadline_statute = "NDPS Act Section 36A(4)"
            deadline_note = "NDPS quantity classification (small / intermediate / commercial) is unknown; investigation deadline may be 60 or 180 days (extensible to 365)."
            unresolved_requirements.append(
                "Verify recovered contraband quantity classification under NDPS Act (commercial vs intermediate/small) to establish 180-day vs 60-day deadline."
            )
    elif "UAPA" in upper_acts:
        base_deadline_days = 90
        max_extended_days = 180
        deadline_statute = "UAPA Section 43D(2)(b)"
        deadline_note = (
            "UAPA offences carry a 90-day base investigation period, extensible up to 180 days upon "
            "Public Prosecutor report indicating progress of investigation and specific reasons."
        )
    elif "PMLA" in upper_acts and max_years is None and not life_or_death:
        base_deadline_days = 60
        max_extended_days = 60
        deadline_statute = "PMLA Section 4 r/w BNSS s.187(3) / CrPC s.167(2)"
        deadline_note = (
            "Punishment under PMLA s.4 is 3 to 7 years (up to 10 years for scheduled NDPS predicate offences, without death/life/10y minimum) "
            "-> 60-day statutory investigation period under Rakesh Kumar Paul ratio."
        )
    else:
        if life_or_death or (min_years is not None and min_years >= 10.0):
            base_deadline_days = 90
            max_extended_days = 90
            deadline_note = (
                "Offence carries death, life imprisonment, or minimum imprisonment >= 10 years -> 90-day statutory period "
                "(BNSS s.187(3)(i) / CrPC s.167(2)(a)(i); Rakesh Kumar Paul (2017) 15 SCC 67)."
            )
        elif max_years is not None and max_years < 10.0:
            base_deadline_days = 60
            max_extended_days = 60
            deadline_note = (
                f"Maximum prescribed imprisonment ({max_years:g} yrs) is under 10 years -> 60-day statutory period "
                "(BNSS s.187(3)(ii) / CrPC s.167(2)(a)(ii))."
            )
        elif max_years is not None and max_years >= 10.0 and (min_years is None or min_years < 10.0):
            base_deadline_days = 60
            max_extended_days = 60
            deadline_note = (
                f"Punishment extends up to {max_years:g} years without a 10-year minimum (and no death/life): "
                "under Supreme Court ratio in Rakesh Kumar Paul v. State of Assam (2017) 15 SCC 67, statutory limit is 60 days "
                "(flagged for judicial verification where BNSS s.187(3)(i) wording 'ten years or more' is contested)."
            )
        else:
            deadline_note = (
                "Prescribed minimum/maximum imprisonment is unknown; cannot deterministically assign 60-day vs 90-day deadline."
            )
            unresolved_requirements.append(
                "Verify exact statutory punishment range (minimum/maximum years or life/death) to determine 60-day vs 90-day deadline."
            )

    effective_deadline_days: Optional[int] = None
    if base_deadline_days is not None:
        effective_deadline_days = base_deadline_days
        if extension_verified and extension_days > 0:
            if max_extended_days and max_extended_days > base_deadline_days:
                effective_deadline_days = min(max_extended_days, base_deadline_days + extension_days)
                deadline_note += f" Valid statutory extension of {extension_days} day(s) applied -> effective ceiling {effective_deadline_days} days."
            else:
                unresolved_requirements.append(
                    "Statutory extension claimed, but applicable statute has no valid extension provision above base limit."
                )

    statutory_deadline_date: Optional[date] = None
    deadline_date_status = "unresolved"
    if effective_deadline_days is not None:
        methodology_steps.append(f"Investigation deadline ({deadline_statute}): {effective_deadline_days} days. {deadline_note}")
        if remand_anchor is not None:
            statutory_deadline_date = remand_anchor + timedelta(days=effective_deadline_days)
            deadline_date_status = "statutory_deadline"
        elif arrest_date is not None and in_custody:
            statutory_deadline_date = arrest_date + timedelta(days=effective_deadline_days)
            deadline_date_status = "estimated_deadline"

    # 3. Charge sheet vs Bail application chronology (Uday Mohanlal Acharya)
    if charge_sheet_date is not None and charge_sheet_status == "unknown":
        charge_sheet_status = "filed"

    default_bail_trigger = "insufficient_chronology"
    default_bail_explanation = "Insufficient verified dates to evaluate default bail accrual."

    if effective_deadline_days is None:
        default_bail_trigger = "unknown_deadline"
        default_bail_explanation = "Investigation deadline cannot be computed without verified offence sentencing/special act classification."
    elif charge_sheet_status == "filed":
        if charge_sheet_date and statutory_deadline_date:
            if charge_sheet_date <= statutory_deadline_date:
                default_bail_trigger = "chargesheet_filed_within_time"
                default_bail_explanation = (
                    f"Charge sheet filed on {charge_sheet_date.isoformat()} on or before the {effective_deadline_days}-day "
                    f"deadline ({statutory_deadline_date.isoformat()}). Default bail does not accrue."
                )
            else:
                if bail_application_date and bail_application_date <= charge_sheet_date and bail_application_date > statutory_deadline_date:
                    default_bail_trigger = "indefeasible_right_accrued_before_chargesheet"
                    default_bail_explanation = (
                        f"Default bail application was preferred on {bail_application_date.isoformat()} AFTER deadline "
                        f"({statutory_deadline_date.isoformat()}) and BEFORE belated charge sheet ({charge_sheet_date.isoformat()}); "
                        "indefeasible right stands accrued under Uday Mohanlal Acharya (2001) 5 SCC 453."
                    )
                elif bail_application_date and bail_application_date > charge_sheet_date:
                    default_bail_trigger = "right_extinguished_by_subsequent_chargesheet"
                    default_bail_explanation = (
                        f"Charge sheet was filed belatedly on {charge_sheet_date.isoformat()} BEFORE the bail application "
                        f"({bail_application_date.isoformat()}); indefeasible default bail right is extinguished by filing."
                    )
                else:
                    default_bail_trigger = "verify_application_before_belated_chargesheet"
                    default_bail_explanation = (
                        f"Charge sheet ({charge_sheet_date.isoformat()}) was filed after deadline ({statutory_deadline_date.isoformat()}), "
                        "but default bail application date is missing to confirm priority under Uday Mohanlal Acharya."
                    )
                    unresolved_requirements.append(
                        "Verify exact filing timestamp/date of default bail application relative to belated charge sheet filing."
                    )
        else:
            default_bail_trigger = "chargesheet_filed_dates_incomplete"
            default_bail_explanation = (
                "Charge sheet is recorded as filed, but exact filing date or first remand date is missing to verify timeliness."
            )
            unresolved_requirements.append(
                "Confirm charge sheet filing date alongside first remand date to exclude default bail."
            )
    elif custody_days is not None and custody_days < effective_deadline_days:
        remaining = effective_deadline_days - custody_days
        default_bail_trigger = "within_investigation_period"
        default_bail_explanation = (
            f"Custody is {custody_days} day(s) ({remaining} day(s) remaining before {effective_deadline_days}-day statutory deadline); "
            "statutory default bail cannot accrue before the investigation limit expires."
        )
    elif charge_sheet_status == "not_filed" or investigation_status in {"pending", "ongoing", "incomplete"}:
        if custody_days is not None:
            if custody_days >= effective_deadline_days:
                if custody_basis == "verified_first_remand_date" or custody_basis == "extracted_document_duration":
                    default_bail_trigger = "deadline_elapsed_no_chargesheet"
                    default_bail_explanation = (
                        f"Custody has reached {custody_days} days against the {effective_deadline_days}-day statutory ceiling "
                        "with charge sheet unfiled; statutory entitlement accrues upon availing by bail application."
                    )
                else:
                    default_bail_trigger = "potential_elapsed_unverified_remand"
                    default_bail_explanation = (
                        f"Estimated custody ({custody_days} days from arrest date) equals/exceeds {effective_deadline_days} days, "
                        "but requires verified first remand date to confirm accrual."
                    )
        else:
            default_bail_trigger = "insufficient_custody_dates"
            default_bail_explanation = "Charge sheet not yet filed, but custody start date/duration unavailable."
    elif custody_days is not None and custody_days >= effective_deadline_days:
        default_bail_trigger = "potential_elapsed_unverified_remand" if custody_basis == "estimated_from_arrest_date" else "insufficient_chronology"
        default_bail_explanation = (
            f"Custody ({custody_days} days) has reached/exceeded the {effective_deadline_days}-day period, "
            "but charge sheet filing status is unknown; verify whether final report was filed within limit."
        )
        unresolved_requirements.append(
            "Verify whether charge sheet was filed on or before statutory investigation deadline."
        )

    # 4. Undertrial Release (BNSS s.479 / CrPC s.436A)
    undertrial_status = "insufficient_information"
    undertrial_fraction: Optional[float] = None
    undertrial_threshold_days: Optional[int] = None
    undertrial_max_cap_days: Optional[int] = None
    undertrial_threshold_date: Optional[date] = None
    undertrial_note = ""

    if life_or_death:
        undertrial_status = "excluded_capital_or_life"
        undertrial_note = (
            "Offence carries death or life imprisonment; BNSS s.479(1) / CrPC s.436A explicitly excludes death/life offences from statutory undertrial bail."
        )
    elif pending_cases is not None and pending_cases > 1:
        undertrial_status = "excluded_multiple_pending_cases"
        undertrial_note = (
            f"Accused has investigation/inquiry/trial pending in {pending_cases} cases; BNSS s.479(2) bars s.479 release where multiple offences/cases are pending "
            "(subject to Third Proviso cap that detention never exceeds 100% of maximum sentence)."
        )
    elif max_years is not None and max_years > 0:
        first_time_offender = (
            prev_convictions == 0
            and (pending_cases is None or pending_cases <= 1)
        )
        undertrial_fraction = (1.0 / 3.0) if first_time_offender else 0.5
        undertrial_threshold_days = int(round(max_years * undertrial_fraction * 365.25))
        undertrial_max_cap_days = int(round(max_years * 365.25))

        anchor = remand_anchor or (arrest_date if in_custody else None)
        if anchor is not None:
            undertrial_threshold_date = anchor + timedelta(days=undertrial_threshold_days)

        fraction_label = "one-third (1/3) [First-Time Offender]" if first_time_offender else "one-half (1/2) [Standard]"
        methodology_steps.append(
            f"Undertrial release threshold (BNSS s.479): {fraction_label} of {max_years:g} yrs max sentence = {undertrial_threshold_days} day(s) (100% cap = {undertrial_max_cap_days} day(s))."
        )

        if prev_convictions is None:
            unresolved_requirements.append(
                "Verify criminal antecedents (previous convictions count) to confirm whether 1/3 first-time offender threshold or 1/2 threshold governs under BNSS s.479(1)."
            )

        if custody_days is not None:
            if custody_days >= undertrial_max_cap_days:
                undertrial_status = "maximum_sentence_cap_exceeded"
                undertrial_note = (
                    f"Custody ({custody_days}d) has reached/exceeded 100% of maximum prescribed imprisonment ({undertrial_max_cap_days}d); "
                    "mandatory release under Third Proviso to BNSS s.479(1)."
                )
            elif custody_days >= undertrial_threshold_days:
                undertrial_status = "threshold_satisfied"
                undertrial_note = (
                    f"Custody ({custody_days}d) meets/exceeds the {fraction_label} statutory threshold ({undertrial_threshold_days}d) under BNSS s.479."
                )
            else:
                undertrial_status = "threshold_not_yet_reached"
                undertrial_note = (
                    f"Custody ({custody_days}d) is below the {fraction_label} undertrial threshold ({undertrial_threshold_days}d)."
                )
        else:
            undertrial_status = "threshold_computed_custody_unknown"
            undertrial_note = (
                f"Statutory threshold computed as {undertrial_threshold_days} days ({fraction_label}), but current custody days unavailable."
            )
    else:
        undertrial_note = "Maximum prescribed imprisonment unknown; BNSS s.479 1/3 or 1/2 threshold cannot be computed."

    # 5. Chronological Timeline Events (strictly marking status of every date)
    timeline_events: list[dict[str, Any]] = []
    if fir_date:
        timeline_events.append({
            "event_type": "fir_or_proceeding",
            "label": "FIR / Proceeding Registration",
            "date": fir_date.isoformat(),
            "status": "verified",
            "detail": f"Determines procedural code transition against {BNSS_COMMENCEMENT_DATE}.",
        })
    if arrest_date:
        timeline_events.append({
            "event_type": "arrest",
            "label": "Arrest Date",
            "date": arrest_date.isoformat(),
            "status": "verified",
            "detail": "Note: Default bail day count starts from First Remand Date, not arrest date alone.",
        })
    if first_remand_date:
        timeline_events.append({
            "event_type": "first_remand",
            "label": "First Judicial/Police Remand",
            "date": first_remand_date.isoformat(),
            "status": "verified",
            "detail": f"Day-1 anchor under {deadline_statute}.",
        })
    if charge_sheet_date:
        timeline_events.append({
            "event_type": "charge_sheet",
            "label": "Charge Sheet / Final Report Filed",
            "date": charge_sheet_date.isoformat(),
            "status": "verified",
            "detail": "Stops accrual of unavailed default bail right (Uday Mohanlal Acharya).",
        })
    if bail_application_date:
        timeline_events.append({
            "event_type": "bail_application",
            "label": "Bail Application Filed",
            "date": bail_application_date.isoformat(),
            "status": "verified",
            "detail": "Assessed chronologically against investigation deadline & charge sheet date.",
        })
    if statutory_deadline_date:
        timeline_events.append({
            "event_type": "statutory_deadline",
            "label": f"Statutory Investigation Deadline ({effective_deadline_days} Days)",
            "date": statutory_deadline_date.isoformat(),
            "status": deadline_date_status,
            "detail": deadline_note,
        })
    if undertrial_threshold_date:
        timeline_events.append({
            "event_type": "undertrial_threshold",
            "label": f"Undertrial Threshold ({'1/3' if undertrial_fraction and undertrial_fraction < 0.4 else '1/2'} Max Sentence)",
            "date": undertrial_threshold_date.isoformat(),
            "status": "statutory_deadline" if remand_anchor else "estimated_deadline",
            "detail": undertrial_note,
        })

    timeline_events.sort(key=lambda ev: ev["date"])

    if not first_remand_date and in_custody:
        timeline_events.append({
            "event_type": "unresolved_remand",
            "label": "First Remand Date Required",
            "date": None,
            "status": "unresolved",
            "detail": "Production of first Magistrate remand order required for exact BNSS s.187(3) / CrPC s.167(2) day calculation.",
        })

    return {
        "evaluation_date": eval_date.isoformat(),
        "procedural_framework": statute_context,
        "custody_status": custody_status_raw,
        "custody_days": custody_days,
        "custody_basis": custody_basis,
        "arrest_date": arrest_date.isoformat() if arrest_date else None,
        "first_remand_date": first_remand_date.isoformat() if first_remand_date else None,
        "fir_date": fir_date.isoformat() if fir_date else None,
        "charge_sheet_status": charge_sheet_status,
        "charge_sheet_date": charge_sheet_date.isoformat() if charge_sheet_date else None,
        "bail_application_date": bail_application_date.isoformat() if bail_application_date else None,
        "base_investigation_deadline_days": base_deadline_days,
        "effective_investigation_deadline_days": effective_deadline_days,
        "statutory_deadline_date": statutory_deadline_date.isoformat() if statutory_deadline_date else None,
        "deadline_date_status": deadline_date_status,
        "deadline_statute": deadline_statute,
        "default_bail_trigger": default_bail_trigger,
        "default_bail_explanation": default_bail_explanation,
        "undertrial_status": undertrial_status,
        "undertrial_fraction": undertrial_fraction,
        "undertrial_threshold_days": undertrial_threshold_days,
        "undertrial_max_cap_days": undertrial_max_cap_days,
        "undertrial_threshold_date": undertrial_threshold_date.isoformat() if undertrial_threshold_date else None,
        "undertrial_explanation": undertrial_note,
        "timeline_events": timeline_events,
        "methodology": methodology_steps,
        "unresolved_requirements": unresolved_requirements,
    }
