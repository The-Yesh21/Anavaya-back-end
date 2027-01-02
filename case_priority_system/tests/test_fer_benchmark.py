"""Offline unit tests for benchmark_fer_vs_facs.py (no downloads or GPU required)."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from case_priority_system.scripts import benchmark_fer_vs_facs as bm


class TestFacsMirrorAndHelpers(unittest.TestCase):
    def test_normalize_label_synonyms(self):
        self.assertEqual(bm.normalize_label("Happiness"), "happy")
        self.assertEqual(bm.normalize_label("anger"), "angry")
        self.assertEqual(bm.normalize_label("Fearful"), "fear")
        self.assertEqual(bm.normalize_label("calm"), "neutral")
        self.assertEqual(bm.normalize_label("surprised"), "surprise")

    def test_facs_returns_none_with_insufficient_blendshapes(self):
        self.assertIsNone(bm.compute_facs_patterns({"jawOpen": 0.5}))

    def test_facs_matches_courtroom_js_formulas(self):
        base = {k: 0.0 for k in [
            "mouthSmileLeft", "mouthSmileRight", "cheekSquintLeft", "cheekSquintRight",
            "browInnerUp", "browOuterUpLeft", "browOuterUpRight", "eyeWideLeft", "eyeWideRight",
            "jawOpen", "browDownLeft", "browDownRight", "eyeSquintLeft", "eyeSquintRight",
            "mouthPressLeft", "mouthPressRight", "mouthFrownLeft", "mouthFrownRight",
            "mouthPucker", "mouthRollUpper", "mouthRollLower", "noseSneerLeft",
            "noseSneerRight", "mouthUpperUpLeft", "mouthUpperUpRight",
        ]}

        neutral = bm.compute_facs_patterns(base)
        self.assertEqual(neutral["dominant_key"], "neutral")
        self.assertEqual(neutral["aligned_fer_label"], "neutral")

        smile = bm.compute_facs_patterns({
            **base, "mouthSmileLeft": 0.8, "mouthSmileRight": 0.78,
            "cheekSquintLeft": 0.6, "cheekSquintRight": 0.62,
        })
        self.assertEqual(smile["scores"]["smile_upward"], 73)
        self.assertEqual(smile["aligned_fer_label"], "happy")

        surprise = bm.compute_facs_patterns({
            **base, "browInnerUp": 0.7, "browOuterUpLeft": 0.65,
            "browOuterUpRight": 0.65, "eyeWideLeft": 0.72, "eyeWideRight": 0.7, "jawOpen": 0.6,
        })
        self.assertEqual(surprise["scores"]["raised_surprise"], 67)
        self.assertEqual(surprise["aligned_fer_label"], "surprise")

        tension = bm.compute_facs_patterns({
            **base, "mouthPressLeft": 0.8, "mouthPressRight": 0.8, "mouthPucker": 0.6,
        })
        self.assertEqual(tension["dominant_key"], "compressed_tension")
        self.assertIsNone(tension["aligned_fer_label"])

    def test_ema_smoother_damps_spikes(self):
        smoother = bm.EmaSmoother(alpha=0.28)
        self.assertEqual(smoother.update({"smile_upward": 0.0})["smile_upward"], 0.0)
        step = smoother.update({"smile_upward": 100.0})["smile_upward"]
        self.assertAlmostEqual(step, 28.0, places=5)
        smoother.reset()
        self.assertEqual(smoother.update({"smile_upward": 50.0})["smile_upward"], 50.0)

    def test_crop_face_from_landmarks_clamps_to_frame(self):
        frame = np.zeros((100, 120, 3), dtype=np.uint8)
        lms = [{"x": 0.05, "y": 0.1}, {"x": 0.5, "y": 0.6}]
        crop = bm.crop_face_from_landmarks(frame, lms, margin=0.25)
        self.assertGreater(crop.shape[0], 0)
        self.assertGreater(crop.shape[1], 0)
        self.assertLessEqual(crop.shape[0], 100)
        self.assertLessEqual(crop.shape[1], 120)


class TestMetricsAndArtifacts(unittest.TestCase):
    def test_compute_metrics_and_export_artifacts(self):
        rows = [
            {
                "source": "clip.mp4", "timestamp_sec": 0.0, "face_count": 1, "ground_truth": "happy",
                "fer_label": "happy", "fer_confidence": 0.91, "fer_latency_ms": 18.2,
                "facs_label": "smile_upward", "facs_aligned_fer": "happy", "facs_strength": 73, "facs_latency_ms": 9.1,
                "agreement": True,
            },
            {
                "source": "clip.mp4", "timestamp_sec": 0.5, "face_count": 1, "ground_truth": "angry",
                "fer_label": "angry", "fer_confidence": 0.72, "fer_latency_ms": 19.0,
                "facs_label": "furrowed_stern", "facs_aligned_fer": "angry", "facs_strength": 61, "facs_latency_ms": 8.4,
                "agreement": True,
            },
            {
                "source": "clip.mp4", "timestamp_sec": 1.0, "face_count": 1, "ground_truth": "fear",
                "fer_label": "fear", "fer_confidence": 0.55, "fer_latency_ms": 20.1,
                "facs_label": "compressed_tension", "facs_aligned_fer": "", "facs_strength": 48, "facs_latency_ms": 8.8,
                "agreement": "",
            },
            {
                "source": "clip.mp4", "timestamp_sec": 1.5, "face_count": 2, "ground_truth": "",
                "fer_label": "", "fer_confidence": None, "fer_latency_ms": None,
                "facs_label": "", "facs_aligned_fer": "", "facs_strength": None, "facs_latency_ms": 7.9,
                "agreement": "",
            },
        ]

        summary = bm.compute_benchmark_metrics(rows)
        self.assertEqual(summary["total_samples"], 4)
        self.assertEqual(summary["single_face_samples"], 3)
        self.assertEqual(summary["multi_face_samples"], 1)
        self.assertEqual(summary["tracking_uptime_pct"], 75.0)
        self.assertEqual(summary["fer_vs_facs"]["compared_samples"], 2)
        self.assertEqual(summary["fer_vs_facs"]["raw_agreement_pct"], 100.0)
        self.assertEqual(summary["fer_vs_facs"]["fer_fear_samples_unmapped_by_facs"], 1)
        self.assertEqual(summary["fer_vs_facs"]["unmapped_facs_tension_samples"], 1)
        self.assertEqual(summary["ground_truth_eval"]["fer_vit"]["accuracy"], 1.0)
        self.assertEqual(summary["ground_truth_eval"]["facs_rules"]["accuracy"], 1.0)

        summary["metadata"] = {
            "generated_at": "2027-01-01T00:00:00Z",
            "model_id": bm.DEFAULT_MODEL_ID,
            "device": "cpu",
            "task_path": bm.DEFAULT_TASK_PATH,
            "inputs": ["clip.mp4"],
        }

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            bm.write_frames_csv(rows, out / "frames.csv")
            (out / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
            charts = bm.render_charts(rows, summary, out)
            report = bm.write_report_markdown(summary, charts, out, "python benchmark.py --video clip.mp4")

            self.assertTrue((out / "frames.csv").exists())
            self.assertTrue((out / "summary.json").exists())
            self.assertTrue(report.exists())
            self.assertIn("agreement_matrix.png", charts)
            self.assertIn("comparison_timeline.png", charts)
            self.assertIn("latency_distribution.png", charts)
            for name in charts:
                self.assertGreater((out / name).stat().st_size, 1000)


if __name__ == "__main__":
    unittest.main()
