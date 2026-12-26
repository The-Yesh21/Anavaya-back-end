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
    const statusBadge = document.getElementById("status-badge");
    const statusText = document.getElementById("status-text");
    const flipCamBtn = document.getElementById("flip-cam-btn");
    const torchBtn = document.getElementById("torch-btn");
    const torchLabel = document.getElementById("torch-label");
    const footerVoiceBtn = document.getElementById("footer-voice-btn");
    const footerVoiceLabel = document.getElementById("footer-voice-label");
    const guidanceBanner = document.getElementById("guidance-banner");
    const guidanceText = document.getElementById("guidance-text");
    const resTag = document.getElementById("resolution-tag");
    const permCard = document.getElementById("permission-card");
    const grantBtn = document.getElementById("grant-btn");
    const endStreamBtn = document.getElementById("end-stream-btn");
    const endedCard = document.getElementById("ended-card");
    const resumeStreamBtn = document.getElementById("resume-stream-btn");
    const liveChip = document.getElementById("live-chip");
    const roomMetaLabel = document.getElementById("room-meta-label");
    if (roomMetaLabel && roomId) {
        roomMetaLabel.textContent = `Room ${roomId}`;
    }

    const FEEDBACK_STALE_MS = 2200;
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
        feedbackTimer: null,
        lastCorrection: "",
        lastBannerKey: "",

        // Voice Coaching State
        voiceEnabled: false,
        lastSpokenAt: 0,
        correctionSince: 0,
        correctionSpoken: false,

        // Hardware Controls State
        torchActive: false,
        torchSupported: false,
        endedByUser: false
    };

    const phoneCapture = window.ChakshuCapture.bindPhone(() => state.localStream, () => state.ws);

    function setStatus(text, type = "default") {
        if (!statusText || !statusBadge) return;
        statusText.textContent = text;
        statusBadge.className = "status-pill " + type;
        if (liveChip) {
            liveChip.hidden = type !== "streaming";
        }
    }

    // =========================================================================
    // VOICE COACHING & AUDIO UNLOCK (Web Speech API)
    // =========================================================================
    const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

    function updateVoiceUI() {
        footerVoiceBtn.disabled = !canSpeak;
        footerVoiceBtn.setAttribute("aria-pressed", String(state.voiceEnabled));
        footerVoiceLabel.textContent = canSpeak
            ? (state.voiceEnabled ? "Voice on" : "Voice off")
            : "Voice unavailable";
    }

    function speak(text) {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending) return false;
        const locale = (navigator.languages || [navigator.language]).find(lang => /^en\b/i.test(lang));
        const english = synth.getVoices().filter(v => /^en\b/i.test(v.lang));
        const preferred = english.find(v => v.lang.toLowerCase() === locale?.toLowerCase())
            || english.find(v => v.default) || english.find(v => v.localService) || english[0];
        const line = new SpeechSynthesisUtterance(text);
        if (preferred) line.voice = preferred;
        line.lang = preferred?.lang || locale || "en";
        line.rate = 0.96;
        synth.speak(line);
        state.lastSpokenAt = Date.now();
        return true;
    }

    function toggleVoiceGuide() {
        state.voiceEnabled = !state.voiceEnabled;
        updateVoiceUI();
        if (state.voiceEnabled) {
            state.correctionSpoken = false;
            speak("Voice guidance is on.");
        } else {
            window.speechSynthesis.cancel();
        }
    }

    function updateGuidanceBannerUI(instruction, mode) {
        const key = mode + instruction;
        if (state.lastBannerKey === key) return;
        state.lastBannerKey = key;
        guidanceBanner.className = "guidance-banner " + mode;
        guidanceText.textContent = instruction;
    }

    function handleAlignmentFeedback(alignment) {
        if (!alignment) return;
        clearTimeout(state.feedbackTimer);
        state.feedbackTimer = setTimeout(resetFeedbackState, FEEDBACK_STALE_MS);
        processAlignmentFeedback(alignment);
    }

    function processAlignmentFeedback(alignment) {
        if (!alignment) return;
        if (alignment.status === "tracking" || alignment.isOptimal) {
            updateGuidanceBannerUI("Face in frame", "optimal");
            state.lastCorrection = "";
        } else if (alignment.status === "searching") {
            const prompts = {
                "Keep one person in the frame": "Keep just one person in view.",
                "Adjust the camera so both eyes and the mouth are visible": "Tilt the phone so both eyes and your mouth are in view.",
                "Bring the face into view and check the lighting": "Face the camera in good light."
            };
            const prompt = prompts[alignment.guidance] || alignment.guidance || "Bring your face into view.";
            updateGuidanceBannerUI(prompt, "searching");
            const now = Date.now();
            if (state.lastCorrection !== prompt) {
                state.lastCorrection = prompt;
                state.correctionSince = now;
                state.correctionSpoken = false;
            }
            if (state.voiceEnabled && !document.hidden && !state.correctionSpoken
                && now - state.correctionSince >= 1200 && now - state.lastSpokenAt >= 6000) {
                state.correctionSpoken = speak(prompt);
            }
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
        torchBtn.setAttribute("aria-pressed", String(state.torchActive));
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
    const pairToken = urlParams.get("pair") || "";
    const iceQuery = pairToken
        ? `?room=${encodeURIComponent(roomId || "courtroom")}&pair=${encodeURIComponent(pairToken)}`
        : "";

    async function loadIceConfig() {
        try {
            const res = await fetch(`/api/court/turn-credentials${iceQuery}`);
            if (res.ok) {
                const data = await res.json();
                if (data.enabled && Array.isArray(data.iceServers) && data.iceServers.length) {
                    state.iceServers = data.iceServers;
                    return;
                }
            }
        } catch (_) {}
        try {
            const res = await fetch(`/api/court/rtc-config${iceQuery}`);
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
                videoTrack.onended = () => {
                    if (state.localStream === stream) {
                        setStatus("Camera stopped — tap Allow/Retry", "default");
                        if (permCard) permCard.classList.add("active");
                    }
                };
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
            const name = err && err.name;
            if (name === "NotAllowedError" || name === "PermissionDeniedError") {
                setStatus("Camera permission denied", "default");
            } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
                setStatus("No camera detected", "default");
            } else if (name === "NotReadableError" || name === "TrackStartError") {
                setStatus("Camera busy in another app", "default");
            } else {
                setStatus("Camera unavailable", "default");
            }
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
        clearTimeout(state.feedbackTimer);
        state.lastCorrection = "";
        updateGuidanceBannerUI("Waiting for framing feedback", "waiting");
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
        const pairQs = pairToken ? `?pair=${encodeURIComponent(pairToken)}` : "";
        const wsUrl = `${proto}//${window.location.host}/ws/court/${state.roomId}${pairQs}`;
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

        ws.onclose = (ev) => {
            if (state.ws === ws) state.ws = null;
            for (const { pc } of state.peers.values()) pc.close();
            state.peers.clear();
            resetFeedbackState();
            if (ev && ev.code === 1008) {
                setStatus("Pairing link expired — rescan QR", "default");
                return;
            }
            if (state.endedByUser) {
                setStatus("Stream ended", "ended");
                return;
            }
            setStatus("Disconnected", "default");
            scheduleReconnect();
        };

        ws.onerror = (e) => {
            console.error("WebSocket error:", e);
        };
    }

    async function handleSignalingMessage(msg) {
        switch (msg.type) {
            case "phone_face_request": phoneCapture.request(msg); return;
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
                // Polite-peer rollback avoids WebRTC glare crashes when both sides offer at once.
                if (pc.signalingState !== "stable") {
                    try {
                        await pc.setLocalDescription({ type: "rollback" });
                    } catch (err) {
                        console.debug("SDP rollback skipped:", err);
                    }
                }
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
    // =========================================================================
    // EVENT LISTENERS & USER INTERACTIONS
    // =========================================================================
    if (flipCamBtn) {
        flipCamBtn.addEventListener("click", () => {
            state.facingMode = state.facingMode === "user" ? "environment" : "user";
            initCamera();
        });
    }

    if (torchBtn) {
        torchBtn.addEventListener("click", () => {
            toggleTorch();
        });
    }

    if (footerVoiceBtn) {
        footerVoiceBtn.addEventListener("click", toggleVoiceGuide);
    }

    function endStream() {
        state.endedByUser = true;
        clearTimeout(state.feedbackTimer);
        if (state.voiceEnabled && canSpeak) window.speechSynthesis.cancel();
        if (state.reconnectTimer) {
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = null;
        }
        const trackingCb = document.getElementById("phone-tracking");
        if (trackingCb && trackingCb.checked) {
            trackingCb.checked = false;
            trackingCb.dispatchEvent(new Event("change"));
        }
        if (state.ws) {
            const ws = state.ws;
            ws.onclose = null;
            try {
                if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: "leave" }));
                }
                ws.close();
            } catch (_) {}
            state.ws = null;
        }
        for (const { pc } of state.peers.values()) {
            try { pc.close(); } catch (_) {}
        }
        state.peers.clear();
        if (state.localStream) {
            state.localStream.getTracks().forEach(t => t.stop());
            state.localStream = null;
        }
        if (videoEl) videoEl.srcObject = null;
        if (resTag) resTag.textContent = "";
        setStatus("Stream ended", "ended");
        if (endedCard) endedCard.classList.add("active");
    }

    async function resumeStream() {
        state.endedByUser = false;
        state.reconnectAttempt = 0;
        if (endedCard) endedCard.classList.remove("active");
        setStatus("Reconnecting…", "default");
        await initCamera();
    }

    if (endStreamBtn) {
        endStreamBtn.addEventListener("click", () => {
            if (confirm("End the phone camera stream and turn off your camera?")) {
                endStream();
            }
        });
    }

    if (resumeStreamBtn) {
        resumeStreamBtn.addEventListener("click", () => {
            void resumeStream();
        });
    }

    if (grantBtn) {
        grantBtn.addEventListener("click", () => {
            void resumeStream();
        });
    }


    window.addEventListener("online", () => {
        if (state.endedByUser) return;
        if (!state.ws || state.ws.readyState === WebSocket.CLOSED) {
            state.reconnectAttempt = 0;
            connectSignaling();
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (state.endedByUser) return;
        if (document.visibilityState === "visible") {
            const track = state.localStream?.getVideoTracks?.()[0];
            if (!track || track.readyState === "ended") {
                void initCamera();
            } else if (!state.ws || state.ws.readyState === WebSocket.CLOSED) {
                state.reconnectAttempt = 0;
                connectSignaling();
            }
        }
    });

    window.addEventListener("pagehide", () => {
        clearTimeout(state.feedbackTimer);
        if (state.voiceEnabled && canSpeak) window.speechSynthesis.cancel();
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
        updateVoiceUI();
        await loadIceConfig();
        await initCamera();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
