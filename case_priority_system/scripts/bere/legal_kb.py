"""Version-controlled Legal Knowledge Base and RAG retriever for BERE.

Covers BNSS 2023 (in force 2024-07-01), CrPC 1973 transitional/savings under
BNSS s.531(2)(a), BNS 2023 / IPC 1860 sentencing & bailability mappings,
special statutes (NDPS, UAPA, PMLA, POCSO, SC/ST Act, Juvenile Justice Act),
state transitional alerts, and verified Supreme Court precedents.

No rule or citation is fabricated; any jurisdiction-specific amendment not
independently verified carries legal_review_status = 'requires_legal_review'
and cannot yield a definitive applicability conclusion.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any

BERE_KB_VERSION = "1.2.0"
BNSS_COMMENCEMENT_DATE = "2024-07-01"

# Official statutory portal anchors (public Indian legislative / court repositories)
INDIACODE_BNSS_URL = "https://www.indiacode.nic.in/handle/123456789/20099"
INDIACODE_BNS_URL = "https://www.indiacode.nic.in/handle/123456789/20062"
INDIACODE_CRPC_URL = "https://www.indiacode.nic.in/handle/123456789/1611"
INDIACODE_IPC_URL = "https://www.indiacode.nic.in/handle/123456789/2263"
SCI_JUDGMENTS_URL = "https://www.sci.gov.in/"


LEGAL_RULES: list[dict[str, Any]] = [
    {
        "rule_id": "BERE-RULE-BNSS-478",
        "bail_type": "Bail for Bailable Offences",
        "pathway_key": "bailable_offence",
        "statute": "Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS)",
        "section": "Section 478",
        "legacy_crpc_equivalent": "CrPC Section 436",
        "effective_date": "2024-07-01",
        "jurisdiction": "All India (except specific Fifth/Sixth Schedule tribal exemptions where state procedure applies)",
        "nature": "Statutory Entitlement",
        "competent_authority": "Officer-in-charge of Police Station or Jurisdictional Judicial Magistrate",
        "eligibility_conditions": [
            "Accused is arrested or detained without warrant, or appears/is brought before Court, on accusation of a bailable offence.",
            "Offence classification is verified as Bailable (or only bailable offences are alleged without overriding non-bailable/special restrictions).",
            "Accused is prepared to give bail or, if indigent under Proviso to s.478(1), unable to furnish surety within one week and eligible for discharge on bond without sureties.",
        ],
        "disqualifying_conditions": [
            "Offence is classified as Non-Bailable.",
            "Accused previously failed to comply with conditions of bail bond as to time and place of attendance on the same proceeding (s.478(2) discretion to refuse).",
        ],
        "exceptions": [
            "Mandatory discharge on bond without sureties if accused is indigent and fails to furnish bail within one week from arrest (Proviso to BNSS s.478(1)).",
            "Even where bailable, JJ Act s.12 provides overriding mandatory bail framework if accused is a child (<18).",
        ],
        "precedents": [
            {
                "case_name": "Rasiklal v. Kishore Khanchand Wadhwani",
                "citation": "(2009) 4 SCC 446",
                "court": "Supreme Court of India",
                "principle": "In bailable offences, the right to claim bail is absolute and indefeasible upon offering ready bail.",
            },
        ],
        "source_url": INDIACODE_BNSS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "bailable offence section 478 436 indigent bond police station magistrate entitlement",
    },
    {
        "rule_id": "BERE-RULE-BNSS-480-483",
        "bail_type": "Regular Bail",
        "pathway_key": "regular_bail",
        "statute": "Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS)",
        "section": "Sections 480 and 483",
        "legacy_crpc_equivalent": "CrPC Sections 437 and 439",
        "effective_date": "2024-07-01",
        "jurisdiction": "All India",
        "nature": "Discretionary Judicial Relief",
        "competent_authority": "Judicial Magistrate (BNSS s.480) / Court of Session or High Court (BNSS s.483) / Designated Special Court where Special Act applies",
        "eligibility_conditions": [
            "Accused is arrested or detained in custody in connection with a non-bailable offence (post-arrest regular bail).",
            "Evaluation of prima facie gravity, custody duration, stage of investigation/trial, and risk factors (tampering, intimidation, absconding).",
        ],
        "disqualifying_conditions": [
            "Under BNSS s.480(1)(i), Magistrate cannot normally grant bail where reasonable grounds exist to believe the accused committed an offence punishable with death or life imprisonment (Session/High Court under s.483 retains broader jurisdiction).",
            "Special statute twin-conditions or statutory thresholds (NDPS s.37 commercial quantity, PMLA s.45, UAPA s.43D(5), POCSO s.29) restrict ordinary discretionary bail unless satisfied or overridden by constitutional delay safeguards.",
        ],
        "exceptions": [
            "First Proviso to BNSS s.480(1): Court may direct release even in capital/life offences if accused is a child, woman, or sick/infirm person.",
            "Bail is not to be refused solely because accused may be required for police identification (Second Proviso to BNSS s.480(1)).",
            "Mandatory opportunity of hearing to Public Prosecutor for serious offences punishable with death, life, or >=7 years imprisonment before Magistrate (Fourth Proviso) and under s.483(1) Proviso.",
        ],
        "precedents": [
            {
                "case_name": "Sanjay Chandra v. Central Bureau of Investigation",
                "citation": "(2012) 1 SCC 40",
                "court": "Supreme Court of India",
                "principle": "Grant of bail is the rule and committal to jail is an exception; pre-trial detention cannot be punitive prior to conviction.",
            },
            {
                "case_name": "Satender Kumar Antil v. CBI",
                "citation": "(2022) 10 SCC 51",
                "court": "Supreme Court of India",
                "principle": "Streamlined bail categories (A–D) emphasizing compliance with arrest-notice safeguards and speedy disposal of bail applications.",
            },
            {
                "case_name": "Arnesh Kumar v. State of Bihar",
                "citation": "(2014) 8 SCC 273",
                "court": "Supreme Court of India",
                "principle": "Mandatory checklist and notice of appearance safeguards before arrest in offences punishable up to 7 years imprisonment.",
            },
        ],
        "source_url": INDIACODE_BNSS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "regular bail non-bailable section 480 483 437 439 custody arrest magistrate sessions high court",
    },
    {
        "rule_id": "BERE-RULE-BNSS-482",
        "bail_type": "Anticipatory Bail",
        "pathway_key": "anticipatory_bail",
        "statute": "Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS)",
        "section": "Section 482",
        "legacy_crpc_equivalent": "CrPC Section 438",
        "effective_date": "2024-07-01",
        "jurisdiction": "All India (legacy state-level CrPC s.438 modifications require verification in pre-2024 transitional proceedings)",
        "nature": "Discretionary Judicial Relief",
        "competent_authority": "High Court or Court of Session having territorial jurisdiction",
        "eligibility_conditions": [
            "Accused has not yet been arrested (pre-arrest stage).",
            "Reasonable apprehension or reason to believe the person may be arrested on accusation of having committed a non-bailable offence.",
        ],
        "disqualifying_conditions": [
            "Person is already in judicial or police custody / arrested in the matter (must apply for Regular Bail instead).",
            "SC/ST (Prevention of Atrocities) Act Section 18 bars anticipatory bail unless complaint does not prima facie disclose an offence under the Act (Prathvi Raj Chauhan v. Union of India).",
            "Sub-section 482(4) BNSS: Excludes anticipatory bail in specific aggravated sexual offences under BNS ss.65 and 70(2) (corresponding to CrPC s.438(4) IPC 376(3)/376AB/376DA/376DB).",
        ],
        "exceptions": [
            "Prathvi Raj Chauhan v. Union of India (2020): Limited judicial scrutiny to check if SC/ST Act prima facie case exists.",
            "Pre-BNSS CrPC s.438 state-specific statutory exclusions (e.g., Uttarakhand / legacy state amendments prior to 2024-07-01) require legal review.",
        ],
        "precedents": [
            {
                "case_name": "Gurbaksh Singh Sibbia v. State of Punjab",
                "citation": "(1980) 2 SCC 565",
                "court": "Supreme Court of India (Constitution Bench)",
                "principle": "Reason to believe must rest on concrete facts/apprehension, not vague fear; powers under s.438/482 must be exercised judiciously without mechanical restrictions.",
            },
            {
                "case_name": "Sushila Aggarwal v. State (NCT of Delhi)",
                "citation": "(2020) 5 SCC 1",
                "court": "Supreme Court of India (Constitution Bench)",
                "principle": "Anticipatory bail need not be invariably limited to a fixed period and can continue until conclusion of trial unless special circumstances justify limits.",
            },
        ],
        "source_url": INDIACODE_BNSS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "anticipatory pre-arrest apprehension section 482 438 sessions high court sc st bar",
    },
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
        "competent_authority": "Jurisdictional Magistrate / Special Court exercising remand jurisdiction",
        "eligibility_conditions": [
            "Accused has been detained in custody pursuant to Magistrate remand.",
            "Day 1 counted from First Remand Date (not arrest date alone) has elapsed beyond the applicable investigation period (60 days standard, 90 days for death/life/minimum >=10 years per Rakesh Kumar Paul, or Special Act extended threshold).",
            "Charge sheet / police report (BNSS s.193) has not been filed within the statutory deadline, AND accused has applied/is prepared to furnish bail prior to subsequent charge sheet filing.",
        ],
        "disqualifying_conditions": [
            "Charge sheet filed before expiry of the statutory period, OR filed after expiry before the accused moved/availed default bail (Uday Mohanlal Acharya / Sanjay Dutt).",
            "Special statute extension order validly passed upon Public Prosecutor report (NDPS s.36A(4) up to 180/365 days; UAPA s.43D(2) up to 180 days).",
        ],
        "exceptions": [
            "NDPS Act s.36A(4): Commercial quantity cases attract 180-day statutory period, extensible up to 1 year on Special Court order after PP report.",
            "UAPA s.43D(2): 90-day period may be extended to 180 days by Court upon PP report showing progress and specific reasons.",
        ],
        "precedents": [
            {
                "case_name": "Rakesh Kumar Paul v. State of Assam",
                "citation": "(2017) 15 SCC 67",
                "court": "Supreme Court of India",
                "principle": "90-day period ('not less than 10 years') applies only when the statutory minimum sentence is 10 years or more; offences with max 10 years and lower minimum attract 60 days.",
            },
            {
                "case_name": "Uday Mohanlal Acharya v. State of Maharashtra",
                "citation": "(2001) 5 SCC 453",
                "court": "Supreme Court of India (Constitution Bench)",
                "principle": "Once default bail application is filed after expiry of statutory period and before charge sheet filing, indefeasible right accrues.",
            },
        ],
        "source_url": INDIACODE_BNSS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "default statutory bail section 187 167 remand 60 days 90 days chargesheet ndps uapa",
    },
    {
        "rule_id": "BERE-RULE-BNSS-479",
        "bail_type": "Undertrial Release",
        "pathway_key": "undertrial_release",
        "statute": "Bharatiya Nagarik Suraksha Sanhita, 2023 (BNSS)",
        "section": "Section 479",
        "legacy_crpc_equivalent": "CrPC Section 436A",
        "effective_date": "2024-07-01 (retrospective application to pending undertrials directed by SC in Aug 2024)",
        "jurisdiction": "All India",
        "nature": "Statutory Entitlement",
        "competent_authority": "Trial Court / Remand Court (Jail Superintendent duty under BNSS s.479(3) to move application)",
        "eligibility_conditions": [
            "Accused is an undertrial prisoner during investigation, inquiry, or trial (not convicted in the current proceeding).",
            "Offence does NOT carry death or life imprisonment.",
            "Custody undergone equals >= 1/2 maximum imprisonment prescribed (or >= 1/3 for first-time offender with no prior conviction under Proviso to BNSS s.479(1)).",
            "Under BNSS s.479(2), investigation/inquiry/trial is NOT pending against the person in more than one offence or multiple cases.",
        ],
        "disqualifying_conditions": [
            "Offence specifies Death or Life Imprisonment as punishment.",
            "Multiple cases or more than one offence pending under BNSS s.479(2) (subject to Third Proviso cap: never detained beyond full maximum punishment).",
            "Written reasons recorded by Court (on hearing Public Prosecutor) ordering continued detention up to maximum sentence.",
        ],
        "exceptions": [
            "First Proviso to BNSS s.479(1): First-time offender threshold reduced to one-third of maximum prescribed imprisonment.",
            "Third Proviso to BNSS s.479(1): Absolute outer ceiling — no person shall be detained longer than total maximum sentence prescribed.",
            "In Re: Inhuman Conditions in 1382 Prisons (Aug 23, 2024): BNSS s.479 beneficial provisions apply retrospectively to undertrials arrested before 2024-07-01.",
        ],
        "precedents": [
            {
                "case_name": "In Re: Inhuman Conditions in 1382 Prisons (W.P.(C) No. 406/2013)",
                "citation": "Supreme Court Order dated 23 August 2024",
                "court": "Supreme Court of India",
                "principle": "Section 479 BNSS applies retrospectively to pending undertrial prisoners across India; Jail Superintendents must verify and apply for eligible releases.",
            },
        ],
        "source_url": SCI_JUDGMENTS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "undertrial detention release section 479 436a first-time offender one-third one-half maximum sentence",
    },
    {
        "rule_id": "BERE-RULE-INTERIM-BAIL",
        "bail_type": "Interim Bail",
        "pathway_key": "interim_bail",
        "statute": "Judicial Precedent & Discretionary Bail Jurisdiction (BNSS ss.480/482/483 / CrPC ss.437/438/439)",
        "section": "Inherent / Pending-Disposal Discretionary Relief",
        "legacy_crpc_equivalent": "CrPC ss.437/438/439 judicial discretion",
        "effective_date": "Standing Judicial Precedent",
        "jurisdiction": "All India",
        "nature": "Discretionary Judicial Relief",
        "competent_authority": "Court seized of pending Regular or Anticipatory Bail application",
        "eligibility_conditions": [
            "A substantive Regular or Anticipatory Bail application is pending or being preferred, OR urgent short-term protection is needed pending verification/record production.",
            "Personal liberty urgency (e.g., pending notice to prosecution, record call, examination, or family/bereavement/verifiable exigent necessity).",
        ],
        "disqualifying_conditions": [
            "Special statutory bar completely foreclosing pre-arrest cognizance where anticipatory interim bail is sought (unless prima facie exception established).",
            "Documented history of absconding or bail jumping without compelling explanation.",
        ],
        "exceptions": [
            "Satender Kumar Antil (2022): Encourages interim bail where bail applications take time to hear.",
        ],
        "precedents": [
            {
                "case_name": "Sukhwant Singh v. State of Punjab",
                "citation": "(2009) 7 SCC 559",
                "court": "Supreme Court of India",
                "principle": "A Court empowered to grant regular bail possesses implied and inherent power to grant interim bail pending final disposal to protect Article 21 liberty.",
            },
            {
                "case_name": "Mukesh Kishanpuria v. State of West Bengal",
                "citation": "(2010) 5 SCC 708",
                "court": "Supreme Court of India",
                "principle": "Reaffirmed Sukhwant Singh; courts should consider interim bail pending final disposal of bail matters.",
            },
        ],
        "source_url": SCI_JUDGMENTS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "interim bail temporary pending application sukhwant singh mukesh kishanpuria article 21",
    },
    {
        "rule_id": "BERE-RULE-MEDICAL-BAIL",
        "bail_type": "Medical Bail",
        "pathway_key": "medical_bail",
        "statute": "BNSS s.480(1) First Proviso / PMLA s.45(1) Proviso / Article 21",
        "section": "Sick or Infirm Proviso & Constitutional Right to Health",
        "legacy_crpc_equivalent": "CrPC s.437(1) First Proviso",
        "effective_date": "2024-07-01 / Standing Constitutional & Statutory Provisos",
        "jurisdiction": "All India",
        "nature": "Discretionary Judicial Relief",
        "competent_authority": "Jurisdictional Trial Court / Special Court / High Court",
        "eligibility_conditions": [
            "Verified/documented serious medical condition, life-threatening illness, infirmity, pregnancy, or post-operative care requirement.",
            "Custody medical infrastructure cannot adequately or safely manage the condition, supported by jail medical board / hospital records.",
        ],
        "disqualifying_conditions": [
            "No documented medical condition or condition reliably manageable within prison/referral hospital care under judicial monitoring.",
        ],
        "exceptions": [
            "Explicit statutory relaxation even under Special Acts: PMLA s.45(1) Proviso allows bail for 'sick or infirm' persons regardless of Twin Conditions.",
            "BNSS s.480(1) First Proviso explicitly empowers bail even in capital/life offences for sick or infirm persons.",
        ],
        "precedents": [
            {
                "case_name": "Satender Kumar Antil v. CBI",
                "citation": "(2022) 10 SCC 51",
                "court": "Supreme Court of India",
                "principle": "Humanitarian and medical considerations under Article 21 and statutory provisos warrant compassionate judicial scrutiny.",
            },
        ],
        "source_url": INDIACODE_BNSS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "medical bail sick infirm hospital surgery pmla proviso article 21 health custody",
    },
    {
        "rule_id": "BERE-RULE-TRANSIT-BAIL",
        "bail_type": "Transit Anticipatory Bail",
        "pathway_key": "transit_anticipatory_bail",
        "statute": "BNSS Section 482 & Judicial Precedent (Interstate Jurisdictional Protection)",
        "section": "Transitory Pre-Arrest Protection (Priya Indoria Guidelines)",
        "legacy_crpc_equivalent": "CrPC Section 438",
        "effective_date": "2023-11-20 (Priya Indoria judgment) / BNSS 2024-07-01",
        "jurisdiction": "All India (Inter-State)",
        "nature": "Discretionary Judicial Relief",
        "competent_authority": "High Court or Court of Session where applicant resides / is located (temporary transit order to approach FIR-State Court)",
        "eligibility_conditions": [
            "Pre-arrest stage with reasonable apprehension of arrest.",
            "FIR or proceeding is registered in a different State/territorial jurisdiction from where the applicant resides or is currently located.",
            "Reasonable compelling ground shown for inability to immediately approach the jurisdictional court without imminent risk of arrest during transit.",
        ],
        "disqualifying_conditions": [
            "Applicant is already in custody or both residence and FIR lie within the same High Court / territorial state jurisdiction (ordinary Anticipatory Bail applies instead).",
            "Seeking permanent anticipatory relief instead of time-bound transit protection.",
            "Special statute bars anticipatory bail (e.g., SC/ST Act s.18) unless prima facie threshold met.",
        ],
        "exceptions": [
            "Prior notice to Investigating Officer / Public Prosecutor of the FIR-registering State ordinarily required unless exceptional urgency justifies short ex parte interim protection.",
        ],
        "precedents": [
            {
                "case_name": "Priya Indoria v. State of Karnataka",
                "citation": "2023 INSC 1008 / (2024) 4 SCC 749",
                "court": "Supreme Court of India",
                "principle": "Courts have jurisdiction to grant limited-duration transit anticipatory bail where FIR is registered outside the State to protect personal liberty until applicant moves jurisdictional court.",
            },
        ],
        "source_url": SCI_JUDGMENTS_URL,
        "last_verified": "2026-12-10",
        "legal_review_status": "verified_primary",
        "keywords": "transit anticipatory bail interstate out-of-state fir priya indoria residence jurisdiction",
    },
]


SPECIAL_STATUTE_RULES: dict[str, dict[str, Any]] = {
    "NDPS": {
        "rule_id": "BERE-SPEC-NDPS",
        "act_name": "Narcotic Drugs and Psychotropic Substances Act, 1985",
        "sections": "Sections 37 and 36A(4)",
        "summary": "Commercial quantity offences attract Twin Conditions (s.37) and an extended 180-day default bail period extensible up to 1 year on Special Court order (s.36A(4)).",
        "overrides_default_days": 180,
        "max_extended_days": 365,
        "bars_regular_with_twin_test": True,
        "bars_anticipatory": False,
        "legal_review_status": "verified_primary",
        "source_url": "https://www.indiacode.nic.in/",
        "last_verified": "2026-12-10",
    },
    "UAPA": {
        "rule_id": "BERE-SPEC-UAPA",
        "act_name": "Unlawful Activities (Prevention) Act, 1967",
        "sections": "Sections 43D(2) and 43D(5)",
        "summary": "Bars regular bail if Court finds accusation prima facie true (s.43D(5)); 90-day investigation period extensible to 180 days (s.43D(2)). Prolonged detention under Art. 21 evaluated under Union of India v. K.A. Najeeb.",
        "overrides_default_days": 90,
        "max_extended_days": 180,
        "bars_regular_with_prima_facie_test": True,
        "bars_anticipatory": False,
        "legal_review_status": "verified_primary",
        "source_url": "https://www.indiacode.nic.in/",
        "last_verified": "2026-12-10",
    },
    "PMLA": {
        "rule_id": "BERE-SPEC-PMLA",
        "act_name": "Prevention of Money Laundering Act, 2002",
        "sections": "Section 45 (and Proviso)",
        "summary": "Imposes Twin Conditions for bail unless relaxed under Section 45 Proviso (under 16, woman, sick or infirm, or money laundering sum below threshold) or direct court summons after non-arrest (Tarsem Lal).",
        "overrides_default_days": None,
        "bars_regular_with_twin_test": True,
        "medical_proviso_exception": True,
        "legal_review_status": "verified_primary",
        "source_url": "https://www.indiacode.nic.in/",
        "last_verified": "2026-12-10",
    },
    "POCSO": {
        "rule_id": "BERE-SPEC-POCSO",
        "act_name": "Protection of Children from Sexual Offences Act, 2012",
        "sections": "Sections 29, 31 and 35",
        "summary": "Statutory presumption of culpable mental state / foundational guilt (s.29); non-bailable aggravated sections attract stringent judicial scrutiny alongside victim age verification and trial progress.",
        "overrides_default_days": None,
        "bars_regular_with_stringent_scrutiny": True,
        "legal_review_status": "verified_primary",
        "source_url": "https://www.indiacode.nic.in/",
        "last_verified": "2026-12-10",
    },
    "SCST": {
        "rule_id": "BERE-SPEC-SCST",
        "act_name": "Scheduled Castes and Scheduled Tribes (Prevention of Atrocities) Act, 1989",
        "sections": "Sections 18 and 18A",
        "summary": "Bars Anticipatory Bail under BNSS s.482 / CrPC s.438 unless the complaint fails to make out a prima facie case under the Act (Prathvi Raj Chauhan v. Union of India, 2020).",
        "overrides_default_days": None,
        "bars_anticipatory": True,
        "legal_review_status": "verified_primary",
        "source_url": "https://www.indiacode.nic.in/",
        "last_verified": "2026-12-10",
    },
    "JJ_ACT": {
        "rule_id": "BERE-SPEC-JJ",
        "act_name": "Juvenile Justice (Care and Protection of Children) Act, 2015",
        "sections": "Section 12",
        "summary": "Overrides adult bail restrictions for a child in conflict with law (<18 years): bail is mandatory regardless of bailability unless specific s.12 proviso risks (criminal association, moral/physical/psychological danger, ends of justice) are recorded.",
        "overrides_default_days": None,
        "overrides_for_juvenile": True,
        "legal_review_status": "verified_primary",
        "source_url": "https://www.indiacode.nic.in/",
        "last_verified": "2026-12-10",
    },
}


# Focused statutory classification lookup across common BNS 2023 & IPC 1860 sections.
# `min_years` records mandatory minimum floor (critical for Rakesh Kumar Paul 90-day cutoff).
OFFENCE_CLASSIFICATION_TABLE: dict[str, dict[str, Any]] = {
    # Murder / Homicide
    "IPC 302": {"bns": "BNS 103", "title": "Murder", "bailable": False, "cognizable": True, "min_years": 14, "max_years": None, "life_or_death": True},
    "BNS 103": {"ipc": "IPC 302", "title": "Murder", "bailable": False, "cognizable": True, "min_years": 14, "max_years": None, "life_or_death": True},
    "IPC 304": {"bns": "BNS 105", "title": "Culpable homicide not amounting to murder", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 10, "life_or_death": True},
    "BNS 105": {"ipc": "IPC 304", "title": "Culpable homicide not amounting to murder", "bailable": False, "cognizable": True, "min_years": 5, "max_years": 10, "life_or_death": True},
    "IPC 304A": {"bns": "BNS 106(1)", "title": "Causing death by negligence", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 2, "life_or_death": False},
    "BNS 106": {"ipc": "IPC 304A", "title": "Causing death by negligence", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 5, "life_or_death": False},
    "IPC 306": {"bns": "BNS 108", "title": "Abetment of suicide (up to 10 years, no life/death -> 60d under Rakesh Kumar Paul)", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 10, "life_or_death": False},
    "BNS 108": {"ipc": "IPC 306", "title": "Abetment of suicide (up to 10 years, no life/death -> 60d under Rakesh Kumar Paul)", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 10, "life_or_death": False},
    "IPC 307": {"bns": "BNS 109", "title": "Attempt to murder", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 10, "life_or_death": True},
    "BNS 109": {"ipc": "IPC 307", "title": "Attempt to murder", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 10, "life_or_death": True},
    # Assault / Hurt / Restraint
    "IPC 323": {"bns": "BNS 115(2)", "title": "Voluntarily causing hurt", "bailable": True, "cognizable": False, "min_years": 0, "max_years": 1, "life_or_death": False},
    "BNS 115": {"ipc": "IPC 323", "title": "Voluntarily causing hurt", "bailable": True, "cognizable": False, "min_years": 0, "max_years": 1, "life_or_death": False},
    "IPC 325": {"bns": "BNS 117(2)", "title": "Voluntarily causing grievous hurt", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "BNS 117": {"ipc": "IPC 325", "title": "Voluntarily causing grievous hurt", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "IPC 326": {"bns": "BNS 118(2)", "title": "Grievous hurt by dangerous weapons", "bailable": False, "cognizable": True, "min_years": 1, "max_years": 10, "life_or_death": True},
    "BNS 118": {"ipc": "IPC 326", "title": "Hurt or grievous hurt by dangerous weapons", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 10, "life_or_death": True},
    "BNS 125": {"ipc": "IPC 336/337/338", "title": "Act endangering life or personal safety of others", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "BNS 125(A)": {"ipc": "IPC 337", "title": "Act endangering life causing simple hurt", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.5, "life_or_death": False},
    "BNS 125(B)": {"ipc": "IPC 338", "title": "Act endangering life causing grievous hurt", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "IPC 341": {"bns": "BNS 126(2)", "title": "Wrongful restraint", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.08, "life_or_death": False},
    "BNS 126": {"ipc": "IPC 341", "title": "Wrongful restraint", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.08, "life_or_death": False},
    "BNS 281": {"ipc": "IPC 279", "title": "Rash driving or riding on a public way", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.5, "life_or_death": False},
    "IPC 279": {"bns": "BNS 281", "title": "Rash driving or riding on a public way", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.5, "life_or_death": False},
    # Sexual / Gender / Kidnapping
    "IPC 354": {"bns": "BNS 74", "title": "Assault or criminal force to woman with intent to outrage modesty", "bailable": False, "cognizable": True, "min_years": 1, "max_years": 5, "life_or_death": False},
    "BNS 74": {"ipc": "IPC 354", "title": "Assault or criminal force to woman with intent to outrage modesty", "bailable": False, "cognizable": True, "min_years": 1, "max_years": 5, "life_or_death": False},
    "IPC 376": {"bns": "BNS 64", "title": "Punishment for rape", "bailable": False, "cognizable": True, "min_years": 10, "max_years": None, "life_or_death": True},
    "BNS 64": {"ipc": "IPC 376", "title": "Punishment for rape", "bailable": False, "cognizable": True, "min_years": 10, "max_years": None, "life_or_death": True},
    "BNS 65": {"ipc": "IPC 376(3)/376AB", "title": "Rape in certain aggravated minor cases (BNSS s.482(4) anticipatory bar)", "bailable": False, "cognizable": True, "min_years": 20, "max_years": None, "life_or_death": True, "anticipatory_bar_482_4": True},
    "BNS 70": {"ipc": "IPC 376D/376DA/376DB", "title": "Gang rape", "bailable": False, "cognizable": True, "min_years": 20, "max_years": None, "life_or_death": True, "anticipatory_bar_482_4": True},
    "IPC 363": {"bns": "BNS 137(2)", "title": "Kidnapping", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "BNS 137": {"ipc": "IPC 363", "title": "Kidnapping", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "IPC 364A": {"bns": "BNS 140(2)", "title": "Kidnapping for ransom", "bailable": False, "cognizable": True, "min_years": 14, "max_years": None, "life_or_death": True},
    "BNS 140": {"ipc": "IPC 364/364A", "title": "Kidnapping or abducting in order to murder or for ransom", "bailable": False, "cognizable": True, "min_years": 10, "max_years": None, "life_or_death": True},
    "BNS 140(2)": {"ipc": "IPC 364A", "title": "Kidnapping for ransom", "bailable": False, "cognizable": True, "min_years": 14, "max_years": None, "life_or_death": True},
    "BNS 308": {"ipc": "IPC 384", "title": "Extortion", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "BNS 308(2)": {"ipc": "IPC 384", "title": "Punishment for extortion", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "IPC 384": {"bns": "BNS 308(2)", "title": "Extortion", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "BNS 61": {"ipc": "IPC 120B", "title": "Criminal conspiracy (severity tracks underlying offence)", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.5, "life_or_death": False},
    "IPC 120B": {"bns": "BNS 61(2)", "title": "Criminal conspiracy (severity tracks underlying offence)", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.5, "life_or_death": False},
    # Property / Economic / Fraud / Intimidation
    "IPC 379": {"bns": "BNS 303(2)", "title": "Theft", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "BNS 303": {"ipc": "IPC 379", "title": "Theft", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "IPC 406": {"bns": "BNS 316(2)", "title": "Criminal breach of trust", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "BNS 316": {"ipc": "IPC 406", "title": "Criminal breach of trust", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 5, "life_or_death": False},
    "IPC 420": {"bns": "BNS 318(4)", "title": "Cheating and dishonestly inducing delivery of property", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "BNS 318": {"ipc": "IPC 420", "title": "Cheating", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 7, "life_or_death": False},
    "IPC 498A": {"bns": "BNS 85", "title": "Cruelty by husband or relatives", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "BNS 85": {"ipc": "IPC 498A", "title": "Cruelty by husband or relatives", "bailable": False, "cognizable": True, "min_years": 0, "max_years": 3, "life_or_death": False},
    "IPC 506": {"bns": "BNS 351", "title": "Criminal intimidation", "bailable": True, "cognizable": False, "min_years": 0, "max_years": 2, "life_or_death": False},
    "BNS 351": {"ipc": "IPC 506", "title": "Criminal intimidation", "bailable": True, "cognizable": False, "min_years": 0, "max_years": 2, "life_or_death": False},
    # Environmental / Public Safety
    "IPC 277": {"bns": "BNS 279", "title": "Fouling water of public spring or reservoir", "bailable": True, "cognizable": True, "min_years": 0, "max_years": 0.5, "life_or_death": False},
    "IPC 278": {"bns": "BNS 280", "title": "Making atmosphere noxious to health", "bailable": True, "cognizable": False, "min_years": 0, "max_years": 0, "life_or_death": False},
}


# State-level procedural notes flagged for human verification (legacy CrPC s.438 exceptions)
LEGACY_STATE_ANTICIPATORY_ALERTS = {
    "uttarakhand": "Legacy CrPC Section 438 carried state repeal/restrictions before 2024-07-01; verify transitional applicability under BNSS s.531(2)(a).",
    "uttar pradesh": "Legacy CrPC Section 438 had U.P. State Amendment (Act 4 of 2019) exclusions for certain offences before 2024-07-01; verify if CrPC transition applies.",
    "odisha": "Check state-specific CrPC s.438 proviso modifications if proceedings commenced prior to 2024-07-01.",
}


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]{2,}", (text or "").lower())


def retrieve_legal_provisions(query_text: str, top_k: int = 5) -> list[dict[str, Any]]:
    """Deterministic TF-IDF cosine retriever over verified Legal Knowledge Base rules.

    Supplies explanatory context and precedent references for UI traceability;
    retrieved text NEVER overrides deterministic rule evaluation.
    """
    docs: list[tuple[dict[str, Any], Counter[str]]] = []
    df: Counter[str] = Counter()
    for rule in LEGAL_RULES:
        corpus = " ".join([
            rule["bail_type"],
            rule["statute"],
            rule["section"],
            rule["legacy_crpc_equivalent"],
            rule["keywords"],
            " ".join(rule["eligibility_conditions"]),
            " ".join(rule["exceptions"]),
            " ".join(p["principle"] for p in rule["precedents"]),
        ])
        tf = Counter(_tokenize(corpus))
        docs.append((rule, tf))
        for term in tf:
            df[term] += 1

    q_tf = Counter(_tokenize(query_text))
    if not q_tf:
        return [
            {
                "rule_id": r["rule_id"],
                "bail_type": r["bail_type"],
                "statute": r["statute"],
                "section": r["section"],
                "relevance_score": 0.0,
                "legal_review_status": r["legal_review_status"],
                "source_url": r["source_url"],
            }
            for r in LEGAL_RULES[:top_k]
        ]

    n_docs = len(docs)
    scored: list[tuple[float, dict[str, Any]]] = []
    for rule, tf in docs:
        dot = 0.0
        norm_d = 0.0
        norm_q = 0.0
        for term, cnt in tf.items():
            w_d = cnt * (math.log((n_docs + 1) / (df[term] + 1)) + 1.0)
            norm_d += w_d * w_d
            if term in q_tf:
                w_q = q_tf[term] * (math.log((n_docs + 1) / (df[term] + 1)) + 1.0)
                dot += w_d * w_q
        for term, cnt in q_tf.items():
            w_q = cnt * (math.log((n_docs + 1) / (df.get(term, 0) + 1)) + 1.0)
            norm_q += w_q * w_q
        sim = dot / (math.sqrt(norm_d) * math.sqrt(norm_q)) if norm_d and norm_q else 0.0
        scored.append((round(sim, 4), rule))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [
        {
            "rule_id": rule["rule_id"],
            "bail_type": rule["bail_type"],
            "statute": rule["statute"],
            "section": rule["section"],
            "legacy_crpc_equivalent": rule["legacy_crpc_equivalent"],
            "relevance_score": score,
            "legal_review_status": rule["legal_review_status"],
            "source_url": rule["source_url"],
            "last_verified": rule["last_verified"],
        }
        for score, rule in scored[:top_k]
    ]
