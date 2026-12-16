import os
try:
    import fitz  # PyMuPDF
except ImportError:
    fitz = None

try:
    from pypdf import PdfReader
except ImportError:
    PdfReader = None
import time
import pandas as pd
import subprocess

import numpy as np
import pickle
import re
import json

try:
    import requests
except ImportError:
    requests = None

try:
    from tqdm import tqdm
except ImportError:
    def tqdm(iterable):
        return iterable

# Import comprehensive constitutional analysis module (with fallback path)
try:
    from case_priority_system.scripts.constitutional_analysis import (
        get_comprehensive_constitutional_analysis,
    )
except ImportError:
    from constitutional_analysis import (  # type: ignore
        get_comprehensive_constitutional_analysis,
    )

# Constants
MODEL_PATH = 'case_priority_system/models/priority_classifier.pkl'
DATA_DIR = '.'  # Root directory where PDFs are located
OUTPUT_EXCEL = 'case_priority_system/case_results.xlsx'
DECISION_GRAPH_DIR = 'case_priority_system/decision_graphs'
# Local Ollama LLM configuration (override via env vars)
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:3b")

# ---- GPU / LLM mode detection ----------------------------------------
# The web app can either use the local Ollama LLM (which Ollama runs on the
# NVIDIA GPU when one is present) or the deterministic rule-based extractor.
# Forced env values are cached permanently; auto mode re-probes at most once
# every _LLM_PROBE_INTERVAL seconds while it is still disabled, so starting
# Ollama after the app is picked up on the next probe without paying a
# subprocess/HTTP probe on every request.
_llm_mode_cache: "bool | None" = None   # True once auto mode succeeded
_llm_mode_reported = False              # startup banner printed once
_llm_probe_deadline: float = 0.0        # monotonic() ts; re-probe only after
_LLM_PROBE_INTERVAL = 30.0              # seconds between auto-mode probes
_ollama_model_checked = False           # one-time lazy `ollama list` check
_ollama_daemon_started = False          # one-time daemon auto-start attempt

_gpu_probe_cache: "bool | None" = None  # one-time nvidia-smi probe


def _gpu_available() -> bool:
    """True when an NVIDIA GPU with a working driver is present.

    Probed once per process via `nvidia-smi` (fast subprocess). Deliberately
    avoids importing torch: importing torch costs seconds and can fail with
    DLL initialization errors on some Windows setups.
    """
    global _gpu_probe_cache
    if _gpu_probe_cache is None:
        try:
            out = subprocess.run(
                ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
                capture_output=True,
                timeout=3,
            )
            _gpu_probe_cache = out.returncode == 0 and bool((out.stdout or b"").strip())
        except Exception:
            _gpu_probe_cache = False
    return _gpu_probe_cache


def _ensure_model_available() -> None:
    """One-time, lazy check that the Ollama model is available.

    Replaces the old import-time `ollama list`/`ollama pull` block: it now
    runs only on the first LLM call (never at import time) and tolerates
    Ollama being absent — the LLM path then fails gracefully back to the
    rule-based extractor.
    """
    global _ollama_model_checked
    if _ollama_model_checked:
        return
    _ollama_model_checked = True
    try:
        out = subprocess.run(["ollama", "list"], capture_output=True, timeout=10)
        if out.returncode == 0:
            return  # ollama reachable; a missing model is handled by the LLM call
    except Exception:
        return  # ollama not installed/unreachable; LLM path fails gracefully
    try:
        # Cap the wait: if the daemon is still starting or the download is
        # huge, the CLI is killed after 60s (the daemon keeps pulling in the
        # background) and the LLM call fails back to rule-based extraction.
        subprocess.run(["ollama", "pull", OLLAMA_MODEL], check=False, timeout=60)
    except Exception:
        pass


def set_ollama_url(url: str) -> str:
    """Update the active Ollama GPU URL at runtime and clear probe caches."""
    global OLLAMA_URL, _llm_mode_cache, _llm_probe_deadline, _ollama_model_checked
    cleaned = (url or "").strip().rstrip("/") or "http://localhost:11434"
    OLLAMA_URL = cleaned
    os.environ["OLLAMA_URL"] = cleaned
    _llm_mode_cache = None
    _llm_probe_deadline = 0.0
    _ollama_model_checked = False
    return OLLAMA_URL


def _ollama_reachable(timeout: float = 0.8) -> bool:
    """True when the configured Ollama server answers on /api/tags."""
    if requests is None:
        return False
    try:
        return (
            requests.get(
                f"{OLLAMA_URL.rstrip('/')}/api/tags",
                headers={"ngrok-skip-browser-warning": "1"},
                timeout=timeout,
            ).status_code
            == 200
        )
    except Exception:
        return False


def _ensure_ollama_daemon() -> bool:
    """Ensure the Ollama daemon is running; start it if reachable but not yet started.

    Called once at server startup and lazily before the first LLM request.
    Returns True if the daemon is (now) reachable.
    """
    global _ollama_daemon_started
    if _ollama_daemon_started:
        return _ollama_reachable()
    _ollama_daemon_started = True
    # Already running?
    if _ollama_reachable():
        return True
    # Try to start the Ollama daemon in the background (ollama serve)
    try:
        subprocess.Popen(
            ["ollama", "serve"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        # Give the daemon a few seconds to bind its port
        import time as _t
        for _ in range(10):
            _t.sleep(0.5)
            if _ollama_reachable():
                print("[Anavaya] Ollama daemon started successfully.")
                return True
        print("[Anavaya] Ollama daemon started but not yet reachable after 5s.")
        return False
    except FileNotFoundError:
        print("[Anavaya] 'ollama' command not found on PATH. LLM features unavailable.")
        return False
    except Exception as e:
        print(f"[Anavaya] Failed to start Ollama daemon: {e}")
        return False


def preload_ollama_model(model: str = None, host: str = None, keep_alive: str = "1h") -> bool:
    """Pre-load Ollama model weights into GPU VRAM to eliminate cold-start latency."""
    if model is None:
        model = OLLAMA_MODEL
    if host is None:
        host = OLLAMA_URL
    # Ensure daemon is running (auto-starts if not)
    if not _ensure_ollama_daemon():
        return False
    try:
        # Sending prompt="" with keep_alive triggers model load into VRAM immediately
        payload = {"model": model, "prompt": "", "keep_alive": keep_alive}
        r = requests.post(f"{host.rstrip('/')}/api/generate", json=payload, timeout=5)
        return r.status_code == 200
    except Exception:
        return False


def llm_extraction_enabled(auto_start: bool = True, reachable: "bool | None" = None) -> bool:
    """Whether LLM (Ollama) feature extraction should be used.

    Resolution order:
      ANAVAYA_USE_LLM=1 / true  -> enabled (forced)
      ANAVAYA_USE_LLM=0 / false -> disabled (forced; rule-based ~2s path)
      unset / auto              -> enabled only when an NVIDIA GPU is present
                                   AND the local Ollama is reachable, so the
                                   GPU is actually used for inference.

    Notes:
      - This flag gates *feature extraction* only. The evidence fact-checker
        (fact_checker.py) always uses Ollama for semantic verdicts.
      - LLM-mode uploads take longer per document than the rule-based path
        (roughly 10-60s on a 4 GB laptop GPU vs ~2s).
    """
    global _llm_mode_cache, _llm_mode_reported, _llm_probe_deadline
    env = os.getenv("ANAVAYA_USE_LLM", "").strip().lower()
    if env in ("1", "true", "yes", "on"):
        enabled = True
    elif env in ("0", "false", "no", "off"):
        enabled = False
    elif _llm_mode_cache is True:
        enabled = True
    elif time.monotonic() < _llm_probe_deadline and (not auto_start or _ollama_daemon_started):
        # Auto mode, recently probed and still disabled: reuse the cached
        # answer instead of probing on every request.
        enabled = False
    else:
        # Auto mode, not yet enabled: re-probe (throttled by the deadline)
        # so a later-started Ollama is picked up within one interval.
        _llm_probe_deadline = time.monotonic() + _LLM_PROBE_INTERVAL
        is_reachable = _ollama_reachable() if reachable is None else bool(reachable)
        # Try to auto-start the daemon only when auto_start is enabled
        if not is_reachable and auto_start:
            is_reachable = _ensure_ollama_daemon()
        enabled = _gpu_available() and is_reachable
        if enabled:
            _llm_mode_cache = True
    if not _llm_mode_reported:
        _llm_mode_reported = True
        source = "forced by ANAVAYA_USE_LLM" if env else "auto-detect"
        print(
            f"[Anavaya] LLM feature extraction {'ENABLED' if enabled else 'disabled'}"
            f" ({source}, model {OLLAMA_MODEL}). ANAVAYA_USE_LLM=0 forces the ~2s "
            f"rule-based path."
        )
    return enabled

ALLOWED_FEATURES = {
    "crime_type": ["Violent", "Financial", "Property", "Non-Violent"],
    "severity": ["Fatal", "Major", "Minor", "No Injury"],
    "vulnerability": ["High", "Medium", "Low"],
    "influence": ["High", "Low"],
}

ALLOWED_LEGAL_CATEGORIES = [
    "Excise/Tax",
    "Customs/Import-Export",
    "Company/Winding Up",
    "Insolvency/Debt",
    "Constitutional/Writ",
    "Property/Land",
    "Criminal/Violent",
    "General Civil",
]

LEGAL_CATEGORIES = {
    "Excise/Tax": [
        "central excise", "excise duty", "excises and salt act", "collector of central excise",
        "centralexcise", "exciseduty", "excisesand salt act", "central excises",
        "assistant collector of central excise", "tariff item", "classification list", "assessable value",
        "tax assessment", "taxable value", "refund of excise", "pre-deposit", "elt",
        "ecc", "excisable goods", "central excise act",
        "customs duty", "sales tax", "gst", "goods and services tax", "income tax",
        "taxable", "exemption", "tariff classification", "valuation", "rebate",
        "cenvat", "modvat", "service tax", "tax invoice", "tax demand",
        "penalty", "adjudication", "show cause notice", "scn", "demand notice",
        "interest", "surcharge", "cess", "countervailing", "anti-dumping",
    ],
    "Customs/Import-Export": [
        "customs", "import", "export", "advance licence", "d.r.i", "directorate of revenue",
        "seized", "seizure", "bales", "raw silk", "notification",
        "smuggling", "confiscation", "re-export", "bill of entry", "shipping bill",
        "customs act", "foreign trade", "export promotion", "import license",
        "customs broker", "clearance", "bonded warehouse", "drawback",
        "duty drawback", "airport customs", "seaport", "customs house",
        "re-import", "prohibited goods", "contraband", "customs tariff",
        "ftdr", "foreign exchange", "fema", "foreign trade policy", "dgft",
    ],
    "Company/Winding Up": [
        "companies act", "company petition", "winding up", "official liquidator",
        "board of directors", "shareholder", "shares", "secured creditor", "company in liquidation",
        "company petition", "private ltd", "private limited", "com pcas", "compcas",
        "sections 397", "section 397", "section 398", "section 433", "liquidation",
        "oppression", "mismanagement", "annual general meeting", "egm", "board meeting",
        "resolution", "articles of association", "memorandum of association",
        "amalgamation", "merger", "takeover", "insolvency resolution",
        "nclt", "company law board", "clb",
        "majority shareholder", "minority shareholder", "oppression and mismanagement",
        "company tribunal", "registered office", "authorized capital", "paid-up capital",
        "director", "managing director", "whole-time director", "independent director",
    ],
    "Insolvency/Debt": [
        "provincial insolvency act", "insolvency", "insolvent", "unable to pay", "debt",
        "creditor", "debtor", "decree",
        "bankruptcy", "corporate insolvency resolution process", "cirp",
        "resolution professional", "insolvency and bankruptcy code", "ibc 2016",
        "guarantor", "guarantee", "default", "loan default", "npa",
        "non-performing asset", "debt recovery", "drt", "debt recovery tribunal",
        "securitization", "sarfaesi", "secured debt", "unsecured debt",
        "financial creditor", "operational creditor", "insolvency petition",
        "moratorium", "resolution plan", "liquidation value", "dissenting",
        "repayment", "outstanding", "overdue", "principal", "interest arrears",
    ],
    "Constitutional/Writ": [
        "article 226", "article 227", "writ petition", "writ of mandamus",
        "writ of prohibition", "constitutional validity", "constitution",
        "fundamental rights", "writ of certiorari", "writ of habeas corpus",
        "writ of quo warranto", "natural justice", "due process",
        "article 32", "article 14", "article 21", "judicial review",
        "declaration", "injunction", "stay order", "interim relief",
        "state action", "executive action", "legislative action",
        "constitutional challenge", "ultra vires", "vires of the act",
        "legislative competence", "colourable legislation", "doctrine of equality",
    ],
    "Property/Land": [
        "land", "possession", "tenant", "premises", "lease", "mortgage", "property",
        "eviction", "rent control", "ownership", "title", "deed", "sale deed",
        "encroachment", "adverse possession", "easement", "licensee", "lessee", "lessor",
        "sub-lease", "transfer of property", "registration", "stamp duty",
        "valuation", "khasra", "mutation", "revenue record",
        "land acquisition", "compensation", "eminent domain", "title deed",
        "encumbrance", "charge", "lien", "co-owner", "joint ownership",
        "partition", "boundary", "survey number", "plot", "plot number",
    ],
    "Criminal/Violent": [
        "murder", "rape", "assault", "weapon", "killed", "grievous hurt",
        "bodily injury", "victim",
        "dacoity", "robbery", "burglary", "kidnapping", "abduction",
        "dowry death", "dowry", "cruelty", "domestic violence", "dowry prohibition",
        "attempt to murder", "culpable homicide", "criminal conspiracy", "abetment",
        "rioting", "hurt", "wrongful confinement", "criminal intimidation",
        "theft", "extortion", "criminal breach of trust", "cheating", "forgery", "counterfeit",
        "stabbing", "shot", "homicide", "assassination", "strangulation", "torture",
        "sexual assault", "molestation", "harassment", "stalking", "voyeurism",
        "human trafficking", "grievous hurt", "simple hurt", "voluntarily causing hurt",
        "deadly weapon", "firearm", "explosive", "arson", "criminal trespass",
    ],
    "General Civil": [
        "contract", "civil", "appeal", "dispute", "petition", "judgment", "order",
        "specific performance", "breach of contract", "damages", "tort",
        "negligence", "defamation", "consumer protection", "consumer complaint",
        "consumer forum", "service deficiency", "unfair trade practice",
        "restitution", "arbitration", "mediation", "conciliation",
        "family law", "divorce", "maintenance", "succession", "inheritance",
        "will", "probate", "gift deed", "settlement deed", "trust deed",
        "adoption", "guardianship", "custody", "visitation rights",
        "specific relief", "injunction application", "interim application",
        "limitation act", "res judicata", "cause of action", "leave to defend",
    ],
}

LEGAL_TO_MODEL_CATEGORY = {
    "Criminal/Violent": "Violent",
    "Insolvency/Debt": "Financial",
    "Excise/Tax": "Non-Violent",
    "Customs/Import-Export": "Non-Violent",
    "Company/Winding Up": "Non-Violent",
    "Constitutional/Writ": "Non-Violent",
    "Property/Land": "Property",
    "General Civil": "Non-Violent",
}

FEATURE_DEFAULTS = {
    "main_parties": "Unknown",
    "crime_type": "Non-Violent",
    "case_category": "General Civil",
    "severity": "No Injury",
    "vulnerability": "Low",
    "influence": "Low",
    "plain_summary": "Summary unavailable.",
}

_MODEL_CACHE = {"data": None, "mtime": 0.0}

def load_model():
    global _MODEL_CACHE
    if os.path.exists(MODEL_PATH):
        try:
            mtime = os.path.getmtime(MODEL_PATH)
            if _MODEL_CACHE["data"] is not None and _MODEL_CACHE["mtime"] == mtime:
                return _MODEL_CACHE["data"]
            print(f"Loading model from {MODEL_PATH}...")
            with open(MODEL_PATH, 'rb') as f:
                _MODEL_CACHE["data"] = pickle.load(f)
                _MODEL_CACHE["mtime"] = mtime
            return _MODEL_CACHE["data"]
        except Exception as e:
            print(f"Error loading model from {MODEL_PATH}: {e}")
    with open(MODEL_PATH, 'rb') as f:
        return pickle.load(f)

def extract_text_from_pdf(pdf_path):
    """Extracts the first few pages of a PDF to avoid token limits while getting key facts."""
    text = ""
    try:
        if fitz:
            doc = fitz.open(pdf_path)
            # Usually, facts and parties are in the first few pages.
            for i in range(min(6, len(doc))):
                text += doc[i].get_text()
            doc.close()
        elif PdfReader:
            reader = PdfReader(pdf_path)
            for page in reader.pages[:6]:
                text += page.extract_text() or ""
        else:
            raise ImportError("Install PyMuPDF or pypdf to read PDF files.")
    except Exception as e:
        print(f"Error reading {pdf_path}: {e}")
    return text

def normalize_llm_data(raw_data):
    """Normalizes the LLM output so the local priority model receives known labels."""
    normalized = FEATURE_DEFAULTS.copy()
    if not isinstance(raw_data, dict):
        return normalized

    normalized.update({key: raw_data.get(key, normalized[key]) for key in normalized})

    for key, allowed_values in ALLOWED_FEATURES.items():
        value = str(normalized.get(key, "")).strip()
        match = next((allowed for allowed in allowed_values if allowed.lower() == value.lower()), None)
        normalized[key] = match or FEATURE_DEFAULTS[key]

    category = str(normalized.get("case_category", "")).strip()
    category_match = next(
        (allowed for allowed in ALLOWED_LEGAL_CATEGORIES if allowed.lower() == category.lower()),
        None
    )
    normalized["case_category"] = category_match or FEATURE_DEFAULTS["case_category"]

    main_parties = normalized.get("main_parties", "Unknown")
    if isinstance(main_parties, list):
        normalized["main_parties"] = ", ".join(str(party).strip() for party in main_parties if str(party).strip())
    else:
        normalized["main_parties"] = str(main_parties).strip() or "Unknown"

    normalized["plain_summary"] = str(normalized.get("plain_summary", "")).strip() or FEATURE_DEFAULTS["plain_summary"]
    return normalized

def parse_llm_json(content):
    """Parses LLM JSON, repairing common malformed response fragments when possible."""
    json_match = re.search(r'\{.*\}', content, re.DOTALL)
    json_text = json_match.group() if json_match else content
    json_text = json_text.strip()

    repair_attempts = [
        json_text,
        re.sub(r'\n\s*",\s*\n', '\n', json_text),
        re.sub(r':\s*"Non-Non-Violent"', ': "Non-Violent"', json_text),
    ]

    repaired = re.sub(r'\n\s*",\s*\n', '\n', json_text)
    repaired = re.sub(r':\s*"Non-Non-Violent"', ': "Non-Violent"', repaired)
    repair_attempts.append(repaired)

    last_error = None
    for attempt in repair_attempts:
        try:
            return json.loads(attempt)
        except json.JSONDecodeError as e:
            last_error = e

    raise last_error or ValueError("LLM response did not contain valid JSON")

def classify_legal_category(text, features=None):
    """Classifies the legal domain with keyword scores tuned for Indian case PDFs."""
    features = features or {}
    combined = " ".join([
        text or "",
        str(features.get("main_parties", "")),
        str(features.get("plain_summary", "")),
    ]).lower()

    scores = {}
    for category, keywords in LEGAL_CATEGORIES.items():
        scores[category] = sum(combined.count(keyword) for keyword in keywords)

    # Prefer specific legal domains. "General Civil" is only a fallback because
    # words like petition/order/appeal appear in almost every judgment.
    if scores.get("Criminal/Violent", 0) >= 3:
        return "Criminal/Violent"

    if scores.get("Customs/Import-Export", 0) >= 10:
        return "Customs/Import-Export"

    if scores.get("Excise/Tax", 0) >= 2:
        return "Excise/Tax"

    if scores.get("Company/Winding Up", 0) >= 2:
        return "Company/Winding Up"

    if scores.get("Insolvency/Debt", 0) >= 2:
        return "Insolvency/Debt"

    if scores.get("Property/Land", 0) >= 3:
        return "Property/Land"

    if scores.get("Constitutional/Writ", 0) >= 2:
        return "Constitutional/Writ"

    return "General Civil"

def tune_case_features(features, text):
    """Tunes the LLM's extracted labels into consistent legal categories for the report and model."""
    tuned = normalize_llm_data(features)
    existing_cat = features.get("case_category")
    legal_category = classify_legal_category(text, tuned)

    # If the incoming features already have a strong legal category (e.g., from merged document majority vote),
    # do not let a noisy keyword match on summary/register text overwrite it to Company or Debt.
    if existing_cat and existing_cat in ALLOWED_LEGAL_CATEGORIES and existing_cat != "General Civil":
        if legal_category in ["Company/Winding Up", "Insolvency/Debt"] and existing_cat not in ["Company/Winding Up", "Insolvency/Debt"]:
            legal_category = existing_cat
    tuned["case_category"] = legal_category
    tuned["crime_type"] = LEGAL_TO_MODEL_CATEGORY.get(legal_category, tuned.get("crime_type", "Non-Violent"))

    lower_text = text.lower()

    # Keywords for severe offences against life, personal liberty, or endangered minors
    child_or_violent_kws = [
        "rape", "sexual assault", "molest", "kidnap", "abduct", "missing child",
        "child missing", "minor missing", "traffick", "pocso", "child in danger",
        "missing person", "homicide", "murder"
    ]
    is_severe_person_offence = any(kw in lower_text for kw in child_or_violent_kws)

    no_injury_legal_categories = {
        "Excise/Tax",
        "Customs/Import-Export",
        "Company/Winding Up",
        "Insolvency/Debt",
        "Constitutional/Writ",
        "General Civil",
    }
    if legal_category in no_injury_legal_categories:
        # Do NOT force No Injury if it's an endangered child or violent offence
        if not is_severe_person_offence:
            tuned["severity"] = "No Injury"
        if not any(term in lower_text for term in [
            "minor", "child", "widow", "elderly", "disabled", "worker", "labour", "tenant",
            "pregnant", "homeless", "adivasi", "tribal", "dalit", "scheduled",
            "backward class", "orphan", "senior citizen", "migrant", "refugee",
            "daily wage", "landless", "poor", "economically weaker",
        ]):
            if not is_severe_person_offence:
                tuned["vulnerability"] = "Low"
        else:
            tuned["vulnerability"] = "High"

    influence_terms = [
        "union of india", "state of", "government", "collector", "assistant director",
        "assistant collector", "tribunal", "authority", "commissioner", "department",
        "regulatory", "board", "central bank", "rbi", "sebi", "irda",
        "trai", "public sector", "psu", "municipal corporation",
        "statutory body", "autonomous body", "public undertaking",
        "central government", "state government", "bureau", "directorate",
    ]
    # Note: 'authority' and 'department' already exist in the first list
    if any(term in lower_text or term in str(tuned.get("main_parties", "")).lower() for term in influence_terms):
        tuned["influence"] = "High"

    # Corporate commercial/customs disputes without vulnerable parties have symmetric
    # institutional footing, so influence is normalized to Low to reflect commercial priority triage.
    if legal_category in ("Customs/Import-Export", "Excise/Tax", "Company/Winding Up") and tuned.get("vulnerability") == "Low":
        if any(term in lower_text for term in ["demurrage", "corporate", "commercial", "shipping carrier", "ocean carrier", "tariff", "ground rent"]):
            tuned["influence"] = "Low"

    # Enforce High severity/vulnerability for severe offences against life, safety, or children
    if is_severe_person_offence:
        tuned["crime_type"] = "Violent"
        tuned["severity"] = "Fatal" if any(k in lower_text for k in ["murder", "killed", "fatal", "death"]) else "Major"
        tuned["vulnerability"] = "High"
        if any(kw in lower_text for kw in ["kidnap", "abduct", "missing child", "child missing", "traffick", "pocso", "rape", "murder"]):
            if tuned["case_category"] not in ["Criminal/Violent", "Constitutional/Writ"]:
                tuned["case_category"] = "Criminal/Violent"

    return tuned# Module-level cache: attempt BART initialization at most ONCE per process.
# Torch/BART is heavy (~1GB) and on some machines (e.g. Windows DLL init
# failures) it fails outright; caching the outcome prevents re-attempting the
# expensive load on every PDF/case.
_bart_summarizer = None
_bart_attempted = False


def _get_bart_summarizer():
    """Returns a lazily-initialized BART summarizer, or None if unavailable.
    Only attempts initialization once per process (success or failure)."""
    global _bart_summarizer, _bart_attempted
    if _bart_attempted:
        return _bart_summarizer
    _bart_attempted = True
    try:
        from transformers import pipeline
        import torch
        device = 0 if torch.cuda.is_available() else -1
        _bart_summarizer = pipeline("summarization", model="facebook/bart-large-cnn", device=device)
        print("Local BART summarization pipeline ready.")
    except Exception as ex:
        print(f"Local BART summarization unavailable (will not retry this session): {ex}")
        _bart_summarizer = None
    return _bart_summarizer


def fallback_extract_features(text, pdf_file):
    """Creates a basic result when the LLM is unavailable so Excel output is never empty."""
    lowered = text.lower()
    filename_parties = os.path.splitext(pdf_file)[0].replace("_", " ")
    fallback_parties = re.sub(r"\s+on\s+\d+.*$", "", filename_parties, flags=re.IGNORECASE).strip()
    main_parties = extract_parties_from_text(text, fallback_parties) or "Unknown"

    violent_terms = [
        "murder", "assault", "attack", "killed", "death", "injury", "weapon", "violence",
        "stabbing", "shot", "homicide", "assassination", "strangulation", "torture",
        "kidnapping", "dacoity", "robbery", "sexual", "raped", "battered", "slain",
        "culpable homicide", "attempt to murder", "dowry death", "cruelty","rioting",
    ]
    financial_terms = [
        "debt", "fraud", "bank", "money", "financial", "insolvency",
        "loan", "mortgage", "credit", "interest", "payment", "default",
        "guarantee", "surety", "bond", "debenture", "dividend", "capital",
    ]
    property_terms = [
        "property", "land", "tenant", "possession", "estate", "premises",
        "ownership", "title", "deed", "eviction", "leasehold", "freehold",
        "easement", "encroachment", "khasra", "mutation", "rent", "lease",
    ]
    fatal_terms = [
        "murder", "death", "killed", "fatal", "homicide", "assassination",
        "culpable homicide", "fatality", "deadly", "life lost", "deceased",
    ]
    major_terms = [
        "serious injury", "grievous", "hospital", "major",
        "critical", "severe", "life-threatening", "permanent", "disability", "maiming",
    ]
    vulnerable_terms = [
        "minor", "child", "widow", "elderly", "disabled", "worker", "labour", "poor", "tenant",
        "pregnant", "homeless", "refugee", "marginalized", "backward",
        "scheduled caste", "scheduled tribe", "adivasi", "dalit", "tribal",
        "orphan", "senior citizen", "economically weaker", "pensioner", "daily wage",
        "migrant", "agricultural labour", "landless", "domestic worker", "sex worker",
    ]
    influence_terms = [
        "union of india", "state of", "government", "collector", "assistant director",
        "authority", "commissioner", "limited", "ltd",
        "mps", "mla", "public servant", "judge", "magistrate",
        "member of parliament", "member of legislative assembly", "public sector",
        "psu", "corporation", "board", "regulatory", "central bureau",
        "cbi", "enforcement directorate", "ed", "sebi", "rbi",
        "income tax department", "central government", "state government",
        "municipal", "panchayat", "zilla parishad", "public authority",
        "statutory authority", "autonomous body", "public undertaking",
    ]

    legal_category = classify_legal_category(text, {"main_parties": main_parties})

    if legal_category in LEGAL_TO_MODEL_CATEGORY:
        crime_type = LEGAL_TO_MODEL_CATEGORY[legal_category]
    elif any(term in lowered for term in violent_terms):
        crime_type = "Violent"
    elif any(term in lowered for term in financial_terms):
        crime_type = "Financial"
    elif any(term in lowered for term in property_terms):
        crime_type = "Property"
    else:
        crime_type = "Non-Violent"

    if any(term in lowered for term in fatal_terms):
        severity = "Fatal"
    elif any(term in lowered for term in major_terms):
        severity = "Major"
    elif "injury" in lowered or "harm" in lowered:
        severity = "Minor"
    else:
        severity = "No Injury"

    vulnerability = "High" if any(term in lowered for term in vulnerable_terms) else "Low"
    influence = "High" if any(term in lowered or term in main_parties.lower() for term in influence_terms) else "Low"

    # Build summary from actual document content
    summary_text = _extract_dispute_summary(text, main_parties, legal_category, severity)

    return normalize_llm_data({
        "main_parties": main_parties or "Unknown",
        "crime_type": crime_type,
        "case_category": legal_category,
        "severity": severity,
        "vulnerability": vulnerability,
        "influence": influence,
        "plain_summary": summary_text,
    })

# ── Rule-based party extraction ────────────────────────────────────────
_PLACEHOLDER_RE = re.compile(
    r"\[|^if\s+known$|^unknown$|^n/?a$|^not\s+provided$|^not\s+applicable$"
    r"|^none$|^to\s+be\s+filled$|^not\s+mentioned$",
    re.IGNORECASE,
)
_CAPTION_SKIP_RE = re.compile(
    r"\bNo\.?\s*\d|case\s+no|high\s+court|district\s+court|court\s+of"
    r"|jurisdiction|in\s+the|arising\s+out|before|coram|misc\.?"
    r"|criminal\s+miscellaneous|civil\s+writ|writ\s+(?:petition|jurisdiction)",
    re.IGNORECASE,
)
_RELATION_RE = re.compile(
    r"\b(?:son|daughter|wife|widow|husband)\s+of\b|\b[swdw]/?o\b|\bresident\s+of\b"
    r"|\bthrough\b|\bc/o\b|\bsince\b|\bage\s*:\s*\d+",
    re.IGNORECASE,
)


def _clean_party_name(name):
    """Normalizes a raw party line; returns None for placeholders/junk."""
    if not name:
        return None
    name = re.sub(r"\s+", " ", name).strip(" .,;\t")
    # Drop trailing dot-separators and 'through ...' clauses
    name = re.split(r"\.{3,}", name)[0].strip()
    name = re.sub(r"\s+through\b.*$", "", name, flags=re.IGNORECASE)
    # Leading numbering: "1. " / "(i) "
    name = re.sub(r"^\s*(?:\(\w+\)|\d+[.)])\s*", "", name)
    name = name.strip(" .,;")
    if not name or len(name) < 3:
        return None
    if _PLACEHOLDER_RE.search(name):
        return None
    return name


def _truncate_relations(name):
    """Cuts a party line at relation markers: 'Sanjay Kumar Son of X' -> 'Sanjay Kumar'."""
    if not name:
        return name
    split = _RELATION_RE.split(name, maxsplit=1)
    return (split[0] or name).strip(" .,;")


def extract_parties_from_text(text, fallback=""):
    """Deterministic, rule-based party extraction from legal document text.

    Tries, in order:
      1. FIR/complaint labeled forms   (Complainant/Victim/Accused ... Name: X)
      2. Court caption                 (NAME ... Petitioner/s Versus ... Respondent/s)
      3. Judgment title headers        ('<A> vs <B> on <date>')
    Falls back to the provided filename-derived value.
    """
    if not text:
        return fallback or "Unknown"
    # Clean bracketed placeholders first so [Complainant Name] etc. don't match
    text = _clean_placeholders(text)

    # 1) Labeled forms (FIRs, complaints, case reports). Line-anchored so body
    #    sentences like "the complainant's name is X" can't false-match.
    #    Supports both layouts seen in real documents:
    #      same-line : '1. Complainant Details Name: X' (extracted/flattened text)
    #      next-line : '1. Complainant Details' then 'Name: X' (page layout text)
    # Flattened text (no line breaks) gets a newline before numbered role
    # headings so the line-anchored matcher below can see them.
    text = re.sub(
        r"(?i)(?<=[ \t])(\d+[.)]\s*)(complainant|victim|accused)"
        r"(?=\s+(?:details\s+)?name\s*:)",
        r"\n\1\2",
        text,
    )
    # Optional leading bullet tolerated before the label; capture is bounded by
    # the next field label, the next role heading, or the end of the line so
    # 'Name: Meena Devi Address: ...' does not swallow the address.
    field_sep = r"\s+[\u2022\u00b7*\-]?\s*(?:address|age|contact|gender|date|location|statement|name)\s*:"
    label_re = (
        r"[\u2022\u00b7*\-]?\s*name\s*:\s*(.+?)"
        r"(?=" + field_sep + r"|\s*\d+[.)]\s*(?:complainant|victim|accused)\b|\s*$)"
    )
    labeled_re = re.compile(
        r"(?im)^\s*(?:\d+[.)]\s*)?(complainant|victim|accused)\s*(?:details)?"
        r"(?:\s*" + label_re + r"|\s*$" + label_re + r")"
    )
    labeled = []
    seen_roles = set()
    placeholder_roles = set()
    for m in labeled_re.finditer(text):
        role = m.group(1).lower()
        if role in seen_roles:
            continue
        seen_roles.add(role)
        name = _clean_party_name(m.group(2) or m.group(3))
        if name:
            labeled.append(f"{role.capitalize()}: {name}")
        else:
            placeholder_roles.add(role.capitalize())
    if labeled:
        return "; ".join(sorted(labeled, key=str.lower))
    if placeholder_roles:
        # Try to extract actual names from the body text near the role labels
        # Look for 'Name: X' patterns anywhere in the text
        name_anywhere = re.findall(r'[Nn]ame\s*:\s*([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,4})', text)
        if name_anywhere:
            # Deduplicate while preserving order
            seen_names = set()
            unique_names = []
            for n in name_anywhere:
                n_clean = _clean_party_name(n)
                if n_clean and n_clean.lower() not in seen_names:
                    seen_names.add(n_clean.lower())
                    unique_names.append(n_clean)
            if unique_names:
                return ", ".join(unique_names)
        # If still just role labels, try to find party names from 'X vs Y' patterns
        # even without 'on date'
        vs_match = re.search(
            r"([^\n]{2,80}?)\s+(?:vs\.?|v\.)\s+([^\n]{2,80}?)(?:\s|$)",
            text[:2000], re.IGNORECASE
        )
        if vs_match:
            a = _clean_party_name(vs_match.group(1))
            b = _clean_party_name(vs_match.group(2))
            if a and b and a.lower() != b.lower():
                return f"{a} vs {b}"
        # Fall back to role labels with note
        return ", ".join(sorted(placeholder_roles)) + " — names not disclosed"

    # 2) Court caption: petitioner block before 'Versus', first respondent after.
    #    'Versus' usually sits inline ("... Petitioner/s Versus") so split on the
    #    word; validate it was a caption by looking for Respondent/Opposite Party.
    parts = re.split(r"(?i)\bversus\b", text, maxsplit=1)
    if len(parts) >= 2 and re.search(r"(?i)respondent|opposite\s+party", parts[1][:500]):
        pre, post = parts[0], parts[1]
        pet = None
        for line in pre.splitlines():
            if not line.strip() or _CAPTION_SKIP_RE.search(line):
                continue
            name = _truncate_relations(_clean_party_name(line))
            if name:
                pet = name
                break
        resp = None
        for line in post.splitlines():
            if not line.strip() or _CAPTION_SKIP_RE.search(line):
                continue
            name = _truncate_relations(_clean_party_name(line))
            if name:
                resp = name
                break
        if pet and resp:
            return f"{pet} vs {resp}"
        if pet:
            return pet

    # 3) Judgment title header: 'X vs Y on 1 January, 1800' or 'X v. Y on ...'
    head = text[:800]
    m = re.search(
        r"^([^\n]{2,90}?)\s+(?:vs\.?|v\.)\s+([^\n]{2,90}?)\s+on\s+\d", head, re.IGNORECASE
    )
    if m:
        a = _clean_party_name(m.group(1))
        b = _clean_party_name(m.group(2))
        if b:
            b = re.sub(r"\s+and\s+ors\.?$", "", b, flags=re.IGNORECASE).strip()
        if a and b and a.lower() != b.lower():
            return f"{a} vs {b}"
        if a:
            return a

    # 4) Try to extract proper names from the first paragraph (capitalized phrases)
    # This helps with images/OCR text where the structured patterns don't match.
    first_para = text[:1500]
    # Find capitalized name-like phrases (2-5 words starting with uppercase)
    # Use [ \t]+ instead of \s+ to avoid matching across newlines
    name_candidates = re.findall(r'\b([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,4})\b', first_para)
    # Filter out common non-name phrases (legal terms, dates, labels, etc.)
    skip_words = {
        'case', 'court', 'high', 'district', 'supreme', 'federal',
        'appellant', 'respondent', 'petitioner', 'applicant', 'order', 'judgment',
        'section', 'act', 'article', 'chapter', 'part', 'rule', 'schedule',
        'annexure', 'form', 'format', 'certificate', 'affidavit',
        'injunction', 'writ', 'civil', 'criminal', 'appeal', 'revision',
        'before', 'after', 'filed', 'dated', 'registered', 'heard',
        'dismissed', 'allowed', 'honble', 'lord', 'justice', 'learned',
        'counsel', 'advocate', 'page', 'number', 'reference', 'citation',
        'ruling', 'precedent', 'sub', 'clause', 'paragraph', 'verse',
        'testing', 'fictional', 'report', 'document', 'test', 'sample',
        'physical', 'assault', 'armed', 'robbery', 'expected', 'market',
        'serious', 'incident', 'statement', 'location', 'details',
        'field', 'value', 'type', 'priority', 'date', 'time',
        'medical', 'care', 'support', 'allegations', 'evidence',
        'police', 'station', 'complaint', 'first', 'information',
        'annual', 'general', 'meeting', 'board', 'directors',
        'private', 'limited', 'public', 'national', 'international',
        'company', 'industries', 'enterprises', 'corporation',
        'collective', 'division', 'bench', 'single', 'bench',
        'factor', 'status', 'weapon', 'suspects', 'store', 'manager',
        'officer', 'detective', 'investigator', 'examiner', 'reviewer',
        'responding', 'reporting', 'personnel', 'department', 'agency',
        'bureau', 'division', 'unit', 'team', 'group', 'section',
        'yes', 'used', 'injured', 'seriously', 'multiple', 'offenders',
        'victim', 'offender', 'incident', 'crime', 'scene', 'evidence',
        'witness', 'statement', 'investigation', 'arrest', 'suspect',
        'confession', 'testimony', 'exhibit', 'charge', 'offence',
        'penalty', 'imprisonment', 'custody', 'bail', 'fine',
        'not', 'mentioned',
    }
    clean_names = []
    for candidate in name_candidates:
        words = candidate.split()
        # Skip if any word is a skip word or if it looks like a legal phrase
        if any(w.lower() in skip_words for w in words):
            continue
        # Skip if it contains common non-name patterns
        if any(p in candidate.lower() for p in ['act,', 'act.', 'section', 'article', 'case id']):
            continue
        clean = _clean_party_name(candidate)
        if not clean or len(clean) < 5:
            continue
        # Filter out non-name words from the phrase
        words = clean.split()
        name_words = [w for w in words if w.lower() not in skip_words]
        if len(name_words) >= 2 and all(len(w) >= 2 for w in name_words):
            clean = ' '.join(name_words)
        elif len(name_words) < 2 or not any(len(w) >= 3 for w in name_words):
            continue
        # Reject if result still contains non-name words after filtering
        if any(w.lower() in skip_words for w in clean.split()):
            continue
        if len(clean) >= 5:
            clean_names.append(clean)
    if clean_names:
        # Return up to 4 most relevant names
        return ", ".join(clean_names[:4])

    return fallback or "Unknown"


def _clean_placeholders(text):
    """Replace bracketed placeholders like [Age], [Location], [DD/MM/YYYY HH:MM]
    with 'not mentioned' so summaries don't show raw template blanks.
    """
    return re.sub(r'\[[^\]]{1,60}\]', 'not mentioned', text)


def _extract_dispute_summary(text, main_parties, legal_category, severity):
    """Build a plain-language summary by extracting key facts from the document text.

    Instead of a generic template, this function reads the actual document content
    to identify what the dispute is about, what relief is sought, and key legal
    issues — producing a 2-4 sentence summary a non-lawyer can understand.
    """
    # Clean placeholder brackets from the text first
    text = _clean_placeholders(text)
    sentences = re.split(r'(?<=[.!?])\s+', text[:5000])
    # Filter out very short or junk sentences (page numbers, headers, etc.)
    good_sentences = [
        s.strip() for s in sentences
        if len(s.strip()) > 30
        and not re.match(r'^(page|page no|dated|date|sl\.?\s*no|case no|writ|misc)', s.strip(), re.I)
        and not re.match(r'\d+\s*$', s.strip())
        # Skip template field labels (e.g., 'Date & Time: not mentioned')
        and not re.search(r':\s*not mentioned', s.strip(), re.I)
        # Skip section headers like 'Incident Details', 'Complainant Details'
        and not re.match(r'^[A-Z][a-z]+\s+Details\s*$', s.strip())
        and not re.match(r'^[A-Z][a-z]+\s+(?:Information|Report|Statement)\s*$', s.strip())
    ]

    # Identify the core dispute: look for sentences with key legal verbs
    dispute_verbs = [
        'challeng', 'contend', 'argue', 'seek', 'pray', 'claim', 'allege',
        'dispute', 'contest', 'disagree', 'oppose', 'filed', 'petitioned',
        'instituted', 'challenged', 'contended', 'sought', 'prayed',
    ]
    dispute_sentences = [
        s for s in good_sentences
        if any(v in s.lower() for v in dispute_verbs)
    ]

    # Identify relief sought
    relief_verbs = ['seek', 'pray', 'request', 'seeking', 'praying', 'requested']
    relief_sentences = [
        s for s in good_sentences
        if any(v in s.lower() for v in relief_verbs)
    ]

    # Build the summary
    parts = []

    # Opening: who is involved and what the document is about
    parties_str = main_parties if main_parties and main_parties != 'Unknown' else 'The parties'
    if dispute_sentences:
        # Prefer sentences that name the parties or describe the core dispute
        # (avoid sentences that start with 'In the...' or reference annexures)
        good_dispute = [
            s for s in dispute_sentences
            if not re.match(r'^(?:in\s+the|as\s+per|pursuant\s+to|per\s+annexure|per\s+schedule)', s.strip(), re.I)
            and len(s.strip()) > 40
        ]
        if good_dispute:
            core = good_dispute[0]
        else:
            core = dispute_sentences[0]
        # If it's very long, take just the first two clauses
        if len(core) > 250:
            parts.append(core[:250].rsplit(',', 1)[0] + '.')
        else:
            parts.append(core)
    elif good_sentences:
        # Filter out sentences starting with filler phrases
        substantial = [
            s for s in good_sentences
            if not re.match(r'^(?:in\s+the|as\s+per|pursuant\s+to|per\s+annexure|field|value|\d)', s.strip(), re.I)
        ]
        s = substantial[0] if substantial else good_sentences[0]
        parts.append(s[:250] if len(s) > 250 else s)
    else:
        parts.append(f"{parties_str} are involved in a legal matter.")

    # Add relief sought if found
    if relief_sentences and len(parts) < 3:
        relief = relief_sentences[0]
        if relief not in parts[0]:
            if len(relief) > 200:
                relief = relief[:200].rsplit(',', 1)[0] + '.'
            parts.append(relief)

    # Add severity/crime context if relevant
    if severity in ('Fatal', 'Major'):
        parts.append(f"This is a {severity.lower()}-severity matter.")

    # Category reasoning: cite specific facts
    category_reasons = {
        'Excise/Tax': 'This falls under Excise/Tax as it involves excise duty, tax assessment, or related revenue matters.',
        'Customs/Import-Export': 'This falls under Customs/Import-Export as it involves customs seizure, import/export issues, or foreign trade matters.',
        'Company/Winding Up': 'This falls under Company/Winding Up as it involves corporate disputes, winding-up proceedings, or shareholder matters.',
        'Insolvency/Debt': 'This falls under Insolvency/Debt as it involves debt recovery, insolvency proceedings, or creditor-debtor disputes.',
        'Constitutional/Writ': 'This falls under Constitutional/Writ as it involves constitutional remedies, fundamental rights, or writ jurisdiction.',
        'Property/Land': 'This falls under Property/Land as it involves property disputes, land matters, tenancy, or ownership issues.',
        'Criminal/Violent': 'This falls under Criminal/Violent as it involves criminal offenses, violence, or matters affecting life and liberty.',
        'General Civil': 'This falls under General Civil as it involves civil disputes, contracts, consumer matters, or family law.',
    }
    cat_reason = category_reasons.get(legal_category, '')
    if cat_reason:
        parts.append(cat_reason)

    # Constitutional articles
    try:
        from case_priority_system.scripts.constitutional_analysis import (
            CATEGORY_CONSTITUTIONAL_MAP,
        )
    except ImportError:
        from constitutional_analysis import CATEGORY_CONSTITUTIONAL_MAP  # type: ignore
    articles = CATEGORY_CONSTITUTIONAL_MAP.get(legal_category, {}).get('primary_articles', [])
    if articles:
        parts.append(f"Primary constitutional articles engaged: {', '.join(articles[:3])}.")

    return ' '.join(parts)


def fast_extract_features(text, pdf_file):
    """Instant, fully-deterministic rule-based feature extraction.

    This is the fast path used by the web app so priority is returned in ~2s
    without any LLM call. It mirrors `fallback_extract_features` but skips the
    BART summarization model entirely and builds a plain_summary from the actual
    document text (so the parties, dispute details, and constitutional articles
    are extracted from the real content, not a generic template).
    """
    lowered = text.lower()
    filename_parties = os.path.splitext(pdf_file)[0].replace("_", " ")
    fallback_parties = re.sub(r"\s+on\s+\d+.*$", "", filename_parties, flags=re.IGNORECASE).strip()
    main_parties = extract_parties_from_text(text, fallback_parties) or "Unknown"

    legal_category = classify_legal_category(text, {"main_parties": main_parties})

    if legal_category in LEGAL_TO_MODEL_CATEGORY:
        crime_type = LEGAL_TO_MODEL_CATEGORY[legal_category]
    else:
        crime_type = "Non-Violent"

    # Severity
    fatal_terms = ["murder", "death", "killed", "fatal", "homicide", "assassination",
                   "culpable homicide", "fatality", "deadly", "life lost", "deceased"]
    major_terms = ["serious injury", "grievous", "hospital", "major", "critical",
                   "severe", "life-threatening", "permanent", "disability", "maiming"]
    if any(t in lowered for t in fatal_terms):
        severity = "Fatal"
    elif any(t in lowered for t in major_terms):
        severity = "Major"
    elif "injury" in lowered or "harm" in lowered:
        severity = "Minor"
    else:
        severity = "No Injury"

    # Vulnerability + influence
    vulnerable_terms = ["minor", "child", "widow", "elderly", "disabled", "worker", "labour", "poor",
                        "tenant", "pregnant", "homeless", "refugee", "marginalized", "backward",
                        "scheduled caste", "scheduled tribe", "adivasi", "dalit", "tribal", "orphan",
                        "senior citizen", "economically weaker", "pensioner", "daily wage", "migrant",
                        "agricultural labour", "landless", "domestic worker", "sex worker", "victim",
                        "rape", "sexual assault", "molest", "assaulted"]
    influence_terms = ["union of india", "state of", "government", "collector", "assistant director",
                       "assistant collector", "authority", "commissioner", "department", "tribunal",
                       "central government", "state government", "regulatory", "board", "central bank",
                       "rbi", "sebi", "income tax department", "municipal", "psu", "public sector",
                       "limited", "ltd", "corporation"]
    vulnerability = "High" if any(t in lowered or t in main_parties.lower() for t in vulnerable_terms) else "Low"
    influence = "High" if any(t in lowered or t in main_parties.lower() for t in influence_terms) else "Low"

    # Enforce high severity/vulnerability for severe crimes (matches tune_case_features)
    if any(kw in lowered for kw in ['rape', 'sexual assault', 'molest']):
        crime_type = "Violent"
        severity = "Major"
        vulnerability = "High"

    # Build summary from actual document content (not a generic template)
    plain_summary = _extract_dispute_summary(text, main_parties, legal_category, severity)

    return normalize_llm_data({
        "main_parties": main_parties or "Unknown",
        "crime_type": crime_type,
        "case_category": legal_category,
        "severity": severity,
        "vulnerability": vulnerability,
        "influence": influence,
        "plain_summary": plain_summary,
    })


def call_ollama_api(text, model=None):
    """Calls the locally installed Ollama LLM to extract structured features and a narrative summary.

    Uses the Ollama summarizer module (langchain_summarizer.py) for the full
    constitutional prompt and JSON repair. Falls back to a direct Ollama API
    call if that module is unavailable.

    Args:
        text: the document text to extract features from.
        model: optional Ollama model override. Image documents pass the vision
            model here so the checkpoint already loaded for OCR is reused for
            extraction too — on a 4 GB GPU, swapping back to the text model
            would cost a full reload. Defaults to OLLAMA_MODEL.

    The model only extracts and summarizes; the Decision Tree alone assigns
    the final priority.
    """
    active_model = model or OLLAMA_MODEL
    if model is None:
        _ensure_model_available()  # lazy one-time `ollama list`/`pull` check

    try:
        from case_priority_system.scripts.langchain_summarizer import (
            extract_with_ollama,
            SYSTEM_PROMPT,
            USER_PROMPT_TEMPLATE,
        )
    except ImportError:
        try:
            from langchain_summarizer import (
                extract_with_ollama,
                SYSTEM_PROMPT,
                USER_PROMPT_TEMPLATE,
            )
        except ImportError:
            extract_with_ollama = None
            SYSTEM_PROMPT = None
            USER_PROMPT_TEMPLATE = None

    if extract_with_ollama is not None:
        try:
            result = extract_with_ollama(text, model_name=active_model)
            if result is not None:
                print(f"Ollama extraction succeeded ({active_model}).")
                return normalize_llm_data(result)
        except Exception as e:
            print(f"Ollama summarizer failed, falling back to direct API: {e}")
    else:
        print("Ollama summarizer not available, using direct API call.")

    # Fallback: direct call to the local Ollama API
    if requests is None:
        print("LLM API Error: requests package is not installed.")
        return None

    if SYSTEM_PROMPT is None or USER_PROMPT_TEMPLATE is None:
        print("Ollama prompts unavailable; cannot call direct API.")
        return None

    payload = {
        "model": active_model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": USER_PROMPT_TEMPLATE.format(text=text[:7500])},
        ],
        "stream": False,
        "think": False,
        "keep_alive": "60m",
        "options": {"temperature": 0, "num_predict": 384, "num_ctx": 4096, "seed": 42},
    }

    try:
        response = requests.post(f"{OLLAMA_URL.rstrip('/')}/api/chat", json=payload, timeout=45)
        response.raise_for_status()
        data = response.json()
        content = (data.get("message") or {}).get("content", "").strip()
        if not content:
            print("Ollama returned empty content.")
            return None
        return normalize_llm_data(parse_llm_json(content))
    except Exception as e:
        print(f"Ollama API Error with {active_model}: {e}")
        if "response" in locals() and getattr(response, "text", ""):
            print(f"Ollama API response: {response.text[:500]}")

    return None

def get_constitutional_justification(features, priority):
    """Provides a rule-based constitutional and legal justification for the model priority."""
    category = features.get("case_category", "General Civil")
    broad_category = features.get("crime_type", "Non-Violent")
    severity = features.get("severity", "No Injury")
    vulnerability = features.get("vulnerability", "Low")
    influence = features.get("influence", "Low")

    reasons = []
    constitutional_basis = []
    legal_rules = []

    if broad_category == "Violent" or severity in ["Fatal", "Major"]:
        reasons.append(f"the case is marked as {broad_category} with {severity} severity")
        constitutional_basis.append("Article 21 protects life, personal liberty, and the right to a speedy trial")
        legal_rules.append("violent matters, fatal harm, or major injury require urgent listing because delay can endanger life, evidence, and witness safety")

    if vulnerability == "High":
        reasons.append("a vulnerable party is involved")
        constitutional_basis.append("Articles 14 and 15 support equal protection and special care for vulnerable groups")
        legal_rules.append("cases involving vulnerable persons are moved up to prevent unequal access to justice")

    if influence == "High":
        reasons.append("there is a power imbalance because a government body, public authority, or large institution is involved")
        constitutional_basis.append("Article 14 requires equality before law and equal protection of laws")
        legal_rules.append("power imbalance cases receive at least medium attention so institutional influence does not defeat fair hearing")

    category_basis = {
        "Excise/Tax": (
            "Article 14 and Article 265",
            "tax and excise disputes must be handled by lawful authority, non-arbitrarily, and only according to valid law"
        ),
        "Customs/Import-Export": (
            "Article 14, Article 19(1)(g), and Article 300A",
            "customs seizures and import-export restrictions affect business activity and property, so legality and procedural fairness matter"
        ),
        "Company/Winding Up": (
            "Article 14 and Article 300A",
            "company, shareholder, creditor, and liquidation disputes affect property and commercial rights but usually do not outrank life or liberty matters"
        ),
        "Insolvency/Debt": (
            "Article 14 and Article 300A",
            "insolvency and debt cases affect property, livelihood, and creditor-debtor fairness, but are usually lower than urgent life and liberty matters"
        ),
        "Property/Land": (
            "Article 300A",
            "property rights deserve lawful protection, especially where possession or livelihood is affected"
        ),
        "Constitutional/Writ": (
            "Article 226/227 read with Article 14",
            "writ matters require review of legality, jurisdiction, and fairness of state action"
        ),
        "General Civil": (
            "Article 14 and the Article 21 speedy-trial principle",
            "ordinary civil disputes should be processed fairly in queue unless risk factors justify acceleration"
        ),
        "Criminal/Violent": (
            "Article 21",
            "violent/criminal matters receive urgent attention because they directly implicate life, liberty, and safety"
        ),
    }

    category_articles, category_rule = category_basis.get(category, category_basis["General Civil"])
    constitutional_basis.append(category_articles)
    legal_rules.append(category_rule)

    if not reasons:
        reasons.append(f"the case is categorized as {category} with {severity} severity, {vulnerability} vulnerability, and {influence} influence")

    if priority == "High":
        priority_reason = "High priority is justified because the extracted factors show an immediate rights risk or serious prejudice if hearing is delayed."
    elif priority == "Medium":
        priority_reason = "Medium priority is justified because the case has meaningful legal impact or power imbalance, but no direct fatal/major physical harm is detected."
    else:
        priority_reason = "Low priority is justified because no urgent life, liberty, vulnerability, or serious harm factor is detected, so regular queue treatment is appropriate."

    unique_basis = []
    for item in constitutional_basis:
        if item not in unique_basis:
            unique_basis.append(item)

    unique_rules = []
    for item in legal_rules:
        if item not in unique_rules:
            unique_rules.append(item)

    return (
        f"{priority_reason} Key factors: {', '.join(reasons)}. "
        f"Constitutional basis: {'; '.join(unique_basis)}. "
        f"Rules applied: {'; '.join(unique_rules)}."
    )

def get_priority_rules_applied(features, priority, text_description=""):
    """Returns the compact rule trace used to explain the model's priority in normal English."""
    category = features.get('case_category', 'General Civil')
    broad_category = features.get('crime_type', 'Non-Violent')
    severity = features.get('severity', 'No Injury')
    
    # Find keywords
    text_lower = (text_description or features.get('plain_summary', '') + ' ' + features.get('main_parties', '')).lower()
    found_keywords = []
    
    for cat, keywords in LEGAL_CATEGORIES.items():
        if cat == category or (cat == 'Criminal/Violent' and broad_category == 'Violent'):
            for kw in keywords:
                if kw in text_lower and kw not in found_keywords:
                    found_keywords.append(kw)
    
    if 'rape' in text_lower and 'rape' not in found_keywords: found_keywords.append('rape')
    if 'sexual assault' in text_lower and 'sexual assault' not in found_keywords: found_keywords.append('sexual assault')

    keyword_str = ", ".join(f"'{kw}'" for kw in found_keywords[:4]) if found_keywords else "specific legal terms"
    
    return (
        f"Based on a legal document review, this case was assigned a {priority} priority. "
        f"Extracted features describe a {broad_category} matter in {category}, with severity '{severity}'. "
        f"Detected terms include {keyword_str}. These are extracted signals, not findings of fact. "
        "The Decision Tree path records the actual splits responsible for the assigned priority; "
        "no damage percentage is inferred."
    )

def safe_transform_encoder(encoders, key, value, default=0):
    """Safely transforms a categorical value with a saved LabelEncoder."""
    encoder = encoders.get(key)
    if encoder is None:
        return default
    if value in encoder.classes_:
        return encoder.transform([value])[0]
    return default

def build_model_input(model_data: dict, features: dict, text_description: str):
    """Constructs one-hot encoded and vectorised feature vector for CART Decision Tree inference."""
    tfidf = model_data['tfidf']
    encoders = model_data['encoders']
    ohe = model_data.get('ohe')

    STRUCTURED_COLS = ['case_category', 'crime_type', 'severity', 'vulnerability', 'influence']

    if ohe is not None:
        structured_row = pd.DataFrame([{
            'case_category': features.get('case_category', 'General Civil'),
            'crime_type': features.get('crime_type', 'Non-Violent'),
            'severity': features.get('severity', 'No Injury'),
            'vulnerability': features.get('vulnerability', 'Low'),
            'influence': features.get('influence', 'Low'),
        }])
        ohe_cols = list(ohe.get_feature_names_out(STRUCTURED_COLS))
        structured_data = pd.DataFrame(ohe.transform(structured_row[STRUCTURED_COLS]), columns=ohe_cols)
    else:
        structured_values = {}
        if 'category' in encoders:
            structured_values['case_category_enc'] = safe_transform_encoder(
                encoders, 'category', features.get('case_category', 'General Civil')
            )
        structured_values.update({
            'crime_type_enc': safe_transform_encoder(encoders, 'crime', features.get('crime_type', 'Non-Violent')),
            'severity_enc': safe_transform_encoder(encoders, 'severity', features.get('severity', 'No Injury')),
            'vulnerability_enc': safe_transform_encoder(encoders, 'vulnerability', features.get('vulnerability', 'Low')),
            'influence_enc': safe_transform_encoder(encoders, 'influence', features.get('influence', 'Low')),
        })
        structured_data = pd.DataFrame([structured_values])

    text_feat = tfidf.transform([text_description]).toarray()
    text_df = pd.DataFrame(text_feat, columns=tfidf.get_feature_names_out())

    X = pd.concat([structured_data, text_df], axis=1)

    feature_names = model_data.get('feature_names')
    if feature_names:
        for column in feature_names:
            if column not in X.columns:
                X[column] = 0
        X = X[feature_names]

    return X

def predict_priority(model_data, features, text_description):
    """Uses only the local Decision Tree model to predict case priority."""
    clf = model_data['model']
    encoders = model_data['encoders']
    X = build_model_input(model_data, features, text_description)

    pred_idx = clf.predict(X)[0]
    return encoders['priority'].inverse_transform([pred_idx])[0]

def make_safe_filename(name):
    """Creates a filesystem-safe base name for generated graph files."""
    cleaned = re.sub(r'[^A-Za-z0-9_.-]+', '_', name)
    return cleaned[:120].strip('_') or 'case'

def describe_feature_value(model_data, feature_name, value):
    """Returns a readable value for encoded categorical tree features."""
    for p in ['case_category', 'crime_type', 'severity', 'vulnerability', 'influence']:
        if feature_name.startswith(f"{p}_") and not feature_name.endswith('_enc'):
            val = feature_name[len(p)+1:]
            return f"Yes ({val})" if round(value) == 1 else f"No (not {val})"
    encoder_keys = {
        'case_category_enc': 'category',
        'crime_type_enc': 'crime',
        'severity_enc': 'severity',
        'vulnerability_enc': 'vulnerability',
        'influence_enc': 'influence',
    }
    encoder_key = encoder_keys.get(feature_name)
    encoder = model_data.get('encoders', {}).get(encoder_key)
    if encoder is not None:
        encoded_value = int(round(value))
        if 0 <= encoded_value < len(encoder.classes_):
            return f"{encoded_value} ({encoder.classes_[encoded_value]})"
    return f"{value:.4f}"

def display_feature_name(feature_name):
    """Turns model feature names into user-facing labels."""
    labels = {
        'case_category': 'Legal category',
        'crime_type': 'Broad case type',
        'severity': 'Severity',
        'vulnerability': 'Vulnerability',
        'influence': 'Influence / power imbalance',
        'case_category_enc': 'Legal category',
        'crime_type_enc': 'Broad case type',
        'severity_enc': 'Severity',
        'vulnerability_enc': 'Vulnerability',
        'influence_enc': 'Influence / power imbalance',
    }
    if feature_name in labels:
        return labels[feature_name]
    for p in ['case_category', 'crime_type', 'severity', 'vulnerability', 'influence']:
        if feature_name.startswith(f"{p}_"):
            val = feature_name[len(p)+1:]
            return f"{labels.get(p, p.title())}: {val}"
    return feature_name.replace('_', ' ').title()

def describe_condition(model_data, feature_name, value, threshold):
    """Builds a readable explanation for a tree condition."""
    went_left = value <= threshold

    for p in ['case_category', 'crime_type', 'severity', 'vulnerability', 'influence']:
        if feature_name.startswith(f"{p}_") and not feature_name.endswith('_enc'):
            val = feature_name[len(p)+1:]
            base_label = display_feature_name(p)
            condition = f"{base_label} is '{val}'"
            case_value = "Yes" if round(value) == 1 else "No"
            result = "No" if went_left else "Yes"
            direction = "left" if went_left else "right"
            return condition, case_value, result, direction

    encoder_keys = {
        'case_category_enc': 'category',
        'crime_type_enc': 'crime',
        'severity_enc': 'severity',
        'vulnerability_enc': 'vulnerability',
        'influence_enc': 'influence',
    }
    encoder = model_data.get('encoders', {}).get(encoder_keys.get(feature_name))

    if encoder is not None:
        left_values = [
            str(label)
            for index, label in enumerate(encoder.classes_)
            if index <= threshold
        ]
        case_index = int(round(value))
        case_value = str(encoder.classes_[case_index]) if 0 <= case_index < len(encoder.classes_) else str(case_index)
        condition = f"{display_feature_name(feature_name)} is one of: {', '.join(left_values)}"
        result = "Yes" if went_left else "No"
        direction = "left" if went_left else "right"
        return condition, case_value, result, direction

    condition = f"Keyword '{feature_name}' score <= {threshold:.4f}"
    case_value = f"{value:.4f}"
    result = "Yes" if went_left else "No"
    direction = "left" if went_left else "right"
    return condition, case_value, result, direction

def trace_decision_steps(model_data, features, text_description):
    """Walk the Decision Tree for ONE case and return readable steps + signals.

    Shared by the dashboard's decision-path endpoints (per-document Excel row
    and whole-case verdict) so the UI can explain exactly which split RAISED
    the priority, which splits LOWERED it (why the case is not higher), and
    what every signal scored. Deterministic — no LLM anywhere.

    Each decision step carries an ``effect``:
    - "raised"  — taking this branch pushed the priority UP compared to the
                  tree's other branch (the reason the case is where it is)
    - "lowered" — taking this branch pushed the priority DOWN (why the case
                  is not higher)
    - "neutral" — both branches end in the same priority class
    ``branch_priorities`` records the class each side would produce, and
    ``feature_scores`` / ``text_keywords`` expose the exact inputs.
    """
    clf = model_data['model']
    encoders = model_data['encoders']
    X = build_model_input(model_data, features, text_description)
    feature_names = model_data.get('feature_names', list(X.columns))
    priority_classes = list(encoders['priority'].classes_)
    # Seriousness order (High > Medium > Low) — NOT the encoder index, which
    # is alphabetical and would rank "Medium" above "High".
    priority_rank = {'High': 2, 'Medium': 1, 'Low': 0}

    node_indicator = clf.decision_path(X)
    leaf_id = clf.apply(X)[0]
    path_node_ids = [int(nid) for nid in node_indicator.indices[
        node_indicator.indptr[0]:node_indicator.indptr[1]
    ]]

    structured_features = {
        'case_category_enc', 'crime_type_enc', 'severity_enc',
        'vulnerability_enc', 'influence_enc',
    }
    ohe_groups = {}
    ohe = model_data.get('ohe')
    if ohe is not None:
        fields = ['case_category', 'crime_type', 'severity', 'vulnerability', 'influence']
        for field, categories in zip(fields, ohe.categories_):
            group = [f'{field}_{category}' for category in categories]
            for name in group:
                ohe_groups[name] = group
        structured_features.update(ohe_groups)
    encoder_keys = {
        'case_category_enc': 'category',
        'crime_type_enc': 'crime',
        'severity_enc': 'severity',
        'vulnerability_enc': 'vulnerability',
        'influence_enc': 'influence',
    }

    def branch_priority(feature_idx: int, branch_value: float) -> str:
        # All-float copy: the encoded categorical columns are int64 and a
        # threshold nudge can't be assigned into them directly.
        X_branch = X.astype(float).copy()
        name = feature_names[feature_idx]
        if name in ohe_groups:
            group = ohe_groups[name]
            if branch_value > 0:
                chosen = name
            else:
                # Retain the existing alternative if present; otherwise use the
                # first alternative in the encoder's fixed category order.
                alternatives = [col for col in group if col != name]
                chosen = next((col for col in alternatives if X.at[0, col] == 1), alternatives[0])
            X_branch.loc[:, group] = 0.0
            X_branch.at[0, chosen] = 1.0
        else:
            X_branch.iloc[0, feature_idx] = branch_value
        pred_idx = int(clf.predict(X_branch)[0])
        return str(encoders['priority'].inverse_transform([pred_idx])[0])

    steps = []
    # The case's real prediction (untouched feature vector) — the baseline
    # every counterfactual is compared against.
    real_priority = str(encoders['priority'].inverse_transform([clf.predict(X)[0]])[0])
    for node_id in path_node_ids:
        if node_id == leaf_id:
            class_counts = clf.tree_.value[node_id][0]
            pred_idx = int(np.argmax(class_counts))
            pred_class = priority_classes[pred_idx]
            steps.append({
                'node_id': node_id,
                'type': 'leaf',
                'title': f"Final Priority: {pred_class}",
                'condition': 'The case reached this Decision Tree leaf.',
                'case_value': f"{int(clf.tree_.n_node_samples[node_id])} training samples reached this leaf",
                'result': pred_class,
                'direction': 'final',
                'effect': 'outcome',
            })
            continue

        feature_index = clf.tree_.feature[node_id]
        threshold = clf.tree_.threshold[node_id]
        feature_name = feature_names[feature_index]
        value = float(X.iloc[0, feature_index])
        condition, case_value, result, direction = describe_condition(
            model_data, feature_name, value, threshold
        )

        went_left = value <= threshold
        # Counterfactual probes use REAL class values, not threshold±ε: the
        # closest class on each side of the split (a boundary value like
        # 2.4999 can route differently at a deeper split of the same
        # feature). For TF-IDF keywords: absent vs. present.
        encoder = encoders.get(encoder_keys.get(feature_name, ''))
        if encoder is not None:
            n_classes = len(encoder.classes_)
            left_idx = min(int(threshold + 1e-9), n_classes - 1)
            right_idx = min(left_idx + 1, n_classes - 1)
            left_probe, right_probe = float(left_idx), float(right_idx)
        else:
            left_probe = 0.0
            right_probe = float(value) if value > threshold else threshold + 1e-6
        left_priority = branch_priority(feature_index, left_probe)
        right_priority = branch_priority(feature_index, right_probe)
        # "What did this split contribute?": compare the case's real verdict
        # against the verdict it would get with this one signal swapped to
        # the other branch (everything else unchanged).
        other_priority = right_priority if went_left else left_priority
        if other_priority == real_priority:
            effect = 'neutral'
        else:
            real_rank = priority_rank.get(real_priority, 1)
            other_rank = priority_rank.get(other_priority, 1)
            effect = 'raised' if real_rank > other_rank else 'lowered'

        steps.append({
            'node_id': node_id,
            'type': 'decision',
            'title': f"Split on {display_feature_name(feature_name)}",
            'condition': condition,
            'case_value': case_value,
            'result': result,
            'direction': direction,
            'effect': effect,
            'branch_priorities': {'left': left_priority, 'right': right_priority},
            'counterfactual_note': (
                'One categorical value is replaced while preserving one-hot validity; '
                'when several alternatives exist, the first encoder category is used. '
                'This is a model sensitivity probe, not a causal claim.'
                if feature_name in ohe_groups else 'One model input is varied; this is not a causal claim.'
            ),
        })

    # The exact signal values that fed the tree (the 5 structured features).
    feature_scores = []
    if ohe is not None:
        feature_scores = [
            {'feature': field, 'label': display_feature_name(field), 'value': str(features.get(field, ''))}
            for field in fields
        ]
    for name in ['case_category_enc', 'crime_type_enc', 'severity_enc',
                 'vulnerability_enc', 'influence_enc']:
        if name not in X.columns:
            continue
        feature_scores.append({
            'feature': name,
            'label': display_feature_name(name),
            'value': describe_feature_value(model_data, name, float(X.iloc[0, X.columns.get_loc(name)])),
        })

    # Strongest TF-IDF keywords that travelled with the case text.
    keyword_scores = []
    for col in X.columns:
        if col in structured_features:
            continue
        weight = float(X.iloc[0, X.columns.get_loc(col)])
        if weight > 0:
            keyword_scores.append((weight, str(col)))
    keyword_scores.sort(reverse=True)

    return {
        'path_node_ids': path_node_ids,
        'leaf_id': int(leaf_id),
        'steps': steps,
        'feature_scores': feature_scores,
        'text_keywords': [
            {'keyword': word, 'weight': round(weight, 4)}
            for weight, word in keyword_scores[:8]
        ],
    }

def markdown_escape(text):
    """Escapes text for Markdown table cells."""
    return str(text).replace('|', '\\|').replace('\n', ' ').strip()

def mermaid_escape(text):
    """Escapes text for Mermaid node labels."""
    return str(text).replace('"', "'").replace('\n', '<br/>')

def priority_theme(priority):
    """Returns colors for a priority label."""
    themes = {
        'High': {
            'accent': '#DC2626',
            'soft': '#FEF2F2',
            'text': '#7F1D1D',
            'leaf': '#FEE2E2',
        },
        'Medium': {
            'accent': '#D97706',
            'soft': '#FFFBEB',
            'text': '#78350F',
            'leaf': '#FEF3C7',
        },
        'Low': {
            'accent': '#059669',
            'soft': '#ECFDF5',
            'text': '#064E3B',
            'leaf': '#D1FAE5',
        },
    }
    return themes.get(priority, themes['Medium'])

def build_decision_path_graph(model_data, features, text_description, pdf_file, priority):
    """Creates visual Decision Tree path reports for one case."""
    clf = model_data['model']
    X = build_model_input(model_data, features, text_description)
    feature_names = model_data.get('feature_names', list(X.columns))
    class_names = list(model_data['encoders']['priority'].classes_)

    os.makedirs(DECISION_GRAPH_DIR, exist_ok=True)
    safe_name = make_safe_filename(os.path.splitext(pdf_file)[0])
    dot_path = os.path.join(DECISION_GRAPH_DIR, f"{safe_name}_decision_path.dot")
    md_path = os.path.join(DECISION_GRAPH_DIR, f"{safe_name}_decision_report.md")

    node_indicator = clf.decision_path(X)
    leaf_id = clf.apply(X)[0]
    path_node_ids = node_indicator.indices[
        node_indicator.indptr[0]:node_indicator.indptr[1]
    ]

    trace_parts = []
    report_steps = []
    dot_lines = [
        'digraph DecisionPath {',
        '  rankdir=TB;',
        '  node [shape=box, style="rounded,filled", fillcolor="#F7FBFF", color="#4B5563", fontname="Arial"];',
        '  edge [color="#6B7280", fontname="Arial"];',
    ]

    previous_node = None
    for order, node_id in enumerate(path_node_ids):
        if node_id == leaf_id:
            class_counts = clf.tree_.value[node_id][0]
            predicted_index = int(np.argmax(class_counts))
            predicted_label = class_names[predicted_index]
            node_samples = int(clf.tree_.n_node_samples[node_id])
            label = f"Leaf node {node_id}\\nPredicted priority: {predicted_label}\\nSamples: {node_samples}"
            trace_parts.append(f"Leaf node {node_id} => Predicted Priority = {predicted_label}")
            report_steps.append({
                'node_id': node_id,
                'type': 'leaf',
                'title': f"Final Priority: {predicted_label}",
                'condition': 'The case reached this Decision Tree leaf.',
                'case_value': f"{node_samples} training samples reached this leaf",
                'result': predicted_label,
                'direction': 'final',
            })
        else:
            feature_index = clf.tree_.feature[node_id]
            threshold = clf.tree_.threshold[node_id]
            feature_name = feature_names[feature_index]
            value = float(X.iloc[0, feature_index])
            readable_value = describe_feature_value(model_data, feature_name, value)
            condition, case_value, result, direction = describe_condition(model_data, feature_name, value, threshold)
            went_left = value <= threshold
            operator = "<=" if went_left else ">"
            label = f"Node {node_id}\\n{condition}\\nCase value: {readable_value}\\nDecision: {result}"
            trace_parts.append(f"Node {node_id}: {condition}; case value = {case_value}; result = {result}")
            report_steps.append({
                'node_id': node_id,
                'type': 'decision',
                'title': f"Step {len(report_steps) + 1}: {display_feature_name(feature_name)}",
                'condition': condition,
                'case_value': case_value,
                'result': result,
                'direction': direction,
            })

        dot_lines.append(f'  n{node_id} [label="{label}"];')
        if previous_node is not None:
            dot_lines.append(f'  n{previous_node} -> n{node_id} [label="step {order}"];')
        previous_node = node_id

    dot_lines.append('}')

    with open(dot_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(dot_lines))

    write_decision_markdown_report(
        md_path=md_path,
        pdf_file=pdf_file,
        features=features,
        priority=priority,
        report_steps=report_steps,
        trace=" -> ".join(trace_parts),
        dot_path=dot_path,
    )

    trace = " -> ".join(trace_parts)
    return md_path, trace

def write_decision_markdown_report(md_path, pdf_file, features, priority, report_steps, trace, dot_path):
    """Writes a polished Markdown decision report with Mermaid and HTML timeline."""
    theme = priority_theme(priority)
    mermaid_lines = [
        "```mermaid",
        "%%{init: {'theme': 'base', 'themeVariables': {'fontFamily': 'Inter, Arial', 'primaryColor': '#F8FAFC', 'primaryTextColor': '#0F172A', 'primaryBorderColor': '#64748B', 'lineColor': '#64748B'}} }%%",
        "flowchart TD",
    ]

    for index, step in enumerate(report_steps):
        node_name = f"N{index}"
        if step['type'] == 'leaf':
            label = f"{step['title']}<br/>{step['case_value']}"
            mermaid_lines.append(f'  {node_name}["{mermaid_escape(label)}"]:::leaf')
        else:
            label = (
                f"{step['title']}<br/>"
                f"{step['condition']}<br/>"
                f"Case: {step['case_value']}<br/>"
                f"Answer: {step['result']}"
            )
            mermaid_lines.append(f'  {node_name}["{mermaid_escape(label)}"]:::decision')

        if index > 0:
            mermaid_lines.append(f"  N{index - 1} --> N{index}")

    mermaid_lines.extend([
        f"  classDef decision fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#0F172A;",
        f"  classDef leaf fill:{theme['leaf']},stroke:{theme['accent']},stroke-width:3px,color:{theme['text']};",
        "```",
    ])

    timeline_cards = []
    for index, step in enumerate(report_steps, start=1):
        timeline_cards.append(
            f"""
<div class="step-card">
  <div class="step-index">{index}</div>
  <div class="step-body">
    <div class="step-title">{markdown_escape(step['title'])}</div>
    <div class="step-condition">{markdown_escape(step['condition'])}</div>
    <div class="step-meta">Case value: <strong>{markdown_escape(step['case_value'])}</strong> | Result: <strong>{markdown_escape(step['result'])}</strong></div>
  </div>
</div>""".strip()
        )

    md = f"""# Decision Tree Priority Report

<style>
.decision-hero {{
  border: 1px solid #CBD5E1;
  border-left: 8px solid {theme['accent']};
  background: linear-gradient(135deg, {theme['soft']}, #FFFFFF);
  border-radius: 14px;
  padding: 18px 20px;
  margin: 12px 0 18px;
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.10);
}}
.priority-badge {{
  display: inline-block;
  padding: 6px 12px;
  border-radius: 999px;
  background: {theme['accent']};
  color: white;
  font-weight: 700;
  letter-spacing: 0.02em;
}}
.metric-grid {{
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  margin-top: 14px;
}}
.metric {{
  background: rgba(255,255,255,0.78);
  border: 1px solid #E2E8F0;
  border-radius: 10px;
  padding: 10px 12px;
}}
.metric span {{
  display: block;
  color: #64748B;
  font-size: 12px;
}}
.metric strong {{
  color: #0F172A;
}}
.timeline {{
  position: relative;
  margin: 20px 0;
}}
.step-card {{
  display: flex;
  gap: 12px;
  align-items: stretch;
  border: 1px solid #DBEAFE;
  border-radius: 14px;
  background: #FFFFFF;
  padding: 12px;
  margin: 12px 0;
  box-shadow: 0 10px 24px rgba(37, 99, 235, 0.09);
  animation: slideIn 480ms ease both;
}}
.step-card:nth-child(2) {{ animation-delay: 80ms; }}
.step-card:nth-child(3) {{ animation-delay: 160ms; }}
.step-card:nth-child(4) {{ animation-delay: 240ms; }}
.step-card:nth-child(5) {{ animation-delay: 320ms; }}
.step-index {{
  width: 34px;
  min-width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: {theme['accent']};
  color: #FFFFFF;
  font-weight: 800;
}}
.step-title {{
  font-weight: 800;
  color: #0F172A;
  margin-bottom: 4px;
}}
.step-condition {{
  color: #334155;
  margin-bottom: 4px;
}}
.step-meta {{
  color: #475569;
  font-size: 13px;
}}
@keyframes slideIn {{
  from {{ transform: translateY(12px); opacity: 0; }}
  to {{ transform: translateY(0); opacity: 1; }}
}}
</style>

<div class="decision-hero">
  <div class="priority-badge">{priority} Priority</div>
  <h2>{markdown_escape(pdf_file)}</h2>
  <p>{markdown_escape(features.get('plain_summary', 'Summary unavailable.'))}</p>
  <div class="metric-grid">
    <div class="metric"><span>Legal Category</span><strong>{markdown_escape(features.get('case_category', 'N/A'))}</strong></div>
    <div class="metric"><span>Model Category</span><strong>{markdown_escape(features.get('crime_type', 'N/A'))}</strong></div>
    <div class="metric"><span>Severity</span><strong>{markdown_escape(features.get('severity', 'N/A'))}</strong></div>
    <div class="metric"><span>Vulnerability</span><strong>{markdown_escape(features.get('vulnerability', 'N/A'))}</strong></div>
    <div class="metric"><span>Influence</span><strong>{markdown_escape(features.get('influence', 'N/A'))}</strong></div>
  </div>
</div>

## Flow View

{chr(10).join(mermaid_lines)}

## Animated Step View

<div class="timeline">
{chr(10).join(timeline_cards)}
</div>

## Decision Trace

{markdown_escape(trace)}

## Raw Graph

Raw DOT file: `{markdown_escape(dot_path)}`
"""

    with open(md_path, 'w', encoding='utf-8') as f:
        f.write(md)

def main():
    try:
        model_data = load_model()
    except Exception as e:
        print(f"Error loading model: {e}")
        return

    pdf_files = [f for f in os.listdir(DATA_DIR) if f.lower().endswith('.pdf')]
    print(f"Processing {len(pdf_files)} files using local Ollama LLM and Decision Tree...")
    
    results = []
    
    for pdf_file in tqdm(pdf_files):
        try:
            pdf_path = os.path.join(DATA_DIR, pdf_file)
            text = extract_text_from_pdf(pdf_path)
            
            # 1. Extract high-quality features and summary using the local Ollama LLM.
            llm_data = call_ollama_api(text)

            if not llm_data:
                print(f"Using local fallback extraction for {pdf_file}.")
                llm_data = fallback_extract_features(text, pdf_file)

            llm_data = tune_case_features(llm_data, text)
                
            # 2. Predict priority using the LOCAL model only. The LLM does not assign priority.
            model_text = f"{llm_data.get('plain_summary', '')} {llm_data.get('main_parties', '')}"
            priority = predict_priority(model_data, llm_data, model_text)
            decision_graph_path, decision_path = build_decision_path_graph(
                model_data, llm_data, model_text, pdf_file, priority
            )
            
            # 3. Get comprehensive constitutional analysis (State's Perspective)
            constitutional_analysis = get_comprehensive_constitutional_analysis(llm_data, priority)
            justification = constitutional_analysis["state_perspective_opinion"]
            rules_applied = constitutional_analysis["priority_rules_detailed"]
            balancing_analysis = constitutional_analysis["balancing_analysis"]
            constitutional_rights = constitutional_analysis["constitutional_rights_engaged"]
            state_duty = constitutional_analysis["state_duty_analysis"]
            applicable_doctrines = constitutional_analysis["applicable_doctrines"]
            
            # Format doctrines list for Excel column
            doctrines_str = "; ".join([d['name'] for d in applicable_doctrines]) if applicable_doctrines else "None"
            
            # Format rights list for Excel column
            rights_str = ", ".join([r['article'] + (' (Primary)' if r['primary'] else ' (Secondary)') for r in constitutional_rights]) if constitutional_rights else "General application of Article 14"
            
            results.append({
                'Case_File': pdf_file,
                'Main_Parties': llm_data.get('main_parties', 'Unknown'),
                'Plain_Language_Summary': llm_data.get('plain_summary', 'N/A'),
                'Constitutional_Justification': justification,
                'Priority_Rules_Applied': rules_applied,
                'Decision_Report': decision_graph_path,
                'Decision_Path': decision_path,
                'Predicted_Priority': priority,
                'Category': llm_data.get('case_category', 'N/A'),
                'Broad_Model_Category': llm_data.get('crime_type', 'N/A'),
                'Severity': llm_data.get('severity', 'N/A'),
                'Vulnerability': llm_data.get('vulnerability', 'N/A'),
                'Influence': llm_data.get('influence', 'N/A'),
                'Constitutional_Rights_Engaged': rights_str,
                'State_Duty_Analysis': state_duty,
                'Applicable_Doctrines': doctrines_str,
                'Rights_Balancing_Analysis': balancing_analysis,
            })
        except Exception as e:
            print(f"Error processing {pdf_file}: {e}")
        
    # ── Merge with preserved rows ─────────────────────────────────────
    # Some previously-analyzed cases have no source PDF on disk anymore. To avoid
    # silently dropping them when the pipeline re-runs over the current PDF set,
    # we keep their existing Excel rows and only OVERWRITE rows for PDFs we just
    # re-analyzed. (See PROJECT_CONTEXT.md §1 — nothing should be lost on re-run.)
    new_files = {r['Case_File'] for r in results}
    preserved_rows = []
    if os.path.exists(OUTPUT_EXCEL):
        try:
            old_df = pd.read_excel(OUTPUT_EXCEL)
            preserved_rows = [
                row for _, row in old_df.iterrows()
                if row.get('Case_File') not in new_files
            ]
            if preserved_rows:
                print(f"\nPreserving {len(preserved_rows)} existing case(s) not re-analyzed "
                      f"(no source PDF on disk): "
                      f"{[r['Case_File'] for r in preserved_rows]}")
        except Exception as e:
            print(f"Could not read existing {OUTPUT_EXCEL} for merge ({e}); overwriting.")

    preserved_dicts = [r.to_dict() if hasattr(r, 'to_dict') else r for r in preserved_rows]
    final_df = pd.DataFrame(preserved_dicts + results) if preserved_dicts else pd.DataFrame(results)
    final_df = final_df.reset_index(drop=True)
    final_df.to_excel(OUTPUT_EXCEL, index=False)
    print(f"\nFinal prioritized list saved to {OUTPUT_EXCEL} "
          f"({len(final_df)} rows: {len(results)} re-analyzed + {len(preserved_rows)} preserved)")
    print(final_df[['Main_Parties', 'Predicted_Priority']].to_string())

if __name__ == "__main__":
    main()
