"""Offline benchmark: pretrained ViT FER model vs. Anavaya FACS Action-Unit rules.

This is a strictly offline RESEARCH & EVALUATION script for mock-trial clips,
benchmark videos, and labeled facial-expression image sets (e.g. FER2013 / CK+).
It NEVER modifies production models, the FastAPI app, the CART Decision Tree,
Bail Intelligence, or live courtroom records.

Scientific scope:
  Both engines measure observable facial-expression patterns only — NOT internal
  feelings, stress, truthfulness, credibility, or guilt.

Usage (always run from repo root F:\\major_project):
    python case_priority_system/scripts/benchmark_fer_vs_facs.py --video path/to/clip.mp4
    python case_priority_system/scripts/benchmark_fer_vs_facs.py --video clip.mp4 --labels segments.csv
    python case_priority_system/scripts/benchmark_fer_vs_facs.py --image-dir path/to/fer_test_split
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import shlex
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

import cv2
import numpy as np
from PIL import Image
from sklearn.metrics import accuracy_score, cohen_kappa_score, confusion_matrix, f1_score

DEFAULT_MODEL_ID = "trpakov/vit-face-expression"
DEFAULT_TASK_PATH = "case_priority_system/static/mediapipe/face_landmarker.task"

FER_CLASSES = ["angry", "disgust", "fear", "happy", "neutral", "sad", "surprise"]
FACS_CLASSES = [
    "neutral",
    "smile_upward",
    "raised_surprise",
    "furrowed_stern",
    "downturned_somber",
    "compressed_tension",
    "nose_aversion",
]

# Explicit, transparent alignment between Chakshu's 6 deterministic FACS patterns
# and standard 7-class FER labels. `compressed_tension` (lip press AU23+24) has
# no direct FER2013 class and `fear` has no rule in the 6-pattern FACS baseline.
FACS_TO_FER_MAP: dict[str, str | None] = {
    "neutral": "neutral",
    "smile_upward": "happy",
    "raised_surprise": "surprise",
    "furrowed_stern": "angry",
    "downturned_somber": "sad",
    "nose_aversion": "disgust",
    "compressed_tension": None,
}

LABEL_SYNONYMS: dict[str, str] = {
    "anger": "angry",
    "angry": "angry",
    "mad": "angry",
    "stern": "angry",
    "disgust": "disgust",
    "disgusted": "disgust",
    "aversion": "disgust",
    "fear": "fear",
    "fearful": "fear",
    "scared": "fear",
    "afraid": "fear",
    "happy": "happy",
    "happiness": "happy",
    "joy": "happy",
    "smile": "happy",
    "neutral": "neutral",
    "calm": "neutral",
    "sad": "sad",
    "sadness": "sad",
    "somber": "sad",
    "sorrow": "sad",
    "surprise": "surprise",
    "surprised": "surprise",
    "shock": "surprise",
    "shocked": "surprise",
}

FACS_THRESHOLD = 22
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".avi", ".mkv"}

SCIENTIFIC_NOTICE = (
    "Offline research benchmark measuring observable facial-expression patterns only. "
    "Neither pretrained FER models nor FACS Action-Unit rules reliably determine internal "
    "emotion, stress, truthfulness, credibility, or guilt in judicial settings."
)


def normalize_label(raw: str | None) -> str:
    """Normalize common dataset/CSV emotion spellings to the 7 FER classes."""
    if not raw:
        return ""
    cleaned = str(raw).strip().lower().replace("-", "_").replace(" ", "_")
    return LABEL_SYNONYMS.get(cleaned, cleaned)


def _clamp01(value: float | int | None) -> float:
    try:
        v = float(value) if value is not None else 0.0
    except (TypeError, ValueError):
        return 0.0
    if not math.isfinite(v):
        return 0.0
    return max(0.0, min(1.0, v))


def _avg_pair(a: float | None, b: float | None) -> float:
    av = float(a) if isinstance(a, (int, float)) and math.isfinite(a) else 0.0
    bv = float(b) if isinstance(b, (int, float)) and math.isfinite(b) else 0.0
    return (av + bv) / 2.0


def compute_facs_raw_scores(blendshapes: dict[str, float]) -> dict[str, float] | None:
    """Mirror of `computeApparentExpressions()` in courtroom.js (unsmoothed 0-100)."""
    if not blendshapes or len(blendshapes) < 10:
        return None
    b = blendshapes
    return {
        "smile_upward": _clamp01(
            0.65 * _avg_pair(b.get("mouthSmileLeft"), b.get("mouthSmileRight"))
            + 0.35 * _avg_pair(b.get("cheekSquintLeft"), b.get("cheekSquintRight"))
        ) * 100.0,
        "raised_surprise": _clamp01(
            0.30 * float(b.get("browInnerUp") or 0.0)
            + 0.25 * _avg_pair(b.get("browOuterUpLeft"), b.get("browOuterUpRight"))
            + 0.25 * _avg_pair(b.get("eyeWideLeft"), b.get("eyeWideRight"))
            + 0.20 * float(b.get("jawOpen") or 0.0)
        ) * 100.0,
        "furrowed_stern": _clamp01(
            0.55 * _avg_pair(b.get("browDownLeft"), b.get("browDownRight"))
            + 0.25 * _avg_pair(b.get("eyeSquintLeft"), b.get("eyeSquintRight"))
            + 0.20 * _avg_pair(b.get("mouthPressLeft"), b.get("mouthPressRight"))
        ) * 100.0,
        "downturned_somber": _clamp01(
            0.50 * _avg_pair(b.get("mouthFrownLeft"), b.get("mouthFrownRight"))
            + 0.25 * float(b.get("browInnerUp") or 0.0)
            + 0.25 * _avg_pair(b.get("browDownLeft"), b.get("browDownRight"))
        ) * 100.0,
        "compressed_tension": _clamp01(
            0.50 * _avg_pair(b.get("mouthPressLeft"), b.get("mouthPressRight"))
            + 0.25 * float(b.get("mouthPucker") or 0.0)
            + 0.25 * _avg_pair(b.get("mouthRollUpper"), b.get("mouthRollLower"))
        ) * 100.0,
        "nose_aversion": _clamp01(
            0.65 * _avg_pair(b.get("noseSneerLeft"), b.get("noseSneerRight"))
            + 0.35 * _avg_pair(b.get("mouthUpperUpLeft"), b.get("mouthUpperUpRight"))
        ) * 100.0,
    }


class EmaSmoother:
    """Lightweight exponential moving average matching courtroom.js alpha=0.28."""

    def __init__(self, alpha: float = 0.28) -> None:
        self.alpha = alpha
        self.state: dict[str, float] = {}

    def reset(self) -> None:
        self.state.clear()

    def update(self, raw: dict[str, float]) -> dict[str, float]:
        smoothed: dict[str, float] = {}
        for k, v in raw.items():
            prev = self.state.get(k, v)
            nxt = prev + (v - prev) * self.alpha
            self.state[k] = nxt
            smoothed[k] = nxt
        return smoothed


def compute_facs_patterns(
    blendshapes: dict[str, float],
    *,
    threshold: int = FACS_THRESHOLD,
    smoother: EmaSmoother | None = None,
) -> dict[str, Any] | None:
    """Return deterministic FACS pattern strengths and aligned FER-equivalent label."""
    raw = compute_facs_raw_scores(blendshapes)
    if raw is None:
        return None
    values = smoother.update(raw) if smoother is not None else raw
    scores = {k: int(round(v)) for k, v in values.items()}

    dominant_key = "neutral"
    dominant_strength = 0
    for key, score in scores.items():
        if score >= threshold and score > dominant_strength:
            dominant_strength = score
            dominant_key = key

    return {
        "scores": scores,
        "dominant_key": dominant_key,
        "dominant_strength": dominant_strength,
        "aligned_fer_label": FACS_TO_FER_MAP.get(dominant_key),
    }


def crop_face_from_landmarks(
    rgb_frame: np.ndarray,
    landmarks: list[Any],
    margin: float = 0.25,
) -> np.ndarray:
    """Square-padded crop around normalized MediaPipe face landmarks."""
    h, w = rgb_frame.shape[:2]
    xs = [float(getattr(pt, "x", pt["x"])) * w for pt in landmarks]
    ys = [float(getattr(pt, "y", pt["y"])) * h for pt in landmarks]
    x0, x1 = min(xs), max(xs)
    y0, y1 = min(ys), max(ys)
    side = max(x1 - x0, y1 - y0) * (1.0 + margin * 2.0)
    cx = (x0 + x1) / 2.0
    cy = (y0 + y1) / 2.0
    left = max(0, int(round(cx - side / 2.0)))
    top = max(0, int(round(cy - side / 2.0)))
    right = min(w, int(round(cx + side / 2.0)))
    bottom = min(h, int(round(cy + side / 2.0)))
    if right <= left or bottom <= top:
        return rgb_frame
    return rgb_frame[top:bottom, left:right]


def crop_face_haar(
    rgb_frame: np.ndarray,
    detector: cv2.CascadeClassifier,
    margin: float = 0.25,
) -> tuple[int, np.ndarray | None]:
    """Fallback Haar face detector returning (face_count, cropped_rgb_or_None)."""
    gray = cv2.cvtColor(rgb_frame, cv2.COLOR_RGB2GRAY)
    faces = detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(36, 36))
    count = int(len(faces))
    if count != 1:
        return count, None
    x, y, fw, fh = (int(v) for v in faces[0])
    h, w = rgb_frame.shape[:2]
    pad_x = int(round(fw * margin))
    pad_y = int(round(fh * margin))
    left = max(0, x - pad_x)
    top = max(0, y - pad_y)
    right = min(w, x + fw + pad_x)
    bottom = min(h, y + fh + pad_y)
    return 1, rgb_frame[top:bottom, left:right]


def load_ground_truth_segments(csv_path: str | Path) -> list[dict[str, Any]]:
    """Load segment labels (`start_sec,end_sec,label`) or image labels (`file,label`)."""
    rows: list[dict[str, Any]] = []
    with Path(csv_path).open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        for item in reader:
            label = normalize_label(item.get("label"))
            if not label:
                continue
            if "start_sec" in item and "end_sec" in item and item["start_sec"] not in ("", None):
                rows.append(
                    {
                        "kind": "segment",
                        "source": (item.get("source") or item.get("file") or "").strip(),
                        "start_sec": float(item["start_sec"]),
                        "end_sec": float(item["end_sec"]),
                        "label": label,
                    }
                )
            elif "file" in item and item["file"]:
                rows.append(
                    {
                        "kind": "file",
                        "file": item["file"].strip(),
                        "label": label,
                    }
                )
    return rows


def label_for_timestamp(
    segments: list[dict[str, Any]],
    t_sec: float,
    source_name: str = "",
) -> str | None:
    for seg in segments:
        if seg.get("kind") != "segment":
            continue
        seg_source = seg.get("source") or ""
        if seg_source and source_name and Path(seg_source).name != Path(source_name).name:
            continue
        if seg["start_sec"] <= t_sec <= seg["end_sec"]:
            return str(seg["label"])
    return None


def iter_video_samples(
    video_path: Path,
    *,
    sample_fps: float = 2.0,
    max_frames: int = 300,
) -> Iterator[tuple[int, float, np.ndarray]]:
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video file: {video_path}")
    try:
        native_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if not math.isfinite(native_fps) or native_fps <= 0:
            native_fps = 25.0
        step = max(1, int(round(native_fps / max(0.1, sample_fps))))
        frame_idx = 0
        yielded = 0
        while yielded < max_frames:
            ok, bgr = cap.read()
            if not ok:
                break
            if frame_idx % step == 0:
                rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
                yield frame_idx, round(frame_idx / native_fps, 3), rgb
                yielded += 1
            frame_idx += 1
    finally:
        cap.release()


def iter_image_samples(
    image_dir: Path,
    *,
    labels: list[dict[str, Any]] | None = None,
    max_frames: int = 500,
) -> Iterator[tuple[str, str, np.ndarray]]:
    file_labels = {
        Path(entry["file"]).name: str(entry["label"])
        for entry in (labels or [])
        if entry.get("kind") == "file"
    }
    count = 0
    for path in sorted(image_dir.rglob("*")):
        if count >= max_frames:
            break
        if not path.is_file() or path.suffix.lower() not in IMAGE_EXTENSIONS:
            continue
        bgr = cv2.imread(str(path))
        if bgr is None:
            continue
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        gt = file_labels.get(path.name)
        if not gt and path.parent != image_dir:
            candidate = normalize_label(path.parent.name)
            if candidate in FER_CLASSES:
                gt = candidate
        yield str(path.relative_to(image_dir)), gt or "", rgb
        count += 1


class MediaPipeFacsRunner:
    """Runs local `face_landmarker.task` with blendshapes enabled."""

    def __init__(self, task_path: Path) -> None:
        if not task_path.exists():
            raise FileNotFoundError(f"MediaPipe FaceLandmarker model not found: {task_path}")
        import mediapipe as mp
        from mediapipe.tasks import python as mp_python
        from mediapipe.tasks.python import vision

        self._mp = mp
        options = vision.FaceLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(task_path)),
            running_mode=vision.RunningMode.IMAGE,
            output_face_blendshapes=True,
            output_facial_transformation_matrixes=False,
            num_faces=2,
        )
        try:
            self._landmarker = vision.FaceLandmarker.create_from_options(options)
        except Exception as exc:
            hint = (
                "MediaPipe FaceLandmarker failed to initialize. In this Python environment, "
                "newer protobuf versions (e.g. protobuf 5+/7+) break MediaPipe's C++ bindings. "
                "Run inside a dedicated venv with `pip install \"protobuf<5\"`, or pass `--no-facs` "
                "to run the pretrained ViT FER model standalone with OpenCV Haar face crops."
            )
            raise RuntimeError(f"{hint} Original error: {exc}") from exc

    def detect(self, rgb_frame: np.ndarray) -> tuple[int, list[Any] | None, dict[str, float], float]:
        t0 = time.perf_counter()
        mp_image = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb_frame))
        res = self._landmarker.detect(mp_image)
        latency_ms = (time.perf_counter() - t0) * 1000.0
        count = len(res.face_landmarks or [])
        if count != 1:
            return count, None, {}, latency_ms
        blend: dict[str, float] = {}
        if res.face_blendshapes and res.face_blendshapes[0]:
            for cat in res.face_blendshapes[0]:
                blend[str(cat.category_name)] = float(cat.score)
        return 1, list(res.face_landmarks[0]), blend, latency_ms

    def close(self) -> None:
        if getattr(self, "_landmarker", None) is not None:
            self._landmarker.close()
            self._landmarker = None


class HfFerRunner:
    """Lazy wrapper around a real Hugging Face image-classification FER model."""

    def __init__(self, model_id: str = DEFAULT_MODEL_ID, device: str = "auto") -> None:
        try:
            import torch
            from transformers import AutoImageProcessor, AutoModelForImageClassification
        except ModuleNotFoundError as exc:
            hint = (
                "Install missing dependency before running the pretrained FER model: "
                "`pip install httpx` (required by huggingface_hub/transformers)."
                if "httpx" in str(exc)
                else f"Missing dependency for pretrained FER model: {exc}"
            )
            raise RuntimeError(hint) from exc

        self._torch = torch
        if device == "auto":
            self.device = "cuda" if torch.cuda.is_available() else "cpu"
        else:
            self.device = device
        self.model_id = model_id
        self._processor = AutoImageProcessor.from_pretrained(model_id)
        self._model = AutoModelForImageClassification.from_pretrained(model_id).to(self.device)
        self._model.eval()
        self._id2label = {
            int(k): normalize_label(v) for k, v in self._model.config.id2label.items()
        }

    def predict(self, rgb_crop: np.ndarray) -> tuple[str, float, dict[str, float], float]:
        pil_img = Image.fromarray(rgb_crop)
        inputs = self._processor(images=pil_img, return_tensors="pt")
        inputs = {k: v.to(self.device) for k, v in inputs.items()}
        if self.device == "cuda":
            self._torch.cuda.synchronize()
        t0 = time.perf_counter()
        with self._torch.no_grad():
            logits = self._model(**inputs).logits
            probs = self._torch.softmax(logits, dim=-1)[0].detach().cpu().numpy()
        if self.device == "cuda":
            self._torch.cuda.synchronize()
        latency_ms = (time.perf_counter() - t0) * 1000.0
        scores = {
            self._id2label.get(i, str(i)): round(float(p), 4)
            for i, p in enumerate(probs)
        }
        best_idx = int(np.argmax(probs))
        return self._id2label.get(best_idx, str(best_idx)), round(float(probs[best_idx]), 4), scores, latency_ms


def _latency_stats(values: list[float]) -> dict[str, float | None]:
    clean = sorted(float(v) for v in values if v is not None and math.isfinite(v))
    if not clean:
        return {"count": 0, "mean": None, "p50": None, "p95": None, "max": None}
    arr = np.array(clean, dtype=float)
    return {
        "count": int(arr.size),
        "mean": round(float(np.mean(arr)), 2),
        "p50": round(float(np.percentile(arr, 50)), 2),
        "p95": round(float(np.percentile(arr, 95)), 2),
        "max": round(float(np.max(arr)), 2),
    }


def _eval_against_ground_truth(y_true: list[str], y_pred: list[str]) -> dict[str, Any] | None:
    if not y_true or len(y_true) != len(y_pred):
        return None
    present = sorted(set(y_true) | set(y_pred))
    cm = confusion_matrix(y_true, y_pred, labels=present)
    per_class: dict[str, dict[str, Any]] = {}
    for idx, cls in enumerate(present):
        tp = int(cm[idx, idx])
        fp = int(cm[:, idx].sum() - tp)
        fn = int(cm[idx, :].sum() - tp)
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        per_class[cls] = {
            "support": int(cm[idx, :].sum()),
            "precision": round(prec, 3),
            "recall": round(rec, 3),
            "f1": round(f1, 3),
        }
    kappa = None
    if len(set(y_true)) > 1 or len(set(y_pred)) > 1:
        val = float(cohen_kappa_score(y_true, y_pred))
        kappa = round(val, 3) if math.isfinite(val) else None
    return {
        "n": len(y_true),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "macro_f1": round(float(f1_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "cohen_kappa": kappa,
        "labels": present,
        "confusion_matrix": cm.tolist(),
        "per_class": per_class,
    }


def compute_benchmark_metrics(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute honest tracking, agreement, latency, and optional GT metrics."""
    total = len(rows)
    single_face = sum(1 for r in rows if r.get("face_count") == 1)
    no_face = sum(1 for r in rows if r.get("face_count") == 0)
    multi_face = sum(1 for r in rows if (r.get("face_count") or 0) > 1)

    fer_lat = [float(r["fer_latency_ms"]) for r in rows if r.get("fer_latency_ms") is not None]
    facs_lat = [float(r["facs_latency_ms"]) for r in rows if r.get("facs_latency_ms") is not None]

    fer_dist = dict(Counter(r["fer_label"] for r in rows if r.get("fer_label")))
    facs_dist = dict(Counter(r["facs_label"] for r in rows if r.get("facs_label")))
    facs_aligned_dist = dict(Counter(r["facs_aligned_fer"] for r in rows if r.get("facs_aligned_fer")))

    paired_fer: list[str] = []
    paired_facs: list[str] = []
    unmapped_tension = 0
    fer_fear = 0
    failure_cases: list[dict[str, Any]] = []

    gt_fer_true, gt_fer_pred = [], []
    gt_facs_true, gt_facs_pred = [], []

    for r in rows:
        fc = r.get("face_count")
        item_ref = r.get("source") or ""
        ts = r.get("timestamp_sec")
        if fc == 0 and len(failure_cases) < 40:
            failure_cases.append({"source": item_ref, "timestamp_sec": ts, "reason": "no_face"})
        elif isinstance(fc, int) and fc > 1 and len(failure_cases) < 40:
            failure_cases.append({"source": item_ref, "timestamp_sec": ts, "reason": f"multi_face ({fc})"})

        if r.get("fer_label") == "fear":
            fer_fear += 1
        if r.get("facs_label") == "compressed_tension":
            unmapped_tension += 1

        fl = r.get("fer_label") or ""
        al = r.get("facs_aligned_fer") or ""
        if fc == 1 and fl and al:
            paired_fer.append(fl)
            paired_facs.append(al)
            if fl != al and len(failure_cases) < 40:
                failure_cases.append(
                    {
                        "source": item_ref,
                        "timestamp_sec": ts,
                        "reason": "fer_facs_disagreement",
                        "fer_label": fl,
                        "facs_label": r.get("facs_label"),
                        "fer_confidence": r.get("fer_confidence"),
                    }
                )

        gt = r.get("ground_truth") or ""
        if gt and fc == 1:
            if fl:
                gt_fer_true.append(gt)
                gt_fer_pred.append(fl)
                if fl != gt and len(failure_cases) < 40:
                    failure_cases.append(
                        {"source": item_ref, "timestamp_sec": ts, "reason": "gt_error_fer", "ground_truth": gt, "pred": fl}
                    )
            if al:
                gt_facs_true.append(gt)
                gt_facs_pred.append(al)

    cross_labels = sorted(set(FER_CLASSES) | set(paired_fer) | set(paired_facs))
    agreement_pct = None
    kappa = None
    cross_tab: list[list[int]] = []
    if paired_fer:
        matches = sum(1 for a, b in zip(paired_fer, paired_facs) if a == b)
        agreement_pct = round((matches / len(paired_fer)) * 100.0, 2)
        if len(set(paired_fer)) > 1 or len(set(paired_facs)) > 1:
            k_val = float(cohen_kappa_score(paired_fer, paired_facs))
            kappa = round(k_val, 3) if math.isfinite(k_val) else None
        cross_tab = confusion_matrix(paired_fer, paired_facs, labels=cross_labels).tolist()

    return {
        "total_samples": total,
        "single_face_samples": single_face,
        "no_face_samples": no_face,
        "multi_face_samples": multi_face,
        "tracking_uptime_pct": round((single_face / total) * 100.0, 2) if total else 0.0,
        "latency_ms": {
            "fer_vit": _latency_stats(fer_lat),
            "facs_mediapipe": _latency_stats(facs_lat),
        },
        "distributions": {
            "fer_vit": fer_dist,
            "facs_raw": facs_dist,
            "facs_aligned_to_fer": facs_aligned_dist,
        },
        "fer_vs_facs": {
            "compared_samples": len(paired_fer),
            "raw_agreement_pct": agreement_pct,
            "cohen_kappa": kappa,
            "unmapped_facs_tension_samples": unmapped_tension,
            "fer_fear_samples_unmapped_by_facs": fer_fear,
            "labels": cross_labels,
            "cross_tab_fer_rows_facs_cols": cross_tab,
        },
        "ground_truth_eval": {
            "fer_vit": _eval_against_ground_truth(gt_fer_true, gt_fer_pred),
            "facs_rules": _eval_against_ground_truth(gt_facs_true, gt_facs_pred),
        },
        "failure_cases_preview": failure_cases,
    }


def write_frames_csv(rows: list[dict[str, Any]], path: Path) -> None:
    if not rows:
        return
    base_cols = [
        "source", "timestamp_sec", "face_count", "ground_truth",
        "fer_label", "fer_confidence", "fer_latency_ms",
        "facs_label", "facs_aligned_fer", "facs_strength", "facs_latency_ms",
        "agreement", "jaw_open", "brow_raise", "lip_press",
    ]
    extra_cols = sorted({k for r in rows for k in r.keys()} - set(base_cols))
    headers = base_cols + extra_cols
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=headers, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def render_charts(rows: list[dict[str, Any]], summary: dict[str, Any], output_dir: Path) -> list[str]:
    """Render 3 publication-quality dark charcoal & gold matplotlib PNG charts."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    bg = "#141311"
    surface = "#1E1C18"
    fg = "#F0EDE7"
    muted = "#A7A198"
    gold = "#D4AA53"
    cyan = "#4FC3D9"
    red = "#E85D68"

    plt.rcParams.update({
        "figure.facecolor": bg,
        "axes.facecolor": surface,
        "axes.edgecolor": "#3A342C",
        "axes.labelcolor": fg,
        "text.color": fg,
        "xtick.color": muted,
        "ytick.color": muted,
        "grid.color": "#2E2A24",
    })

    created: list[str] = []

    # 1. Cross-agreement heatmap (+ optional ground-truth confusion matrices)
    fvf = summary["fer_vs_facs"]
    gt_fer = summary["ground_truth_eval"]["fer_vit"]
    gt_facs = summary["ground_truth_eval"]["facs_rules"]
    panels = []
    if fvf["cross_tab_fer_rows_facs_cols"]:
        panels.append(("FER ViT vs. FACS Rules", fvf["labels"], np.array(fvf["cross_tab_fer_rows_facs_cols"]), "FER label", "FACS aligned"))
    if gt_fer:
        panels.append((f"FER ViT vs. GT (acc={gt_fer['accuracy']*100:.1f}%)", gt_fer["labels"], np.array(gt_fer["confusion_matrix"]), "True", "Predicted"))
    if gt_facs:
        panels.append((f"FACS vs. GT (acc={gt_facs['accuracy']*100:.1f}%)", gt_facs["labels"], np.array(gt_facs["confusion_matrix"]), "True", "Predicted"))

    if panels:
        fig, axes = plt.subplots(1, len(panels), figsize=(6.2 * len(panels), 5.2), squeeze=False)
        for ax, (title, labels, mat, ylabel, xlabel) in zip(axes[0], panels):
            im = ax.imshow(mat, cmap="YlOrBr", aspect="auto")
            ax.set_title(title, fontsize=11, fontweight="bold", color=fg, pad=10)
            ax.set_xticks(range(len(labels)))
            ax.set_yticks(range(len(labels)))
            ax.set_xticklabels(labels, rotation=35, ha="right", fontsize=8)
            ax.set_yticklabels(labels, fontsize=8)
            ax.set_xlabel(xlabel, fontsize=9)
            ax.set_ylabel(ylabel, fontsize=9)
            vmax = max(1, int(mat.max()))
            for r_i in range(mat.shape[0]):
                for c_i in range(mat.shape[1]):
                    val = int(mat[r_i, c_i])
                    ax.text(
                        c_i, r_i, str(val), ha="center", va="center", fontsize=8,
                        color="#121110" if val > vmax * 0.55 else fg,
                    )
            fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
        fig.tight_layout()
        out_path = output_dir / "agreement_matrix.png"
        fig.savefig(out_path, dpi=180)
        plt.close(fig)
        created.append(out_path.name)

    # 2. Timeline comparison (only for timestamped video samples)
    vid_rows = [r for r in rows if r.get("timestamp_sec") not in (None, "") and r.get("face_count") == 1]
    if len(vid_rows) >= 2:
        ts = [float(r["timestamp_sec"]) for r in vid_rows]
        fer_idx = [FER_CLASSES.index(r["fer_label"]) if r.get("fer_label") in FER_CLASSES else -1 for r in vid_rows]
        facs_idx = [FER_CLASSES.index(r["facs_aligned_fer"]) if r.get("facs_aligned_fer") in FER_CLASSES else -1 for r in vid_rows]
        fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(10.5, 5.4), sharex=True, gridspec_kw={"height_ratios": [1.35, 1]})
        ax1.step(ts, fer_idx, where="post", color=cyan, linewidth=1.8, label="Pretrained ViT FER")
        ax1.scatter(ts, facs_idx, color=gold, s=18, alpha=0.85, label="Anavaya FACS rules", zorder=4)
        ax1.set_yticks(range(len(FER_CLASSES)))
        ax1.set_yticklabels(FER_CLASSES, fontsize=8)
        ax1.set_ylim(-0.6, len(FER_CLASSES) - 0.4)
        ax1.grid(True, axis="y", linestyle="--", alpha=0.4)
        ax1.set_title("Expression Pattern Timeline: Pretrained ViT FER vs. FACS Rules", fontsize=11, fontweight="bold")
        ax1.legend(loc="upper right", frameon=False, fontsize=8)

        fer_conf = [(float(r["fer_confidence"]) * 100.0) if r.get("fer_confidence") is not None else np.nan for r in vid_rows]
        facs_str = [float(r["facs_strength"]) if r.get("facs_strength") is not None else np.nan for r in vid_rows]
        ax2.plot(ts, fer_conf, color=cyan, linewidth=1.3, label="FER confidence (0-100)")
        ax2.plot(ts, facs_str, color=gold, linewidth=1.3, label="FACS pattern strength (0-100)")
        ax2.set_ylabel("Score")
        ax2.set_xlabel("Video timestamp (seconds)")
        ax2.set_ylim(0, 105)
        ax2.grid(True, linestyle="--", alpha=0.35)
        ax2.legend(loc="upper right", frameon=False, fontsize=8)
        fig.tight_layout()
        out_path = output_dir / "comparison_timeline.png"
        fig.savefig(out_path, dpi=180)
        plt.close(fig)
        created.append(out_path.name)

    # 3. Latency distribution
    fer_lat = [float(r["fer_latency_ms"]) for r in rows if r.get("fer_latency_ms") is not None]
    facs_lat = [float(r["facs_latency_ms"]) for r in rows if r.get("facs_latency_ms") is not None]
    if fer_lat or facs_lat:
        fig, ax = plt.subplots(figsize=(7.2, 4.2))
        if fer_lat:
            ax.hist(fer_lat, bins=24, alpha=0.68, color=cyan, label=f"ViT FER (mean {np.mean(fer_lat):.1f} ms)")
        if facs_lat:
            ax.hist(facs_lat, bins=24, alpha=0.72, color=gold, label=f"MediaPipe FACS (mean {np.mean(facs_lat):.1f} ms)")
        ax.set_xlabel("Per-frame inference latency (ms)")
        ax.set_ylabel("Sample count")
        ax.set_title("Inference Latency Distribution (Offline Benchmark)", fontsize=11, fontweight="bold")
        ax.axvline(33.3, color=red, linestyle="--", linewidth=1, label="30 FPS budget (33.3 ms)")
        ax.grid(True, axis="y", linestyle="--", alpha=0.35)
        ax.legend(frameon=False, fontsize=8)
        fig.tight_layout()
        out_path = output_dir / "latency_distribution.png"
        fig.savefig(out_path, dpi=180)
        plt.close(fig)
        created.append(out_path.name)

    return created


def write_report_markdown(
    summary: dict[str, Any],
    charts: list[str],
    output_dir: Path,
    command_line: str,
) -> Path:
    meta = summary["metadata"]
    fvf = summary["fer_vs_facs"]
    lat_fer = summary["latency_ms"]["fer_vit"]
    lat_facs = summary["latency_ms"]["facs_mediapipe"]
    gt_fer = summary["ground_truth_eval"]["fer_vit"]
    gt_facs = summary["ground_truth_eval"]["facs_rules"]

    lines = [
        "# Anavaya Chakshu — Offline FER vs. FACS Benchmark Report",
        "",
        f"> **Scientific notice:** {SCIENTIFIC_NOTICE}",
        "",
        "## Run Configuration",
        "",
        f"- **Generated (UTC):** {meta['generated_at']}",
        f"- **Pretrained FER model:** `{meta.get('model_id') or 'disabled'}` (device: `{meta.get('device') or 'n/a'}`)",
        f"- **MediaPipe task model:** `{meta.get('task_path') or 'disabled'}`",
        f"- **Inputs:** {', '.join(meta['inputs'])}",
        f"- **Command:** `{command_line}`",
        "",
        "## Tracking & Latency Summary",
        "",
        "| Metric | Value |",
        "|---|---|",
        f"| Total sampled frames/images | {summary['total_samples']} |",
        f"| Single-face tracked | {summary['single_face_samples']} ({summary['tracking_uptime_pct']}%) |",
        f"| No face detected | {summary['no_face_samples']} |",
        f"| Multiple faces (ambiguous / cuts) | {summary['multi_face_samples']} |",
        f"| ViT FER latency (mean / p95 ms) | {lat_fer['mean']} / {lat_fer['p95']} |",
        f"| MediaPipe FACS latency (mean / p95 ms) | {lat_facs['mean']} / {lat_facs['p95']} |",
        "",
        "## Cross-Engine Agreement (Single-Face Aligned Samples)",
        "",
        f"- **Compared samples:** {fvf['compared_samples']}",
        f"- **Raw agreement:** {fvf['raw_agreement_pct']}%",
        f"- **Cohen's kappa:** {fvf['cohen_kappa']}",
        f"- **FER `fear` predictions (unmapped by 6-rule FACS baseline):** {fvf['fer_fear_samples_unmapped_by_facs']}",
        f"- **FACS `compressed_tension` (lip press AU23+24, unmapped by FER2013):** {fvf['unmapped_facs_tension_samples']}",
        "",
    ]

    if gt_fer or gt_facs:
        lines += [
            "## Ground-Truth Evaluation",
            "",
            "| Engine | N | Accuracy | Macro-F1 | Cohen's Kappa |",
            "|---|---|---|---|---|",
        ]
        if gt_fer:
            lines.append(f"| Pretrained ViT FER | {gt_fer['n']} | {gt_fer['accuracy']*100:.2f}% | {gt_fer['macro_f1']:.3f} | {gt_fer['cohen_kappa']} |")
        if gt_facs:
            lines.append(f"| Anavaya FACS Rules | {gt_facs['n']} | {gt_facs['accuracy']*100:.2f}% | {gt_facs['macro_f1']:.3f} | {gt_facs['cohen_kappa']} |")
        lines.append("")
    else:
        lines += [
            "## Ground-Truth Evaluation",
            "",
            "No ground-truth labels were provided (`--labels` or class subfolders), so accuracy/F1 are intentionally omitted.",
            "",
        ]

    if charts:
        lines += ["## Generated Charts", ""]
        for name in charts:
            lines.append(f"- `{name}`")
        lines.append("")

    lines += [
        "## Judicial & Scientific Limitations",
        "",
        "- Facial expression models classify **visual muscle patterns**, never internal emotional truth, deception, or guilt.",
        "- Concentration, eyewear, beards, lighting, side angles, and camera cuts frequently produce false positives.",
        "- Real-world FER2013 ViT accuracy is substantially lower than studio posed datasets and degrades further on courtroom angles.",
        "- These outputs are strictly offline evaluation artifacts and must never influence CART case priority or Bail Intelligence.",
        "",
    ]

    out_path = output_dir / "report.md"
    out_path.write_text("\n".join(lines), encoding="utf-8")
    return out_path


def _process_single_frame(
    *,
    source: str,
    timestamp_sec: float | None,
    ground_truth: str,
    rgb_frame: np.ndarray,
    facs_runner: MediaPipeFacsRunner | None,
    fer_runner: HfFerRunner | None,
    haar_detector: cv2.CascadeClassifier,
    smoother: EmaSmoother | None,
) -> dict[str, Any]:
    row: dict[str, Any] = {
        "source": source,
        "timestamp_sec": timestamp_sec if timestamp_sec is not None else "",
        "face_count": 0,
        "ground_truth": ground_truth,
        "fer_label": "",
        "fer_confidence": None,
        "fer_latency_ms": None,
        "facs_label": "",
        "facs_aligned_fer": "",
        "facs_strength": None,
        "facs_latency_ms": None,
        "agreement": "",
        "jaw_open": None,
        "brow_raise": None,
        "lip_press": None,
    }

    crop: np.ndarray | None = None
    if facs_runner is not None:
        fc, landmarks, blend, facs_ms = facs_runner.detect(rgb_frame)
        row["face_count"] = fc
        row["facs_latency_ms"] = round(facs_ms, 2)
        if fc == 1 and landmarks is not None:
            crop = crop_face_from_landmarks(rgb_frame, landmarks)
            row["jaw_open"] = round(float(blend.get("jawOpen", 0.0)), 3)
            row["brow_raise"] = round(
                float(
                    max(
                        blend.get("browInnerUp", 0.0),
                        _avg_pair(blend.get("browOuterUpLeft"), blend.get("browOuterUpRight")),
                    )
                ),
                3,
            )
            row["lip_press"] = round(_avg_pair(blend.get("mouthPressLeft"), blend.get("mouthPressRight")), 3)
            facs_out = compute_facs_patterns(blend, smoother=smoother)
            if facs_out:
                row["facs_label"] = facs_out["dominant_key"]
                row["facs_aligned_fer"] = facs_out["aligned_fer_label"] or ""
                row["facs_strength"] = facs_out["dominant_strength"]
                for k, v in facs_out["scores"].items():
                    row[f"facs_{k}"] = v
    else:
        fc, crop = crop_face_haar(rgb_frame, haar_detector)
        row["face_count"] = fc

    if fer_runner is not None and row["face_count"] == 1 and crop is not None:
        fer_label, fer_conf, fer_scores, fer_ms = fer_runner.predict(crop)
        row["fer_label"] = fer_label
        row["fer_confidence"] = fer_conf
        row["fer_latency_ms"] = round(fer_ms, 2)
        for k, v in fer_scores.items():
            row[f"fer_{k}"] = v

    if row["fer_label"] and row["facs_aligned_fer"]:
        row["agreement"] = row["fer_label"] == row["facs_aligned_fer"]

    return row


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Offline benchmark comparing a pretrained ViT FER model against Anavaya FACS rules."
    )
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--video", type=Path, help="Single video clip (.mp4, .webm, etc.).")
    src.add_argument("--video-dir", type=Path, help="Directory of video clips.")
    src.add_argument("--image-dir", type=Path, help="Directory of face images (supports <label>/*.jpg subfolders).")
    parser.add_argument("--labels", type=Path, default=None, help="Optional CSV with ground-truth labels.")
    parser.add_argument("--sample-fps", type=float, default=2.0, help="Frames sampled per second for video inputs.")
    parser.add_argument("--max-frames", type=int, default=300, help="Maximum frames/images processed per input.")
    parser.add_argument("--model", type=str, default=DEFAULT_MODEL_ID, help="Hugging Face FER model ID.")
    parser.add_argument("--task-path", type=Path, default=Path(DEFAULT_TASK_PATH), help="Path to face_landmarker.task.")
    parser.add_argument("--device", choices=["auto", "cpu", "cuda"], default="auto")
    parser.add_argument("--no-fer", action="store_true", help="Skip Hugging Face FER model (FACS-only run).")
    parser.add_argument("--no-facs", action="store_true", help="Skip MediaPipe FACS engine (FER-only with Haar crop).")
    parser.add_argument("--no-charts", action="store_true", help="Skip matplotlib PNG chart generation.")
    parser.add_argument("--output-dir", type=Path, default=None, help="Output folder for CSV/JSON/MD/PNG artifacts.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.no_fer and args.no_facs:
        print("Error: cannot pass both --no-fer and --no-facs.", file=sys.stderr)
        return 2

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    output_dir = args.output_dir or Path("case_priority_system/reports") / f"fer_benchmark_{stamp}"
    output_dir.mkdir(parents=True, exist_ok=True)

    labels = load_ground_truth_segments(args.labels) if args.labels else []
    haar_detector = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    facs_runner = None if args.no_facs else MediaPipeFacsRunner(args.task_path)
    fer_runner = None if args.no_fer else HfFerRunner(model_id=args.model, device=args.device)

    rows: list[dict[str, Any]] = []
    inputs_desc: list[str] = []
    try:
        if args.video or args.video_dir:
            videos = [args.video] if args.video else sorted(
                p for p in args.video_dir.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_EXTENSIONS
            )
            if not videos:
                print("Error: no video files found.", file=sys.stderr)
                return 1
            for vp in videos:
                inputs_desc.append(str(vp))
                smoother = EmaSmoother(alpha=0.28)
                print(f"[benchmark] Processing video: {vp} (sample_fps={args.sample_fps}, max_frames={args.max_frames})")
                for _, t_sec, rgb in iter_video_samples(vp, sample_fps=args.sample_fps, max_frames=args.max_frames):
                    gt = label_for_timestamp(labels, t_sec, vp.name) or ""
                    rows.append(
                        _process_single_frame(
                            source=vp.name,
                            timestamp_sec=t_sec,
                            ground_truth=gt,
                            rgb_frame=rgb,
                            facs_runner=facs_runner,
                            fer_runner=fer_runner,
                            haar_detector=haar_detector,
                            smoother=smoother,
                        )
                    )
        else:
            inputs_desc.append(str(args.image_dir))
            print(f"[benchmark] Processing image dir: {args.image_dir} (max_frames={args.max_frames})")
            for rel_name, gt, rgb in iter_image_samples(args.image_dir, labels=labels, max_frames=args.max_frames):
                rows.append(
                    _process_single_frame(
                        source=rel_name,
                        timestamp_sec=None,
                        ground_truth=gt,
                        rgb_frame=rgb,
                        facs_runner=facs_runner,
                        fer_runner=fer_runner,
                        haar_detector=haar_detector,
                        smoother=None,
                    )
                )
    finally:
        if facs_runner is not None:
            facs_runner.close()

    summary = compute_benchmark_metrics(rows)
    summary["schema"] = "anavaya.fer_vs_facs_benchmark.v1"
    summary["notice"] = SCIENTIFIC_NOTICE
    summary["metadata"] = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "model_id": None if args.no_fer else args.model,
        "device": None if fer_runner is None else fer_runner.device,
        "task_path": None if args.no_facs else str(args.task_path),
        "sample_fps": args.sample_fps,
        "max_frames": args.max_frames,
        "inputs": inputs_desc,
    }

    write_frames_csv(rows, output_dir / "frames.csv")
    (output_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    charts = [] if args.no_charts else render_charts(rows, summary, output_dir)
    cmd = "python " + " ".join(shlex.quote(a) for a in sys.argv)
    report_path = write_report_markdown(summary, charts, output_dir, cmd)

    print(f"[benchmark] Done. {summary['total_samples']} samples ({summary['tracking_uptime_pct']}% single-face tracked).")
    if summary["fer_vs_facs"]["compared_samples"]:
        print(
            f"[benchmark] FER vs FACS agreement: {summary['fer_vs_facs']['raw_agreement_pct']}% "
            f"(kappa={summary['fer_vs_facs']['cohen_kappa']})"
        )
    print(f"[benchmark] Artifacts written to: {output_dir}")
    print(f"[benchmark] Report: {report_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
