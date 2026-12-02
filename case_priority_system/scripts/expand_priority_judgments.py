"""Sample a geographically broader judgment snapshot, excluding existing partitions."""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import random
import re

import pandas as pd
from sklearn.model_selection import train_test_split

from case_priority_system.scripts.build_extended_hc_benchmark import fetch_hf_batch, process_candidate
from case_priority_system.scripts.train_priority_candidate import (
    DATA, FIELDS, LEGAL_CATEGORY_TO_TEXT, digest, read, scrub,
)


def excerpt(description, category):
    text = scrub(description)
    marker = scrub(LEGAL_CATEGORY_TO_TEXT[category])
    return text.partition(marker)[2].strip() if marker in text else text


def docket_key(court, docket):
    number = re.sub(r"\W+", "", docket.casefold())
    return digest(court + "|" + number) if any(c.isdigit() for c in number) else None


class ExcerptIndex:
    """Reject high overlap of word sequences, including repeated boilerplate."""
    def __init__(self):
        self.postings = defaultdict(list)
        self.lengths = []

    def add(self, text, existing=False):
        words = text.split()
        grams = set(zip(words, words[1:], words[2:], words[3:]))
        if not existing:
            if len(grams) < 16:
                return False
            shared = Counter()
            for gram in grams:
                shared.update(self.postings.get(gram, ()))
            for index, count in shared.items():
                if count >= .80 * (len(grams) + self.lengths[index] - count):
                    return False
        for gram in grams:
            self.postings[gram].append(len(self.lengths))
        self.lengths.append(len(grams))
        return True


def collect():
    target = DATA / "expanded_judgments.csv"
    if target.exists():
        print("Keeping frozen expansion:", len(read(target)))
        return
    sources, dockets = set(), set()
    index = ExcerptIndex()
    for name in ["real_report_training_cases", "real_high_court_benchmark",
                 "additional_judgments", "external_policy_holdout"]:
        for row in read(DATA / (name + ".csv")).to_dict("records"):
            sources.add(row.get("source_digest") or digest(row["source_file"]))
            if row.get("docket_number"):
                dockets.add(docket_key(row["court_name"], row["docket_number"]))
            index.add(excerpt(row["description"], row["case_category"]), existing=True)

    offsets = list(range(15000, 17000000, 165000))
    rng = random.Random(2026)
    rng.shuffle(offsets)
    courts = Counter()
    rows = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for start in range(0, len(offsets), 6):
            batches = list(pool.map(fetch_hf_batch, offsets[start:start+6]))
            if not any(batches):
                print("No batches available. Stopping collection.")
                break
            for batch in batches:
                rng.shuffle(batch)
                # Spread downloads across courts and favor scarce docket types.
                def order(item):
                    docket = str(item.get("docket_number") or "").lower()
                    scarce = any(term in docket for term in ("criminal", "civil", "custom", "company"))
                    return courts[item.get("court_name")], not scarce

                eligible = [item for item in batch if item.get("court_name")
                            and courts[item["court_name"]] < 125
                            and digest(item.get("source_filename") or "") not in sources]
                for case in pool.map(process_candidate, sorted(eligible, key=order)[:42]):
                    if not case:
                        continue
                    court = case["court_name"]
                    source = digest(case["source_file"])
                    docket = docket_key(court, case["docket_number"])
                    if source in sources or (docket and docket in dockets) or courts[court] >= 125:
                        continue
                    marker = LEGAL_CATEGORY_TO_TEXT[case["case_category"]]
                    raw = case["description"].partition(marker)[2]
                    text = scrub(raw)
                    if not index.add(text):
                        continue
                    courts[court] += 1
                    sources.add(source)
                    dockets.add(docket)
                    facts = {k: case[k] for k in FIELDS + ["priority"]}
                    rows.append(dict(facts, description=text, region=court, source_digest=source))
            print("Judgments", len(rows), "courts", len(courts), flush=True)
    df = pd.DataFrame(rows)
    if df.empty or df.priority.nunique() != 3:
        raise ValueError("Insufficient judgment coverage")
    _, test = train_test_split(df.index, stratify=df.priority, random_state=42, test_size=.2)
    df["split"] = "train"
    df.loc[test, "split"] = "test"
    df.to_csv(target, index=False, mode="x")


if __name__ == "__main__":
    collect()
