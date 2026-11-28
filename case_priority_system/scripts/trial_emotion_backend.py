"""
Backend ML inference for Chakshu AI courtroom trial emotion & cognitive state.

Loads ``case_priority_system/models/trial_emotion_classifier.pkl`` via a
thread-safe lazy singleton, extracts the 40-dimensional FACS + bio-kinematic
feature vector matching ``train_trial_emotion_model.py``, and returns the
8-class probability distribution along with summary affective metrics.
"""

from __future__ import annotations

import math
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import numpy as np

DEFAULT_MODEL_PATH = (
    Path(__file__).resolve().parent.parent / "models" / "trial_emotion_classifier.pkl"
)

BLENDSHAPE_FEATURES: List[str] = [
    # Brow dynamics
    "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight",
    # Eye dynamics
    "eyeBlinkLeft", "eyeBlinkRight", "eyeWideLeft", "eyeWideRight", "eyeSquintLeft", "eyeSquintRight",
    # Cheek & Nose
    "cheekPuff", "cheekSquintLeft", "cheekSquintRight", "noseSneerLeft", "noseSneerRight",
    # Mouth & Lips
    "mouthSmileLeft", "mouthSmileRight", "mouthFrownLeft", "mouthFrownRight",
    "mouthDimpleLeft", "mouthDimpleRight", "mouthPressLeft", "mouthPressRight",
    "mouthStretchLeft", "mouthStretchRight", "mouthRollLower", "mouthRollUpper",
    "mouthShrugLower", "mouthShrugUpper", "jawOpen", "jawForward",
]

FEATURE_NAMES: List[str] = BLENDSHAPE_FEATURES + [
    "facial_asymmetry_index",
    "duchenne_marker",
    "conflict_index",
    "lip_compression_index",
    "eye_aspect_ratio",
    "blink_rate_normalized",
    "gaze_divergence",
    "micro_velocity",
]

CLASSES: List[str] = [
    "composed_baseline",
    "cognitive_strain",
    "acute_anxiety_stress",
    "contempt_defiance",
    "hostile_defensive",
    "grief_remorse",
    "startle_caught_offguard",
    "deceptive_evasion",
]

EMOTION_META: Dict[str, Dict[str, Any]] = {
    "composed_baseline": {
        "label": "Composed / Baseline",
        "category": "Truthful / Calm",
        "valence": 0.6,
        "arousal": 0.15,
    },
    "cognitive_strain": {
        "label": "Cognitive Strain",
        "category": "High Mental Load",
        "valence": -0.2,
        "arousal": 0.65,
    },
    "acute_anxiety_stress": {
        "label": "Acute Stress / Panic",
        "category": "Autonomic Activation",
        "valence": -0.75,
        "arousal": 0.90,
    },
    "contempt_defiance": {
        "label": "Contempt / Defiance",
        "category": "Adversarial Affect",
        "valence": -0.55,
        "arousal": 0.50,
    },
    "hostile_defensive": {
        "label": "Hostile / Defensive",
        "category": "Confrontational",
        "valence": -0.85,
        "arousal": 0.85,
    },
    "grief_remorse": {
        "label": "Grief / Remorse",
        "category": "Emotional Distress",
        "valence": -0.70,
        "arousal": 0.40,
    },
    "startle_caught_offguard": {
        "label": "Startled / Shocked",
        "category": "Contradiction Reaction",
        "valence": -0.10,
        "arousal": 0.95,
    },
    "deceptive_evasion": {
        "label": "Deceptive Evasion",
        "category": "Concealment Tension",
        "valence": -0.65,
        "arousal": 0.75,
    },
}

_MODEL_LOCK = threading.Lock()
_CACHED_MODEL: Optional[Dict[str, Any]] = None
_CACHED_MODEL_PATH: Optional[Path] = None


def _finite_float(value: Any, default: float = 0.0) -> float:
    """Convert value to a finite float, falling back to default."""
    if isinstance(value, bool) or value is None:
        return default
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    return num if math.isfinite(num) else default


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def get_trial_emotion_model(model_path: Optional[Path | str] = None) -> Dict[str, Any]:
    """Return the loaded trial emotion model bundle using a thread-safe lazy singleton."""
    global _CACHED_MODEL, _CACHED_MODEL_PATH
    target_path = Path(model_path) if model_path is not None else DEFAULT_MODEL_PATH

    if _CACHED_MODEL is not None and _CACHED_MODEL_PATH == target_path:
        return _CACHED_MODEL

    with _MODEL_LOCK:
        if _CACHED_MODEL is not None and _CACHED_MODEL_PATH == target_path:
            return _CACHED_MODEL
        if not target_path.exists():
            raise FileNotFoundError(f"Trial emotion model not found: {target_path}")
        payload = joblib.load(target_path)
        _CACHED_MODEL = payload
        _CACHED_MODEL_PATH = target_path
        return payload


def extract_feature_vector(
    blendshapes: Optional[Dict[str, Any]] = None,
    signals: Optional[Dict[str, Any]] = None,
    blink_rate: Any = 18.0,
    gaze_x: Any = 0.0,
    previous_vector: Optional[List[float]] = None,
) -> np.ndarray:
    """Extract the 40-dimensional FACS + bio-kinematic feature vector."""
    bs = blendshapes if isinstance(blendshapes, dict) else {}
    sig = signals if isinstance(signals, dict) else {}

    def b(name: str) -> float:
        return _clamp(_finite_float(bs.get(name), 0.0), 0.0, 1.0)

    vec: List[float] = [b(name) for name in BLENDSHAPE_FEATURES]

    left_mouth = b("mouthSmileLeft") + b("mouthDimpleLeft") + b("mouthFrownLeft")
    right_mouth = b("mouthSmileRight") + b("mouthDimpleRight") + b("mouthFrownRight")
    facial_asymmetry_index = _clamp(abs(left_mouth - right_mouth), 0.0, 1.0)

    avg_smile = (b("mouthSmileLeft") + b("mouthSmileRight")) / 2.0
    avg_squint = (b("cheekSquintLeft") + b("cheekSquintRight")) / 2.0
    duchenne_marker = _clamp(avg_smile - avg_squint, -1.0, 1.0)

    avg_brow_down = (b("browDownLeft") + b("browDownRight")) / 2.0
    conflict_index = _clamp(avg_smile * avg_brow_down, 0.0, 1.0)

    avg_press = (b("mouthPressLeft") + b("mouthPressRight")) / 2.0
    lip_compression_index = _clamp(
        avg_press + (b("mouthRollLower") + b("mouthRollUpper")) / 2.0, 0.0, 1.0
    )

    eye_aspect_ratio = _clamp(_finite_float(sig.get("ear"), 0.28), 0.0, 1.0)
    blink_rate_val = _finite_float(blink_rate, 18.0)
    blink_rate_normalized = _clamp(blink_rate_val / 60.0, 0.0, 1.0)
    gaze_divergence = _clamp(abs(_finite_float(gaze_x, 0.0)), 0.0, 1.0)

    if "microVelocity" in sig:
        micro_velocity = _clamp(_finite_float(sig.get("microVelocity"), 0.05), 0.0, 1.0)
    elif previous_vector is not None and len(previous_vector) >= 32:
        diff_sum = sum(abs(vec[i] - float(previous_vector[i])) for i in range(32))
        micro_velocity = _clamp(diff_sum * 3.0, 0.0, 1.0)
    else:
        micro_velocity = 0.05

    vec.extend(
        [
            facial_asymmetry_index,
            duchenne_marker,
            conflict_index,
            lip_compression_index,
            eye_aspect_ratio,
            blink_rate_normalized,
            gaze_divergence,
            micro_velocity,
        ]
    )
    return np.asarray(vec, dtype=np.float32)


def analyze_trial_emotion(
    blendshapes: Optional[Dict[str, Any]] = None,
    signals: Optional[Dict[str, Any]] = None,
    blink_rate: Any = 18.0,
    gaze_x: Any = 0.0,
    previous_vector: Optional[List[float]] = None,
    model_path: Optional[Path | str] = None,
) -> Dict[str, Any]:
    """Run the trained scikit-learn MLP pipeline on a single facial observation."""
    payload = get_trial_emotion_model(model_path=model_path)
    model = payload["model"]
    scaler = payload["scaler"]
    classes: List[str] = list(payload.get("classes") or CLASSES)

    features = extract_feature_vector(
        blendshapes=blendshapes,
        signals=signals,
        blink_rate=blink_rate,
        gaze_x=gaze_x,
        previous_vector=previous_vector,
    )
    scaled = scaler.transform(features.reshape(1, -1))
    raw_probs = model.predict_proba(scaled)[0]

    probabilities: Dict[str, float] = {cls: 0.0 for cls in classes}
    for model_cls_idx, prob in zip(model.classes_, raw_probs):
        idx = int(model_cls_idx)
        if 0 <= idx < len(classes):
            probabilities[classes[idx]] = round(float(prob), 4)

    top_emotion = max(probabilities, key=probabilities.__getitem__)
    top_prob = probabilities[top_emotion]
    meta = EMOTION_META.get(top_emotion, EMOTION_META["composed_baseline"])

    raw_stress = (
        probabilities.get("acute_anxiety_stress", 0.0) * 85.0
        + probabilities.get("cognitive_strain", 0.0) * 55.0
        + probabilities.get("hostile_defensive", 0.0) * 75.0
        + probabilities.get("deceptive_evasion", 0.0) * 70.0
        + probabilities.get("startle_caught_offguard", 0.0) * 60.0
        + probabilities.get("grief_remorse", 0.0) * 45.0
    )
    composed_discount = min(0.60, probabilities.get("composed_baseline", 0.0) * 0.50)
    stress_index = max(5, min(100, round(raw_stress * (1.0 - composed_discount))))

    return {
        "emotion": top_emotion,
        "label": meta["label"],
        "category": meta["category"],
        "confidence": round(top_prob * 100),
        "stressIndex": stress_index,
        "valence": meta["valence"],
        "arousal": meta["arousal"],
        "probabilities": probabilities,
    }
