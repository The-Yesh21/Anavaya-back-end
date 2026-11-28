/**
 * Chakshu AI — Mobile Companion Camera Client
 * Connects mobile phone camera directly into the Courtroom WebRTC mesh as a high-definition stream.
 * Renders real-time Biometric Face Alignment HUD receiving guidance feedback from the desktop judge station.
 * Provides framing guidance, a torch toggle, and voice coaching.
 */
(() => {
    "use strict";

    // 1. Resolve room ID
    const urlParams = new URLSearchParams(window.location.search);
    let roomId = urlParams.get("room") || "";
    if (!roomId) {
        const parts = window.location.pathname.split("/").filter(Boolean);
        // /court/{room_id}/companion
        if (parts.length >= 2 && parts[0] === "court") {
            roomId = parts[1];
        }
    }

    // Elements
    const videoEl = document.getElementById("mobile-video");
    const hudCanvas = document.getElementById("mobile-hud");
    const statusBadge = document.getElementById("status-badge");
    const statusText = document.getElementById("status-text");
    const flipCamBtn = document.getElementById("flip-cam-btn");
    const torchBtn = document.getElementById("torch-btn");
    const torchLabel = document.getElementById("torch-label");
    const footerVoiceBtn = document.getElementById("footer-voice-btn");
    const footerVoiceIcon = document.getElementById("footer-voice-icon");
    const footerVoiceLabel = document.getElementById("footer-voice-label");
    const guidanceBanner = document.getElementById("guidance-banner");
    const guidanceIcon = document.getElementById("guidance-icon");
    const guidanceCategory = document.getElementById("guidance-category");
    const guidanceText = document.getElementById("guidance-text");
    const emotionBadge = document.getElementById("emotion-badge");
    const emotionDot = document.getElementById("emotion-dot");
    const emotionText = document.getElementById("emotion-text");
    const resTag = document.getElementById("resolution-tag");
    const permCard = document.getElementById("permission-card");
    const grantBtn = document.getElementById("grant-btn");

    const FEEDBACK_STALE_MS = 2200;
    const EMOTION_STALE_MS = 2500;
    const VIDEO_MAX_BITRATE = 3500000; // 3.5 Mbps for crisp 60 FPS 468-point face mesh clarity

    const state = {
        roomId: roomId || "courtroom",
        facingMode: "user",
        localStream: null,
        ws: null,
        reconnectTimer: null,
        reconnectAttempt: 0,
        sessionToken: "",
        myId: "",
        peers: new Map(), // pid -> { pc, iceCandidates }
        iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" }
        ],
        alignmentFeedback: {
            status: "searching",
            quality: 0,
            roll: 0,
            yaw: 1,
            pitch: 0.40,
            scale: 0,
            guidance: "Position face inside guide",
            isOptimal: false,
            countdown: 0
        },
        lastFeedbackAt: 0,
        lastEmotion: null,
        lastEmotionAt: 0,
        lastBannerKey: "",
        lastEmotionKey: "",
        holdProgress: 0,
        rafId: null,

        // Voice Coaching State
        voiceEnabled: true,
        lastSpokenAt: 0,
        lastGuidanceSpoken: "",
        speaking: false,

        // Hardware Controls State
        torchActive: false,
        torchSupported: false
    };

    function setStatus(text, type = "default") {
        if (!statusText || !statusBadge) return;
        statusText.textContent = text;
        statusBadge.className = "status-pill " + type;
    }

    // =========================================================================
    // VOICE COACHING & AUDIO UNLOCK (Web Speech API)
    // =========================================================================
    let audioUnlocked = false;
    function unlockAudioPlayback() {
        if (audioUnlocked) return;
        audioUnlocked = true;
        if ("speechSynthesis" in window) {
            try {
                const u = new SpeechSynthesisUtterance("");
                u.volume = 0;
                window.speechSynthesis.speak(u);
            } catch (_) {}
        }
    }
    window.addEventListener("click", unlockAudioPlayback, { once: true, passive: true });
    window.addEventListener("touchstart", unlockAudioPlayback, { once: true, passive: true });

    function updateVoiceUI() {
        if (footerVoiceBtn) {
            footerVoiceBtn.className = "btn-ctrl " + (state.voiceEnabled ? "active" : "");
            if (footerVoiceIcon) {
                footerVoiceIcon.textContent = state.voiceEnabled ? "🔊" : "🔇";
            }
            if (footerVoiceLabel) {
                footerVoiceLabel.textContent = state.voiceEnabled ? "Voice On" : "Voice Muted";
            }
        }
    }

    function toggleVoiceGuide() {
        unlockAudioPlayback();
        state.voiceEnabled = !state.voiceEnabled;
        if (!state.voiceEnabled) {
            if ("speechSynthesis" in window) {
                try { window.speechSynthesis.cancel(); } catch (_) {}
            }
            state.speaking = false;
        }
        updateVoiceUI();
    }

    function speakVoiceCommand(spokenText) {
        if (!state.voiceEnabled) return;
        if (!spokenText) return;
        if (!("speechSynthesis" in window)) return;

        const now = Date.now();
        const timeSince = now - state.lastSpokenAt;

        // Throttle speech to at most once every 3.5 - 4.0 seconds to prevent chatter
        if (spokenText === state.lastGuidanceSpoken && timeSince < 4000) {
            return;
        }
        if (timeSince < 3500) {
            return;
        }

        try {
            // Cancel previous utterance before speaking a new command
            window.speechSynthesis.cancel();

            const utterance = new SpeechSynthesisUtterance(spokenText);
            utterance.rate = 1.02;
            utterance.pitch = 1.0;
            utterance.volume = 1.0;
            utterance.lang = "en-US";

            utterance.onstart = () => {
                state.speaking = true;
                updateVoiceUI();
            };
            utterance.onend = () => {
                state.speaking = false;
                updateVoiceUI();
            };
            utterance.onerror = () => {
                state.speaking = false;
                updateVoiceUI();
            };

            state.lastSpokenAt = now;
            state.lastGuidanceSpoken = spokenText;
            window.speechSynthesis.speak(utterance);
        } catch (e) {
            console.warn("Speech synthesis failure:", e);
            state.speaking = false;
            updateVoiceUI();
        }
    }

    // =========================================================================
    // GUIDANCE BANNER & HUD LOGIC
    // =========================================================================
    function updateGuidanceBannerUI(instruction, mode, icon = "🎯", category = "Biometric Face Alignment") {
        if (!guidanceBanner || !guidanceText) return;
        const key = `${mode}|${icon}|${category}|${instruction}`;
        if (state.lastBannerKey === key) return;
        state.lastBannerKey = key;

        guidanceBanner.className = "guidance-banner " + mode;
        guidanceText.textContent = instruction;
        if (guidanceIcon) guidanceIcon.textContent = icon;
        if (guidanceCategory) guidanceCategory.textContent = category;
    }

    function updateEmotionBadgeUI(emotion) {
        if (!emotionBadge || !emotionText) return;
        if (!emotion || !emotion.label) {
            if (state.lastEmotionKey !== "hidden") {
                state.lastEmotionKey = "hidden";
                emotionBadge.classList.remove("visible");
                emotionText.textContent = "";
            }
            return;
        }

        const label = String(emotion.label).toUpperCase();
        const conf = Number.isFinite(emotion.confidence) ? `${Math.round(emotion.confidence)}%` : "";
        const stress = Number.isFinite(emotion.stressIndex) ? `${Math.round(emotion.stressIndex)}% STRESS` : "";
        const color = emotion.color || "#10b981";
        const text = [label, conf, stress].filter(Boolean).join(" · ");
        const key = `${text}|${color}`;
        if (state.lastEmotionKey === key) return;
        state.lastEmotionKey = key;

        emotionText.textContent = text;
        if (emotionDot) {
            emotionDot.style.background = color;
            emotionDot.style.color = color;
        }
        emotionBadge.style.borderColor = color;
        emotionBadge.classList.add("visible");
    }

    function handleAlignmentFeedback(alignment) {
        if (!alignment) return;
        const now = Date.now();
        state.alignmentFeedback = alignment;
        state.lastFeedbackAt = now;
        if (typeof alignment.holdProgress === "number" && Number.isFinite(alignment.holdProgress)) {
            state.holdProgress = Math.max(0, Math.min(1, alignment.holdProgress));
        }
        if (alignment.emotion && alignment.emotion.label) {
            state.lastEmotion = alignment.emotion;
            state.lastEmotionAt = now;
            updateEmotionBadgeUI(alignment.emotion);
        }
        processAlignmentFeedback(alignment);
    }

    function processAlignmentFeedback(alignment) {
        if (!alignment) return;
        const { isOptimal, guidance = "", roll = 0, yaw = 1, pitch = 0.40, scale = 0 } = alignment;
        const gLower = (guidance || "").toLowerCase();

        if (isOptimal) {
            updateGuidanceBannerUI("OPTIMAL ALIGNMENT - HOLD STEADY", "optimal", "✨", "Biometric Lock Acquired");
            speakVoiceCommand("Optimal alignment acquired. Please remain steady.");
            return;
        }

        // 1. Too far from camera
        if (gLower.includes("closer") || (scale > 0 && scale < 0.17)) {
            updateGuidanceBannerUI("MOVE CLOSER", "correcting", "🔍", "Distance Adjustment");
            speakVoiceCommand("Please move closer to the camera.");
        }
        // 2. Too close to camera
        else if (gLower.includes("further") || gLower.includes("back") || scale > 0.35) {
            updateGuidanceBannerUI("STEP BACK", "correcting", "📏", "Distance Adjustment");
            speakVoiceCommand("Please step slightly back.");
        }
        // 3. Face turned / Yaw offset
        else if (gLower.includes("turn") || gLower.includes("face right") || gLower.includes("face left") || Math.abs(yaw - 1) > 0.16) {
            updateGuidanceBannerUI("TURN FACE TO CENTER", "correcting", "🔄", "Orientation Adjustment");
            speakVoiceCommand("Please face the camera directly.");
        }
        // 4. Head tilted / Pitch or Roll offset
        else if (gLower.includes("tilt") || gLower.includes("chin") || gLower.includes("level") || Math.abs(roll) > 5.0 || Math.abs(pitch - 0.40) > 0.08) {
            updateGuidanceBannerUI("KEEP HEAD LEVEL", "correcting", "⚖️", "Posture Adjustment");
            speakVoiceCommand("Please keep your head level.");
        }
        // 5. General centering
        else if (gLower.includes("center") || gLower.includes("right") || gLower.includes("left")) {
            updateGuidanceBannerUI("ALIGNING... CENTER FACE IN GUIDE", "correcting", "🎯", "Position Adjustment");
        }
        // 6. Searching
        else {
            updateGuidanceBannerUI("Position your face inside the guide", "searching", "🎯", "Biometric Face Alignment");
        }
    }

    // =========================================================================
    // HARDWARE CONTROLS (Torch / Flashlight & Camera Switch)
    // =========================================================================
    function inspectTorchSupport() {
        if (!state.localStream) return;
        const track = state.localStream.getVideoTracks()[0];
        if (!track) return;

        try {
            const caps = track.getCapabilities ? track.getCapabilities() : {};
            state.torchSupported = Boolean(caps && "torch" in caps && caps.torch);
            if (torchBtn) {
                torchBtn.disabled = !state.torchSupported;
                torchBtn.style.display = state.torchSupported ? "inline-flex" : "none";
            }
        } catch (_) {
            state.torchSupported = false;
            if (torchBtn) torchBtn.style.display = "none";
        }
        updateTorchUI();
    }

    function updateTorchUI() {
        if (!torchBtn || !torchLabel) return;
        torchBtn.className = "btn-ctrl " + (state.torchActive ? "active" : "");
        torchLabel.textContent = state.torchActive ? "Torch On" : "Torch Off";
    }

    async function toggleTorch() {
        if (!state.localStream || !state.torchSupported) return;
        const track = state.localStream.getVideoTracks()[0];
        if (!track) return;

        try {
            state.torchActive = !state.torchActive;
            await track.applyConstraints({
                advanced: [{ torch: state.torchActive }]
            });
            updateTorchUI();
        } catch (err) {
            console.warn("Torch constraint application error:", err);
            state.torchActive = false;
            updateTorchUI();
        }
    }

    // =========================================================================
    // ICE CONFIG & CAMERA
    // =========================================================================
    async function loadIceConfig() {
        try {
            const res = await fetch("/api/court/turn-credentials");
            if (res.ok) {
                const data = await res.json();
                if (data.enabled && Array.isArray(data.iceServers) && data.iceServers.length) {
                    state.iceServers = data.iceServers;
                    return;
                }
            }
        } catch (_) {}
        try {
            const res = await fetch("/api/court/rtc-config");
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data.iceServers) && data.iceServers.length) {
                    state.iceServers = data.iceServers;
                }
            }
        } catch (_) {}
    }

    async function applyCameraAutofocusAndExposure(videoTrack) {
        if (!videoTrack || !videoTrack.getCapabilities || !videoTrack.applyConstraints) return;
        try {
            const caps = videoTrack.getCapabilities() || {};
            const adv = {};
            if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
                adv.focusMode = "continuous";
            }
            if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes("continuous")) {
                adv.exposureMode = "continuous";
            }
            if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes("continuous")) {
                adv.whiteBalanceMode = "continuous";
            }
            if (Object.keys(adv).length > 0) {
                await videoTrack.applyConstraints({ advanced: [adv] });
            }
        } catch (err) {
            console.debug("Continuous AF/AE constraints not applied:", err);
        }
    }

    async function configureVideoSenderParameters(pc) {
        if (!pc || !pc.getSenders) return;
        const videoSender = pc.getSenders().find(s => s.track && s.track.kind === "video");
        if (!videoSender || !videoSender.getParameters || !videoSender.setParameters) return;

        const params = videoSender.getParameters();
        if (!Array.isArray(params.encodings) || params.encodings.length === 0) {
            params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = VIDEO_MAX_BITRATE;
        params.encodings[0].maxFramerate = 60;
        params.encodings[0].scaleResolutionDownBy = 1.0;
        params.degradationPreference = "maintain-resolution";

        try {
            await videoSender.setParameters(params);
        } catch (err) {
            // Fallback for browsers that reject degradationPreference on RTCRtpSendParameters
            try {
                delete params.degradationPreference;
                await videoSender.setParameters(params);
            } catch (err2) {
                console.debug("RTCRtpSender setParameters skipped:", err2);
            }
        }
    }

    async function acquireVideoStream() {
        const tiers = [
            {
                audio: false,
                video: {
                    facingMode: state.facingMode,
                    width: { ideal: 1920, max: 3840 },
                    height: { ideal: 1080, max: 2160 },
                    frameRate: { ideal: 60 }
                }
            },
            {
                audio: false,
                video: {
                    facingMode: state.facingMode,
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                    frameRate: { ideal: 60 }
                }
            },
            {
                audio: false,
                video: { facingMode: state.facingMode }
            }
        ];

        let lastErr = null;
        for (const constraints of tiers) {
            try {
                return await navigator.mediaDevices.getUserMedia(constraints);
            } catch (err) {
                lastErr = err;
                if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
                    throw err;
                }
            }
        }
        throw lastErr;
    }

    async function initCamera() {
        if (state.localStream) {
            state.localStream.getTracks().forEach(t => t.stop());
            state.localStream = null;
        }
        state.torchActive = false;

        try {
            const stream = await acquireVideoStream();
            state.localStream = stream;
            videoEl.srcObject = stream;
            videoEl.classList.toggle("rear", state.facingMode === "environment");

            if (permCard) permCard.classList.remove("active");

            // Inspect actual resolution & enable continuous AF/AE for face mesh clarity
            const videoTrack = stream.getVideoTracks()[0];
            if (videoTrack) {
                await applyCameraAutofocusAndExposure(videoTrack);
                const settings = videoTrack.getSettings ? videoTrack.getSettings() : {};
                if (resTag) {
                    const fps = settings.frameRate ? ` · ${Math.round(settings.frameRate)} fps` : "";
                    resTag.textContent = settings.width && settings.height
                        ? `${settings.width}×${settings.height}${fps}`
                        : "";
                }

                // Update tracks in existing peer connections and enforce bitrate/resolution
                for (const { pc } of state.peers.values()) {
                    const senders = pc.getSenders();
                    const videoSender = senders.find(s => s.track && s.track.kind === "video");
                    if (videoSender) {
                        await videoSender.replaceTrack(videoTrack).catch(() => {});
                    } else {
                        pc.addTrack(videoTrack, stream);
                    }
                    await configureVideoSenderParameters(pc);
                }
            }

            inspectTorchSupport();
            if (!state.ws || state.ws.readyState === WebSocket.CLOSED) connectSignaling();
        } catch (err) {
            console.error("Camera access failed:", err);
            if (permCard) permCard.classList.add("active");
            setStatus("Camera Blocked", "default");
        }
    }

    // =========================================================================
    // WEBSOCKET SIGNALING & WEBRTC MESH
    // =========================================================================
    function sendSignal(payload) {
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            state.ws.send(JSON.stringify(payload));
            return true;
        }
        return false;
    }

    function scheduleReconnect() {
        if (state.reconnectTimer) return;
        const baseMs = Math.min(10000, 1000 * Math.pow(2, state.reconnectAttempt));
        const jitterMs = Math.round(Math.random() * 400);
        const delayMs = baseMs + jitterMs;
        state.reconnectAttempt = Math.min(state.reconnectAttempt + 1, 5);
        console.warn(`WebSocket closed. Reconnecting in ${delayMs}ms...`);
        state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null;
            connectSignaling();
        }, delayMs);
    }

    function resetFeedbackState() {
        state.lastFeedbackAt = 0;
        state.lastEmotion = null;
        state.lastEmotionAt = 0;
        state.holdProgress = 0;
        updateEmotionBadgeUI(null);
        updateGuidanceBannerUI("Position your face inside the guide", "searching", "🎯");
    }

    function connectSignaling() {
        if (state.reconnectTimer) {
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = null;
        }
        if (state.ws) {
            if (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING) {
                return;
            }
            state.ws.onopen = null;
            state.ws.onmessage = null;
            state.ws.onclose = null;
            state.ws.onerror = null;
            try { state.ws.close(); } catch (_) {}
            state.ws = null;
        }

        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${proto}//${window.location.host}/ws/court/${state.roomId}`;
        setStatus("Connecting...", "default");

        const ws = new WebSocket(wsUrl);
        state.ws = ws;

        ws.onopen = () => {
            state.reconnectAttempt = 0;
            console.log("WebSocket connected to courtroom:", state.roomId);
            setStatus("Registering...", "default");
            // Join as Companion Camera
            sendSignal({
                type: "join",
                name: "Mobile 4K Witness Cam",
                role: "Companion"
            });
        };

        ws.onmessage = async (event) => {
            try {
                const msg = JSON.parse(event.data);
                await handleSignalingMessage(msg);
            } catch (e) {
                console.error("Companion signaling error:", e);
            }
        };

        ws.onclose = () => {
            if (state.ws === ws) state.ws = null;
            for (const { pc } of state.peers.values()) pc.close();
            state.peers.clear();
            resetFeedbackState();
            setStatus("Disconnected", "default");
            scheduleReconnect();
        };

        ws.onerror = (e) => {
            console.error("WebSocket error:", e);
        };
    }

    async function handleSignalingMessage(msg) {
        switch (msg.type) {
            case "room_state": {
                state.myId = msg.me ? msg.me.participant_id : "";
                state.sessionToken = msg.session_token || "";
                setStatus("Joined · Connecting video", "online");

                // As newcomer, initiate WebRTC offer to all existing participants (Judge, etc.)
                const participants = msg.room && msg.room.participants ? msg.room.participants : [];
                for (const p of participants) {
                    if (p.participant_id !== state.myId) {
                        await initiatePeerConnection(p.participant_id);
                    }
                }
                break;
            }

            case "participant_joined": {
                const pid = msg.participant ? msg.participant.participant_id : null;
                if (pid && pid !== state.myId && !state.peers.has(pid)) {
                    getOrCreatePeerConnection(pid);
                }
                break;
            }

            case "sdp_offer": {
                const remotePid = msg.from_participant_id;
                const pc = getOrCreatePeerConnection(remotePid);
                await pc.setRemoteDescription(new RTCSessionDescription(msg.data));
                await flushIceCandidates(remotePid);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await configureVideoSenderParameters(pc);
                sendSignal({
                    type: "sdp_answer",
                    target_participant_id: remotePid,
                    data: answer
                });
                break;
            }

            case "sdp_answer": {
                const remotePid = msg.from_participant_id;
                const peer = state.peers.get(remotePid);
                if (peer && peer.pc) {
                    await peer.pc.setRemoteDescription(new RTCSessionDescription(msg.data));
                    await flushIceCandidates(remotePid);
                }
                break;
            }

            case "ice_candidate": {
                const remotePid = msg.from_participant_id;
                if (!remotePid || !msg.data) break;
                getOrCreatePeerConnection(remotePid);
                state.peers.get(remotePid).iceCandidates.push(msg.data);
                await flushIceCandidates(remotePid);
                break;
            }

            case "participant_left": {
                const peer = state.peers.get(msg.participant_id);
                if (peer) peer.pc.close();
                state.peers.delete(msg.participant_id);
                break;
            }

            case "alignment_feedback": {
                if (msg.alignment) {
                    handleAlignmentFeedback(msg.alignment);
                }
                break;
            }
        }
    }

    async function flushIceCandidates(remotePid) {
        const peer = state.peers.get(remotePid);
        if (!peer?.pc.remoteDescription) return;
        for (const candidate of peer.iceCandidates.splice(0)) {
            try {
                await peer.pc.addIceCandidate(candidate);
            } catch (error) {
                console.warn("Error adding ICE candidate:", error);
            }
        }
    }

    function getOrCreatePeerConnection(remotePid) {
        if (state.peers.has(remotePid)) {
            return state.peers.get(remotePid).pc;
        }

        const pc = new RTCPeerConnection({ iceServers: state.iceServers });

        if (state.localStream) {
            state.localStream.getTracks().forEach(track => {
                pc.addTrack(track, state.localStream);
            });
            configureVideoSenderParameters(pc);
        }

        pc.onicecandidate = (e) => {
            if (e.candidate) {
                sendSignal({
                    type: "ice_candidate",
                    target_participant_id: remotePid,
                    data: e.candidate
                });
            }
        };

        pc.onconnectionstatechange = () => {
            console.log(`Peer ${remotePid} connection state:`, pc.connectionState);
            if (pc.connectionState === "connected") {
                setStatus("Video connected", "streaming");
                configureVideoSenderParameters(pc);
            } else if (pc.connectionState === "failed" &&
                ![...state.peers.values()].some(peer => peer.pc.connectionState === "connected")) {
                setStatus("Video connection failed", "default");
            }
        };

        // DataChannel for low-latency biometric alignment sync
        pc.ondatachannel = (e) => {
            const dc = e.channel;
            dc.onmessage = (evt) => {
                try {
                    const data = JSON.parse(evt.data);
                    if (data.type === "alignment_feedback" && data.alignment) {
                        handleAlignmentFeedback(data.alignment);
                    }
                } catch (_) {}
            };
        };

        state.peers.set(remotePid, { pc, iceCandidates: [] });
        return pc;
    }

    async function initiatePeerConnection(remotePid) {
        const pc = getOrCreatePeerConnection(remotePid);
        try {
            const dc = pc.createDataChannel("companion_ctrl");
            dc.onmessage = (evt) => {
                try {
                    const data = JSON.parse(evt.data);
                    if (data.type === "alignment_feedback" && data.alignment) {
                        handleAlignmentFeedback(data.alignment);
                    }
                } catch (_) {}
            };
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await configureVideoSenderParameters(pc);
            sendSignal({
                type: "sdp_offer",
                target_participant_id: remotePid,
                data: offer
            });
        } catch (e) {
            console.error("Failed to initiate offer:", e);
        }
    }

    // =========================================================================
    // CANVAS HUD RENDERING LOOP
    // =========================================================================
    function resizeCanvas() {
        if (!hudCanvas) return;
        const rect = hudCanvas.parentElement.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        hudCanvas.width = rect.width * dpr;
        hudCanvas.height = rect.height * dpr;
    }

    function renderHUD() {
        if (hudCanvas) {
            const ctx = hudCanvas.getContext("2d");
            ctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);

            // Compute stability progress and feedback freshness
            const now = Date.now();
            const feedback = state.alignmentFeedback;
            const isFresh = (now - state.lastFeedbackAt) < FEEDBACK_STALE_MS;
            const isEmotionFresh = state.lastEmotion && (now - state.lastEmotionAt) < EMOTION_STALE_MS;

            let pose = feedback;
            if (!isFresh) {
                pose = {
                    status: "searching",
                    quality: 0,
                    roll: 0,
                    yaw: 1,
                    pitch: 0.40,
                    scale: 0,
                    guidance: "Position face inside guide",
                    isOptimal: false
                };
                state.holdProgress = 0;
                updateGuidanceBannerUI("Position your face inside the guide", "searching", "🎯");
                updateEmotionBadgeUI(null);
            } else {
                if (typeof feedback.holdProgress !== "number") {
                    if (pose.isOptimal) {
                        state.holdProgress = Math.min(1, state.holdProgress + 0.016 / 2.0);
                    } else {
                        state.holdProgress = Math.max(0, state.holdProgress - 0.05);
                    }
                }
                updateEmotionBadgeUI(isEmotionFresh ? state.lastEmotion : null);
            }

            if (window.AnavayaFaceObservations && window.AnavayaFaceObservations.drawBiometricAlignmentHUD) {
                window.AnavayaFaceObservations.drawBiometricAlignmentHUD(
                    ctx,
                    hudCanvas.width,
                    hudCanvas.height,
                    pose,
                    state.holdProgress
                );
            }
        }
        state.rafId = requestAnimationFrame(renderHUD);
    }

    // =========================================================================
    // EVENT LISTENERS & USER INTERACTIONS
    // =========================================================================
    if (flipCamBtn) {
        flipCamBtn.addEventListener("click", () => {
            unlockAudioPlayback();
            state.facingMode = state.facingMode === "user" ? "environment" : "user";
            initCamera();
        });
    }

    if (torchBtn) {
        torchBtn.addEventListener("click", () => {
            unlockAudioPlayback();
            toggleTorch();
        });
    }

    if (footerVoiceBtn) {
        footerVoiceBtn.addEventListener("click", toggleVoiceGuide);
    }

    if (grantBtn) {
        grantBtn.addEventListener("click", () => {
            unlockAudioPlayback();
            initCamera();
        });
    }

    if (hudCanvas) new ResizeObserver(resizeCanvas).observe(hudCanvas.parentElement);

    window.addEventListener("online", () => {
        if (!state.ws || state.ws.readyState === WebSocket.CLOSED) {
            state.reconnectAttempt = 0;
            connectSignaling();
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && (!state.ws || state.ws.readyState === WebSocket.CLOSED)) {
            state.reconnectAttempt = 0;
            connectSignaling();
        }
    });

    window.addEventListener("pagehide", () => {
        if (state.reconnectTimer) {
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = null;
        }
        if (state.ws) {
            state.ws.onclose = null;
            try { state.ws.close(); } catch (_) {}
            state.ws = null;
        }
        for (const { pc } of state.peers.values()) pc.close();
        state.peers.clear();
        if (state.localStream) {
            state.localStream.getTracks().forEach(t => t.stop());
            state.localStream = null;
        }
    });

    // Boot
    async function boot() {
        resizeCanvas();
        updateVoiceUI();
        await loadIceConfig();
        await initCamera();
        renderHUD();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
