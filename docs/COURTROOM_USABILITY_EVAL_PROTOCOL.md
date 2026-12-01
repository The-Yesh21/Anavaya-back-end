# Anavaya Virtual Courtroom (Chakshu) — Measured Performance & Usability Evaluation Protocol

To resolve reviewer concerns regarding rehearsed/scripted courtroom validation and prepare Scopus/WoS submission-grade user evaluation, Anavaya separates **(A) Automated Objective Runtime Benchmarks** (measured directly against production code) from **(B) Standardized Human-Subject Usability Testing Protocol** (ready for ethics-approved practitioner trials).

---

## Part A: Measured Runtime & System Performance (Verified)

Executed via `python case_priority_system/scripts/benchmark_evidence_and_courtroom.py` and Node unit benchmarks:

| Subsystem | Measured Metric | Result | Target SLA | Verification Source |
| :--- | :--- | :--- | :--- | :--- |
| **Trial Emotion MLP (Backend)** | Mean / P95 inference latency (400 calls) | **0.162 ms / 0.179 ms** (6,160.5 req/s) | < 10 ms | `benchmark_evidence_and_courtroom.py` |
| **Trial Emotion MLP (Browser 60 FPS)** | 40-feature Float32Array pass (`trial-emotion-inference.js`) | **< 1.50 ms / frame** (6/6 tests pass) | < 16.6 ms (60 FPS) | `trial_emotion_inference.test.cjs` |
| **Deception Rule Engine (Layer 1)** | Per-claim evidentiary cross-check (`n = 150`) | **0.084 ms / claim** (`p95 = 0.112 ms`) | < 50 ms | `benchmark_evidence_and_courtroom.py` |
| **Two-Pass Court Session PDF** | 10-statement analysis + PyMuPDF A4 render | **0.39 ms analysis / 111.10 ms PDF** (160,194 bytes) | < 2,000 ms | `benchmark_evidence_and_courtroom.py` |
| **GPU Whisper ASR (`base`, FP16)** | Legal utterance TTS WER / Latency (prior baseline) | **6.06% WER / 474.6 ms** | < 12% WER / < 1,000 ms | `test_chakshu_and_whisper.py` (`PAPER_DEFENSE_EXPERIMENTS_REPORT.md`) |

---

## Part B: Standardized Practitioner Usability Evaluation Protocol (Pre-Registered Design)

When recruiting $N \ge 15$ qualified legal practitioners (advocates, law clerks, and retired judicial officers) to test the live WebRTC virtual courtroom:

1. **Unscripted Roleplay Protocol**:
   - **Roles**: 1 Judicial Officer (controls docket & Chakshu panel), 1–2 Advocates (cross-examination), 1 Witness (given only a background fact sheet + 3–5 unrevealed discrepancies rather than word-for-word scripts).
   - **Tasks**: (T1) Create & join courtroom room; (T2) Upload multi-exhibit case dossier; (T3) Conduct 5-minute cross-examination with live ASR & WebRTC companion camera; (T4) Export and audit the two-pass contradiction & facial action report.
2. **Quantitative Usability Instruments**:
   - **System Usability Scale (SUS)** (Brooke, 1996): 10-item 5-point Likert questionnaire (target institutional threshold: $\text{SUS} \ge 75.0$).
   - **NASA Task Load Index (NASA-TLX)**: 6 subscales (Mental Demand, Physical Demand, Temporal Demand, Performance, Effort, Frustration) on a 0–100 scale comparing manual transcript cross-checking vs. Anavaya assistance.
   - **Task Completion Metrics**: Time-on-task (seconds), unassisted completion rate (%), and critical UI error rate.
3. **Ethical & Constitutional Guardrail**:
   - Post-session debrief explicitly verifies whether the judicial officer treats Chakshu outputs strictly as *corroborative documentary cues* rather than automated credibility/veracity determinations, in compliance with *Selvi v. State of Karnataka* (2010) 7 SCC 263.
