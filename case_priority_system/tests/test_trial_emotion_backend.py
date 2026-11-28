import json
import threading
import unittest
from pathlib import Path

from case_priority_system.app import STATIC_DIR, analyze_court_emotion, app
from case_priority_system.scripts.trial_emotion_backend import (
    CLASSES,
    FEATURE_NAMES,
    analyze_trial_emotion,
    extract_feature_vector,
    get_trial_emotion_model,
)


class TestTrialEmotionBackend(unittest.TestCase):
    def test_feature_vector_shape_and_derived_features(self):
        vec = extract_feature_vector(
            blendshapes={
                "mouthSmileLeft": 0.7,
                "mouthSmileRight": 0.7,
                "browDownLeft": 0.5,
                "browDownRight": 0.5,
                "cheekSquintLeft": 0.1,
                "cheekSquintRight": 0.1,
                "mouthPressLeft": 0.3,
                "mouthPressRight": 0.3,
                "mouthRollLower": 0.2,
                "mouthRollUpper": 0.2,
            },
            signals={"ear": 0.30},
            blink_rate=30.0,
            gaze_x=-0.5,
        )
        self.assertEqual(vec.shape, (len(FEATURE_NAMES),))
        self.assertEqual(len(FEATURE_NAMES), 40)
        # duchenne_marker = 0.7 - 0.1 = 0.6
        self.assertAlmostEqual(float(vec[33]), 0.6, places=5)
        # conflict_index = 0.7 * 0.5 = 0.35
        self.assertAlmostEqual(float(vec[34]), 0.35, places=5)
        # lip_compression_index = 0.3 + 0.2 = 0.5
        self.assertAlmostEqual(float(vec[35]), 0.5, places=5)
        # blink_rate_normalized = 30 / 60 = 0.5
        self.assertAlmostEqual(float(vec[37]), 0.5, places=5)
        # gaze_divergence = |-0.5| = 0.5
        self.assertAlmostEqual(float(vec[38]), 0.5, places=5)

    def test_lazy_singleton_thread_safety(self):
        results = []
        errors = []

        def worker():
            try:
                results.append(id(get_trial_emotion_model()))
            except Exception as exc:  # pragma: no cover
                errors.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(errors, [])
        self.assertEqual(len(set(results)), 1)

    def test_predict_returns_8_classes_and_metrics(self):
        out = analyze_trial_emotion(
            blendshapes={},
            signals={"ear": 0.30, "microVelocity": 0.04},
            blink_rate=16.0,
            gaze_x=0.05,
        )
        self.assertIn(out["emotion"], CLASSES)
        self.assertEqual(out["emotion"], "composed_baseline")
        self.assertIsInstance(out["label"], str)
        self.assertIsInstance(out["confidence"], int)
        self.assertGreaterEqual(out["confidence"], 0)
        self.assertLessEqual(out["confidence"], 100)
        self.assertGreaterEqual(out["stressIndex"], 5)
        self.assertLessEqual(out["stressIndex"], 100)
        self.assertIsInstance(out["valence"], float)
        self.assertIsInstance(out["arousal"], float)
        self.assertEqual(set(out["probabilities"].keys()), set(CLASSES))
        self.assertAlmostEqual(sum(out["probabilities"].values()), 1.0, places=2)

    def test_startle_and_deceptive_evasion_predictions(self):
        startle = analyze_trial_emotion(
            blendshapes={
                "eyeWideLeft": 0.85,
                "eyeWideRight": 0.85,
                "browInnerUp": 0.75,
                "browOuterUpLeft": 0.75,
                "browOuterUpRight": 0.75,
                "jawOpen": 0.65,
            },
            signals={"ear": 0.45, "microVelocity": 0.80},
            blink_rate=4.0,
            gaze_x=0.05,
        )
        self.assertEqual(startle["emotion"], "startle_caught_offguard")

        deceptive = analyze_trial_emotion(
            blendshapes={
                "mouthSmileLeft": 0.70,
                "mouthSmileRight": 0.70,
                "cheekSquintLeft": 0.05,
                "cheekSquintRight": 0.05,
                "browDownLeft": 0.50,
                "browDownRight": 0.50,
                "mouthPressLeft": 0.35,
                "mouthPressRight": 0.35,
            },
            signals={"ear": 0.28, "microVelocity": 0.60},
            blink_rate=18.0,
            gaze_x=0.65,
        )
        self.assertEqual(deceptive["emotion"], "deceptive_evasion")

    def test_api_analyze_emotion_and_static_json_route(self):
        # Verify /api/court/analyze-emotion is registered before the "/" static mount.
        route_paths = [getattr(r, "path", None) for r in app.routes]
        self.assertIn("/api/court/analyze-emotion", route_paths)
        self.assertIn("/", route_paths)
        self.assertLess(
            route_paths.index("/api/court/analyze-emotion"),
            route_paths.index("/"),
        )

        # Verify static JSON model served at GET /trial_emotion_classifier.json exists & matches.
        static_json = Path(STATIC_DIR) / "trial_emotion_classifier.json"
        self.assertTrue(static_json.exists(), f"Missing {static_json}")
        model_json = json.loads(static_json.read_text(encoding="utf-8"))
        self.assertEqual(model_json["classes"], CLASSES)
        self.assertEqual(len(model_json["feature_names"]), 40)

        # Verify FastAPI handler directly with { blendshapes, signals, blinkRate, gazeX }.
        data = analyze_court_emotion(
            {
                "blendshapes": {
                    "browDownLeft": 0.80,
                    "browDownRight": 0.80,
                    "eyeSquintLeft": 0.70,
                    "eyeSquintRight": 0.70,
                    "jawForward": 0.55,
                    "mouthFrownLeft": 0.45,
                    "mouthFrownRight": 0.45,
                },
                "signals": {"ear": 0.28, "microVelocity": 0.05},
                "blinkRate": 10.0,
                "gazeX": 0.05,
            }
        )
        self.assertEqual(data["emotion"], "hostile_defensive")
        self.assertEqual(set(data["probabilities"].keys()), set(CLASSES))
        for key in ("emotion", "label", "confidence", "stressIndex", "valence", "arousal"):
            self.assertIn(key, data)


if __name__ == "__main__":
    unittest.main()
