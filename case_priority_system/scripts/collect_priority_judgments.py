"""Create local, scrubbed judgment partitions once. Run from repo root."""
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
from sklearn.model_selection import train_test_split

from case_priority_system.scripts.build_extended_hc_benchmark import fetch_hf_batch, process_candidate
from case_priority_system.scripts.train_priority_candidate import DATA, FIELDS, digest, historical, scrub

BATCHES = {
    "additional_judgments.csv": [0, 100, 10000, 400000, 1250000, 2650000, 4500000, 8500000, 11000000],
    "external_policy_holdout.csv": [415000, 1220000, 2410000, 3100100, 5100000, 6900000, 9400000, 10700000],
}


def collect():
    old = pd.concat([historical("real_report_training_cases.csv", "legacy"),
                     historical("real_high_court_benchmark.csv", "benchmark")])
    sources = set(old.source_digest)
    descriptions = set(old.description.map(scrub))
    for name, offsets in BATCHES.items():
        target = DATA / name
        if target.exists():
            saved = pd.read_csv(target)
            sources.update(saved.source_digest)
            descriptions.update(saved.description)
            continue
        rows = []
        with ThreadPoolExecutor(max_workers=6) as pool:
            for batch in pool.map(fetch_hf_batch, offsets):
                items = [item for item in batch if digest(item.get("source_filename") or "") not in sources]
                for case in pool.map(process_candidate, items[:48]):
                    if not case:
                        continue
                    text = scrub(case["description"])
                    key = digest(case["source_file"])
                    if not text or key in sources or text in descriptions:
                        continue
                    sources.add(key)
                    descriptions.add(text)
                    facts = {field: case[field] for field in FIELDS + ["priority"]}
                    rows.append(dict(facts, description=text, region=case["court_name"], source_digest=key))
        data = pd.DataFrame(rows)
        if data.empty or data.priority.nunique() != 3:
            raise ValueError("Insufficient coverage. Check download access and retry.")
        if name == "additional_judgments.csv":
            _, test = train_test_split(data.index, test_size=.2, stratify=data.priority, random_state=42)
            data["split"] = "train"
            data.loc[test, "split"] = "test"
        data.to_csv(target, index=False, mode="x")
        print(name, len(data))


if __name__ == "__main__":
    collect()
