# Offline FER vs. FACS Benchmark (`benchmark_fer_vs_facs.py`)

This offline evaluation script compares a **real pretrained Facial Expression Recognition Vision Transformer** (`trpakov/vit-face-expression`, Apache-2.0, trained on real FER2013 human faces — ~71.2% honest test accuracy) against **Anavaya's exact live browser FACS Action-Unit rule engine** (mirrored from `case_priority_system/static/courtroom.js` using the bundled `face_landmarker.task` model).

> **Scope & ethics:** Both engines measure **observable facial-expression patterns only**. Neither determines internal emotion, stress, truthfulness, credibility, or guilt, and this script never modifies production models, the CART Decision Tree, Bail Intelligence, or live courtroom records.

## One-Time Setup

`torch` (CUDA enabled in this workspace), `transformers`, `mediapipe`, `cv2`, `sklearn`, and `matplotlib` are already installed. Two Python dependency mismatches were detected in the default global environment:

- `transformers` / `huggingface_hub` requires `httpx` (`No module named 'httpx'`).
- `mediapipe` requires `protobuf<5` (global `protobuf 7.36.2` breaks `FaceLandmarker.create_from_options`).

Recommended: run inside a small venv (so global packages aren't downgraded):

```powershell
python -m venv .venv-fer
.\.venv-fer\Scripts\Activate.ps1
pip install torch transformers httpx mediapipe "protobuf<5" opencv-python scikit-learn matplotlib pillow numpy
```

Or if you only want to run the pretrained ViT FER model with OpenCV Haar crops, install `httpx` and pass `--no-facs`.

## Running the Benchmark

Always run from the repo root (`F:\major_project`).

### 1. Single mock-trial / test video (unlabeled)

```powershell
python case_priority_system/scripts/benchmark_fer_vs_facs.py --video path/to/clip.mp4 --sample-fps 2 --max-frames 300
```

### 2. Video with ground-truth time segments

Create a CSV (`segments.csv`):

```csv
start_sec,end_sec,label
0.0,4.5,neutral
5.0,8.5,happy
9.0,12.0,surprise
```

Run:

```powershell
python case_priority_system/scripts/benchmark_fer_vs_facs.py --video path/to/clip.mp4 --labels segments.csv
```

### 3. Labeled image folder (e.g., FER2013 / CK+ test split)

Subfolder names (`angry/`, `disgust/`, `fear/`, `happy/`, `neutral/`, `sad/`, `surprise/`) are used automatically as ground truth:

```powershell
python case_priority_system/scripts/benchmark_fer_vs_facs.py --image-dir path/to/fer_test_split --max-frames 500
```

### 4. Standalone modes

- FACS-only (zero Hugging Face download): add `--no-fer`
- FER-only (OpenCV Haar face crop): add `--no-facs`
- Force CPU or GPU: `--device cpu` or `--device cuda` (defaults to `auto`)
- Alternate Hugging Face model: `--model dima806/facial_emotions_image_detection`

## Outputs

Saved to `case_priority_system/reports/fer_benchmark_<timestamp>/`:

| File | Contents |
|---|---|
| `frames.csv` | Per-frame/image raw predictions, confidences, strengths, latencies, face counts, and AU signals |
| `summary.json` | Aggregate uptime, latency mean/p50/p95/max, FER-vs-FACS agreement & Cohen's kappa, unmapped classes (`fear`, `compressed_tension`), optional GT metrics, and failure-case preview |
| `report.md` | Thesis/paper-ready Markdown summary with exact reproduction command and scientific limitations |
| `agreement_matrix.png` | FER vs. FACS cross-agreement heatmap (plus ground-truth confusion matrices when labeled) |
| `comparison_timeline.png` | Timestamped expression & score comparison (for video runs) |
| `latency_distribution.png` | Per-frame latency histogram vs. 30 FPS budget (33.3 ms) |

## Explicit Label Alignment & Limitations

| Chakshu FACS pattern | Aligned FER2013 class |
|---|---|
| `neutral` | `neutral` |
| `smile_upward` (`AU6+12`) | `happy` |
| `raised_surprise` (`AU1+2+5+26`) | `surprise` |
| `furrowed_stern` (`AU4+7`) | `angry` |
| `downturned_somber` (`AU1+4+15`) | `sad` |
| `nose_aversion` (`AU9+10`) | `disgust` |
| `compressed_tension` (`AU23+24`) | *(unmapped — tracked separately)* |
| *(no rule in 6-pattern baseline)* | `fear` *(tracked separately)* |

## Unit Tests

Run completely offline (no downloads or GPU required):

```powershell
python -m unittest -v case_priority_system/tests/test_fer_benchmark.py
```
