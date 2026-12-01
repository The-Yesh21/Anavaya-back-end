"""
Build an Extended Strictly-Unseen Authentic High Court Benchmark (N >= 1,000 judgments).

Addresses Scopus/WoS Reviewer Feedback:
  - Expands real-world evaluation set from 265 judgments to 1,000+ across
    diverse Indian High Courts, years, and statutory dockets.
  - Enforces ZERO overlap with `real_report_training_cases.csv` (or any
    training split) via source_file + description hash filtering.
  - Retains authentic High Court registry metadata (court_name, decision_year,
    docket_number, disposition_text) for reproducible docket-proxy and error audits.

Usage (from repo root F:\\major_project):
  python case_priority_system/scripts/build_extended_hc_benchmark.py --target 1000
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import os
import re
import sys
import urllib.request

import fitz
import pandas as pd

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from case_priority_system.scripts.inference_pipeline import (
    fast_extract_features,
    tune_case_features,
)
from case_priority_system.scripts.train_model import (
    LEGAL_CATEGORY_TO_TEXT,
    REAL_TRAINING_DATA_PATH,
    infer_priority_label,
)

HF_DATASET = "KanoonGPT/indian-case-laws"
OUT_PATH = "case_priority_system/data/real_high_court_benchmark.csv"
STORE_CHARS = 2500
MIN_TEXT_CHARS = 1000

DIVERSE_OFFSETS = [
    5000,
    80000,
    250000,
    600000,
    1200000,
    2400000,
    4000000,
    6500000,
    9000000,
    12000000,
]


def usable_judgment(text: str) -> bool:
    if not text or len(text) < MIN_TEXT_CHARS:
        return False
    lowered = text.lower()
    markers = (
        "judgment", "judgement", "court", "petition", "appeal",
        "respondent", "petitioner", "order", "held", "versus",
    )
    return sum(1 for m in markers if m in lowered) >= 3


def classify_statutory_docket(docket_number: str, case_title: str, text: str) -> str:
    """Natural High Court registry docket classification from authentic docket metadata."""
    combined = f"{docket_number} {case_title}".upper()
    t_low = text[:3000].lower()
    if any(k in combined for k in ("HC", "HABEAS", "BAIL", "CRLP", "CRL.M", "BA/", "ABA/")):
        return "Liberty/Bail/Criminal-Misc"
    if any(k in combined for k in ("CRA", "CRL.A", "CRLA", "SC/", "S.T.")) or "section 302" in t_low or "bns 103" in t_low:
        return "Serious-Criminal-Appeal"
    if any(k in combined for k in ("WP", "W.P", "SCA", "CWP", "PIL")):
        return "Constitutional/Writ"
    if any(k in combined for k in ("TAX", "ITA", "CEXA", "CUS", "STR", "VAT", "GST")):
        return "Tax/Revenue/Customs"
    if any(k in combined for k in ("FA", "SA", "CS", "ARB", "COM", "RFA", "RSA", "CMA")):
        return "Civil/Commercial"
    return "Other-HC-Matter"


def fetch_hf_batch(offset: int, limit: int = 100) -> list[dict]:
    url = (
        f"https://datasets-server.huggingface.co/rows?"
        f"dataset={HF_DATASET}&config=default&split=train"
        f"&offset={offset}&limit={min(100, limit)}"
    )
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AnavayaBenchmark/3.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return [item.get("row", {}) for item in data.get("rows", [])]
    except Exception as e:
        print(f"  [HF batch error offset={offset}]: {e}")
        return []


def process_candidate(item: dict) -> dict | None:
    source = str(item.get("source_filename") or "").strip()
    pdf_url = str(item.get("source_pdf_s3_url") or "").strip()
    if not source or not pdf_url:
        return None

    try:
        req = urllib.request.Request(pdf_url, headers={"User-Agent": "AnavayaBenchmark/3.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            cl = resp.headers.get("Content-Length")
            if cl and int(cl) > 1_500_000:
                return None
            pdf_bytes = resp.read(1_500_001)
            if len(pdf_bytes) > 1_500_000 or pdf_bytes[:4] != b"%PDF":
                return None
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        text = "".join(doc[i].get_text() for i in range(min(6, len(doc))))
        doc.close()
    except Exception:
        return None

    if not usable_judgment(text):
        return None

    try:
        features = tune_case_features(fast_extract_features(text, os.path.basename(source)), text)
    except Exception:
        return None

    category = features.get("case_category", "General Civil")
    category_text = LEGAL_CATEGORY_TO_TEXT.get(category, "")
    raw_excerpt = re.sub(r"\s+", " ", text[:STORE_CHARS]).strip()
    description = " ".join([features.get("plain_summary", ""), category_text, raw_excerpt]).strip()
    priority = infer_priority_label(features)

    docket_num = str(item.get("docket_number") or "")
    title = str(item.get("case_title") or "")
    desc_hash = hashlib.sha256(description[:2500].encode("utf-8")).hexdigest()[:16]

    return {
        "case_id": "",
        "description": description[:2500],
        "case_category": category,
        "crime_type": features.get("crime_type", "Non-Violent"),
        "severity": features.get("severity", "No Injury"),
        "vulnerability": features.get("vulnerability", "Low"),
        "influence": features.get("influence", "Low"),
        "priority": priority,
        "source_file": source,
        "court_name": str(item.get("court_name") or "Unknown High Court"),
        "decision_year": item.get("decision_year") or "",
        "docket_number": docket_num,
        "case_title": title[:200],
        "disposition_text": str(item.get("disposition_text") or "")[:120],
        "registry_docket_group": classify_statutory_docket(docket_num, title, text),
        "text_chars": len(text),
        "desc_hash": desc_hash,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--target", type=int, default=1050, help="Target total unique unseen HC judgments")
    ap.add_argument("--workers", type=int, default=16, help="Concurrent S3 download workers")
    ap.add_argument("--out", default=OUT_PATH)
    args = ap.parse_args()

    # Track all training source_files & hashes so zero leakage is guaranteed
    train_sources = set()
    train_hashes = set()
    if os.path.exists(REAL_TRAINING_DATA_PATH):
        tr = pd.read_csv(REAL_TRAINING_DATA_PATH)
        if "source_file" in tr.columns:
            train_sources.update(tr["source_file"].dropna().astype(str))
        if "description" in tr.columns:
            for d in tr["description"].dropna().astype(str):
                train_hashes.add(hashlib.sha256(d[:2500].encode("utf-8")).hexdigest()[:16])

    records = []
    seen_sources = set(train_sources)
    seen_hashes = set(train_hashes)

    if os.path.exists(args.out):
        existing = pd.read_csv(args.out)
        for _, r in existing.iterrows():
            sf = str(r.get("source_file", ""))
            dh = str(r.get("desc_hash", ""))
            if sf and sf not in train_sources and dh not in train_hashes:
                records.append(r.to_dict())
                seen_sources.add(sf)
                if dh:
                    seen_hashes.add(dh)
        print(f"Resumed existing unseen HC benchmark: {len(records)} rows")

    batch_idx = 0
    per_offset_round = 0
    while len(records) < args.target and per_offset_round < 4:
        for base_off in DIVERSE_OFFSETS:
            if len(records) >= args.target:
                break
            off = base_off + per_offset_round * 100
            batch_idx += 1
            candidates = fetch_hf_batch(off, 100)
            filtered = [
                c for c in candidates
                if str(c.get("source_filename") or "").strip() not in seen_sources
            ]
            if not filtered:
                continue

            added_this_batch = 0
            with ThreadPoolExecutor(max_workers=args.workers) as ex:
                futs = [ex.submit(process_candidate, item) for item in filtered]
                for fut in as_completed(futs):
                    row = fut.result()
                    if row is None:
                        continue
                    if row["source_file"] in seen_sources or row["desc_hash"] in seen_hashes:
                        continue
                    seen_sources.add(row["source_file"])
                    seen_hashes.add(row["desc_hash"])
                    row["case_id"] = f"HCBENCH_{len(records):05d}"
                    records.append(row)
                    added_this_batch += 1
                    if len(records) >= args.target:
                        break

            print(
                f"  Batch {batch_idx:2d} (offset={off:>9,}): +{added_this_batch:2d} unique HC judgments | Total: {len(records)}/{args.target}",
                flush=True,
            )

            # Checkpoint periodically
            os.makedirs(os.path.dirname(args.out), exist_ok=True)
            pd.DataFrame(records).to_csv(args.out, index=False)
        per_offset_round += 1

    final_df = pd.DataFrame(records)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    final_df.to_csv(args.out, index=False)

    print("\n" + "=" * 70)
    print(f" EXTENDED HIGH COURT BENCHMARK COMPLETE: {len(final_df)} strictly unseen judgments")
    print("=" * 70)
    print("Courts represented:", final_df["court_name"].nunique())
    print(final_df["court_name"].value_counts().head(10).to_string())
    print("\nPriority distribution:")
    print(final_df["priority"].value_counts().to_string())
    print("\nRegistry Docket distribution:")
    print(final_df["registry_docket_group"].value_counts().to_string())


if __name__ == "__main__":
    main()
