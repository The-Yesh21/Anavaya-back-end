(() => {
    "use strict";
    let libraryPromise;
    const FACE_LANDMARKS = {
        leftEye: [33, 160, 158, 133, 153, 144],
        rightEye: [362, 385, 387, 263, 373, 380],
        leftIris: 468,
        rightIris: 473,
        lipLeftCorner: 61,
        lipRightCorner: 291,
        lipUpper: 13,      // inner upper lip
        lipLower: 14,      // inner lower lip
        lipMidUpper: 0,    // outer upper lip centre
        lipMidLower: 17,   // outer lower lip centre
        browInnerL: 107,
        browInnerR: 336,
        browOuterL: 70,
        browOuterR: 300,
        eyeTopL: 159,
        eyeTopR: 386,
        eyeOuterL: 33,
        eyeOuterR: 263,
        noseTip: 4,
        upperLipBase: 164,
        chinBottom: 152,
    };


    function lmDist(a, b) {
        return Math.hypot(a.x - b.x, a.y - b.y);
    }
    function eyeAspectRatio(lm, idxs) {
        const v1 = lmDist(lm[idxs[1]], lm[idxs[5]]);
        const v2 = lmDist(lm[idxs[2]], lm[idxs[4]]);
        const h = lmDist(lm[idxs[0]], lm[idxs[3]]);
        return (v1 + v2) / (2.0 * h);
    }

    // Signed HORIZONTAL gaze position for one eye: how far the iris sits from
    // the eye's centre, measured in half eye-widths along the HORIZONTAL axis.
    // +1 = iris at the image-right corner, -1 = image-left corner, 0 = centred.
    // x/y only (the old metric mixed in depth, read one eye, and had no sign,
    // so it could never say which way the person looked).
    function eyeGazeX(lm, eyeIdxs, irisIdx) {
        const a = lm[eyeIdxs[0]];            // outer corner of this eye
        const b = lm[eyeIdxs[3]];            // inner corner of this eye
        const iris = lm[irisIdx];
        if (!a || !b || !iris) return 0;    // iris landmarks missing -> neutral
        const half = Math.abs(b.x - a.x) / 2;
        if (half < 1e-4) return 0;
        return (iris.x - (a.x + b.x) / 2) / half;
    }

    // ---- per-frame signal extraction ------------------------------------
    // Landmark measurements for ONE frame, normalised by the inter-ocular
    // distance so they do not depend on how close the subject sits.
    function extractFaceSignals(lm, aspectRatio = 1) {
        lm = lm.map(point => ({ ...point, y: point.y * aspectRatio }));
        const L = FACE_LANDMARKS;
        // Stable per-face scale: distance between the outer eye corners.
        const unit = Math.max(1e-4, lmDist(lm[L.eyeOuterL], lm[L.eyeOuterR]));

        const lipOpen = lmDist(lm[L.lipUpper], lm[L.lipLower]) / unit;
        const ear = (eyeAspectRatio(lm, L.leftEye) + eyeAspectRatio(lm, L.rightEye)) / 2;
        // Average image-relative iris offsets. Head rotation and occlusion can
        // still bias this approximation; this is not calibrated gaze tracking.
        const gazeX = (eyeGazeX(lm, L.leftEye, L.leftIris) + eyeGazeX(lm, L.rightEye, L.rightIris)) / 2;

        // Geometric landmark cues for subtle expression refinement
        const browL = ((lm[L.eyeTopL].y - lm[L.browInnerL].y) + (lm[L.eyeTopL].y - lm[L.browOuterL].y)) / 2;
        const browR = ((lm[L.eyeTopR].y - lm[L.browInnerR].y) + (lm[L.eyeTopR].y - lm[L.browOuterR].y)) / 2;
        const browEyeRatio = ((browL + browR) / 2) / unit;
        const lipCenterY = (lm[L.lipUpper].y + lm[L.lipLower].y) / 2;
        const cornersAvgY = (lm[L.lipLeftCorner].y + lm[L.lipRightCorner].y) / 2;
        const lipCornerSlope = (lipCenterY - cornersAvgY) / unit;
        const jawRatio = lmDist(lm[L.noseTip], lm[L.chinBottom]) / unit;

        return { lipOpen, ear, gazeX, geometric: { browEyeRatio, lipCornerSlope, jawRatio } };
    }

    // Helper: extracts MediaPipe face blendshapes into a fast key-value map
    function extractFaceBlendshapes(results) {
        const map = {};
        if (results && results.faceBlendshapes && results.faceBlendshapes.length && results.faceBlendshapes[0].categories) {
            for (const cat of results.faceBlendshapes[0].categories) {
                map[cat.categoryName] = cat.score;
            }
        }
        return map;
    }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = src;
            s.async = true;
            s.onload = () => resolve();
            s.onerror = () => reject(new Error("Failed to load " + src));
            document.head.appendChild(s);
        });
    }

    // Loads the official, maintained @mediapipe/tasks-vision bundle (local with CDN fallback).
    function ensureFacePipeLibs() {
        if (typeof window.Vision !== "undefined" && window.Vision.FaceLandmarker) return Promise.resolve();
        if (!libraryPromise) {
            libraryPromise = loadScript("/mediapipe/vision_bundle.js")
                .catch(() => loadScript("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/vision_bundle.js"))
                .catch(error => {
                    libraryPromise = null;
                    throw error;
                });
        }
        return libraryPromise;
    }

    let activeDelegate = "unknown";

    async function createLandmarker() {
        await ensureFacePipeLibs();
        let fileset;
        try {
            fileset = await Vision.FilesetResolver.forVisionTasks("/mediapipe/wasm");
        } catch (err) {
            console.warn("Local MediaPipe wasm resolver failed, trying CDN:", err);
            fileset = await Vision.FilesetResolver.forVisionTasks(
                "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm"
            );
        }
        const modelPaths = [
            "/mediapipe/face_landmarker.task",
            "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
        ];
        const make = async (delegate) => {
            let lastErr = null;
            for (const path of modelPaths) {
                try {
                    const model = await Vision.FaceLandmarker.createFromOptions(fileset, {
                        baseOptions: {
                            modelAssetPath: path,
                            delegate,
                        },
                        runningMode: "VIDEO",
                        numFaces: 2,
                        minFaceDetectionConfidence: 0.5,
                        minFacePresenceConfidence: 0.5,
                        minTrackingConfidence: 0.5,
                        outputFaceBlendshapes: true,
                        outputFacialTransformationMatrixes: true,
                    });
                    activeDelegate = delegate;
                    return model;
                } catch (e) {
                    lastErr = e;
                    console.warn(`FaceLandmarker createFromOptions failed with path ${path}:`, e);
                }
            }
            throw lastErr || new Error("Failed to load FaceLandmarker from all model paths");
        };
        const makeWithTimeout = (delegate, ms = 25000) => new Promise((resolve, reject) => {
            let expired = false;
            const timer = setTimeout(() => { expired = true; reject(new Error(`${delegate} initialization timed out`)); }, ms);
            make(delegate).then(model => {
                clearTimeout(timer);
                if (expired) {
                    try { model.close(); } catch (_) {}
                } else {
                    resolve(model);
                }
            }, error => { clearTimeout(timer); reject(error); });
        });
        try {
            return await makeWithTimeout("GPU", 25000);
        } catch (e) {
            console.warn("GPU FaceLandmarker unavailable or timed out — trying CPU delegate.", e);
            return await makeWithTimeout("CPU", 35000);
        }
    }

    // A short request lease ties capture to the judge's current analysis session.
    // The video uses the already-open local stream; this never requests another camera.
    function bindPhone(getStream, getSocket) {
        const control = document.getElementById("phone-tracking");
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        let model, loading, timer, expiresAt = 0, retryAfter = 0, target, session;
        let lastFrame = -1;

        function stop() {
            clearTimeout(timer);
            expiresAt = 0;
            video.pause();
            video.srcObject = null;
            lastFrame = -1;
            model?.close();
            model = null;
        }

        function active() {
            const stream = getStream();
            const track = stream && stream.getVideoTracks()[0];
            return control.checked && !document.hidden && track?.enabled && !track.muted &&
                track.readyState === "live" && performance.now() < expiresAt &&
                getSocket()?.readyState === WebSocket.OPEN;
        }

        function tick() {
            if (!active()) { stop(); return; }
            try {
                const stream = getStream();
                if (video.srcObject !== stream) {
                    video.srcObject = stream;
                    lastFrame = -1;
                    video.play().catch(() => {});
                }
                const socket = getSocket();
                if (video.readyState >= 2 && video.videoWidth && video.currentTime !== lastFrame && socket.bufferedAmount < 8192) {
                    lastFrame = video.currentTime;
                    const result = model.detectForVideo(video, performance.now());
                    const faces = result.faceLandmarks || [];
                    const visible = faces.length === 1 && window.AnavayaFaceObservations.usableLandmarks(faces[0]);
                    const data = {visible};
                    if (visible) {
                        const {ear, lipOpen, gazeX} = extractFaceSignals(faces[0], video.videoHeight / video.videoWidth);
                        data.signals = {ear, lipOpen, gazeX};
                        data.blendshapes = extractFaceBlendshapes(result);
                    }
                    socket.send(JSON.stringify({type: "phone_face_sample", target_participant_id: target, session, data}));
                }
                timer = setTimeout(tick, 50);
            } catch (error) {
                retryAfter = performance.now() + 30000;
                console.warn("Local camera tracking paused", error);
                stop();
            }
        }

        async function request(msg) {
            if (!control.checked || performance.now() < retryAfter) return;
            target = msg.from_participant_id;
            session = msg.session;
            expiresAt = performance.now() + 2800;
            if (loading || model || !active()) return;
            loading = true;
            try {
                model = await createLandmarker();
                tick();
            } catch (error) {
                retryAfter = performance.now() + 30000;
                console.warn("Local tracking unavailable", error);
                stop();
            } finally {
                loading = false;
            }
        }

        control.addEventListener("change", () => { if (!control.checked) stop(); });
        document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
        window.addEventListener("pagehide", stop);
        return {request};
    }

    window.ChakshuCapture = { FACE_LANDMARKS, extractFaceSignals, extractFaceBlendshapes, ensureFacePipeLibs, createLandmarker, getDelegate: () => activeDelegate, bindPhone };
})();
