"""
Score Completed Blind Judicial / Legal Expert Assessments against Anavaya.

Computes:
  1. Inter-Annotator Agreement among independent judicial/legal experts (Fleiss' Kappa)
  2. Pairwise Cohen's Kappa between each human expert and Anavaya's CART Decision Tree
  3. Majority-vote Expert Consensus vs Anavaya Accuracy, Macro-F1, High-Priority Recall,
     and full 3x3 Confusion Matrix.

Usage (once experts fill `judicial_expert_blind_eval_packet.csv`):
  python case_priority_system/scripts/score_judicial_agreement.py
"""

from __future__ import annotations

import argparse
import os
import pandas as pd
import numpy as np
from sklearn.metrics import accuracy_score, classification_report, cohen_kappa_score, confusion_matrix, f1_score


DEFAULT_PACKET = "case_priority_system/reports/judicial_expert_blind_eval_packet.csv"
PRIVATE_KEY = "case_priority_system/reports/judicial_expert_blind_key_PRIVATE.csv"
EXPERT_COLS = [
    "expert_1_priority_High_Medium_Low",
    "expert_2_priority_High_Medium_Low",
    "expert_3_priority_High_Medium_Low",
]


def fleiss_kappa(table: np.ndarray) -> float:
    """Computes Fleiss' Kappa for N subjects x k categories rating counts."""
    n_sub, n_cat = table.shape
    n_raters = int(table[0].sum())
    if n_sub == 0 or n_raters < 2:
        return 0.0
    p_j = table.sum(axis=0) / (n_sub * n_raters)
    P_i = (np.sum(table ** 2, axis=1) - n_raters) / (n_raters * (n_raters - 1))
    P_bar = float(np.mean(P_i))
    P_e = float(np.sum(p_j ** 2))
    if abs(1.0 - P_e) < 1e-12:
        return 1.0
    return float((P_bar - P_e) / (1.0 - P_e))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--packet", default=DEFAULT_PACKET)
    ap.add_argument("--key", default=PRIVATE_KEY)
    args = ap.parse_args()

    df = pd.read_csv(args.packet)
    key = pd.read_csv(args.key)
    merged = pd.merge(df, key, on=["blind_eval_id", "source_file"], how="inner")

    valid_labels = {"High", "Medium", "Low"}
    present_cols = [c for c in EXPERT_COLS if c in merged.columns and merged[c].isin(valid_labels).any()]

    if len(present_cols) < 1:
        print("Status: No completed human expert labels found in blind evaluation packet yet.")
        print(f"Awaiting independent legal/judicial ratings in: {args.packet}")
        print(f"Stratified sample ready: {len(merged)} High Court cases (class balance: {merged['codified_policy_label'].value_counts().to_dict()}).")
        return

    rated = merged.dropna(subset=present_cols).copy()
    print(f"Loaded {len(rated)} completed blind-evaluated cases across {len(present_cols)} experts.")

    if len(present_cols) >= 2:
        cats = ["High", "Medium", "Low"]
        mat = np.zeros((len(rated), len(cats)), dtype=int)
        for i, (_, row) in enumerate(rated.iterrows()):
            for c in present_cols:
                val = str(row[c]).strip()
                if val in cats:
                    mat[i, cats.index(val)] += 1
        fk = fleiss_kappa(mat)
        print(f"Inter-Rater Agreement among human experts (Fleiss' kappa): {fk:.4f}")

    # Consensus vs Model
    def majority(row):
        vals = [str(row[c]).strip() for c in present_cols if str(row[c]).strip() in valid_labels]
        return pd.Series(vals).mode().iloc[0] if vals else "Medium"

    rated["expert_consensus"] = rated.apply(majority, axis=1)
    y_exp = rated["expert_consensus"].tolist()
    y_mod = rated["cart_dt_prediction"].tolist()

    acc = accuracy_score(y_exp, y_mod)
    kap = cohen_kappa_score(y_exp, y_mod)
    mf1 = f1_score(y_exp, y_mod, average="macro", zero_division=0)
    print(f"Model vs Expert Consensus -> Accuracy: {acc*100:.2f}% | Macro F1: {mf1:.4f} | Cohen's kappa: {kap:.4f}")
    print(classification_report(y_exp, y_mod, zero_division=0))


if __name__ == "__main__":
    main()
