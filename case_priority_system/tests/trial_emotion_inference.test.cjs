const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const scriptPath = path.join(__dirname, '../static/trial-emotion-inference.js');
const jsonPath = path.join(__dirname, '../models/trial_emotion_classifier.json');

const ctx = { module: { exports: {} }, performance, Float32Array, Math };
vm.runInNewContext(fs.readFileSync(scriptPath, 'utf8'), ctx);
const { TrialEmotionInference, TRIAL_EMOTION_META } = ctx.module.exports;

test('Trial Emotion Inference Engine loads and runs analytical fallback', () => {
    assert.ok(TrialEmotionInference);
    assert.equal(typeof TrialEmotionInference.predict, 'function');
    
    // Baseline test
    const baseline = TrialEmotionInference.predict({}, { ear: 0.30 }, 16, 0);
    assert.ok(baseline.emotion);
    assert.ok(baseline.confidence > 0);
    assert.equal(baseline.emotion, 'composed_baseline');
    assert.ok(baseline.stressIndex < 35);
});

test('Trial Emotion Inference Engine loads trained JSON weights and runs neural MLP inference', () => {
    const modelData = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    TrialEmotionInference.setWeights(modelData);
    assert.equal(TrialEmotionInference.isLoaded, true);

    // Test 1: Acute Stress (High blink burst + heavy lip compression + eye squint)
    TrialEmotionInference.resetBaseline();
    const stressBlend = {
        mouthPressLeft: 0.85,
        mouthPressRight: 0.85,
        mouthRollLower: 0.60,
        eyeSquintLeft: 0.50,
        eyeSquintRight: 0.50,
        noseSneerLeft: 0.40,
        noseSneerRight: 0.40
    };
    const stressRes = TrialEmotionInference.predict(stressBlend, { ear: 0.28 }, 45, 0.5);
    assert.equal(stressRes.emotion, 'acute_anxiety_stress');
    assert.ok(stressRes.confidence >= 75);
    assert.ok(stressRes.stressIndex >= 60);

    // Test 2: Contempt / Defiance (Unilateral smirk + dimple)
    TrialEmotionInference.resetSmoothing();
    const contemptBlend = {
        mouthDimpleRight: 0.85,
        mouthSmileRight: 0.75,
        mouthDimpleLeft: 0.05,
        mouthSmileLeft: 0.05,
        jawForward: 0.40,
        browOuterUpRight: 0.50
    };
    const contemptRes = TrialEmotionInference.predict(contemptBlend, { ear: 0.30 }, 16, 0.2);
    assert.equal(contemptRes.emotion, 'contempt_defiance');
    assert.ok(contemptRes.confidence >= 70);

    // Test 3: Hostile / Defensive (Heavy corrugator AU4 + eye tightening AU7)
    TrialEmotionInference.resetSmoothing();
    const hostileBlend = {
        browDownLeft: 0.90,
        browDownRight: 0.90,
        eyeSquintLeft: 0.75,
        eyeSquintRight: 0.75,
        jawForward: 0.55,
        mouthFrownLeft: 0.40,
        mouthFrownRight: 0.40
    };
    const hostileRes = TrialEmotionInference.predict(hostileBlend, { ear: 0.25 }, 12, 0.05);
    assert.equal(hostileRes.emotion, 'hostile_defensive');
    assert.ok(hostileRes.confidence >= 65);

    // Test 4: Startle / Shock (Eye widening AU5 + brow raise AU1+AU2 + jaw open AU26)
    TrialEmotionInference.resetSmoothing();
    const startleBlend = {
        eyeWideLeft: 0.90,
        eyeWideRight: 0.90,
        browInnerUp: 0.85,
        browOuterUpLeft: 0.80,
        browOuterUpRight: 0.80,
        jawOpen: 0.70
    };
    const startleRes = TrialEmotionInference.predict(startleBlend, { ear: 0.45 }, 5, 0.0);
    assert.equal(startleRes.emotion, 'startle_caught_offguard');
    assert.ok(startleRes.confidence >= 75);
});

test('Personal neutral baseline calibration removes resting face bias', () => {
    TrialEmotionInference.resetBaseline();
    const restingHeavyBrows = {
        browDownLeft: 0.45,
        browDownRight: 0.45,
        mouthFrownLeft: 0.25,
        mouthFrownRight: 0.25,
    };

    for (let i = 0; i < 5; i++) {
        TrialEmotionInference.calibrateBaseline(restingHeavyBrows);
    }
    assert.equal(TrialEmotionInference.isCalibrated, true);

    const vec = TrialEmotionInference.extractFeatureVector(restingHeavyBrows, { ear: 0.30 }, 16, 0);
    // 0.35 * 0.45 + 0.65 * 0 = 0.1575 (well below raw 0.45)
    assert.ok(vec[0] < 0.20, `Expected calibrated browDownLeft < 0.20, got ${vec[0]}`);

    const neutralPred = TrialEmotionInference.predict(restingHeavyBrows, { ear: 0.30 }, 16, 0);
    assert.equal(neutralPred.emotion, 'composed_baseline');

    TrialEmotionInference.resetBaseline();
    assert.equal(TrialEmotionInference.isCalibrated, false);
    assert.equal(TrialEmotionInference.baseline, null);
});

test('EMA temporal smoothing (alpha=0.45) smooths transitions while preserving micro-expression leakage', () => {
    TrialEmotionInference.resetBaseline();
    assert.equal(TrialEmotionInference.emaAlpha, 0.45);

    // Seed composed baseline
    const composed = TrialEmotionInference.predict({}, { ear: 0.30 }, 16, 0);
    assert.equal(composed.emotion, 'composed_baseline');

    // Sudden hostile frame: smoothed probability should blend (not jump to 100% immediately)
    const hostileBlend = {
        browDownLeft: 0.90,
        browDownRight: 0.90,
        eyeSquintLeft: 0.75,
        eyeSquintRight: 0.75,
        jawForward: 0.55,
        mouthFrownLeft: 0.40,
        mouthFrownRight: 0.40
    };
    const frame1 = TrialEmotionInference.predict(hostileBlend, { ear: 0.25 }, 12, 0.05);
    assert.ok(frame1.probabilities.hostile_defensive < 0.70, 'EMA should dampen single-frame jump');

    // Second consecutive frame should raise hostile_defensive further
    const frame2 = TrialEmotionInference.predict(hostileBlend, { ear: 0.25 }, 12, 0.05);
    assert.ok(frame2.probabilities.hostile_defensive > frame1.probabilities.hostile_defensive);

    // Simulate a 120ms micro-expression leakage returning to composed_baseline
    TrialEmotionInference.previousEmotion = 'hostile_defensive';
    TrialEmotionInference.previousEmotionTime = performance.now() - 120;
    const leakReturn = TrialEmotionInference.predict({}, { ear: 0.30 }, 16, 0);
    assert.equal(leakReturn.leakage.detected, true);
    assert.equal(leakReturn.leakage.type, 'hostile_defensive');
});

test('Geometric landmark cues refine subtle expressions', () => {
    TrialEmotionInference.resetBaseline();
    const subtleSad = { browInnerUp: 0.25, mouthFrownLeft: 0.20, mouthFrownRight: 0.20 };
    const withoutGeo = TrialEmotionInference.predict(subtleSad, { ear: 0.30 }, 16, 0);

    TrialEmotionInference.resetSmoothing();
    const withGeo = TrialEmotionInference.predict(
        subtleSad,
        { ear: 0.30 },
        16,
        0,
        { browEyeRatio: 0.28, lipCornerSlope: -0.06, jawRatio: 0.78 }
    );
    assert.ok(
        withGeo.probabilities.grief_remorse > withoutGeo.probabilities.grief_remorse,
        `Expected geometric cues to boost grief_remorse (${withGeo.probabilities.grief_remorse} vs ${withoutGeo.probabilities.grief_remorse})`
    );
});

test('Inference speed is sub-millisecond (< 1.5ms)', () => {
    const runs = 200;
    const start = performance.now();
    for (let i = 0; i < runs; i++) {
        TrialEmotionInference.predict({ browDownLeft: 0.5, mouthPressLeft: 0.4 }, { ear: 0.3 }, 20, 0.1);
    }
    const elapsed = performance.now() - start;
    const perFrame = elapsed / runs;
    assert.ok(perFrame < 1.5, `Inference took ${perFrame.toFixed(3)}ms per frame (target < 1.5ms)`);
});
