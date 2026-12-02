"""Train and audit a candidate without altering the serving tree. Run from repo root."""
import argparse
import hashlib
import itertools
import json
import pickle
import random
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import train_test_split

from case_priority_system.scripts.train_model import (
    MODEL_PATH, LEGAL_CATEGORY_TO_TEXT, enrich_synthetic_data,
    infer_priority_label, load_constitutional_training_data,
)

DATA = Path("case_priority_system/data")
FIELDS = ["case_category", "crime_type", "severity", "vulnerability", "influence"]
TIERS = ["High", "Medium", "Low"]
STRATA = ["case_category", "channel", "region", "language"]
SAFE = set(" ".join(LEGAL_CATEGORY_TO_TEXT.values()).split()) | set("""
the of at and in an a no to from with by that on not before after without
was is has had are filed appeal bail petitioner respondent appellant sought
learned counsel bench against state police station under section act hearing
case complaint report fir court high district trial accused offence ipc crpc
bnss bns minor major fatal injured low vulnerable injury child abuse labour
elderly disabled threat threatend hurt hospital intimidation accident loss
interim final granted dismissed denied allowed prayed reserved application
advocate submitted evidence witness accused conviction acquittal arrest
custody notice payment revision urgent delay help pls asap inj
assult grievous molested molest sexual harassment custody release
arrears wages pension salary registration judgment widow tenant
""".split())


def scrub(text):
    # Keep ordered legal terms only. Never learn a vocabulary from raw identifiers.
    return " ".join(w for w in re.findall(r"[a-z]+", text.lower()) if w in SAFE)


def digest(value):
    return hashlib.sha256(value.strip().encode()).hexdigest()


def read(path):
    return pd.read_csv(path, dtype=str, keep_default_na=False)


def historical(name, channel):
    df = read(DATA / name)
    if "source_file" in df:
        df["source_digest"] = df.source_file.map(digest)
        df["region"] = df.court_name if "court_name" in df else "Unknown"
    return df[FIELDS + ["description", "priority", "source_digest", "region"]].assign(
        channel=channel, language="Unknown")


def boundary_cases(categories):
    # Cross every policy boundary, including changes of one severity/vulnerability tier.
    rng = random.Random(71)
    rows = []
    for values in itertools.product(*categories):
        row = dict(zip(FIELDS, values))
        row["priority"] = infer_priority_label(row)
        lang, request = rng.choice([
            ("en", "URGENT!! pls hear asap"), ("hi-Latn", "jaldi sunwai chahiye"),
            ("hi", "जल्दी सुनवाई चाहिए"), ("kn", "ಬೇಗ ವಿಚಾರಣೆ ಬೇಕು"),
            ("en", "reg. application pending. docs to follow"),
        ])
        facts = f"{values[0]} / {values[1]} / inj: {values[2]}"
        row.update(language=lang, description=request + " " + facts)
        rows.append(row)
    return pd.DataFrame(rows).assign(channel="boundary", region="Synthetic")


def noisy(df, seed):
    rng = random.Random(seed)
    rows = []
    for row in df.to_dict("records"):
        words = row["description"].split()
        for i, word in enumerate(words):
            if word.isascii() and len(word) > 4 and rng.random() < .10:
                words[i] = word[:2] + word[3] + word[2] + word[4:]
        body = " ".join(words)
        row["description"] = rng.choice([
            "urgent!! pls chk " + body.upper(), body[:52].lower(),
            body + ("\n\nFurther docs pending. Counsel requests early hearing." * 8),
            "FIR ref missing / " + body, "",
        ])
        # Mask secondary details. Losing decisive harm facts can make labels unidentifiable.
        if rng.random() < .45:
            row[rng.choice(["influence", "case_category"])] = ""
        rows.append(row)
    return pd.DataFrame(rows)


def reviewed(folder, categories):
    columns = FIELDS + ["description", "priority", "source_digest", "channel",
                        "region", "language", "model_priority", "status", "pii_checked", "split"]
    files = sorted(folder.glob("*.csv")) if folder else []
    if folder and not files:
        raise ValueError("No review batches found")
    if not files:
        return pd.DataFrame(columns=columns)
    df = pd.concat([read(f)[columns] for f in files], ignore_index=True).drop_duplicates()
    valid = (df.status.eq("resolved") & df.pii_checked.eq("yes")
             & df.priority.isin(TIERS) & df.model_priority.isin(TIERS)
             & df.source_digest.str.fullmatch("[a-f0-9]{64}")
             & df.split.isin(["train", "test"]))
    for field, options in zip(FIELDS, categories):
        valid &= df[field].isin([*options, ""])
    if not valid.all() or df.source_digest.duplicated().any():
        raise ValueError("Invalid or conflicting resolved review rows")
    return df


def encode(bundle, df):
    facts = bundle["ohe"].transform(df[FIELDS])
    terms = bundle["tfidf"].transform(df.description).toarray()
    return pd.DataFrame(np.hstack((facts, terms)), columns=bundle["feature_names"])


def metrics(bundle, df):
    labels = bundle["encoders"]["priority"]
    pred = labels.inverse_transform(bundle["model"].predict(encode(bundle, df)))
    matrix = confusion_matrix(df.priority, pred, labels=TIERS)
    return {
        "accuracy": float(np.mean(pred == df.priority)),
        "classes": classification_report(df.priority, pred, labels=TIERS,
                                         output_dict=True, zero_division=0),
        "actual_by_predicted": matrix.tolist(),
        "high_to_low": int(matrix[0, 2]),
        "high_to_medium": int(matrix[0, 1]),
    }


def severity_retry_audit(candidate, records):
    """Measure an offline second pass. Exclude generated severity and category hints."""
    from case_priority_system.scripts.inference_pipeline import fast_extract_features, tune_case_features

    excerpts = []
    suggestions = []
    for row in records.itertuples():
        marker = LEGAL_CATEGORY_TO_TEXT[row.case_category]
        if marker not in row.description:
            marker = scrub(marker)
        # Fail closed when the prefix cannot be reliably separated.
        excerpt = row.description.rpartition(marker)[2] if marker in row.description else ""
        excerpts.append(excerpt)
        proposal = ""
        if excerpt.strip():
            features = tune_case_features(fast_extract_features(excerpt, ""), excerpt)
            if features["severity"] in {"Major", "Fatal"}:
                proposal = features["severity"]
        suggestions.append(proposal)
    masked = records.assign(description=excerpts, severity="")
    retry = masked.assign(severity=suggestions)
    proposed = retry.severity.ne("")
    return {
        "usable_excerpts": sum(bool(t.strip()) for t in excerpts),
        "proposals": int(proposed.sum()),
        "severity_mismatches": int((proposed & retry.severity.ne(records.severity)).sum()),
        "unresolved": int((~proposed).sum()),
        "masked": metrics(candidate, masked),
        "retry_simulation": metrics(candidate, retry),
    }


def counts(df):
    return df.priority.value_counts().to_dict()


def balance(df):
    # Preserve every training example. Allocate extra draws preferentially to rare strata.
    groups = [df]
    target = max(counts(df).values())
    for _, tier in df.groupby("priority"):
        size = tier.groupby(STRATA).priority.transform("size")
        groups.append(tier.sample(target-len(tier), weights=1/np.sqrt(size),
                                  replace=True, random_state=42))
    return pd.concat(groups, ignore_index=True)


def partition(name):
    cases = historical(name, "judgment")
    membership = read(DATA / name).split
    if set(membership) != {"train", "test"} or cases.source_digest.duplicated().any():
        raise ValueError("Invalid historical partition: " + name)
    return cases[membership.eq("train")], cases[membership.eq("test")]


def run(out, feedback, expanded=False):
    baseline = pickle.loads(Path(MODEL_PATH).read_bytes())
    categories = baseline["ohe"].categories_
    benchmark = historical("real_high_court_benchmark.csv", "judgment")
    extra_train, fresh_test = partition("additional_judgments.csv")
    training = [historical("real_report_training_cases.csv", "legacy PDF"), extra_train]
    if expanded:
        expansion_train, expansion_test = partition("expanded_judgments.csv")
        training.append(expansion_train)
    real = pd.concat(training, ignore_index=True)
    reviews = reviewed(feedback, categories)
    human_test = reviews[reviews.split.eq("test")]
    human_train = reviews[reviews.split.eq("train")]

    # Test membership is permanent across review imports, even when a batch is edited.
    ledger = out / "review_splits.json"
    previous = json.loads(ledger.read_text()) if ledger.exists() else {}
    assignments = dict(zip(reviews.source_digest, reviews.split))
    if not previous.items() <= assignments.items():
        raise ValueError("Previously imported cases disappeared or changed split")
    external = historical("external_policy_holdout.csv", "judgment")
    holdouts = [benchmark, fresh_test, external, human_test]
    if expanded:
        holdouts.append(expansion_test)
    reserved = pd.concat(holdouts)
    if human_test.source_digest.isin(real.source_digest).any():
        raise ValueError("Human holdout includes a historical training source")
    protected = set(reserved.description.map(scrub)) - {""}
    if (human_train.source_digest.isin(reserved.source_digest).any()
            or human_train.description.map(scrub).isin(protected).any()):
        raise ValueError("Review training batch overlaps a holdout")
    real["description"] = real.description.map(scrub)
    real = real[~real.source_digest.isin(pd.concat([reserved, reviews]).source_digest)
                & ~real.description.isin(protected)].drop_duplicates("source_digest")
    real = real.drop_duplicates(["description", *FIELDS, "priority"])

    synthetic = enrich_synthetic_data(read(DATA / "synthetic_cases.csv").assign(case_category="General Civil"))
    synthetic = pd.concat([synthetic, load_constitutional_training_data()], ignore_index=True)
    synthetic["description"] = synthetic.description.map(scrub)
    synthetic = synthetic.assign(channel="template", language="Unknown", region="Synthetic")
    synthetic = synthetic[~synthetic.description.isin(protected)]
    synthetic = synthetic.drop_duplicates(["description", *FIELDS, "priority"])
    # Split template families by scrubbed text before generating variants.
    families = synthetic.description.drop_duplicates()
    _, withheld = train_test_split(families, test_size=.2, random_state=42)
    valid = synthetic[synthetic.description.isin(withheld)]
    synthetic = synthetic[~synthetic.description.isin(withheld)]
    edges = boundary_cases(categories)
    edge_train, edge_test = train_test_split(edges, test_size=.2, random_state=42,
                                             stratify=edges.priority)
    human_train = human_train.assign(description=human_train.description.map(scrub))
    base = pd.concat([synthetic, real, edge_train, human_train], ignore_index=True)
    disagreements = reviews[reviews.priority.ne(reviews.model_priority)]
    targeted = human_train[human_train.priority.ne(human_train.model_priority)]
    partial = base.sample(frac=.25, random_state=43).assign(severity="")
    train = balance(pd.concat([base, noisy(base, 33), partial, targeted], ignore_index=True))

    candidate = baseline.copy()
    # A missing severity must have a distinct bit from all four known severities.
    levels = [list(options) for options in categories]
    levels[2].append("")
    candidate["ohe"] = clone(baseline["ohe"]).set_params(categories=levels)
    candidate["ohe"].fit(train[FIELDS])
    candidate["tfidf"] = clone(baseline["tfidf"]).set_params(ngram_range=(1, 1))
    candidate["tfidf"].fit(train.description)
    candidate["feature_names"] = [*candidate["ohe"].get_feature_names_out(FIELDS),
                                  *candidate["tfidf"].get_feature_names_out()]
    candidate["model"] = clone(baseline["model"]).set_params(class_weight=None, max_depth=10)
    candidate["model"].fit(encode(candidate, train),
                            candidate["encoders"]["priority"].transform(train.priority))
    tests = {"real_policy": benchmark, "noisy_real_policy": noisy(benchmark, 91),
             "templates": valid, "boundary": edge_test, "noisy_boundary": noisy(edge_test, 81)}
    tests["additional_policy"] = fresh_test
    tests["external_policy"] = external
    tests["external_noisy_policy"] = noisy(external, 95)
    for missing in ["severity", "vulnerability"]:
        tests["missing_" + missing] = benchmark.assign(**{missing: ""})
    if expanded:
        tests["expansion_policy"] = expansion_test
        tests["expansion_noisy"] = noisy(expansion_test, 97)
        tests["expansion_missing_severity"] = expansion_test.assign(severity="")
    if len(human_test):
        tests["human"] = human_test
    report = {
        "severity_retry": {
            "benchmark": severity_retry_audit(candidate, benchmark),
            "external_scrubbed": severity_retry_audit(candidate, external),
        },
        "class_order": TIERS, "training": counts(base), "balanced": counts(train),
        "historical_training": counts(real), "review_training": counts(human_train),
        "review_holdout": counts(human_test), "review_disagreements": len(disagreements),
        "review_coverage": {k: pd.crosstab(human_train[k], human_train.priority).to_dict("index")
                            for k in STRATA} if len(human_train) else {},
        "historical_coverage": {k: pd.crosstab(real[k], real.priority).to_dict("index") for k in STRATA},
        "results": {k: {"current": metrics(baseline, d), "candidate": metrics(candidate, d)}
                    for k, d in tests.items()},
        "external_noisy_slices": {
            k: {name: metrics(candidate, tests["external_noisy_policy"].loc[d.index])
                for name, d in external.groupby(k)}
            for k in ["region", "case_category", "vulnerability"]
        },
        "real_policy_slices": {k: {name: metrics(candidate, d) for name, d in benchmark.groupby(k)}
                               for k in ["region", "case_category", "vulnerability"]},
    }
    if expanded:
        report["expansion_holdout"] = counts(expansion_test)
        report["expansion_training"] = counts(real[real.source_digest.isin(expansion_train.source_digest)])
    out.mkdir(parents=True, exist_ok=True)
    if feedback:
        pending = ledger.with_suffix(".tmp")
        pending.write_text(json.dumps(assignments), encoding="utf8")
        pending.replace(ledger)
    (out / "candidate.pkl").write_bytes(pickle.dumps(candidate))
    (out / "audit.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    if feedback:
        disagreements[["source_digest", "split", "priority", "model_priority"]].to_csv(
            out / "disagreements.csv", index=False)
    for name, results in report["results"].items():
        print(name, {k: (round(m["accuracy"], 4), m["high_to_medium"], m["high_to_low"])
                     for k, m in results.items()})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reviews", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--expanded", action="store_true", help="Include the frozen expansion partition")
    args = parser.parse_args()
    default_out = Path("case_priority_system/models/priority_candidate")
    if args.expanded:
        default_out /= "expanded"
    run(args.out or default_out, args.reviews, args.expanded)
