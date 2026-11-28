/**
 * Chakshu AI — Real-Time Courtroom Trial Emotion & Cognitive State Inference Engine
 *
 * Evaluates 8 forensic courtroom affective states:
 *   1. composed_baseline       - Relaxed, cooperative, truthful baseline
 *   2. cognitive_strain        - Overthinking, mental calculation, fabrication effort
 *   3. acute_anxiety_stress    - Autonomic sympathetic arousal, apprehension
 *   4. contempt_defiance       - Unilateral smirk, dismissive defiance, sneer
 *   5. hostile_defensive       - Corrugator contraction, hostile glare, confrontation
 *   6. grief_remorse           - Inner brow raise, lip depression, sadness, regret
 *   7. startle_caught_offguard - Sudden shock / surprise upon contradiction
 *   8. deceptive_evasion       - Incongruent masking (fake smile + brow tension), leakage
 *
 * Runs client-side MLP neural forward pass at 30+ FPS (<1ms per frame).
 */

(function (root) {
  "use strict";

  const EMOTION_META = {
    composed_baseline: {
      label: "Composed / Baseline",
      category: "Truthful / Calm",
      color: "#10b981", // Emerald
      bg: "rgba(16, 185, 129, 0.15)",
      valence: 0.6,
      arousal: 0.15,
      description: "Relaxed facial musculature, steady eye contact, steady baseline blinks.",
    },
    cognitive_strain: {
      label: "Cognitive Strain",
      category: "High Mental Load",
      color: "#f59e0b", // Amber
      bg: "rgba(245, 158, 11, 0.15)",
      valence: -0.2,
      arousal: 0.65,
      description: "Mental calculation, fabrication latency, brow knitting (AU4) with gaze averted.",
    },
    acute_anxiety_stress: {
      label: "Acute Stress / Panic",
      category: "Autonomic Activation",
      color: "#ef4444", // Crimson
      bg: "rgba(239, 68, 68, 0.15)",
      valence: -0.75,
      arousal: 0.90,
      description: "Rapid blink burst, lip compression (AU24), nostril flare, sympathetic arousal.",
    },
    contempt_defiance: {
      label: "Contempt / Defiance",
      category: "Adversarial Affect",
      color: "#a855f7", // Purple
      bg: "rgba(168, 85, 247, 0.15)",
      valence: -0.55,
      arousal: 0.50,
      description: "Asymmetric unilateral smirk (AU12/AU14), head tilt back, dismissive tone.",
    },
    hostile_defensive: {
      label: "Hostile / Defensive",
      category: "Confrontational",
      color: "#dc2626", // Deep Red
      bg: "rgba(220, 38, 38, 0.15)",
      valence: -0.85,
      arousal: 0.85,
      description: "Heavy corrugator tension (AU4), tightened eyelids (AU7), jaw clench, intense glare.",
    },
    grief_remorse: {
      label: "Grief / Remorse",
      category: "Emotional Distress",
      color: "#06b6d4", // Cyan
      bg: "rgba(6, 182, 212, 0.15)",
      valence: -0.70,
      arousal: 0.40,
      description: "Inner brow raise (AU1), lip corner depression (AU15), chin raise, downcast gaze.",
    },
    startle_caught_offguard: {
      label: "Startled / Shocked",
      category: "Contradiction Reaction",
      color: "#eab308", // Yellow
      bg: "rgba(234, 179, 8, 0.15)",
      valence: -0.10,
      arousal: 0.95,
      description: "Sudden eye widening (AU5), raised brows (AU1+AU2), jaw drop upon contradiction.",
    },
    deceptive_evasion: {
      label: "Deceptive Evasion",
      category: "Concealment Tension",
      color: "#f97316", // Orange
      bg: "rgba(249, 115, 22, 0.15)",
      valence: -0.65,
      arousal: 0.75,
      description: "Incongruent masking (fake smile without eye crinkle while brow is tense), leakage.",
    },
  };

  class TrialEmotionClassifierEngine {
    constructor() {
      this.model = null;
      this.isLoaded = false;
      this.history = [];
      this.lastInferenceTime = 0;
      this.leakageAlerts = [];
      this.previousEmotion = null;
      this.previousEmotionTime = 0;
      this.baseline = null;
      this.baselineSamples = [];
      this.isCalibrated = false;
      this.emaAlpha = 0.45;
      this.emaProbs = null;
    }

    /**
     * Reset personal neutral baseline and EMA smoothing state.
     */
    resetBaseline() {
      this.baseline = null;
      this.baselineSamples = [];
      this.isCalibrated = false;
      this.resetSmoothing();
    }

    /**
     * Reset EMA probability smoothing and micro-expression history.
     */
    resetSmoothing() {
      this.emaProbs = null;
      this.previousEmotion = null;
      this.previousEmotionTime = 0;
      this.history = [];
    }

    /**
     * Accumulate neutral-phase blendshape frames to build a personal resting baseline.
     * Prevents resting facial morphology (e.g. heavy brows, downturned lip corners)
     * from biasing affective predictions.
     */
    calibrateBaseline(blendshapes = {}) {
      const keys = [
        "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight",
        "eyeBlinkLeft", "eyeBlinkRight", "eyeWideLeft", "eyeWideRight", "eyeSquintLeft", "eyeSquintRight",
        "cheekPuff", "cheekSquintLeft", "cheekSquintRight", "noseSneerLeft", "noseSneerRight",
        "mouthSmileLeft", "mouthSmileRight", "mouthFrownLeft", "mouthFrownRight",
        "mouthDimpleLeft", "mouthDimpleRight", "mouthPressLeft", "mouthPressRight",
        "mouthStretchLeft", "mouthStretchRight", "mouthRollLower", "mouthRollUpper",
        "mouthShrugLower", "mouthShrugUpper", "jawOpen", "jawForward"
      ];
      const sample = {};
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const val = blendshapes[k];
        sample[k] = typeof val === "number" && Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
      }
      this.baselineSamples.push(sample);
      if (this.baselineSamples.length > 120) this.baselineSamples.shift();

      const mean = {};
      const n = this.baselineSamples.length;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        let sum = 0;
        for (let s = 0; s < n; s++) sum += this.baselineSamples[s][k];
        mean[k] = sum / n;
      }
      this.baseline = mean;
      this.isCalibrated = true;
      return this.baseline;
    }

    /**
     * Load JSON weights from endpoint or embedded object.
     */
    async loadModel(url = "/trial_emotion_classifier.json") {
      if (this.isLoaded) return true;
      try {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        this.model = await resp.json();
        this.isLoaded = true;
        return true;
      } catch (err) {
        console.warn("Chakshu: Failed to fetch external model JSON, using robust fallback classifier:", err);
        this.model = null;
        this.isLoaded = false;
        return false;
      }
    }

    setWeights(modelData) {
      this.model = modelData;
      this.isLoaded = true;
    }

    /**
     * Extract the 40-dimensional feature vector from MediaPipe blendshapes + signals.
     */
    extractFeatureVector(blendshapes = {}, signals = {}, blinkRate = 18, gazeX = 0, previousVector = null, dtMs = 33.33) {
      const b = (k) => {
        const val = blendshapes[k];
        const rawVal = typeof val === "number" && Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
        if (!this.baseline) return rawVal;
        const baseVal = this.baseline[k] || 0;
        const deltaVal = Math.max(0, rawVal - baseVal);
        // Blend raw intensity (35%) with baseline-subtracted delta (65%)
        return Math.max(0, Math.min(1, 0.35 * rawVal + 0.65 * deltaVal));
      };

      const vec = [
        b("browDownLeft"), b("browDownRight"), b("browInnerUp"), b("browOuterUpLeft"), b("browOuterUpRight"),
        b("eyeBlinkLeft"), b("eyeBlinkRight"), b("eyeWideLeft"), b("eyeWideRight"), b("eyeSquintLeft"), b("eyeSquintRight"),
        b("cheekPuff"), b("cheekSquintLeft"), b("cheekSquintRight"), b("noseSneerLeft"), b("noseSneerRight"),
        b("mouthSmileLeft"), b("mouthSmileRight"), b("mouthFrownLeft"), b("mouthFrownRight"),
        b("mouthDimpleLeft"), b("mouthDimpleRight"), b("mouthPressLeft"), b("mouthPressRight"),
        b("mouthStretchLeft"), b("mouthStretchRight"), b("mouthRollLower"), b("mouthRollUpper"),
        b("mouthShrugLower"), b("mouthShrugUpper"), b("jawOpen"), b("jawForward")
      ];

      // Derived Forensic & Bio-Kinematic Features
      const leftMouth = b("mouthSmileLeft") + b("mouthDimpleLeft") + b("mouthFrownLeft");
      const rightMouth = b("mouthSmileRight") + b("mouthDimpleRight") + b("mouthFrownRight");
      const asymmetryIndex = Math.min(1, Math.abs(leftMouth - rightMouth));

      const avgSmile = (b("mouthSmileLeft") + b("mouthSmileRight")) / 2.0;
      const avgSquint = (b("cheekSquintLeft") + b("cheekSquintRight")) / 2.0;
      const duchenneMarker = Math.max(-1, Math.min(1, avgSmile - avgSquint));

      const avgBrowDown = (b("browDownLeft") + b("browDownRight")) / 2.0;
      const conflictIndex = Math.min(1, avgSmile * avgBrowDown);

      const avgPress = (b("mouthPressLeft") + b("mouthPressRight")) / 2.0;
      const lipCompressionIndex = Math.min(1, avgPress + (b("mouthRollLower") + b("mouthRollUpper")) / 2.0);

      const ear = typeof signals.ear === "number" && Number.isFinite(signals.ear) ? signals.ear : 0.28;
      const eyeAspectRatio = Math.max(0, Math.min(1, ear));

      const blinkRateNorm = Math.max(0, Math.min(1, (blinkRate || 18) / 60.0));
      const gazeDiv = Math.max(0, Math.min(1, Math.abs(gazeX || 0)));

      // Micro-velocity: frame-rate-normalized delta from previous frame (30/60 FPS invariant)
      let microVelocity = 0.05;
      if (previousVector && previousVector.length === 40) {
        let diffSum = 0;
        for (let i = 0; i < 32; i++) {
          diffSum += Math.abs(vec[i] - previousVector[i]);
        }
        const dtScale = Math.min(3.0, Math.max(0.5, 33.33 / Math.max(8, dtMs || 33.33)));
        microVelocity = Math.min(1, diffSum * 3.0 * dtScale);
      }

      vec.push(
        asymmetryIndex,
        duchenneMarker,
        conflictIndex,
        lipCompressionIndex,
        eyeAspectRatio,
        blinkRateNorm,
        gazeDiv,
        microVelocity
      );

      return vec;
    }

    /**
     * Apply subtle geometric landmark cue adjustments (brow-eye ratio, lip-corner slope, jaw ratio)
     * in logit space before softmax so micro-expressions and subtle facial geometry refine predictions.
     */
    applyGeometricLogitRefinement(logits, classes, x, geometric) {
      if (!geometric || typeof geometric !== "object") return logits;
      const clamp01 = (v) => Math.max(0, Math.min(1, v));
      const idx = {};
      for (let i = 0; i < classes.length; i++) idx[classes[i]] = i;
      const add = (cls, delta) => {
        if (idx[cls] !== undefined && Number.isFinite(delta)) logits[idx[cls]] += delta;
      };

      const browEyeRatio = geometric.browEyeRatio;
      if (typeof browEyeRatio === "number" && Number.isFinite(browEyeRatio)) {
        if (browEyeRatio < 0.11) {
          const strength = clamp01((0.11 - browEyeRatio) / 0.06);
          add("hostile_defensive", 0.45 * strength);
          add("cognitive_strain", 0.35 * strength);
        } else if (browEyeRatio > 0.24) {
          const strength = clamp01((browEyeRatio - 0.24) / 0.08);
          add("startle_caught_offguard", 0.40 * strength);
          add("grief_remorse", 0.35 * strength);
        }
      }

      const lipCornerSlope = geometric.lipCornerSlope;
      if (typeof lipCornerSlope === "number" && Number.isFinite(lipCornerSlope)) {
        if (lipCornerSlope < -0.025) {
          const strength = clamp01((-0.025 - lipCornerSlope) / 0.05);
          add("grief_remorse", 0.55 * strength);
        } else if (lipCornerSlope > 0.03) {
          const strength = clamp01((lipCornerSlope - 0.03) / 0.05);
          const avgBrowDown = (x[0] + x[1]) / 2;
          if (avgBrowDown > 0.15) {
            add("deceptive_evasion", 0.45 * strength);
          }
          if (x[32] > 0.20) {
            add("contempt_defiance", 0.40 * strength);
          }
        }
      }

      const jawRatio = geometric.jawRatio;
      if (typeof jawRatio === "number" && Number.isFinite(jawRatio)) {
        if (jawRatio > 0.95) {
          const strength = clamp01((jawRatio - 0.95) / 0.20);
          add("startle_caught_offguard", 0.45 * strength);
        } else if (jawRatio < 0.65) {
          const strength = clamp01((0.65 - jawRatio) / 0.15);
          add("hostile_defensive", 0.30 * strength);
          add("acute_anxiety_stress", 0.25 * strength);
        }
      }

      return logits;
    }

    /**
     * Run inference on the input feature vector.
     */
    predict(blendshapes = {}, signals = {}, blinkRate = 18, gazeX = 0, geometric = null) {
      const now = performance.now();
      const lastEntry = this.history.length > 0 ? this.history[this.history.length - 1] : null;
      const prevVec = lastEntry ? lastEntry.vector : null;
      const dtMs = lastEntry && Number.isFinite(lastEntry.timestamp) ? Math.max(8, Math.min(250, now - lastEntry.timestamp)) : 33.33;
      const x = this.extractFeatureVector(blendshapes, signals, blinkRate, gazeX, prevVec, dtMs);
      const geo = geometric || (signals && signals.geometric) || null;

      let rawProbs = {};
      if (this.isLoaded && this.model) {
        // Fast Neural Forward Pass (MLP)
        const scaled = this.scaleFeatures(x);
        const logits = this.forwardMLP(scaled);
        this.applyGeometricLogitRefinement(logits, this.model.classes, x, geo);
        rawProbs = this.softmax(logits);
      } else {
        // Heuristic Probabilistic Fallback (Analytical Bayes)
        rawProbs = this.analyticalInference(x, geo);
      }

      // Raw top class for sub-250ms micro-expression leakage detection (unsmoothed)
      let rawTopClass = "composed_baseline";
      let rawMaxP = -1;
      for (const [cls, p] of Object.entries(rawProbs)) {
        if (p > rawMaxP) {
          rawMaxP = p;
          rawTopClass = cls;
        }
      }

      // Time-aware EMA Temporal Smoothing (equivalent to alpha=0.45 at 30 FPS, ~0.26 at 60 FPS)
      let probs = {};
      if (!this.emaProbs) {
        this.emaProbs = { ...rawProbs };
        probs = { ...rawProbs };
      } else {
        const effectiveAlpha = Math.max(0.20, Math.min(0.65, 1 - Math.exp(-dtMs / 56)));
        let sum = 0;
        for (const cls of Object.keys(rawProbs)) {
          const prev = typeof this.emaProbs[cls] === "number" ? this.emaProbs[cls] : rawProbs[cls];
          const smoothed = effectiveAlpha * rawProbs[cls] + (1 - effectiveAlpha) * prev;
          this.emaProbs[cls] = smoothed;
          sum += smoothed;
        }
        for (const cls of Object.keys(rawProbs)) {
          probs[cls] = Math.round((this.emaProbs[cls] / (sum || 1)) * 1000) / 1000;
        }
      }

      // Find top prediction from smoothed probabilities
      let topClass = "composed_baseline";
      let topConfidence = 0.50;
      let maxP = -1;
      for (const [cls, p] of Object.entries(probs)) {
        if (p > maxP) {
          maxP = p;
          topClass = cls;
          topConfidence = p;
        }
      }

      const meta = EMOTION_META[topClass] || EMOTION_META.composed_baseline;

      // Cognitive Stress & Autonomic Tension Index (0–100%)
      const rawStress = (
        (probs.acute_anxiety_stress || 0) * 85 +
        (probs.cognitive_strain || 0) * 55 +
        (probs.hostile_defensive || 0) * 75 +
        (probs.deceptive_evasion || 0) * 70 +
        (probs.startle_caught_offguard || 0) * 60 +
        (probs.grief_remorse || 0) * 45
      );
      // Dampen stress index proportionally when composed_baseline is high
      const composedDiscount = Math.min(0.60, (probs.composed_baseline || 0) * 0.50);
      const stressIndex = Math.max(
        5,
        Math.min(100, Math.round(rawStress * (1.0 - composedDiscount)))
      );

      // Micro-expression leakage detection: transient emotion lasting 40ms to 280ms
      // Uses unsmoothed rawTopClass so EMA never masks rapid sub-250ms leakage.
      let leakageDetected = false;
      let leakageType = null;
      if (this.previousEmotion && this.previousEmotion !== rawTopClass) {
        const duration = now - this.previousEmotionTime;
        if (duration >= 40 && duration <= 280 && this.previousEmotion !== "composed_baseline") {
          leakageDetected = true;
          leakageType = this.previousEmotion;
          this.leakageAlerts.push({
            type: leakageType,
            duration: Math.round(duration),
            timestamp: Date.now(),
          });
          if (this.leakageAlerts.length > 10) this.leakageAlerts.shift();
        }
      }

      if (this.previousEmotion !== rawTopClass) {
        this.previousEmotion = rawTopClass;
        this.previousEmotionTime = now;
      }

      const result = {
        emotion: topClass,
        confidence: Math.round(topConfidence * 100),
        label: meta.label,
        category: meta.category,
        color: meta.color,
        bg: meta.bg,
        valence: meta.valence,
        arousal: meta.arousal,
        stressIndex,
        probabilities: probs,
        leakage: {
          detected: leakageDetected,
          type: leakageType,
          recentCount: this.leakageAlerts.length,
        },
        timestamp: now,
      };

      // Keep small rolling history
      this.history.push({ vector: x, result, timestamp: now });
      if (this.history.length > 30) this.history.shift();

      return result;
    }

    scaleFeatures(x) {
      const mean = this.model.scaler_mean;
      const scale = this.model.scaler_scale;
      const out = new Float32Array(x.length);
      for (let i = 0; i < x.length; i++) {
        out[i] = (x[i] - mean[i]) / (scale[i] || 1e-7);
      }
      return out;
    }

    forwardMLP(x) {
      const W = this.model.weights;
      const b = this.model.biases;

      // Layer 1: ReLU(W0 * x + b0)
      const h1 = new Float32Array(b[0].length);
      for (let j = 0; j < b[0].length; j++) {
        let sum = b[0][j];
        for (let i = 0; i < x.length; i++) {
          sum += x[i] * W[0][i][j];
        }
        h1[j] = Math.max(0, sum); // ReLU
      }

      // Layer 2: ReLU(W1 * h1 + b1)
      const h2 = new Float32Array(b[1].length);
      for (let j = 0; j < b[1].length; j++) {
        let sum = b[1][j];
        for (let i = 0; i < h1.length; i++) {
          sum += h1[i] * W[1][i][j];
        }
        h2[j] = Math.max(0, sum); // ReLU
      }

      // Output Layer: W2 * h2 + b2
      const out = new Float32Array(b[2].length);
      for (let j = 0; j < b[2].length; j++) {
        let sum = b[2][j];
        for (let i = 0; i < h2.length; i++) {
          sum += h2[i] * W[2][i][j];
        }
        out[j] = sum;
      }

      return out;
    }

    softmax(logits) {
      let maxL = -Infinity;
      for (let i = 0; i < logits.length; i++) {
        if (logits[i] > maxL) maxL = logits[i];
      }

      let sumExp = 0;
      const exp = new Float32Array(logits.length);
      for (let i = 0; i < logits.length; i++) {
        exp[i] = Math.exp(logits[i] - maxL);
        sumExp += exp[i];
      }

      const classes = this.model.classes;
      const probs = {};
      for (let i = 0; i < classes.length; i++) {
        probs[classes[i]] = Math.round((exp[i] / (sumExp || 1)) * 1000) / 1000;
      }
      return probs;
    }

    analyticalInference(x, geometric = null) {
      // Robust analytical fall-back
      const browDown = (x[0] + x[1]) / 2;
      const browInnerUp = x[2];
      const eyeWide = (x[7] + x[8]) / 2;
      const eyeSquint = (x[9] + x[10]) / 2;
      const smile = (x[16] + x[17]) / 2;
      const frown = (x[18] + x[19]) / 2;
      const dimple = (x[20] + x[21]) / 2;
      const press = (x[22] + x[23]) / 2;
      const jawOpen = x[30];
      const asymmetry = x[32];
      const conflict = x[34];
      const blinkRateNorm = x[37];
      const gazeDiv = x[38];

      const raw = {
        composed_baseline: Math.max(0.05, 1.0 - (browDown + eyeWide + frown + press + gazeDiv)),
        cognitive_strain: Math.max(0.01, browDown * 0.7 + gazeDiv * 0.8 + (1.0 - blinkRateNorm) * 0.4),
        acute_anxiety_stress: Math.max(0.01, blinkRateNorm * 0.9 + press * 0.7 + eyeSquint * 0.5),
        contempt_defiance: Math.max(0.01, asymmetry * 0.9 + dimple * 0.8 + smile * 0.4),
        hostile_defensive: Math.max(0.01, browDown * 0.9 + eyeSquint * 0.8 + (1.0 - gazeDiv) * 0.5),
        grief_remorse: Math.max(0.01, browInnerUp * 0.9 + frown * 0.8 + gazeDiv * 0.5),
        startle_caught_offguard: Math.max(0.01, eyeWide * 0.9 + browInnerUp * 0.6 + jawOpen * 0.7),
        deceptive_evasion: Math.max(0.01, conflict * 0.9 + gazeDiv * 0.6 + (press > 0.3 ? 0.4 : 0)),
      };

      if (geometric && typeof geometric === "object") {
        const clamp01 = (v) => Math.max(0, Math.min(1, v));
        if (typeof geometric.browEyeRatio === "number" && Number.isFinite(geometric.browEyeRatio)) {
          if (geometric.browEyeRatio < 0.11) {
            const s = clamp01((0.11 - geometric.browEyeRatio) / 0.06);
            raw.hostile_defensive += 0.25 * s;
            raw.cognitive_strain += 0.20 * s;
          } else if (geometric.browEyeRatio > 0.24) {
            const s = clamp01((geometric.browEyeRatio - 0.24) / 0.08);
            raw.startle_caught_offguard += 0.25 * s;
            raw.grief_remorse += 0.20 * s;
          }
        }
        if (typeof geometric.lipCornerSlope === "number" && Number.isFinite(geometric.lipCornerSlope)) {
          if (geometric.lipCornerSlope < -0.025) {
            raw.grief_remorse += 0.30 * clamp01((-0.025 - geometric.lipCornerSlope) / 0.05);
          } else if (geometric.lipCornerSlope > 0.03) {
            const s = clamp01((geometric.lipCornerSlope - 0.03) / 0.05);
            if (browDown > 0.15) raw.deceptive_evasion += 0.25 * s;
            if (asymmetry > 0.20) raw.contempt_defiance += 0.25 * s;
          }
        }
        if (typeof geometric.jawRatio === "number" && Number.isFinite(geometric.jawRatio)) {
          if (geometric.jawRatio > 0.95) {
            raw.startle_caught_offguard += 0.25 * clamp01((geometric.jawRatio - 0.95) / 0.20);
          } else if (geometric.jawRatio < 0.65) {
            raw.hostile_defensive += 0.15 * clamp01((0.65 - geometric.jawRatio) / 0.15);
          }
        }
      }

      let sum = 0;
      for (const k in raw) sum += raw[k];
      const probs = {};
      for (const k in raw) probs[k] = Math.round((raw[k] / sum) * 1000) / 1000;
      return probs;
    }
  }

  root.TrialEmotionInference = new TrialEmotionClassifierEngine();
  root.TRIAL_EMOTION_META = EMOTION_META;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      TrialEmotionInference: root.TrialEmotionInference,
      TRIAL_EMOTION_META: EMOTION_META,
    };
  }
})(typeof window !== "undefined" ? window : globalThis);
