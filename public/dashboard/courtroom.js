/* ============================================================
   Anavaya — Live Courtroom client
   - WebSocket signaling at /ws/court/{room_id}
   - WebRTC full-mesh audio (newcomer initiates offers)
   - Live transcript + structured courtroom actions
   ============================================================ */

(() => {
    "use strict";

    // ---- resolve room id from the URL -----------------------------------
    const pathParts = window.location.pathname.split("/");
    const ROOM_ID = pathParts[pathParts.length - 1] || pathParts[pathParts.length - 2];

    // ---- role metadata (mirrors the backend) ----------------------------
    const ROLES = [
        { id: "Judge",        label: "Judge",             tag: "Presides, rules (one only)" },
        { id: "Defence",      label: "Defence Counsel",   tag: "Defends accused · more than one allowed" },
        { id: "Prosecution",  label: "Prosecution",       tag: "Argues the case · more than one allowed" },
        { id: "Witness",      label: "Witness",           tag: "Gives testimony · more than one allowed" },
    ];
    const ROLE_ACCENT = {
        Judge: "#A87E2F",
        Defence: "#C25606",
        Prosecution: "#B3402E",
        Witness: "#8B5C9E",
        system: "#8B8471",
    };

    // role-specific quick actions shown in the action bar
    const QUICK_ACTIONS = {
        Judge: [
            { label: "Sustain",        text: "Objection sustained.",            cls: "ruling" },
            { label: "Overrule",       text: "Objection overruled.",            cls: "ruling" },
            { label: "Warn witness",   text: "The witness is directed to answer the question.", cls: "ruling" },
        ],
        Defence: [
            { label: "Case Context & Evidence", text: "", cls: "action-context-btn", isContextTrigger: true, icon: "folder-open" },
            { label: "Object",         text: "Objection — ",                    cls: "objection" },
            { label: "Examine witness",text: "Witness, please state for the record: ", cls: "" },
            { label: "No further questions", text: "No further questions, Your Honour.", cls: "" },
        ],
        Prosecution: [
            { label: "Object",         text: "Objection — ",                    cls: "objection" },
            { label: "Examine witness",text: "Witness, please state for the record: ", cls: "" },
            { label: "No further questions", text: "No further questions, Your Honour.", cls: "" },
        ],
        Witness: [
            { label: "I don't recall", text: "I do not recall.",                cls: "" },
            { label: "Affirm",         text: "Yes, that is correct.",           cls: "" },
        ],
    };

    // ---- state ----------------------------------------------------------
    const state = {
        sessionToken: "",
        me: null,                  // { participant_id, name, role, display_role }
        participants: [],          // roster from server
        selectedRole: null,
        ws: null,
        // The live mic starts CLOSED: participants are heard only while they
        // hold the Hold to Talk button (or explicitly open the mic with the
        // roster toggle). Previously the mic track stayed enabled from join,
        // so the whole room heard every participant continuously.
        micEnabled: false,
        videoEnabled: true,
        // Judge-controlled room-wide live-transcript visibility (default on).
        transcriptEnabled: true,
        iEnded: false,            // this client clicked End Session (Judge) — return to dashboard after adjournment
        localStream: null,         // local audio + video, shared with every peer + the self-view
        localStreamPromise: null,   // in-flight getUserMedia (dedupes concurrent requests)
        companionCameraActive: null, // participant ID of the phone whose video is playing
        companionBannerDismissed: false,
        clientDevice: (() => {
            const ua = navigator.userAgent || "";
            const uaMobile = Boolean(navigator.userAgentData && navigator.userAgentData.mobile);
            const regexMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
            const coarseTouch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches && window.innerWidth <= 920;
            const isMobile = uaMobile || regexMobile || coarseTouch;
            return { isMobile, label: isMobile ? "Mobile 60 FPS" : "Laptop / Desktop" };
        })(),
        peers: new Map(),          // participant_id -> { pc, audio, videoTrack, status, … }
        pendingOfferTargets: new Set(), // pids we still need to offer to once our stream is ready
    };

    // Persistent <video> element per participant (roster tiles rebuild, streams don't).
    const videoEls = new Map();    // participant_id -> <video>

    // Per-peer live volume, keyed by participant_id. Survives roster rebuilds
    // and re-offer / reconnect cycles — a slider stays where you left it.
    const peerVolumes = new Map();  // participant_id -> { gain: GainNode, level: number }

    // Smallest sensible lift for a newly-joined participant whose mic level is
    // unknown. Quieter-than-usual courtroom mics are common; a small boost makes
    // them audible without making a loud participant painful.
    const DEFAULT_PEER_GAIN = 1.4;  // ~ +3 dB; each tile's slider can raise it further.

    // ---- element refs ---------------------------------------------------
    const $ = (id) => document.getElementById(id);
    const els = {
        joinOverlay: $("join-overlay"),
        joinCaseTitle: $("join-case-title"),
        joinSubtitle: $("join-subtitle"),
        joinCountdown: $("join-countdown"),
        rolePicker: $("role-picker"),
        joinForm: $("join-form"),
        joinName: $("join-name"),
        enterBtn: $("enter-btn"),
        joinError: $("join-error"),
        root: $("courtroom-root"),
        caseTitle: $("court-case-title"),
        roomId: $("court-room-id"),
        phaseBadge: $("court-phase-badge"),
        rosterList: $("roster-list"),
        rosterOnline: $("roster-online"),
        videoStage: $("video-stage"),
        mediaNotice: $("media-notice"),
        mediaNoticeText: $("media-notice-text"),
        mediaRetryBtn: $("media-retry-btn"),
        transcriptCount: $("transcript-count"),
        contextHeadSub: $("context-head-sub"),
        phaseHeadSub: $("phase-head-sub"),
        phaseControls: $("phase-controls"),
        phaseButtons: $("phase-buttons"),
        youAreRole: $("you-are-role"),
        quickActions: $("quick-actions"),
        statementForm: $("statement-form"),
        statementInput: $("statement-input"),
        transcriptFeed: $("transcript-feed"),
        copyInviteBtn: $("copy-invite-btn"),
        downloadTranscriptBtn: $("download-transcript-btn"),
        pushToTalkBtn: $("push-to-talk-btn"),
        dictateStatus: $("dictate-status"),
        remoteAudioHost: $("remote-audio-host"),
        asrStatus: $("asr-status"),
        toast: $("toast"),
        endSessionBtn: $("end-session-btn"),
        sessionEndedPanel: $("session-ended-panel"),
        endedMdLink: $("ended-md-link"),
        endedPdfLink: $("ended-pdf-link"),
        endedReportLink: $("ended-report-link"),
        sessionReportBtn: $("session-report-btn"),
        downloadReportBtn: $("download-report-btn"),
        caseContext: $("case-context"),
        contextRefreshBtn: $("context-refresh-btn"),
        contextSwitchBtn: $("context-switch-btn"),
        ccUnlinked: $("cc-unlinked"),
        ccLinkSelect: $("cc-link-select"),
        ccLinkBtn: $("cc-link-btn"),
        ccLinkedDetails: $("cc-linked-details"),
        transcriptPowerBtn: $("transcript-power-btn"),
        transcriptOffNote: $("transcript-off-note"),
        transcriptPanel: $("transcript-panel"),
        joinError: $("join-error"),
    };

    // ====================================================================
    // INIT
    // ====================================================================
    async function init() {
        lucide.createIcons();
        await loadRoomPreview();
        await loadRtcConfig();
        maybeShowMediaWarning();
        renderRolePicker();
        els.joinForm.addEventListener("submit", onJoin);
        els.statementForm.addEventListener("submit", onStatement);
        if (window.visualViewport) {
            // Keep the dock above keyboards that resize only the visual viewport.
            const syncKeyboardHeight = () => {
                const viewport = window.visualViewport;
                const typing = document.activeElement === els.statementInput && viewport.scale === 1;
                if (typing) els.root.style.setProperty("--court-keyboard-height", `${viewport.height}px`);
                else els.root.style.removeProperty("--court-keyboard-height");
            };
            window.visualViewport.addEventListener("resize", syncKeyboardHeight);
            els.statementInput.addEventListener("focus", syncKeyboardHeight);
            els.statementInput.addEventListener("blur", syncKeyboardHeight);
        }
        els.copyInviteBtn.addEventListener("click", copyInvite);
        els.downloadTranscriptBtn.addEventListener("click", downloadTranscript);
        const pdfBtn = document.getElementById("download-transcript-pdf-btn");
        if (pdfBtn) pdfBtn.addEventListener("click", downloadTranscriptPdf);
        if (els.downloadReportBtn) els.downloadReportBtn.addEventListener("click", () => {
            window.location.href = `/api/court/rooms/${ROOM_ID}/session-report.pdf`;
        });
        if (els.contextRefreshBtn) els.contextRefreshBtn.addEventListener("click", refreshCaseContext);
        if (els.contextSwitchBtn) els.contextSwitchBtn.addEventListener("click", toggleCasePicker);
        if (els.ccLinkBtn) els.ccLinkBtn.addEventListener("click", linkSelectedCase);
        initCollapsiblePanels();
        if (els.pushToTalkBtn) initPushToTalk();
        if (els.endSessionBtn) els.endSessionBtn.addEventListener("click", requestEndSession);
        const leaveCallBtn = $("leave-call-btn");
        if (leaveCallBtn) {
            leaveCallBtn.addEventListener("click", () => {
                if (typeof window.__handleLeaveCall === "function") {
                    window.__handleLeaveCall();
                } else {
                    requestEndSession();
                }
            });
        }
        const ctrlMicBtn = $("control-mic-btn");
        if (ctrlMicBtn) ctrlMicBtn.addEventListener("click", toggleMic);
        const ctrlCamBtn = $("control-cam-btn");
        if (ctrlCamBtn) ctrlCamBtn.addEventListener("click", toggleVideo);
        if (els.mediaRetryBtn) els.mediaRetryBtn.addEventListener("click", () => restartMediaConnections());

        // Companion Camera Modal Bindings
        const companionBtn = $("face-companion-btn");
        if (companionBtn) companionBtn.addEventListener("click", openCompanionModal);
        const companionClose = $("companion-modal-close");
        if (companionClose) companionClose.addEventListener("click", closeCompanionModal);
        const companionCopy = $("companion-copy-btn");
        if (companionCopy) companionCopy.addEventListener("click", copyCompanionLink);
        const companionModal = $("companion-modal");
        if (companionModal) {
            companionModal.addEventListener("click", (e) => {
                if (e.target === companionModal) closeCompanionModal();
            });
        }
        const dcbScanBtn = $("dcb-scan-btn");
        if (dcbScanBtn) dcbScanBtn.addEventListener("click", openCompanionModal);
        const dcbDismissBtn = $("dcb-dismiss-btn");
        if (dcbDismissBtn) {
            dcbDismissBtn.addEventListener("click", () => {
                state.companionBannerDismissed = true;
                updateDeviceBannerUI();
            });
        }
        updateDeviceBannerUI();

        if (!("ontouchstart" in window)) els.joinName.focus();
    }

    // Fetch room metadata to show in the join card + disable taken roles.
    async function loadRoomPreview() {
        try {
            const previewUrl = (window.AnavayaNode && typeof window.AnavayaNode.apiUrl === "function")
                ? window.AnavayaNode.apiUrl(`/api/court/rooms/${ROOM_ID}`)
                : `/api/court/rooms/${ROOM_ID}`;
            const res = await fetch(previewUrl);
            if (!res.ok) {
                if (res.status === 401 || res.status === 403) {
                    els.joinCaseTitle.textContent = "Workspace sign-in required";
                    els.joinSubtitle.textContent = "Sign in on this device, then reopen this invitation.";
                    els.enterBtn.disabled = true;
                } else if (res.status === 404) {
                    els.joinCaseTitle.textContent = "Room not found";
                    els.joinSubtitle.textContent = "This trial does not exist. Check your invite link.";
                    els.enterBtn.disabled = true;
                }
                return;
            }
            const room = await res.json();
            els.joinCaseTitle.textContent = room.case_title;
            els.caseTitle.textContent = room.case_title;
            els.roomId.textContent = room.room_id;
            els.phaseBadge.textContent = room.phase;
            state.participants = room.participants;
            renderCaseContext(room.case_context);
            setReportButtons(room.status);
            // A room the Judge already adjourned cannot be joined again —
            // show the ended card with the record download links instead.
            if (room.status === "ended") {
                showEndedJoinCard(room);
            }
            // Seed any existing transcript so a late joiner sees history.
            renderTranscript(room.transcript);
        } catch (e) {
            console.error("Failed to load room preview:", e);
            if (window.AnavayaNode && typeof window.AnavayaNode.showStandbyModal === "function") {
                window.AnavayaNode.showStandbyModal("Live Virtual Courtroom (WebRTC Mesh & Whisper GPU)");
            }
        }
    }

    // ====================================================================
    // CASE CONTEXT (linked case: parties, evidence, links)
    // ====================================================================
    async function populateCourtroomCaseSelect(selectedCaseId = "") {
        const sel = document.getElementById("cc-link-select");
        if (!sel) return;
        try {
            const res = await fetch("/api/case-registry");
            if (!res.ok) return;
            const cases = await res.json();
            sel.innerHTML = '<option value="">Select registered case…</option>';
            for (const c of cases) {
                const opt = document.createElement("option");
                opt.value = c.case_id;
                opt.textContent = `${c.case_id} — ${c.title} (${c.document_count} doc${c.document_count === 1 ? "" : "s"})`;
                if (selectedCaseId && c.case_id === selectedCaseId) opt.selected = true;
                sel.appendChild(opt);
            }
        } catch (e) {
            console.warn("Could not fetch case registry for courtroom link select:", e);
        }
    }

    async function linkSelectedCase() {
        const sel = document.getElementById("cc-link-select");
        const btn = document.getElementById("cc-link-btn");
        if (!sel || !sel.value) {
            toast("Please select a registered case from the dropdown.");
            return;
        }
        const caseId = sel.value;
        if (btn) {
            btn.disabled = true;
            btn.textContent = "Linking…";
        }
        try {
            const res = await fetch(`/api/court/rooms/${ROOM_ID}/link-case`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Court-Token": state.sessionToken },
                body: JSON.stringify({ case_id: caseId }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({ detail: res.statusText }));
                throw new Error(err.detail || "Failed to link case.");
            }
            const data = await res.json();
            renderCaseContext(data.case_context);
            if (els.caseTitle && data.case_title) {
                els.caseTitle.textContent = data.case_title;
            }
            toast(`Linked to case ${caseId}.`);
        } catch (e) {
            toast("Error linking case: " + e.message);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = "Link";
            }
        }
    }

    function toggleCasePicker() {
        const unlinkedEl = document.getElementById("cc-unlinked");
        if (!unlinkedEl) return;
        const isHidden = unlinkedEl.style.display === "none";
        unlinkedEl.style.display = isHidden ? "" : "none";
        if (isHidden) {
            populateCourtroomCaseSelect();
        }
    }

    function renderCaseContext(ctx) {
        if (!els.caseContext) return;
        els.caseContext.style.display = "";
        const unlinkedEl = document.getElementById("cc-unlinked");
        const linkedDetails = document.getElementById("cc-linked-details");

        if (!ctx || !ctx.case_id) {
            if (unlinkedEl) unlinkedEl.style.display = "";
            if (linkedDetails) linkedDetails.style.display = "none";
            if (els.contextRefreshBtn) els.contextRefreshBtn.style.display = "none";
            if (els.contextHeadSub) els.contextHeadSub.textContent = "No linked case";
            populateCourtroomCaseSelect();
            if (typeof lucide !== "undefined") lucide.createIcons();
            return;
        }

        if (unlinkedEl) unlinkedEl.style.display = "none";
        if (linkedDetails) linkedDetails.style.display = "";

        const titleEl = document.getElementById("cc-case-title");
        const idEl = document.getElementById("cc-case-id");
        const partiesEl = document.getElementById("cc-parties");
        const evidenceEl = document.getElementById("cc-evidence");
        const linksEl = document.getElementById("cc-links");
        if (titleEl) titleEl.textContent = ctx.title || "Case";
        if (idEl) idEl.textContent = ctx.case_id || "";
        const prio = ctx.case_level_priority
            ? ` · whole-case priority ${ctx.case_level_priority}`
            : (ctx.aggregate_priority
                ? ` · aggregate priority ${ctx.aggregate_priority}` : "");
        if (partiesEl) {
            const parties = ctx.parties && ctx.parties.length
                ? ctx.parties.join(", ") : "No parties extracted yet";
            partiesEl.innerHTML = `<strong>Parties:</strong> ${escapeHtml(parties)}${prio}`;
        }
        if (els.contextHeadSub) {
            const evCount = (ctx.evidence || []).length;
            els.contextHeadSub.textContent = evCount
                ? `${ctx.case_id} · ${evCount} evidence`
                : ctx.case_id;
        }
        if (evidenceEl) {
            const evs = ctx.evidence || [];
            evidenceEl.innerHTML = evs.length
                ? evs.map((ev) => `
                    <div class="cc-ev">
                        <span class="cc-ev-name"><i data-lucide="file-text"></i> ${escapeHtml(ev.filename)}</span>
                        <span class="cc-ev-type">${escapeHtml(ev.doc_type || "")}</span>
                        <span class="cc-ev-prio ${escapeHtml((ev.priority || "none").toLowerCase())}">${escapeHtml(ev.priority || "not analysed")}</span>
                        ${ev.summary ? `<p class="cc-ev-sum">${escapeHtml(ev.summary)}</p>` : ""}
                    </div>`).join("")
                : '<p class="cc-line">No evidence documents attached to this case yet.</p>';
        }
        if (linksEl) {
            linksEl.innerHTML = ctx.evidence_links
                ? `<strong>Evidence links:</strong> ${escapeHtml(ctx.evidence_links)}`
                : "";
        }
        if (els.contextRefreshBtn) els.contextRefreshBtn.style.display = "";
        if (typeof lucide !== "undefined") lucide.createIcons();
    }

    async function refreshCaseContext() {
        try {
            const res = await fetch(`/api/court/rooms/${ROOM_ID}/refresh-context`, { method: "POST", headers: { "X-Court-Token": state.sessionToken } });
            if (!res.ok) throw new Error(res.statusText);
            const ctx = await res.json();
            renderCaseContext(ctx);
            toast("Case context refreshed from the case file.");
        } catch (e) {
            toast("Could not refresh the case context.");
        }
    }

    function setReportButtons(roomStatus) {
        // The session analysis report is available as soon as the room exists;
        // before joining it lives in the header (hidden until the court page).
        if (els.sessionReportBtn) {
            els.sessionReportBtn.href = `/api/court/rooms/${ROOM_ID}/session-report.pdf`;
            els.sessionReportBtn.style.display = "";
        }
        if (els.downloadReportBtn) els.downloadReportBtn.style.display = "";
        if (roomStatus === "ended" && els.sessionReportBtn) {
            els.sessionReportBtn.style.display = "none"; // ended card has its own link
        }
    }

    // ====================================================================
    // JOIN
    // ====================================================================
    function renderRolePicker() {
        const taken = new Set(state.participants.map((p) => p.role));
        els.rolePicker.innerHTML = "";
        for (const role of ROLES) {
            // Only the Judge is exclusive. Counsel (Defence/Prosecution) and
            // Witnesses may repeat — a second counsel on a side or another
            // witness must always be able to join, so the join screen can never
            // block a member because every role looks filled.
            const isTaken = role.id === "Judge" && taken.has("Judge");
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "role-btn";
            btn.dataset.role = role.id;
            btn.disabled = isTaken;
            btn.innerHTML = `
                <span class="role-name">${role.label}</span>
                <span class="role-tag">${role.tag}</span>
                ${isTaken ? '<span class="role-taken">Already taken</span>' : ""}
            `;
            btn.addEventListener("click", () => selectRole(role.id, btn));
            els.rolePicker.appendChild(btn);
        }
    }

    function selectRole(roleId, btn) {
        state.selectedRole = roleId;
        els.rolePicker.querySelectorAll(".role-btn").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        validateJoin();
    }

    function validateJoin() {
        const ok = els.joinName.value.trim().length > 0 && state.selectedRole;
        els.enterBtn.disabled = !ok;
    }
    els.joinName.addEventListener("input", validateJoin);

    async function onJoin(e) {
        e.preventDefault();
        hideJoinError();
        const name = els.joinName.value.trim();
        if (!name || !state.selectedRole) return;

        els.enterBtn.disabled = true;
        els.enterBtn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> Connecting…';
        lucide.createIcons();
        startJoinCountdown();

        await connectWebSocket(name, state.selectedRole);
    }

    // ====================================================================
    // PRE-ENTRY COUNTDOWN
    // ====================================================================
    // The join card plays assets/courtroom-countdown.json (vendored lottie-web)
    // while the WebSocket/WebRTC handshake completes, then the courtroom is
    // revealed — the "taking your seat" moment before the trial opens. Purely
    // cosmetic: if lottie or the JSON is unavailable the join proceeds as before.
    const COUNTDOWN_MIN_MS = 1600;   // long enough for the animation to register
    const COUNTDOWN_SPEED = 2.6;     // ~9.6s of animation at 60fps -> ~3.7s
    let countdownStartedAt = 0;

    function startJoinCountdown() {
        const host = els.joinCountdown;
        if (!host) return;
        countdownStartedAt = Date.now();
        host.hidden = false;
        if (!host.__anim && window.lottie) {
            try {
                host.__anim = window.lottie.loadAnimation({
                    container: host,
                    renderer: "svg",
                    loop: true,
                    autoplay: true,
                    path: "/assets/courtroom-countdown.json",
                });
                host.__anim.setSpeed(COUNTDOWN_SPEED);
            } catch (err) {
                // Decorative only — never block a join on the animation.
                console.warn("Countdown animation unavailable:", err);
            }
        } else if (host.__anim) {
            try { host.__anim.goToAndPlay(0, true); } catch (_) {}
        }
    }

    function stopJoinCountdown() {
        countdownStartedAt = 0;
        const host = els.joinCountdown;
        if (!host) return;
        host.hidden = true;
        if (host.__anim) { try { host.__anim.pause(); } catch (_) {} }
    }

    function countdownRemainingMs() {
        if (!countdownStartedAt) return 0;
        return Math.max(0, COUNTDOWN_MIN_MS - (Date.now() - countdownStartedAt));
    }

    // ====================================================================
    // WEBSOCKET
    // ====================================================================
    async function connectWebSocket(name, role) {
        const wsUrl = (window.AnavayaNode && typeof window.AnavayaNode.wsUrl === "function")
            ? window.AnavayaNode.wsUrl(`/ws/court/${ROOM_ID}`)
            : `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws/court/${ROOM_ID}`;
        state.ws = new WebSocket(wsUrl);

        state.ws.onopen = async () => {
            state.ws.send(JSON.stringify({ type: "join", name, role }));
            // Kick off the local mic so it's ready when we start making offers.
            await ensureLocalStream();
        };

        state.ws.onmessage = async (event) => {
            const msg = JSON.parse(event.data);
            await handleMessage(msg);
        };

        state.ws.onclose = () => {
            // If we never made it into the room, surface a friendly error.
            if (!state.me) {
                showJoinError("Could not reach the courtroom server. Hardware node may be in standby.");
                if (window.AnavayaNode && typeof window.AnavayaNode.showStandbyModal === "function") {
                    window.AnavayaNode.showStandbyModal("Live Virtual Courtroom (WebRTC Mesh & Whisper GPU)");
                }
                els.enterBtn.disabled = false;
                els.enterBtn.innerHTML = '<i data-lucide="door-open"></i> Enter the Courtroom';
                lucide.createIcons();
            } else if (state.room?.status !== "ended") {
                // Unexpected drop during an active trial session
                toast("Courtroom connection lost. Reconnecting…");
                console.warn("WebSocket closed mid-session; attempting auto-reconnect in 2s...");
                setTimeout(() => {
                    if (state.me && (!state.ws || state.ws.readyState === WebSocket.CLOSED)) {
                        connect();
                    }
                }, 2000);
            }
        };

        state.ws.onerror = (e) => console.error("WebSocket error:", e);
    }

    async function handleMessage(msg) {
        switch (msg.type) {
            case "phone_face_request": phoneCapture.request(msg); return;
            case "phone_face_sample": receivePhoneSample(msg); return;
            case "room_state": {
                // First message after a successful join.
                state.me = msg.me;
                state.sessionToken = msg.session_token || "";
                state.participants = msg.room.participants;

                enterCourtroom();
                renderCourt();
                renderTranscript(msg.room.transcript);
                applyTranscriptState(msg.room.transcript_enabled !== false);
                renderPhase(msg.room.phase);
                renderQuickActions();
                renderCaseContext(msg.room.case_context);
                setReportButtons(msg.room.status);
                // Offer to every existing participant (newcomer initiates).
                for (const p of state.participants) {
                    if (p.participant_id !== state.me.participant_id) {
                        state.pendingOfferTargets.add(p.participant_id);
                    }
                }
                drainPendingOffers();
                toast(`Joined as ${state.me.display_role}`);
                break;
            }
            case "participant_joined": {
                state.participants.push(msg.participant);
                renderCourt();
                appendTranscript(msg.transcript_entry);
                updateCompanionStatus();

                // The NEW participant initiates the offer; existing peers just
                // wait for it. So here we do NOT initiate — we only prepare an
                // RTCPeerConnection entry when the offer arrives.
                break;
            }
            case "participant_left": {
                state.participants = msg.room.participants;
                closePeer(msg.participant_id);

                if (state.companionCameraActive === msg.participant_id) {
                    state.companionCameraActive = null;
                    state.localStream?.getVideoTracks().forEach(track => {
                        track.enabled = state.videoEnabled;
                    });
                    toast("Phone camera disconnected.");
                }
                updateCompanionStatus();

                renderCourt();
                // The leave system-entry was already broadcast + persisted.
                if (msg.room.transcript && msg.room.transcript.length) {
                    renderTranscript(msg.room.transcript);
                }
                break;
            }
            case "sdp_offer": {
                await onRemoteOffer(msg.from_participant_id, msg.data);
                break;
            }
            case "sdp_answer": {
                await onRemoteAnswer(msg.from_participant_id, msg.data);
                break;
            }
            case "ice_candidate": {
                await onRemoteIce(msg.from_participant_id, msg.data);
                break;
            }
            case "transcript_entry": {
                // replaces_entry_id is set when the server folded this segment into
                // the speaker's previous statement: same entry, completed sentence.
                appendTranscript(msg.entry, true, msg.replaces_entry_id || "");
                break;
            }
            case "phase_changed": {
                renderPhase(msg.phase);
                appendTranscript(msg.transcript_entry);
                break;
            }
            case "transcript_state": {
                // The judge turned the live transcript on/off for the room.
                applyTranscriptState(msg.enabled);
                if (msg.transcript_entry) appendTranscript(msg.transcript_entry);
                toast(msg.enabled ? "Live transcript turned on." : "Live transcript turned off.");
                break;
            }
            case "case_context_updated": {
                renderCaseContext(msg.case_context);
                if (msg.case_title && els.caseTitle) {
                    els.caseTitle.textContent = msg.case_title;
                }
                if (msg.transcript_entry) appendTranscript(msg.transcript_entry);
                toast(`Courtroom linked to ${msg.case_id || 'case file'}.`);
                break;
            }
            case "session_ended": {
                // The Judge adjourned the trial — everyone is returned to the
                // join card with the record preserved for download.
                handleSessionEnded(msg.room);
                break;
            }
            case "error": {
                console.warn("Server error:", msg.detail);
                // If the join was rejected (e.g. role taken), bounce back to overlay.
                if (!state.me && (msg.detail.includes("already taken") || msg.detail.includes("has ended"))) {
                    showJoinError(msg.detail + (msg.detail.includes("already taken") ? " Please pick another role." : ""));
                    try { state.ws.close(); } catch (_) {}
                    // Ended sessions stay closed; role-taken rooms re-enable on pick.
                    els.enterBtn.disabled = msg.detail.includes("has ended");
                    els.enterBtn.innerHTML = '<i data-lucide="door-open"></i> Enter the Courtroom';
                    lucide.createIcons();
                    // refresh role availability
                    await loadRoomPreview();
                    renderRolePicker();
                } else {
                    toast(msg.detail);
                }
                break;
            }
        }
    }

    // ====================================================================
    // WEBRTC MESH
    // ====================================================================
    const RTC_CONFIG = {
        turnConfigured: false,   // server advertises a relay (set by loadRtcConfig)
        relaySeen: false,        // a relay candidate was actually gathered (see onicecandidate)
        iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
            { urls: "stun:stun2.l.google.com:19302" },
        ],
    };

    // Merge the STUN defaults with TURN relays from the server. Preferred
    // source is /api/court/turn-credentials, which mints short-lived
    // per-session credentials (Cloudflare Realtime TURN) server-side — the
    // long-term secret never reaches the browser. When that is not configured
    // we fall back to /api/court/rtc-config's static relays, and finally to
    // STUN-only. TURN is what lets remote participants on other networks /
    // mobile data actually connect: carriers and many ISPs use symmetric NAT
    // (CGNAT), which STUN hole-punching cannot traverse — media then has to
    // relay. Runs before any RTCPeerConnection is created, so every
    // offer/answer carries the relays.
    async function loadRtcConfig() {
        // 1) Dynamic short-lived credentials (Cloudflare) — freshest source.
        try {
            const res = await fetch("/api/court/turn-credentials", { cache: "no-store" });
            if (res.ok) {
                const data = await res.json();
                if (data.enabled && Array.isArray(data.iceServers) && data.iceServers.length) {
                    RTC_CONFIG.iceServers.push(...data.iceServers.filter((s) => s && typeof s === "object"));
                    RTC_CONFIG.turnConfigured = true;
                    return; // dynamic creds are sufficient on their own
                }
            }
        } catch (_) {
            // Fall through to the static config.
        }
        // 2) Static relays (env var / courtroom_turn.json) as fallback.
        try {
            const res = await fetch("/api/court/rtc-config", { cache: "no-store" });
            if (!res.ok) return;
            const data = await res.json();
            if (!Array.isArray(data.iceServers)) return;
            const seen = new Set(RTC_CONFIG.iceServers.map((s) => JSON.stringify(s)));
            for (const s of data.iceServers) {
                if (!s || typeof s !== "object") continue;
                const key = JSON.stringify(s);
                if (seen.has(key)) continue;
                seen.add(key);
                RTC_CONFIG.iceServers.push(s);
                // A relay is only useful if it can actually allocate; recording
                // that the server configured one lets the media notice tell the
                // user to retry instead of blaming their network.
                if (key.includes("turn")) RTC_CONFIG.turnConfigured = true;
            }
        } catch (_) {
            // Non-fatal: without a TURN relay the mesh still works for peers
            // that can connect directly (same network / open NATs).
        }
    }

    async function ensureLocalStream() {
        if (state.localStream) return state.localStream;
        // Collapse concurrent requests (join-time + a Hold to Talk press in the
        // same moment) into ONE getUserMedia call. Without this, two pending
        // requests race on the permission prompt and can each resume into a
        // half-set-up state — e.g. a recording that starts with nobody holding.
        if (state.localStreamPromise) return state.localStreamPromise;
        state.localStreamPromise = acquireLocalStream();
        try {
            return await state.localStreamPromise;
        } finally {
            state.localStreamPromise = null;
        }
    }

    async function acquireLocalStream() {
        if (state.localStream) return state.localStream;
        if (mediaUnavailableReason()) {
            reportMicFailure(null, "Microphone unavailable on this connection.");
            state.micEnabled = false;
            showMicFallback();
            return null;
        }
        try {
            const audioConstraints = {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
            };
            const videoTier = state.clientDevice && state.clientDevice.isMobile
                ? {
                    facingMode: "user",
                    width: { ideal: 1920, max: 1920 },
                    height: { ideal: 1080, max: 1080 },
                    frameRate: { ideal: 60 }
                }
                : {
                    width: { ideal: 1280, max: 1920 },
                    height: { ideal: 720, max: 1080 },
                    frameRate: { ideal: 60 }
                };
            try {
                state.localStream = await navigator.mediaDevices.getUserMedia({
                    audio: audioConstraints,
                    video: videoTier,
                });
            } catch (tierErr) {
                state.localStream = await navigator.mediaDevices.getUserMedia({
                    audio: audioConstraints,
                    video: {
                        width: { ideal: 640, max: 960 },
                        height: { ideal: 360, max: 540 },
                        frameRate: { ideal: 30 }
                    },
                });
            }
            // Enable continuous autofocus/exposure on mobile cameras when supported
            const vTrack = state.localStream && state.localStream.getVideoTracks()[0];
            if (vTrack && vTrack.getCapabilities && vTrack.applyConstraints) {
                try {
                    const caps = vTrack.getCapabilities() || {};
                    const adv = {};
                    if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) adv.focusMode = "continuous";
                    if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes("continuous")) adv.exposureMode = "continuous";
                    if (Object.keys(adv).length) await vTrack.applyConstraints({ advanced: [adv] });
                } catch (_) {}
            }
        } catch (e) {
            console.warn("Camera+microphone access denied or unavailable. Falling back to audio-only.", e);
            state.localStream = null;
            try {
                state.localStream = await navigator.mediaDevices.getUserMedia({
                    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                });
            } catch (e2) {
                console.warn("Microphone access denied too. Audio will be disabled.", e2);
                state.localStream = null;
                state.micEnabled = false;
                reportMicFailure(e2, "Microphone unavailable — you can still participate via text.");
                showMicFallback();
            }
        }
        attachSelfVideo();
        // Enforce muted mic on entry — audio tracks are silenced immediately:
        if (state.localStream) {
            state.localStream.getAudioTracks().forEach((t) => {
                try { t.enabled = false; } catch (_) {}
            });
        }
        state.micEnabled = false;
        applyMicGate();
        if (state.me) {
            renderCourt();
            // Stream resolved after peers were already negotiated → send tracks now.
            drainPendingOffers();
            await assertMicOnPeers();
        }
        return state.localStream;
    }

    // ====================================================================
    // MIC ROUTING — keeping the room able to HEAR us
    // ====================================================================
    // Hold to Talk does two independent things: it opens the local mic gate
    // (the recorder gets audio → the transcript) and it must make sure our
    // audio track is attached to every peer connection (the room hears us).
    // The second half used to break silently, so a participant would speak,
    // see their words transcribed, and be inaudible to some or all of the
    // room. Three ways that happened:
    //   1. the track upgrade ran while another offer/answer was in flight
    //      (signalling glare — common when several people join together), and
    //      it simply returned with no retry, so the offer never carried audio;
    //   2. a re-negotiation carried a *different* track object than the one in
    //      state.localStream (mic re-acquired / stream swapped), so the gate
    //      opened a track nobody was sending;
    //   3. Hold to Talk had to fetch a dedicated audio stream (join-time mic
    //      prompt dismissed), which was recorded and transcribed but never
    //      attached to any peer at all.
    // syncTracksToPeer() now covers all three: it swaps a stale track in place
    // (no renegotiation), adds missing tracks, and DEFERS instead of dropping
    // when signalling is busy — flushPendingTrackSyncs() retries the moment the
    // connection settles.
    const trackSyncPending = new Set();   // pids whose mic still needs (re)sending

    // The m-line that carries this kind on a peer connection, whether or not its
    // sender currently holds a track. Found through the *receiver* (the
    // receiver's track kind is the m-line's kind), so a sender emptied by
    // replaceTrack(null) is still found and can be refilled in place — calling
    // addTrack() there would create a SECOND m-line of that kind, which browsers
    // reject with "the order of m-lines doesn't match".
    function transceiverFor(pc, kind) {
        try {
            return pc.getTransceivers().find((t) => {
                const received = t.receiver && t.receiver.track && t.receiver.track.kind;
                const sent = t.sender && t.sender.track && t.sender.track.kind;
                return received === kind || sent === kind;
            }) || null;
        } catch (_) {
            return null;
        }
    }

    // Is our mic actually part of the NEGOTIATED session with this peer? A
    // sender that exists locally is not enough: addTrack() on a not-yet-
    // negotiated transceiver, or an offer that glare rolled back, leaves a
    // sender that is attached but never carried in the SDP — audio silently
    // dropped while everything locally still looks fine.
    //   sending     → in the SDP and we are allowed to send
    //   negotiating → sender exists but its m-line isn't agreed yet
    //   absent      → no audio sender at all
    function micRouteState(pc) {
        try {
            const tx = transceiverFor(pc, "audio");
            if (!tx || !tx.sender.track) return "absent";
            if (tx.mid === null || !tx.currentDirection) return "negotiating";
            return String(tx.currentDirection).includes("send") ? "sending" : "absent";
        } catch (_) {
            return "negotiating";
        }
    }

    // ---- media-path health ---------------------------------------------
    // A peer connection that never establishes (or drops) used to look like an
    // ordinary blank tile: the participant's video simply stayed on the avatar
    // with nothing to explain it. That is indistinguishable from a broken feed,
    // and it is what a remote participant sees when the two browsers share no
    // reachable path (different networks / CGNAT with no TURN relay available).
    // Every peer now carries a status, surfaced on its tile + in a room-level
    // notice, and a failed connection is retried with an ICE restart.
    const MEDIA_MAX_ICE_RESTARTS = 3;
    // A peer that gathers no usable candidates (the classic "the other network
    // is unreachable and there is no working relay" case) does not fail on its
    // own — Chrome just sits there. Past this long, say so on the tile/notice
    // rather than showing a blank feed with no explanation.
    const MEDIA_CONNECT_TIMEOUT_MS = 15000;

    function peerStatusOf(entry) {
        if (!entry || !entry.pc) return "closed";
        const pc = entry.pc;
        const ice = pc.iceConnectionState;
        const conn = pc.connectionState;
        if (conn === "closed" || ice === "closed") return "closed";
        if (conn === "failed" || ice === "failed") return "failed";
        if (conn === "connected" || conn === "completed"
            || ice === "connected" || ice === "completed") return "connected";
        // Still negotiating. "disconnected" is usually transient (ICE probing),
        // so both it and a stalled "new" only become a failure on timeout.
        if (entry.timedOut) return "failed";
        return "connecting";
    }

    // Reflect one peer's status onto its stage tile. The tile is rebuilt by
    // renderStage(), so this is called both on state changes and after a
    // rebuild.
    function applyPeerStatusUi(remotePid, tileEl = null) {
        const entry = state.peers.get(remotePid);
        if (!entry) return;
        const status = peerStatusOf(entry);
        entry.status = status;
        const tile = tileEl || document.querySelector(`.stage-tile[data-pid="${remotePid}"]`);
        if (tile) {
            const isRetrying = (entry.iceRestartAttempts || 0) > 0 || !!entry.restartTimer;
            const isConnecting = status === "connecting";
            tile.classList.toggle("conn-connecting", isConnecting || (status === "failed" && isRetrying));
            tile.classList.toggle("conn-failed", status === "failed" && !isRetrying);
            const chip = tile.querySelector(".stage-conn");
            if (chip) {
                if (status === "failed") {
                    chip.textContent = isRetrying ? "Reconnecting…" : "Not connected";
                } else if (status === "connecting") {
                    chip.textContent = isRetrying ? "Reconnecting…" : "Connecting…";
                } else {
                    chip.textContent = "";
                }
            }
        }
        updateMediaNotice();
    }

    let mediaNoticeTimer = null;

    // Room-level banner: names the participants we cannot reach and, when the
    // server has no relay configured, says why — so "blank tile" stops being
    // silent. Only shows the notice if a peer has been in failed state for at
    // least 8 seconds. If retrying or connecting, shows friendly reconnecting status
    // without alarming the user.
    function updateMediaNotice() {
        if (!els.mediaNotice) return 0;
        const now = Date.now();
        const failed = [];
        const reconnecting = [];
        let minWait = Infinity;

        for (const [pid, entry] of state.peers) {
            const status = peerStatusOf(entry);
            if (status === "failed") {
                if (!entry.failedSince) {
                    entry.failedSince = now;
                }
                const elapsed = now - entry.failedSince;
                const isRetrying = (entry.iceRestartAttempts || 0) > 0 || !!entry.restartTimer;
                const p = state.participants.find((x) => x.participant_id === pid);
                const name = (p && p.name) || "a participant";

                if (elapsed >= 8000 && !isRetrying) {
                    failed.push(name);
                } else {
                    reconnecting.push(name);
                    if (elapsed < 8000) {
                        minWait = Math.min(minWait, 8000 - elapsed);
                    }
                }
            } else {
                entry.failedSince = null;
                if (status === "connecting") {
                    const isRetrying = (entry.iceRestartAttempts || 0) > 0 || !!entry.restartTimer;
                    if (isRetrying) {
                        const p = state.participants.find((x) => x.participant_id === pid);
                        reconnecting.push((p && p.name) || "a participant");
                    }
                }
            }
        }

        if (mediaNoticeTimer) {
            clearTimeout(mediaNoticeTimer);
            mediaNoticeTimer = null;
        }
        if (minWait < Infinity) {
            mediaNoticeTimer = setTimeout(() => {
                mediaNoticeTimer = null;
                updateMediaNotice();
            }, Math.max(minWait, 100));
        }

        // Only show the notice if a peer has been in failed state for at least 8 seconds
        if (failed.length) {
            const names = failed.length <= 2
                ? failed.join(", ")
                : `${failed.slice(0, 2).join(", ")} +${failed.length - 2} more`;
            let text = `No media connection with ${names} — their video and voice can't reach you.`;
            if (RTC_CONFIG.relaySeen) {
                text += " Retrying through the relay; you can also try again.";
            } else if (RTC_CONFIG.turnConfigured) {
                // A relay is configured but never produced a relay candidate, so the
                // two sides share no reachable path and the relay isn't the way out.
                text += " The configured TURN relay isn't answering, so a participant on another network or mobile data can't connect — retry, use the same network, or check the relay credentials.";
            } else {
                text += " This room has no TURN relay, so participants on a different network or mobile data can't connect — use the same network, or configure one in case_priority_system/courtroom_turn.json.";
            }
            els.mediaNoticeText.textContent = text;
            if (els.mediaRetryBtn) els.mediaRetryBtn.style.display = "";
            els.mediaNotice.hidden = false;
            return failed.length;
        }

        // If retrying or connecting, show friendly reconnecting status without alarming the user
        if (reconnecting.length) {
            const names = reconnecting.length <= 2
                ? reconnecting.join(", ")
                : `${reconnecting.slice(0, 2).join(", ")} +${reconnecting.length - 2} more`;
            els.mediaNoticeText.textContent = `Reconnecting with ${names}…`;
            if (els.mediaRetryBtn) els.mediaRetryBtn.style.display = "none";
            els.mediaNotice.hidden = false;
            return 0;
        }

        els.mediaNotice.hidden = true;
        return 0;
    }

    // Re-negotiate a peer's ICE: the usual cure for a path that went stale (the
    // network changed, a NAT binding expired, a relay was added). Serialized
    // through negotiateWith() like every other SDP change, so it can't race
    // with a track sync or an offer/answer exchange.
    function scheduleIceRestart(remotePid, delay = 0) {
        const entry = state.peers.get(remotePid);
        if (!entry || state.iEnded) return;
        const attempts = entry.iceRestartAttempts || 0;
        if (attempts >= MEDIA_MAX_ICE_RESTARTS) return;
        if (entry.restartTimer) return;                     // already queued
        entry.iceRestartAttempts = attempts + 1;
        entry.restartTimer = setTimeout(async () => {
            entry.restartTimer = null;
            if (state.peers.get(remotePid) !== entry) return;
            if (peerStatusOf(entry) === "connected") return;   // recovered on its own
            if (!state.localStream) return;                    // nothing to send yet
            await negotiateWith(remotePid, { iceRestart: true });
        }, delay);
    }

    // "Retry" in the media notice: forget the backoff and re-attempt every
    // unreachable peer right now (the user usually fixes the network first).
    function restartMediaConnections() {
        let n = 0;
        for (const [pid, entry] of state.peers) {
            if (peerStatusOf(entry) === "failed") {
                entry.iceRestartAttempts = 0;
                entry.timedOut = false;   // give the retry a fresh window
                entry.failedSince = Date.now();
                if (entry.restartTimer) { clearTimeout(entry.restartTimer); entry.restartTimer = null; }
                scheduleIceRestart(pid);
                n++;
            }
        }
        if (n) toast(`Retrying the media connection for ${n} participant${n === 1 ? "" : "s"}…`);
        updateMediaNotice();
        return n;
    }

    // Make one peer connection send our current audio (+ video). Returns true
    // once the mic carried by this connection is negotiated out (or an offer
    // carrying it just went out), false when the attempt had to wait for an
    // in-flight renegotiation.
    async function syncTracksToPeer(remotePid) {
        const entry = state.peers.get(remotePid);
        if (!entry || !state.localStream) return false;
        const pc = entry.pc;
        if (pc.connectionState === "closed" || pc.connectionState === "failed") return false;

        await attachLocalTracks(remotePid);
        if (micRouteState(pc) === "sending") {
            trackSyncPending.delete(remotePid);
            entry.trackSyncAttempts = 0;
            return true;
        }
        // Not audible yet: the SDP has to change (direction was receive-only, or
        // the m-line was never negotiated). One serialized offer per peer.
        const attempts = (entry.trackSyncAttempts || 0) + 1;
        entry.trackSyncAttempts = attempts;
        if (attempts > 6) {
            console.error(`Could not route the microphone to ${remotePid} after ${attempts} attempts`);
            trackSyncPending.delete(remotePid);
            return false;
        }
        trackSyncPending.add(remotePid);
        return await negotiateWith(remotePid);
    }

    // Attach our current local tracks to a connection's audio/video m-lines.
    // replaceTrack() refills an existing sender without touching the SDP, so a
    // re-acquired mic (or a swapped camera) becomes live immediately; creating a
    // transceiver is only the fallback when the kind has no m-line at all.
    // Returns true when the description must be renegotiated.
    async function attachLocalTracks(remotePid) {
        const entry = state.peers.get(remotePid);
        if (!entry || !state.localStream) return false;
        const pc = entry.pc;
        let needsSignaling = false;
        for (const track of state.localStream.getTracks()) {
            const tx = transceiverFor(pc, track.kind);
            if (!tx) {
                try {
                    pc.addTransceiver(track, { direction: "sendrecv", streams: [state.localStream] });
                    needsSignaling = true;
                } catch (e) {
                    console.warn(`Could not create a ${track.kind} m-line for ${remotePid}:`, e);
                }
                continue;
            }
            if (tx.sender.track !== track) {
                try {
                    await tx.sender.replaceTrack(track);
                } catch (e) {
                    console.warn(`Could not attach the ${track.kind} track for ${remotePid}:`, e);
                }
            }
            if (!String(tx.direction || "").includes("send")) {
                // Negotiated receive-only (typically the answerer's m-line when
                // the connection was built before we had a mic): ask to send
                // too, otherwise our audio is dropped by the far side.
                tx.direction = "sendrecv";
                needsSignaling = true;
            }
        }
        applyMicGate();
        return needsSignaling;
    }

    // Cap outgoing video bitrate to prevent CPU saturation and bandwidth spikes (Google Meet standard)
    function applyBitrateLimits(pc) {
        if (!pc || typeof pc.getSenders !== "function") return;
        try {
            const senders = pc.getSenders();
            const sender = senders.find((s) => s.track && s.track.kind === "video");
            if (sender && typeof sender.getParameters === "function" && typeof sender.setParameters === "function") {
                const params = sender.getParameters();
                if (!params.encodings || !params.encodings.length) {
                    params.encodings = [{}];
                }
                params.encodings[0].maxBitrate = 400000;
                params.encodings[0].maxFramerate = 24;
                sender.setParameters(params).catch(() => {});
            }
        } catch (_) {}
    }

    // The single funnel for "the SDP must change". Browsers reject a second
    // offer that isn't preceded by its answer ("the order of m-lines doesn't
    // match"), and two racing createOffer() calls used to leave a participant
    // with no media at all — so every path serializes here.
    async function negotiateWith(remotePid, opts = {}) {
        const entry = state.peers.get(remotePid);
        if (!entry) return false;
        const pc = entry.pc;
        // A failed connection is still negotiable — that is exactly what an ICE
        // restart re-negotiates — so only a closed one is a hard stop here.
        if (pc.connectionState === "closed") return false;
        if (entry.negotiating || pc.signalingState !== "stable") {
            // Busy — queue it; onsignalingstatechange flushes when we settle.
            entry.negotiationQueued = true;
            if (opts.iceRestart) entry.iceRestartQueued = true;
            return false;
        }
        entry.negotiating = true;
        try {
            const offer = await pc.createOffer(opts.iceRestart ? { iceRestart: true } : undefined);
            await pc.setLocalDescription(offer);
            applyBitrateLimits(pc);
            safeWsSend({
                type: "sdp_offer",
                target_participant_id: remotePid,
                data: pc.localDescription,
            });
            return true;
        } catch (e) {
            console.error(`Offer to ${remotePid} failed:`, e);
            // A stale local description (a rolled-back offer) leaves the
            // connection unusable until it is cleaned up.
            try {
                if (pc.signalingState === "have-local-offer") {
                    await pc.setLocalDescription({ type: "rollback" });
                }
            } catch (_) {}
            return false;
        } finally {
            entry.negotiating = false;
        }
    }

    // Deterministic glare rule: both sides must agree on who yields, and a
    // stable id comparison gives that with no server-side ordering. The
    // "polite" peer rolls its own offer back and answers; the other one's offer
    // wins. Without this, simultaneous offers wedged a connection permanently.
    function isPoliteWith(remotePid) {
        const me = state.me && state.me.participant_id;
        return String(me) < String(remotePid);
    }

    // Retry every track sync whose connection has settled, and every offer a
    // busy connection had to postpone.
    function flushPendingTrackSyncs() {
        if (!state.localStream) return;
        for (const [pid, entry] of [...state.peers]) {
            if (entry.pc.signalingState !== "stable") continue;   // still busy
            if (entry.iceRestartQueued) {
                entry.iceRestartQueued = false;
                entry.negotiationQueued = false;
                negotiateWith(pid, { iceRestart: true });
                continue;
            }
            if (entry.negotiationQueued) {
                entry.negotiationQueued = false;
                trackSyncPending.add(pid);
            }
            if (trackSyncPending.has(pid)) syncTracksToPeer(pid);
        }
    }

    // Flush shortly AFTER signalling settles: currentDirection (whether the
    // mic is really part of the negotiated session) is only settled once the
    // SDP exchange has finished, so checking synchronously would re-offer for
    // a connection that was already fine.
    let trackSyncFlushTimer = null;
    function scheduleTrackSyncFlush(delay = 250) {
        if (trackSyncFlushTimer) clearTimeout(trackSyncFlushTimer);
        trackSyncFlushTimer = setTimeout(() => {
            trackSyncFlushTimer = null;
            flushPendingTrackSyncs();
        }, delay);
    }

    // Re-assert our mic on every peer connection and report how many peers
    // still can't hear us. Called on each Hold to Talk press, so the words
    // being transcribed are also the words the room hears — and if they aren't
    // yet, the speaker is told instead of silently talking to a deaf room.
    async function assertMicOnPeers() {
        if (!state.localStream || !state.localStream.getAudioTracks().length) return 0;
        let unreachable = 0;
        for (const pid of [...state.peers.keys()]) {
            await syncTracksToPeer(pid);
            const entry = state.peers.get(pid);
            if (entry && micRouteState(entry.pc) !== "sending") unreachable++;
        }
        if (unreachable) {
            const who = unreachable === 1 ? "1 participant" : `${unreachable} participants`;
            setAsrStatus(`Connecting your mic to ${who} — they may not hear this statement.`);
        }
        return unreachable;
    }

    // Adopt a freshly acquired mic as the room's audio. Needed when Hold to Talk
    // had to ask for a dedicated stream (the join-time prompt was dismissed or
    // the shared stream lost its audio): recording alone would transcribe the
    // statement while the room stayed deaf.
    async function adoptMicStream(stream) {
        const track = stream && stream.getAudioTracks()[0];
        if (!track) return false;
        if (!state.localStream) {
            state.localStream = stream;
        } else {
            for (const old of state.localStream.getAudioTracks()) {
                if (old === track) continue;
                try { old.stop(); } catch (_) {}
                try { state.localStream.removeTrack(old); } catch (_) {}
            }
            if (!state.localStream.getAudioTracks().includes(track)) {
                state.localStream.addTrack(track);
            }
        }
        applyMicGate();
        // Peers already have an audio m-line, so this is usually just a
        // replaceTrack swap — the mic comes back without a renegotiation.
        await assertMicOnPeers();
        return true;
    }

    // Pick the starting gain for a participant whose volume we haven't seen yet.
    // If we already persisted a level for this pid (e.g. from a previous session
    // render or a reconnect), use it; otherwise apply the small default lift.
    function previousLevelFor(participantId) {
        if (peerVolumes.has(participantId)) {
            return peerVolumes.get(participantId).level;
        }
        return DEFAULT_PEER_GAIN;
    }

    function videoElFor(participantId) {
        let v = videoEls.get(participantId);
        if (!v) {
            v = document.createElement("video");
            v.autoplay = true;
            v.playsInline = true;
            v.muted = true;   // remote audio flows through the hidden <audio> element
            videoEls.set(participantId, v);
        }
        return v;
    }

    function attachSelfVideo() {
        if (!state.me) return;
        const v = videoElFor(state.me.participant_id);
        const stream = (state.localStream && state.localStream.getVideoTracks().length)
            ? state.localStream
            : null;
        v.srcObject = stream;
        if (stream) {
            startVideoKeepalive(v, stream, () => videoHasSrc(v));
        } else {
            stopVideoKeepalive(v);
        }
    }

    // Build the connection to one peer.
    //
    // `offerer` matters a great deal. A remote offer is only ever associated
    // with transceivers that have NO sender track yet: creating our audio/video
    // m-lines (with tracks) before applying the offer leaves our mic on an
    // m-line the session never negotiates — the browser quietly builds its own
    // recvonly m-lines instead, so the answering participant's voice is never
    // sent, while their client keeps transcribing them locally. That is exactly
    // the "I spoke, it was transcribed, nobody heard me" bug.
    //   • offerer (we create the offer): create both m-lines up-front with our
    //     tracks attached, in a fixed audio→video order, so every later
    //     renegotiation keeps the same m-line order.
    //   • answerer (we reply to an offer): create NO transceivers here. The
    //     offer's m-lines become ours; attachLocalTracks() then gives them our
    //     tracks before the answer goes out.
    function createPeerConnection(remotePid, offerer) {
        // Ensure STUN/TURN fallback includes Google STUN servers
        const googleStuns = [
            "stun:stun.l.google.com:19302",
            "stun:stun1.l.google.com:19302",
            "stun:stun2.l.google.com:19302",
        ];
        if (!RTC_CONFIG.iceServers) RTC_CONFIG.iceServers = [];
        const existingUrls = new Set();
        for (const s of RTC_CONFIG.iceServers) {
            if (!s || !s.urls) continue;
            if (typeof s.urls === "string") existingUrls.add(s.urls);
            else if (Array.isArray(s.urls)) s.urls.forEach((u) => existingUrls.add(u));
        }
        for (const url of googleStuns) {
            if (!existingUrls.has(url)) {
                RTC_CONFIG.iceServers.push({ urls: url });
            }
        }
        const pc = new RTCPeerConnection(RTC_CONFIG);

        if (offerer) {
            const local = state.localStream;
            const audioTrack = local ? local.getAudioTracks()[0] : null;
            if (audioTrack) {
                audioTrack.enabled = Boolean(state.micEnabled || ptt.recording);
            }
            const videoTrack = local ? local.getVideoTracks()[0] : null;
            const senderInit = (track) => ({
                direction: track ? "sendrecv" : "recvonly",
                streams: track ? [local] : [],
            });
            pc.addTransceiver(audioTrack || "audio", senderInit(audioTrack));
            pc.addTransceiver(videoTrack || "video", senderInit(videoTrack));
            applyMicGate();
        }

        // Remote audio element for this peer.
        const audio = document.createElement("audio");
        audio.autoplay = true;
        audio.playsInline = true;
        els.remoteAudioHost.appendChild(audio);

        // Per-peer live volume (WebRTC voice gain). Each peer gets its own
        // AudioContext + GainNode so participants with quiet mics can be turned
        // up independently without affecting the others.
        let peerGain = null;
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            ctx.resume().catch(() => {});
            const gain = ctx.createGain();
            const prev = peerVolumes.get(remotePid);
            if (prev && prev.gainNode) {
                // Restore the level this participant had before (e.g. after a
                // re-offer / reconnect).
                gain.gain.value = prev.level;
            } else {
                // New participant — small lift so quiet mics are usable out of
                // the gate. Capped at 1.2x: the lift exists for distant mics,
                // but a louder boost also amplifies the leak from a participant's
                // own speakers into their mic (echo), so stay modest.
                gain.gain.value = Math.min(previousLevelFor(remotePid), 1.2);
            }
            const src = ctx.createMediaElementSource(audio);
            src.connect(gain);
            gain.connect(ctx.destination);
            peerGain = { ctx, gain, level: gain.gain.value, src };
        } catch (e) {
            // AudioContext may fail on some browsers/contexts — non-fatal, audio
            // still plays through the element directly (no per-peer boost).
            console.warn("Peer audio gain setup failed for", remotePid, "-", e);
        }

        const peer = {
            pc, audio, videoTrack: null, gain: peerGain,
            negotiating: false,      // an offer/answer of ours is in flight
            negotiationQueued: false,
            iceRestartQueued: false,
            iceRestartAttempts: 0,
            restartTimer: null,
            connectTimer: setTimeout(() => onPeerConnectTimeout(remotePid), MEDIA_CONNECT_TIMEOUT_MS),
            timedOut: false,
            status: "connecting",
            pendingIceCandidates: [],
        };
        peer.pendingIceCandidates = [];
        state.peers.set(remotePid, peer);

        pc.ontrack = (event) => {
            if (event.track.kind === "video") {
                // Route video to the persistent roster tile element (muted —
                // audio plays through the hidden <audio> element above).
                peer.videoTrack = event.track;
                const v = videoElFor(remotePid);
                const stream = new MediaStream([event.track]);
                if (state.participants.some(p => p.participant_id === remotePid && p.role === "Companion")) {
                    v.addEventListener("playing", () => {
                        if (v.srcObject === stream) activateCompanionCamera(remotePid);
                    }, { once: true });
                }
                v.srcObject = stream;
                v.play().catch(() => {});
                // Keep this tile's video alive: if the tile goes black while the
                // mesh still owns the track, re-play it. The tile is watched until
                // the track is removed (closePeer) or a new track replaces it.
                startVideoKeepalive(v, stream, () => {
                    // Tile is still "live" if the peer is still here and still owns
                    // this video track (or a newer one).
                    const p = state.peers.get(remotePid);
                    return p && (p.videoTrack === event.track || !!p.videoTrack);
                });
                refreshFaceSourceIfPending(remotePid);
                return;
            }
            // A track that arrived via replaceTrack() carries no stream id, so
            // event.streams is empty — assigning undefined here would leave the
            // element playing nothing at all (silence) even though RTP flows.
            audio.srcObject = (event.streams && event.streams[0])
                ? event.streams[0]
                : new MediaStream([event.track]);
            audio.play().catch(() => {});
            // Light active-speaker glow via WebRTC audio-level (analyser).
            attachSpeakerDetection(audio, remotePid);
        };

        // Trickle ICE: send every candidate to the remote peer.
        pc.onicecandidate = (event) => {
            if (event.candidate && event.candidate.type === "relay") RTC_CONFIG.relaySeen = true;
            if (event.candidate && state.ws && state.ws.readyState === WebSocket.OPEN) {
                state.ws.send(JSON.stringify({
                    type: "ice_candidate",
                    target_participant_id: remotePid,
                    data: event.candidate.toJSON(),
                }));
            }
        };

        // Signalling settled → retry any track sync that had to wait for it
        // (the glare case). This is what keeps the mic from being lost forever
        // when two participants happen to renegotiate at the same moment.
        pc.onsignalingstatechange = () => {
            if (pc.signalingState === "stable") scheduleTrackSyncFlush();
        };

        pc.onconnectionstatechange = () => onPeerStateChange(remotePid);
        // ICE state moves before the aggregate connection state and is where a
        // dead path actually shows up (failed/disconnected).
        pc.oniceconnectionstatechange = () => onPeerStateChange(remotePid);

        // Our tracks ride on the transceivers above (offerer), or are attached
        // to the offer's m-lines by attachLocalTracks() (answerer). If the
        // mic/camera arrives late or is swapped, scheduleTrackSyncFlush()
        // refills those senders with replaceTrack — never with a second m-line.
        trackSyncPending.add(remotePid);
        scheduleTrackSyncFlush();
        return pc;
    }

    // No candidate path settled in time — surface it and try an ICE restart.
    function onPeerConnectTimeout(remotePid) {
        const entry = state.peers.get(remotePid);
        if (!entry) return;
        entry.connectTimer = null;
        if (peerStatusOf(entry) === "connected") return;
        entry.timedOut = true;
        applyPeerStatusUi(remotePid);
        scheduleIceRestart(remotePid);
    }

    // One place for every connection-state transition: refresh the tile/banner,
    // resume a pending track sync once we connect, and retry a dead path.
    function onPeerStateChange(remotePid) {
        const entry = state.peers.get(remotePid);
        if (!entry) return;
        const status = peerStatusOf(entry);
        if (status === "connected") {
            entry.iceRestartAttempts = 0;
            entry.timedOut = false;
            if (entry.connectTimer) { clearTimeout(entry.connectTimer); entry.connectTimer = null; }
            if (entry.restartTimer) { clearTimeout(entry.restartTimer); entry.restartTimer = null; }
            if (trackSyncPending.has(remotePid)) scheduleTrackSyncFlush();
        } else if (status === "failed") {
            // Retry with a short backoff: a transient NAT/relay hiccup often
            // recovers, and when it can't the notice tells the user why.
            scheduleIceRestart(remotePid, 1200 + 1800 * (entry.iceRestartAttempts || 0));
        }
        applyPeerStatusUi(remotePid);
    }

    // Live audio-level "speaking" glow for a remote participant's roster tile.
    // It taps the peer's EXISTING gain chain created in createPeerConnection:
    // calling createMediaElementSource() on the same <audio> element a second
    // time throws InvalidStateError, which is why this used to be a dangling
    // reference and the glow never lit.
    function attachSpeakerDetection(audio, remotePid) {
        const peer = state.peers.get(remotePid);
        if (!peer || !peer.gain || !peer.gain.ctx || !peer.gain.gain) return; // audio-only fallback: no chain
        // ontrack can fire again on renegotiation — keep one analyser/loop per peer.
        if (peer.speaker && peer.speaker.timer) return;
        const { ctx, gain } = peer.gain;
        let analyser;
        try {
            analyser = ctx.createAnalyser();
            analyser.fftSize = 512;
            gain.connect(analyser); // tap only — gain -> destination still plays the peer
        } catch (e) {
            console.warn("Speaker detection unavailable for", remotePid, "-", e);
            return;
        }
        const buf = new Uint8Array(analyser.fftSize);
        peer.speaker = { analyser, buf, timer: null };
        const tick = () => {
            if (state.peers.get(remotePid) !== peer || !peer.speaker) return;
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) {
                const v = (buf[i] - 128) / 128;
                sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            // Light the speaking glow on both of this participant's surfaces:
            // their stage tile and their row in the rail roster.
            const tiles = document.querySelectorAll(
                `.participant-tile[data-pid="${remotePid}"], .stage-tile[data-pid="${remotePid}"]`
            );
            tiles.forEach((t) => t.classList.toggle("speaking", rms > 0.035));
        };
        peer.speaker.timer = setInterval(tick, 250);
    }

    // Newcomer-initiated: we offer to each pending target once our mic+camera
    // stream is ready, so every offer actually carries audio + video tracks.
    // ensureLocalStream() re-invokes this when the stream resolves late.
    async function drainPendingOffers() {
        // Deliberately not gated on state.localStream: a participant whose mic
        // and camera were both denied must still connect so they can HEAR the
        // room. Their m-lines start receive-only and attachLocalTracks() fills
        // them in if a stream ever arrives.
        if (!state.pendingOfferTargets.size) return;
        const targets = [...state.pendingOfferTargets];
        for (let i = 0; i < targets.length; i++) {
            const pid = targets[i];
            state.pendingOfferTargets.delete(pid);
            if (i > 0) {
                await new Promise((r) => setTimeout(r, 120));
            }
            await makeOffer(pid);
        }
    }

    async function makeOffer(remotePid) {
        if (!state.peers.has(remotePid)) {
            // We create the offer, so our own m-lines (with our tracks) are
            // built up-front — see createPeerConnection().
            createPeerConnection(remotePid, /* offerer */ true);
        }
        await attachLocalTracks(remotePid);
        await negotiateWith(remotePid);
        const entry = state.peers.get(remotePid);
        if (entry && entry.pc) {
            applyBitrateLimits(entry.pc);
        }
    }

    async function onRemoteOffer(remotePid, data) {
        let entry = state.peers.get(remotePid);
        if (!entry) {
            // We answer this one, so the peer connection starts with no
            // transceivers: the offer's m-lines become ours and we attach our
            // tracks to them below, before the answer is created.
            createPeerConnection(remotePid, /* offerer */ false);
            entry = state.peers.get(remotePid);
        }
        const pc = entry.pc;
        const collision = pc.signalingState !== "stable";
        if (collision && !isPoliteWith(remotePid)) {
            // Both sides offered at once. We are the impolite one: our offer
            // stands and this one is ignored — the polite peer rolls its offer
            // back and answers ours, so the two sides always converge.
            console.warn(`Ignoring colliding offer from ${remotePid} (impolite peer)`);
            entry.negotiationQueued = true;
            scheduleTrackSyncFlush(400);
            return;
        }
        entry.negotiating = true;
        try {
            if (collision) {
                // Polite peer: withdraw our offer so theirs can be accepted.
                try { await pc.setLocalDescription({ type: "rollback" }); } catch (_) {}
            }
            await pc.setRemoteDescription(new RTCSessionDescription(data));
            if (entry.pendingIceCandidates && entry.pendingIceCandidates.length) {
                for (const cand of entry.pendingIceCandidates) {
                    try {
                        await pc.addIceCandidate(new RTCIceCandidate(cand));
                    } catch (e) {
                        console.warn("Buffered candidate error:", e);
                    }
                }
                entry.pendingIceCandidates = [];
            }
            // THE step that makes the answerer audible: give the m-lines the
            // offer just created our own tracks, so the answer sends them.
            const needsSignaling = await attachLocalTracks(remotePid);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            applyBitrateLimits(pc);
            safeWsSend({
                type: "sdp_answer",
                target_participant_id: remotePid,
                data: pc.localDescription,
            });
            if (micRouteState(pc) === "sending") trackSyncPending.delete(remotePid);
            if (needsSignaling) trackSyncPending.add(remotePid);
        } catch (e) {
            console.error(`Answer to ${remotePid} failed:`, e);
            trackSyncPending.add(remotePid);
        } finally {
            entry.negotiating = false;
            scheduleTrackSyncFlush(300);
        }
    }

    async function onRemoteAnswer(remotePid, data) {
        const entry = state.peers.get(remotePid);
        if (!entry) return;
        const pc = entry.pc;
        try {
            // An answer is only meaningful while we have an outstanding offer.
            // Applying it in any other state threw (and the throw was swallowed),
            // which is one of the ways a peer ended up with no audio: our offer
            // was dropped as "failed" while the connection carried on silently.
            if (pc.signalingState !== "have-local-offer") {
                console.warn(`Ignoring answer from ${remotePid} in state ${pc.signalingState}`);
                trackSyncPending.add(remotePid);
                scheduleTrackSyncFlush(300);
                return;
            }
            await pc.setRemoteDescription(new RTCSessionDescription(data));
            if (entry.pendingIceCandidates && entry.pendingIceCandidates.length) {
                for (const cand of entry.pendingIceCandidates) {
                    try {
                        await pc.addIceCandidate(new RTCIceCandidate(cand));
                    } catch (e) {
                        console.warn("Buffered candidate error:", e);
                    }
                }
                entry.pendingIceCandidates = [];
            }
            // Confirm the mic made it into the negotiated session (and re-offer
            // if not — e.g. our offer was rolled back by glare in the meantime).
            if (micRouteState(pc) === "sending") trackSyncPending.delete(remotePid);
            if (trackSyncPending.has(remotePid)) scheduleTrackSyncFlush(300);
        } catch (e) {
            console.error(`Apply answer from ${remotePid} failed:`, e);
            // The offer we sent never completed — re-send it, or the mic stays
            // stuck on this peer.
            trackSyncPending.add(remotePid);
            scheduleTrackSyncFlush(300);
        }
    }

    async function onRemoteIce(remotePid, data) {
        const entry = state.peers.get(remotePid);
        if (entry && entry.pc) {
            if (entry.pc.remoteDescription && entry.pc.remoteDescription.type) {
                await entry.pc.addIceCandidate(new RTCIceCandidate(data)).catch((e) => console.warn("addIceCandidate error:", e));
            } else {
                if (!entry.pendingIceCandidates) entry.pendingIceCandidates = [];
                entry.pendingIceCandidates.push(data);
            }
        }
    }

    function closePeer(remotePid) {
        const entry = state.peers.get(remotePid);
        if (!entry) return;
        try { entry.pc.close(); } catch (_) {}
        if (entry.speaker && entry.speaker.timer) clearInterval(entry.speaker.timer);
        if (entry.audio && entry.audio.parentNode) entry.audio.parentNode.removeChild(entry.audio);
        // The face analyzer may be tapping this peer's audio chain — drop the
        // meter before the context goes away.
        if (face.remoteMeter && face.remoteMeter.owner === remotePid) face.remoteMeter = null;
        // Tear down this peer's gain node so we don't leak AudioContexts.
        if (entry.gain) {
            try {
                if (entry.gain.src && typeof entry.gain.src.disconnect === "function") entry.gain.src.disconnect();
                if (entry.gain.gain && typeof entry.gain.gain.disconnect === "function") entry.gain.gain.disconnect();
                if (entry.gain.ctx && entry.gain.ctx.state !== "closed") entry.gain.ctx.close();
            } catch (_) {}
            peerVolumes.delete(remotePid);
        }
        if (entry.restartTimer) { clearTimeout(entry.restartTimer); entry.restartTimer = null; }
        if (entry.connectTimer) { clearTimeout(entry.connectTimer); entry.connectTimer = null; }
        const v = videoEls.get(remotePid);
        if (v) {
            stopVideoKeepalive(v);
            v.srcObject = null;
            if (v.parentNode) v.parentNode.removeChild(v);
        }
        videoEls.delete(remotePid);
        state.peers.delete(remotePid);
        updateMediaNotice();
        // If the face analyzer was watching this participant, fall back to self.
        if (face.source === remotePid) {
            face.source = "self";
            const sel = faceEl("face-source");
            if (sel) sel.value = "self";
            attachFaceSource();
        }
    }

    // Keep the WebRTC audio track in sync with who should be audible:
    //   - micEnabled (roster toggle)  -> always audible
    //   - ptt.recording (hold)        -> audible while holding to talk
    // Everything else (not holding, not toggled) is silent to the room.
    function applyMicGate() {
        const open = state.micEnabled || ptt.recording;
        const gated = new Set();
        const gate = (track) => {
            if (!track || track.kind !== "audio" || gated.has(track)) return;
            gated.add(track);
            try { track.enabled = open; } catch (_) {}
        };
        if (state.localStream) state.localStream.getAudioTracks().forEach(gate);
        // Also gate what the peer connections are actually sending. If a peer
        // holds a different track object than state.localStream (mic swapped,
        // stream re-acquired), gating only the local stream would leave that
        // peer's audio open when it should be closed — or, worse, closed when
        // the user is holding to talk.
        for (const entry of state.peers.values()) {
            try { entry.pc.getSenders().forEach((s) => gate(s.track)); } catch (_) {}
        }
        // Web Audio lifecycle: suspend audio processing when mic is muted, resume when open
        if (face.meter && face.meter.ctx && face.meter.ctx.state !== "closed") {
            if (!open && face.meter.ctx.state === "running") {
                face.meter.ctx.suspend().catch(() => {});
            } else if (open && face.meter.ctx.state === "suspended") {
                face.meter.ctx.resume().catch(() => {});
            }
        }
    }

    function toggleMic() {
        if (!state.localStream) return;
        state.micEnabled = !state.micEnabled;
        applyMicGate();
        renderCourt();
    }

    function toggleVideo() {
        if (!state.localStream) return;
        state.videoEnabled = !state.videoEnabled;
        for (const track of state.localStream.getVideoTracks()) {
            track.enabled = state.videoEnabled;
        }
        renderCourt();
    }

    // ====================================================================
    // RENDER
    // ====================================================================
    function enterCourtroom() {
        // Give the pre-entry countdown its moment: it starts when Enter is
        // pressed, and the handshake is usually faster than the minimum, so
        // this wait is what actually makes the animation visible.
        const wait = countdownRemainingMs();
        if (wait > 0) {
            setTimeout(enterCourtroomNow, wait);
            return;
        }
        enterCourtroomNow();
    }

    function enterCourtroomNow() {
        stopJoinCountdown();
        els.joinOverlay.style.display = "none";
        els.root.style.display = "flex";
        els.youAreRole.textContent = state.me.display_role;
        // Show phase controls + End Session only for the Judge.
        const isJudge = state.me.role === "Judge";
        els.phaseControls.style.display = isJudge ? "" : "none";
        if (els.endSessionBtn) els.endSessionBtn.style.display = isJudge ? "inline-flex" : "none";
        renderPhaseButtons();
        // Face & Expression analysis is a Judge-only tool: the panel exists for
        // no other role (the server also rejects their behavior logs).
        document.getElementById("phone-tracking-control").hidden = isJudge || !state.clientDevice.isMobile;
        if (isJudge) initFacePanel();
        initTranscriptControl(isJudge);
        syncMeetControls();
        // Re-affirm every live video element after the courtroom root is shown,
        // so feeds that went black while covered by another panel recover now.
        reaffirmAllRoomVideos();
        probeAsr();
        // Don't auto-focus on touch devices — it pops the on-screen keyboard
        // the moment you enter, hiding the transcript behind it.
        if (!("ontouchstart" in window)) els.statementInput.focus();
    }

    // ---- live transcript visibility (Judge-controlled, room-wide) ------
    // The judge can turn the live transcript off for everyone (and back on).
    // The record is still written while off — this only hides the live view.
    function initTranscriptControl(isJudge) {
        const btn = els.transcriptPowerBtn;
        if (!btn) return;
        btn.style.display = isJudge ? "" : "none";
        if (isJudge && !btn.dataset.wired) {
            btn.dataset.wired = "1";
            btn.addEventListener("click", () => {
                setTranscriptEnabled(!state.transcriptEnabled);
            });
        }
    }

    function setTranscriptEnabled(enabled) {
        if (!state.me || state.me.role !== "Judge") return;
        if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
        state.ws.send(JSON.stringify({ type: "set_transcript", enabled: !!enabled }));
    }

    function applyTranscriptState(enabled) {
        state.transcriptEnabled = enabled !== false;
        const on = state.transcriptEnabled;
        if (els.transcriptOffNote) els.transcriptOffNote.style.display = on ? "none" : "flex";
        if (els.transcriptFeed) els.transcriptFeed.style.display = on ? "" : "none";
        const btn = els.transcriptPowerBtn;
        if (btn) {
            btn.setAttribute("aria-pressed", on ? "true" : "false");
            btn.classList.toggle("off", !on);
            const label = btn.querySelector(".btn-label");
            if (label) label.textContent = on ? "Transcript On" : "Transcript Off";
            const icon = btn.querySelector("i");
            if (icon) icon.setAttribute("data-lucide", on ? "toggle-right" : "toggle-left");
        }
        if (typeof lucide !== "undefined") lucide.createIcons();
    }

    // ---- collapsible panels (rail cards + the transcript dock) ---------
    // Every panel folds down to its header and the choice is remembered per
    // browser. Bodies are clipped, never display:none, so anything running
    // inside (a live face analysis, a video element) keeps rendering while
    // the panel is folded away.
    const COLLAPSIBLE_PANELS = [
        "roster-panel", "case-context", "phase-controls", "face-analysis", "transcript-panel",
    ];

    function initCollapsiblePanels() {
        for (const id of COLLAPSIBLE_PANELS) {
            const panel = document.getElementById(id);
            const toggle = panel && panel.querySelector(".rail-toggle");
            if (!panel || !toggle) continue;
            const stored = readPanelPref(id);
            setPanelCollapsed(panel, stored === null ? defaultPanelCollapsed(id) : stored === "collapsed", /*persist*/ false);
            toggle.addEventListener("click", () => {
                setPanelCollapsed(panel, !panel.classList.contains("collapsed"));
            });
        }
    }

    // Starting state before the user has ever touched a panel: the roster is the
    // room's control surface, and the trial phase is what the Judge reaches for,
    // so both start open. The case file and the analyzer are deliberately folded
    // (the analyzer shows a dead feed until someone enables it, and the case file
    // is read on demand) — on phones the whole rail starts folded.
    function defaultPanelCollapsed(id) {
        const narrow = window.matchMedia && window.matchMedia("(max-width: 899px)").matches;
        if (id === "case-context") return true;
        if (id === "face-analysis") return false;
        if (narrow && (id === "roster-panel" || id === "phase-controls")) return true;
        return false;
    }

    function readPanelPref(id) {
        try { return localStorage.getItem(`anavaya-court-panel-${id}`); } catch (_) { return null; }
    }

    function setPanelCollapsed(panel, collapsed, persist = true) {
        panel.classList.toggle("collapsed", collapsed);
        const toggle = panel.querySelector(".rail-toggle");
        if (toggle) toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
        // `inert` keeps a folded panel's controls out of the tab/AT order without
        // hiding (and therefore throttling) the media inside it.
        const body = panel.querySelector(".panel-collapse");
        if (body && "inert" in body) body.inert = collapsed;
        if (!persist) return;
        try { localStorage.setItem(`anavaya-court-panel-${panel.id}`, collapsed ? "collapsed" : "open"); } catch (_) {}
    }

    // The room is video-first: the **stage** grid owns every participant's
    // persistent <video> element (the mesh feeds them), while the rail's
    // **roster** rows carry the mic / camera / volume controls. Two renderers,
    // so rebuilding the controls never disturbs a running video element.
    function renderCourt() {
        renderStage();
        renderRoster();
        updateMediaNotice();
        syncMeetControls();
    }

    function syncMeetControls() {
        // 1. Sync roster online count
        const rOnline = document.getElementById("roster-online");
        const rosterBadge = document.getElementById("roster-badge");
        if (rOnline && rosterBadge) rosterBadge.textContent = rOnline.textContent || "0";

        // 2. Sync transcript count
        const feed = document.getElementById("transcript-feed");
        const transcriptBadge = document.getElementById("transcript-badge");
        if (feed && transcriptBadge) {
            const n = feed.querySelectorAll(".entry").length;
            transcriptBadge.textContent = String(n);
        }

        // 3. Sync Judge Face button & drawer tab
        const isJudge = Boolean(state.me && state.me.role === "Judge");
        const myRole = (state.me && state.me.role) || "";
        const myDisplay = (state.me && state.me.display_role) || "";
        const isDefence = myRole === "Defence" || myRole === "Defense" || myDisplay.toLowerCase().includes("defence") || myDisplay.toLowerCase().includes("defense");
        const isProsecution = myRole === "Prosecution" || myDisplay.toLowerCase().includes("prosecution");
        const canViewCaseContext = isJudge || isDefence || isProsecution;

        const btnFace = document.getElementById("toggle-drawer-face");
        const drawerNavFace = document.getElementById("drawer-tab-nav-face");
        const faceLiveBadge = document.getElementById("face-live-badge");
        if (btnFace) btnFace.style.display = isJudge ? "inline-grid" : "none";
        if (drawerNavFace) drawerNavFace.style.display = isJudge ? "inline-flex" : "none";
        if (faceLiveBadge) faceLiveBadge.style.display = (isJudge && typeof face !== "undefined" && face && face.analyzing) ? "inline-block" : "none";

        // Sync Case Context visibility (Judge, Defence, Prosecution)
        const btnCase = document.getElementById("toggle-drawer-case");
        const drawerNavCase = document.getElementById("drawer-tab-nav-case") || document.querySelector('.drawer-tab-btn[data-tab="case"]');
        if (btnCase) btnCase.style.display = canViewCaseContext ? "inline-grid" : "none";
        if (drawerNavCase) drawerNavCase.style.display = canViewCaseContext ? "inline-flex" : "none";

        // Only Judge can link or switch case file
        const contextSwitchBtn = document.getElementById("context-switch-btn");
        if (contextSwitchBtn) contextSwitchBtn.style.display = isJudge ? "inline-flex" : "none";

        // 4. Sync Leave / Adjourn label
        const leaveLabel = document.getElementById("leave-btn-label");
        if (leaveLabel) {
            leaveLabel.textContent = isJudge ? "Adjourn" : "Leave";
        }

        // 5. Sync bottom bar mic state
        const btnControlMic = document.getElementById("control-mic-btn");
        if (btnControlMic) {
            const isOff = !state.micEnabled;
            btnControlMic.classList.toggle("off", isOff);
            const icon = btnControlMic.querySelector("i, svg");
            const targetIcon = isOff ? "mic-off" : "mic";
            if (icon && icon.getAttribute("data-lucide") !== targetIcon) {
                btnControlMic.innerHTML = `<i data-lucide="${targetIcon}"></i>`;
                if (typeof lucide !== "undefined") lucide.createIcons();
            }
        }

        // 6. Sync bottom bar cam state
        const btnControlCam = document.getElementById("control-cam-btn");
        if (btnControlCam) {
            const isOff = !state.videoEnabled;
            btnControlCam.classList.toggle("off", isOff);
            const icon = btnControlCam.querySelector("i, svg");
            const targetIcon = isOff ? "video-off" : "video";
            if (icon && icon.getAttribute("data-lucide") !== targetIcon) {
                btnControlCam.innerHTML = `<i data-lucide="${targetIcon}"></i>`;
                if (typeof lucide !== "undefined") lucide.createIcons();
            }
        }
    }

    // "Me" first, then everyone else in join order.
    function orderedParticipants() {
        return [...state.participants].sort((a, b) => {
            if (a.participant_id === state.me?.participant_id) return -1;
            if (b.participant_id === state.me?.participant_id) return 1;
            return 0;
        });
    }

    function renderStage() {
        if (!els.videoStage) return;
        const ordered = orderedParticipants();
        els.videoStage.innerHTML = "";
        els.videoStage.dataset.count = String(ordered.length);
        if (!ordered.length) {
            els.videoStage.innerHTML = `
                <div class="stage-empty">
                    <i data-lucide="users"></i>
                    <span>Waiting for the court to assemble…</span>
                </div>`;
            lucide.createIcons();
            return;
        }
        for (const p of ordered) {
            const isMe = p.participant_id === state.me?.participant_id;
            const displayRole = isMe ? state.me.display_role : displayRoleFor(p);
            const companionStandby = isMe && state.companionCameraActive;
            const camOff = isMe && !state.videoEnabled && !companionStandby;
            const initials = (p.name || "?").trim().charAt(0).toUpperCase();
            const role = p.role || "Witness";
            const isMuted = isMe ? !state.micEnabled : false;
            const isJudge = state.me && state.me.role === "Judge";
            const isTargetOfAnalysis = isJudge && typeof face !== "undefined" && face && face.analyzing &&
                ((isMe && face.source === "self") || (!isMe && face.source === p.participant_id));

            const tile = document.createElement("div");
            tile.className = "stage-tile" + (isMe ? " is-me" : "") + (camOff ? " cam-off" : "") + (companionStandby ? " companion-standby" : "") + (isTargetOfAnalysis ? " analyzing-face" : "");
            tile.dataset.pid = p.participant_id;
            tile.innerHTML = `
                ${isTargetOfAnalysis ? `<canvas id="stage-face-mesh" aria-hidden="true" hidden></canvas>` : ""}
                <div class="stage-overlay">
                    <span class="stage-pill-avatar role-bg-${role}">${initials}</span>
                    <span class="stage-name">${escapeHtml(p.name)}${isMe ? " (you)" : ""}</span>
                    <span class="stage-role role-${role}">${escapeHtml(camOff ? "Camera off" : displayRole)}</span>
                </div>
                <span class="stage-mic-indicator ${isMuted ? "muted" : "unmuted"}"><i data-lucide="${isMuted ? "mic-off" : "mic"}"></i></span>
                <span class="stage-conn" data-conn=""></span>
                <div class="stage-cam-off">
                    <div class="cam-off-avatar role-border-${role}">${initials}</div>
                    <span class="cam-off-pill">Camera off</span>
                </div>
                ${companionStandby ? `
                <div class="stage-companion-standby">
                    <div class="companion-standby-badge">
                        <span class="companion-standby-dot"></span>
                        <span class="companion-standby-text">Phone camera active · Laptop camera on standby</span>
                    </div>
                </div>
                ` : ""}
                ${isJudge ? `
                    <button type="button" class="stage-face-trigger ${isTargetOfAnalysis ? "active" : ""}" title="${isTargetOfAnalysis ? "Chakshu AI analyzing face (click to stop)" : `Analyze ${escapeHtml(p.name)}'s visible facial actions`}" data-pid="${p.participant_id}">
                        <i data-lucide="scan-face"></i>
                        <span>${isTargetOfAnalysis ? "Analyzing" : "Analyze Face"}</span>
                    </button>
                    <div class="stage-face-hud ${isTargetOfAnalysis ? "visible" : ""}" id="stage-face-hud-${p.participant_id}">
                        <span class="face-hud-dot"></span>
                        <strong class="face-hud-score">—</strong>
                        <span class="face-hud-label">${isTargetOfAnalysis ? "Facial actions only" : ""}</span>
                    </div>
                ` : ""}
            `;
            // The persistent, mesh-fed <video> fills the stage tile without any avatar overlay.
            const v = videoElFor(p.participant_id);
            tile.appendChild(v);
            if (isMe) {
                attachSelfVideo();
            } else if (v.srcObject) {
                // Re-attached after a stage rebuild — keep the feed rolling.
                v.play().catch(() => {});
            }
            // For the Judge, clicking the stage tile or "Analyze Face" selects and starts facial analysis
            if (isJudge) {
                tile.style.cursor = "pointer";
                tile.title = `Click to analyze ${escapeHtml(p.name)}'s facial expressions`;
                const triggerBtn = tile.querySelector(".stage-face-trigger");
                if (triggerBtn) {
                    triggerBtn.addEventListener("click", async (e) => {
                        e.stopPropagation();
                        if (isTargetOfAnalysis) {
                            stopFaceAnalysis(true);
                            renderStage();
                            syncMeetControls();
                            toast(`Stopped facial analysis for ${escapeHtml(p.name)}.`);
                        } else {
                            await selectAndStartFaceAnalysis(p.participant_id, true);
                        }
                    });
                }
                tile.addEventListener("click", async (e) => {
                    if (e.target.closest("button") || e.target.closest("input")) return;
                    if (isTargetOfAnalysis) {
                        if (typeof window.__openDrawer === "function") window.__openDrawer("face");
                    } else {
                        await selectAndStartFaceAnalysis(p.participant_id, true);
                    }
                });
            }
            els.videoStage.appendChild(tile);
            // The status has to be applied once the tile is in the document
            // (it is looked up by data-pid); a blank remote tile then says
            // whether we are still connecting or cannot reach them at all.
            if (!isMe) applyPeerStatusUi(p.participant_id, tile);
        }
        lucide.createIcons();
    }

    function renderRoster() {
        els.rosterOnline.textContent = state.participants.length;
        if (!els.rosterList) return;
        els.rosterList.innerHTML = "";
        for (const p of orderedParticipants()) {
            const isMe = p.participant_id === state.me?.participant_id;
            const displayRole = isMe ? state.me.display_role : displayRoleFor(p);
            const initials = (p.name || "?").trim().charAt(0).toUpperCase();
            const tile = document.createElement("div");
            tile.className = "participant-tile" + (isMe ? " is-me" : "");
            tile.dataset.pid = p.participant_id;
            tile.innerHTML = `
                <div class="avatar role-${p.role}" style="background:${ROLE_ACCENT[p.role] || ROLE_ACCENT.system}">${initials}</div>
                <div class="tile-info">
                    <div class="tile-name">${escapeHtml(p.name)}${isMe ? " (you)" : ""}</div>
                    <div class="tile-role role-${p.role}">${escapeHtml(displayRole)}</div>
                </div>
                <div class="tile-controls">
                    ${isMe ? `<button class="tile-mic-btn ${state.micEnabled ? "" : "off"}" title="${state.micEnabled ? "Mic on — always audible to the room (click to mute)" : "Mic off — others hear you only while you hold Hold to Talk (click for always-on mic)"}">
                        <i data-lucide="${state.micEnabled ? "mic" : "mic-off"}"></i>
                    </button>` : ""}
                    ${isMe ? `<button class="tile-video-btn ${state.videoEnabled ? "" : "off"}" title="${state.videoEnabled ? "Hide my video" : "Show my video"}">
                        <i data-lucide="${state.videoEnabled ? "video" : "video-off"}"></i>
                    </button>` : ""}
                    ${!isMe ? `<div class="tile-vol" title="Live voice volume for ${escapeHtml(p.name)}">
                        <input type="range" min="0" max="3" step="0.05" value="${peerLevelFor(p.participant_id)}" aria-label="Volume for ${escapeHtml(p.name)}">
                    </div>` : ""}
                </div>
            `;
            if (isMe) {
                tile.querySelector(".tile-mic-btn").addEventListener("click", toggleMic);
                const vbtn = tile.querySelector(".tile-video-btn");
                if (vbtn) vbtn.addEventListener("click", toggleVideo);
                if (!state.micEnabled) tile.querySelector(".avatar").classList.add("muted");
            } else {
                // Bind the per-peer live-volume slider, if the peer's gain node
                // was created successfully.
                const volEl = tile.querySelector(".tile-vol input");
                if (volEl) {
                    const peer = state.peers.get(p.participant_id);
                    if (peer && peer.gain) {
                        volEl.addEventListener("input", () => {
                            const v = parseFloat(volEl.value);
                            peer.gain.gain.setValueAtTime(v, ctxTime(peer.gain.ctx));
                            peerVolumes.set(p.participant_id, { gain: peer.gain, level: v });
                        });
                    } else {
                        // No gain node (AudioContext unavailable) — hide the slider
                        // since it can't do anything.
                        volEl.remove();
                    }
                }
            }
            els.rosterList.appendChild(tile);
        }
        lucide.createIcons();
        populateFaceSourceSelect();
    }

    // Current value we want this participant's live voice to play at.
    // Reads the persisted level if we have one, otherwise the small default lift.
    function peerLevelFor(participantId) {
        const prev = peerVolumes.get(participantId);
        if (prev && typeof prev.level === "number") return prev.level;
        return DEFAULT_PEER_GAIN;
    }

    // Convenience for setValueAtTime / linearRamp calls.
    function ctxTime(ctx) {
        try { return ctx.currentTime; } catch (_) { return 0; }
    }

    // ---- video keepalive (face monitor + roster / self tiles) ----------
    // A live camera feed can look "gone" for a few reasons that are all
    // recoverable without making the user re-enable the camera:
    //   - the <video> element was fed a srcObject but its playback stalled /
    //     went black while the underlying track is still live;
    //   - the mesh replaced a track (re-offer / renegotiation) and the tile's
    //     srcObject wasn't refreshed;
    //   - the tab or the face panel was covered by another panel for a while,
    //     and the browser quieted the media element.
    // A keepalive per <video> watches for these and re-attaches / re-plays.
    const videoKeepalive = new Map();  // videoEl -> { timer, streamRef }

    // Start or refresh a keepalive on a <video> that should show a live camera feed.
    // `stream` is the MediaStream to attach (may be null to clear the element).
    // `onLive` is an optional predicate: the keepalive only re-plays while it
    // returns true (e.g. the stream still has video tracks / the mesh still owns
    // a track for this participant).
    function startVideoKeepalive(video, stream, onLive) {
        if (!video) return;
        const prev = videoKeepalive.get(video);
        if (prev) {
            // Update the stream we're watching without restarting the loop.
            prev.streamRef = stream;
            prev.onLive = onLive || null;
            return;
        }
        const keep = { timer: null, streamRef: stream, onLive: onLive || null };
        videoKeepalive.set(video, keep);

        const check = () => {
            const still = keep.streamRef && (!keep.onLive || keep.onLive());
            if (!still) {
                // Feed gone — clear the element and stop watching.
                if (video.srcObject) {
                    try { video.srcObject = null; } catch (_) {}
                }
                stopVideoKeepalive(video);
                return;
            }

            // Only attempt play if paused and already attached to prevent play promise cancellation
            if (video.srcObject && video.paused) {
                try {
                    video.play().catch(() => {});
                } catch (_) {}
            }

            keep.timer = setTimeout(check, 1000);
        };

        keep.timer = setTimeout(check, 1000);
    }

    function stopVideoKeepalive(video) {
        const keep = videoKeepalive.get(video);
        if (!keep) return;
        if (keep.timer) {
            try { clearTimeout(keep.timer); } catch (_) {}
            try { cancelAnimationFrame(keep.timer); } catch (_) {}
        }
        videoKeepalive.delete(video);
    }

    // Default "is this <video> feed still live?" predicate: it has a non-empty
    // MediaStream (or a track) attached.
    function videoHasSrc(video) {
        if (!video || !video.srcObject) return false;
        try {
            const tracks = video.srcObject.getVideoTracks ? video.srcObject.getVideoTracks() : [];
            return tracks.length > 0;
        } catch (_) {
            return false;
        }
    }

    // Re-affirm every live video element for this room (face monitor + roster /
    // self tiles) so a feed that went black while covered by another panel recovers
    // on the next frame instead of waiting for a source change.
    function reaffirmAllRoomVideos() {
        // Face monitor.
        const faceVideo = faceEl("face-video");
        if (faceVideo && faceVideo.srcObject && videoHasSrc(faceVideo)) {
            affirmVideo(faceVideo, faceVideo.srcObject);
        }
        // Self + remote roster tiles.
        for (const [pid, v] of videoEls) {
            if (v && v.srcObject && videoHasSrc(v)) {
                // Find the peer so we can use its current track stream if present.
                const peer = state.peers.get(pid);
                let stream = v.srcObject;
                if (peer && peer.videoTrack) {
                    try { stream = new MediaStream([peer.videoTrack]); } catch (_) {}
                }
                affirmVideo(v, stream);
            }
        }
    }

    // Force a <video> to show a live feed again, even if it currently has a
    // srcObject but went black/paused (e.g. because its container was hidden
    // for a while). Safe to call repeatedly.
    function affirmVideo(video, stream) {
        if (!video) return;
        if (!stream) {
            if (video.srcObject) {
                try { video.srcObject = null; } catch (_) {}
            }
            return;
        }
        if (video.srcObject !== stream) {
            try {
                video.srcObject = stream;
            } catch (_) {
                return;
            }
        }
        // Force a fresh playback request so a stalled/black monitor recovers.
        // This is deliberately redone on each affirm — browsers can leave a
        // video paused after its container was hidden for a while.
        try {
            video.play().catch(() => {});
        } catch (_) {}
    }

    function displayRoleFor(p) {
        if (p.role === "Witness") {
            // Reconstruct witness number from roster position.
            const witnessIndex = state.participants
                .filter((x) => x.role === "Witness")
                .indexOf(p) + 1;
            return `Witness ${witnessIndex}`;
        }
        return ({ Judge: "Presiding Judge", Defence: "Defence Counsel", Prosecution: "Prosecution Counsel" })[p.role] || p.role;
    }

    function renderPhaseButtons() {
        const phases = ["Opening", "Examination", "Cross-Examination", "Closing", "Concluded"];
        els.phaseButtons.innerHTML = "";
        for (const ph of phases) {
            const btn = document.createElement("button");
            btn.className = "phase-btn";
            btn.textContent = ph;
            btn.dataset.phase = ph;
            btn.addEventListener("click", () => setPhase(ph));
            els.phaseButtons.appendChild(btn);
        }
    }

    function renderPhase(phase) {
        els.phaseBadge.textContent = phase;
        if (els.phaseHeadSub) els.phaseHeadSub.textContent = phase;
        els.phaseButtons.querySelectorAll(".phase-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.phase === phase);
        });
    }

    function renderQuickActions() {
        const actions = QUICK_ACTIONS[state.me.role] || [];
        els.quickActions.innerHTML = "";
        for (const a of actions) {
            const btn = document.createElement("button");
            btn.className = `quick-action ${a.cls}`;
            btn.innerHTML = a.icon ? `<i data-lucide="${a.icon}"></i> <span>${a.label}</span>` : a.label;
            btn.addEventListener("click", () => {
                if (a.isContextTrigger) {
                    if (typeof window.__openDrawer === "function") {
                        window.__openDrawer("case");
                    } else if (els.caseContext) {
                        els.caseContext.scrollIntoView({ behavior: "smooth" });
                    }
                    toast("Case Context & Evidence opened for Defence review.");
                    return;
                }
                // If the action needs a suffix (objection/examine), put focus in the box with the prefix.
                if (a.text.endsWith("— ") || a.text.endsWith(": ")) {
                    els.statementInput.value = a.text;
                    els.statementInput.focus();
                    // Move cursor to end.
                    const len = els.statementInput.value.length;
                    els.statementInput.setSelectionRange(len, len);
                } else {
                    sendAction(a.text);
                }
            });
            els.quickActions.appendChild(btn);
        }
        if (typeof lucide !== "undefined") {
            try { lucide.createIcons({ root: els.quickActions }); } catch (_) {}
        }
    }

    // ====================================================================
    // TRANSCRIPT
    // ====================================================================
    // Empty-transcript placeholder — same markup as courtroom.html, with the
    // animated brand art ("talking") above the line.
    const TRANSCRIPT_EMPTY_HTML =
        '<div class="transcript-empty">'
        + '<img class="transcript-empty-art" src="/assets/talking.gif" alt="" aria-hidden="true" draggable="false" loading="lazy" decoding="async">'
        + '<span>The court is in session. Statements will appear here.</span>'
        + '</div>';

    let scrollRafId = null;
    function scrollToBottom() {
        if (!els.transcriptFeed) return;
        if (scrollRafId) return;
        scrollRafId = requestAnimationFrame(() => {
            scrollRafId = null;
            if (els.transcriptFeed) {
                els.transcriptFeed.scrollTop = els.transcriptFeed.scrollHeight;
            }
        });
    }

    function createTranscriptElement(entry, replacesEntryId = "") {
        const replaced = replacesEntryId
            ? els.transcriptFeed.querySelector(`[data-entry-id="${replacesEntryId}"]`)
            : null;

        const node = document.createElement("div");
        node.className = `entry kind-${entry.kind}`;
        if (entry.entry_id) node.dataset.entryId = entry.entry_id;
        if (replaced) node.classList.add("entry-merged");

        if (entry.kind === "phase") {
            node.innerHTML = `<div class="entry-body"><div class="entry-text">${escapeHtml(entry.text)}</div></div>`;
        } else if (entry.kind === "system") {
            node.innerHTML = `
                <div class="entry-body">
                    <div class="entry-text">${escapeHtml(entry.text)}</div>
                </div>`;
        } else if (entry.kind === "behavior") {
            // Automated face/expression observations (not emotional assessments).
            const initials = (entry.actor || "?").charAt(0).toUpperCase();
            const color = ROLE_ACCENT[roleKeyFromDisplay(entry.role)] || ROLE_ACCENT.system;
            const time = formatTime(entry.timestamp);
            node.innerHTML = `
                <div class="entry-avatar" style="background:${color}">${initials}</div>
                <div class="entry-body">
                    <div class="entry-meta">
                        <span class="entry-role role-${roleKeyFromDisplay(entry.role)}">${escapeHtml(entry.role)}</span>
                        <span class="entry-name">${escapeHtml(entry.actor)}</span>
                        <span class="entry-time">${time}</span>
                    </div>
                    <div class="entry-text">⚠ ${escapeHtml(entry.text)}</div>
                </div>`;
        } else {
            const initials = (entry.actor || "?").charAt(0).toUpperCase();
            const color = ROLE_ACCENT[roleKeyFromDisplay(entry.role)] || ROLE_ACCENT.system;
            const time = formatTime(entry.timestamp);
            // Spoken statements carry their recorded clip(s). A statement the
            // server assembled from several push-to-talk segments carries one
            // clip per segment, so the whole sentence stays audible.
            const clips = (entry.audio_files && entry.audio_files.length)
                ? entry.audio_files
                : (entry.audio_file ? [entry.audio_file] : []);
            let audioHtml = "";
            for (const clip of clips) {
                const url = `/api/court/rooms/${ROOM_ID}/audio/${encodeURIComponent(clip)}`;
                audioHtml += `
                    <span class="entry-audio">
                        <button type="button" class="audio-play" data-url="${url}" title="Play recording" aria-label="Play recording"><i data-lucide="play"></i></button>
                        <a class="audio-download" href="${url}" download="${escapeHtml(clip)}" title="Download recording" aria-label="Download recording"><i data-lucide="download"></i></a>
                    </span>`;
            }
            node.innerHTML = `
                <div class="entry-avatar" style="background:${color}">${initials}</div>
                <div class="entry-body">
                    <div class="entry-meta">
                        <span class="entry-role role-${roleKeyFromDisplay(entry.role)}">${escapeHtml(entry.role)}</span>
                        <span class="entry-name">${escapeHtml(entry.actor)}</span>
                        <span class="entry-time">${time}</span>
                    </div>
                    <div class="entry-text">${escapeHtml(entry.text)}</div>
                    ${audioHtml}
                </div>`;
        }
        return { node, replaced };
    }

    function renderTranscript(entries) {
        els.transcriptFeed.innerHTML = "";
        if (!entries || !entries.length) {
            els.transcriptFeed.innerHTML = TRANSCRIPT_EMPTY_HTML;
            updateTranscriptCount();
            return;
        }
        const fragment = document.createDocumentFragment();
        for (const e of entries) {
            const { node } = createTranscriptElement(e);
            fragment.appendChild(node);
        }
        els.transcriptFeed.appendChild(fragment);
        lucide.createIcons();
        updateTranscriptCount();
        scrollToBottom();
    }

    // Entry tally shown next to "Live Transcript" so the folded dock still
    // says how much record there is.
    function updateTranscriptCount() {
        if (!els.transcriptFeed) return;
        const n = els.transcriptFeed.querySelectorAll(".entry").length;
        if (els.transcriptCount) els.transcriptCount.textContent = n ? `${n} ${n === 1 ? "entry" : "entries"}` : "";
        const transcriptBadge = document.getElementById("transcript-badge");
        if (transcriptBadge) transcriptBadge.textContent = String(n);
    }

    function appendTranscript(entry, scroll = true, replacesEntryId = "") {
        // Clear the empty placeholder if present.
        const empty = els.transcriptFeed.querySelector(".transcript-empty");
        if (empty) empty.remove();
        // The count is refreshed at the end of every append below.

        const { node, replaced } = createTranscriptElement(entry, replacesEntryId);

        if (replaced && replaced.parentNode) replaced.replaceWith(node);
        else els.transcriptFeed.appendChild(node);
        lucide.createIcons();
        updateTranscriptCount();
        if (scroll) scrollToBottom();
    }

    // Map a display role (server ROLE_LABELS value) back to the internal
    // role key used for avatar colors and CSS role accents. The server stores
    // friendly labels like "Presiding Judge", so the naive first-word split
    // produced "Presiding" and every Judge statement rendered with the gray
    // system color instead of the Judge gold.
    function roleKeyFromDisplay(displayRole) {
        if (displayRole === "Presiding Judge") return "Judge";
        // Counsel may be numbered now (Defence Counsel 1, 2 …) — match by prefix.
        if (displayRole.startsWith("Defence Counsel")) return "Defence";
        if (displayRole.startsWith("Prosecution Counsel")) return "Prosecution";
        if (displayRole.startsWith("Witness")) return "Witness";
        return displayRole.split(" ")[0];
    }

    function formatTime(iso) {
        try {
            return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        } catch { return ""; }
    }

    // ====================================================================
    // SEND
    // ====================================================================
    function onStatement(e) {
        e.preventDefault();
        const text = els.statementInput.value.trim();
        if (!text) return;
        // Heuristic: lines starting with objection/leading/etc. are actions.
        const isAction = /^(objection|sustained|overruled|the witness is directed)/i.test(text);
        if (isAction) {
            sendAction(text);
        } else {
            sendStatement(text);
        }
        els.statementInput.value = "";
    }

    function safeWsSend(payload) {
        if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
            console.warn("WebSocket not open. Unable to send:", payload?.type);
            toast("Connection interrupted. Reconnecting to courtroom server…");
            return false;
        }
        try {
            state.ws.send(typeof payload === "string" ? payload : JSON.stringify(payload));
            return true;
        } catch (err) {
            console.error("Failed to send WebSocket message:", err);
            return false;
        }
    }

    function sendStatement(text) {
        safeWsSend({ type: "statement", text });
    }
    function sendAction(text) {
        safeWsSend({ type: "action", text });
    }
    function setPhase(phase) {
        safeWsSend({ type: "set_phase", phase });
    }

    // ====================================================================
    // MIC / CAMERA AVAILABILITY
    // ====================================================================
    // getUserMedia only exists in a secure context (https or localhost).
    // Invite links built by invite.js point at this machine's LAN IP over
    // plain http, where the browser exposes NO mediaDevices API — previously
    // this surfaced as a generic "Microphone unavailable" toast that gave the
    // user no idea why Hold to Talk would not work. Detect it up front, warn
    // on the join card, and give an actionable reason for each failure mode.
    function mediaUnavailableReason() {
        if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            return "insecure_context";
        }
        return null;
    }

    function maybeShowMediaWarning() {
        const warn = document.getElementById("join-media-warning");
        if (!warn || mediaUnavailableReason() !== "insecure_context") return;
        const room = warn.querySelector("#join-media-room");
        if (room) room.textContent = ROOM_ID;
        warn.style.display = "flex";
        lucide.createIcons();
    }

    // Human-readable, actionable reason for a failed mic/camera request.
    function micErrorInfo(e) {
        if (mediaUnavailableReason() === "insecure_context") {
            return {
                title: "Microphone & camera need a secure connection.",
                hint: "This page is open over plain http on a network address. Join at http://localhost:8000 on the host machine (or serve the app over https) to enable your mic.",
            };
        }
        if (!e) return null;
        const name = e.name || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
            return {
                title: "Microphone permission was blocked.",
                hint: "Click the lock or shield icon beside the address bar, allow Microphone (and Camera for video), then press Hold to Talk again.",
            };
        }
        if (name === "NotFoundError" || name === "DevicesNotFoundError") {
            return { title: "No microphone was found.", hint: "Check that a microphone is connected and enabled on this device." };
        }
        if (name === "NotReadableError" || name === "TrackStartError") {
            return { title: "Microphone is busy in another app.", hint: "Close other apps using the mic (video calls, meetings, recorders) and try again." };
        }
        if (name === "OverconstrainedError") {
            return { title: "Microphone couldn't start with the requested settings.", hint: "Try again — your browser may have just restarted the mic." };
        }
        return null;
    }

    function reportMicFailure(e, fallbackText) {
        const info = micErrorInfo(e);
        const title = info ? info.title : fallbackText;
        const hint = info ? info.hint : "";
        toast((hint ? `${title} ${hint}` : title).trim());
        if (els.pushToTalkBtn) els.pushToTalkBtn.title = hint ? `${title} ${hint}` : title;
        setAsrStatus(title);
    }

    // ====================================================================
    // ====================================================================
    // PUSH-TO-TALK
    // ====================================================================
    // Press and hold the button to record; release to stop and submit.
    // This eliminates overlapping speech — only the person holding the
    // button can talk, keeping the trial transcript clean.
    // Push-to-talk capture limits. A spoken statement is one entry in the
    // record, so its cap is generous (a TYPED statement still respects the
    // input's maxlength).
    const PTT_TAIL_MS = 250;          // keep capturing briefly after release
    const BROWSER_ASR_GRACE_MS = 400; // let the recogniser deliver its last result
    const ASR_TEXT_MAX = 1200;        // cap for a spoken statement

    const ptt = {
        recorder: null,
        chunks: [],
        recording: false,
        stream: null,
        startedAt: 0,
        minMs: 300,  // ignore sub-300ms blips
        releasedDuringInit: false, // set true if user releases while we're still acquiring the mic
        serverAsr: true,    // whisper available on the server (probed at join)
        browserAsr: false,  // fall back to browser SpeechRecognition when whisper is missing
        sr: null,           // active SpeechRecognition session while holding (browser mode)
        srText: "",         // accumulated final transcript of the current hold
        srInterim: "",      // last interim (unfinalised) transcript of the hold
        asrSession: 0,      // token so a late onend cannot finalise a newer hold
        keyHeld: false,     // space bar is currently held down (keyboard push-to-talk)
    };

    function initPushToTalk() {
        const btn = els.pushToTalkBtn;
        if (!btn) return;
        // Mouse
        btn.addEventListener("mousedown", pttStart);
        btn.addEventListener("mouseup", pttStop);
        btn.addEventListener("mouseleave", pttStop);
        // Touch (mobile)
        btn.addEventListener("touchstart", (e) => { e.preventDefault(); pttStart(); });
        btn.addEventListener("touchend", (e) => { e.preventDefault(); pttStop(); });
        btn.addEventListener("touchcancel", pttStop);
        // Keyboard — hold the SPACE bar to talk (the primary trigger).
        window.addEventListener("keydown", onPttKeyDown);
        window.addEventListener("keyup", onPttKeyUp);
        window.addEventListener("blur", onPttBlur);
    }

    // Space-bar push-to-talk. Space is left alone while the user is typing in a
    // field (so it still types a space) and while the join/concluded card is up.
    function isTypingTarget(el) {
        if (!el) return false;
        const tag = (el.tagName || "").toLowerCase();
        return tag === "input" || tag === "textarea" || tag === "select" ||
            el.isContentEditable === true;
    }

    function onPttKeyDown(e) {
        if (e.code !== "Space" && e.key !== " ") return;
        // Already holding via the keyboard — swallow auto-repeat and keep the
        // page from scrolling.
        if (ptt.keyHeld) { e.preventDefault(); return; }
        if (isTypingTarget(e.target)) return;   // let the user type spaces
        if (!state.me) return;                  // not joined yet
        if (els.joinOverlay && els.joinOverlay.style.display !== "none") return; // join / concluded card
        ptt.keyHeld = true;
        e.preventDefault();
        pttStart();
    }

    function onPttKeyUp(e) {
        if (e.code !== "Space" && e.key !== " ") return;
        if (!ptt.keyHeld) return;   // not started from a key press
        ptt.keyHeld = false;
        e.preventDefault();
        pttStop();
    }

    // Alt-tabbing away while space is held never delivers the keyup — close the
    // mic so we don't record indefinitely.
    function onPttBlur() {
        if (!ptt.keyHeld) return;
        ptt.keyHeld = false;
        pttStop();
    }

    async function pttStart() {
        if (ptt.recording) return;
        ptt.releasedDuringInit = false;
        // Server whisper unavailable → browser SpeechRecognition hold mode.
        if (!ptt.serverAsr && ptt.browserAsr) {
            if (mediaUnavailableReason()) {
                reportMicFailure(null, "Microphone unavailable on this connection.");
                showMicFallback();
                return;
            }
            pttStartBrowserAsr();
            return;
        }
        // If we already have a stream, start synchronously (no race condition).
        let stream = state.localStream;
        if (!stream) {
            // First time or after denial — acquire async. While the browser
            // shows its permission prompt the button must still react, so flip
            // it to a visible "waiting" state instead of appearing dead.
            // If the user releases during the wait (typical: they let go of the
            // mouse to click "Allow"), pttStop flags ptt.releasedDuringInit and
            // we abort below — but first tell them the mic is now ready.
            setPttLabel(true, "Waiting for microphone…");
            try {
                stream = await ensureLocalStream();
            } finally {
                if (!stream || ptt.releasedDuringInit) setPttLabel(false, "Hold to Talk");
            }
            if (!stream) {
                // ensureLocalStream already reported the failure (toast + asr
                // status) and enabled the typed-statement fallback.
                ptt.releasedDuringInit = false;
                return;
            }
            // The shared stream can carry no audio (e.g. the join-time prompt
            // was dismissed), or carry an audio track that has since ended
            // (mic unplugged, handed to another app). Hold to Talk needs a live
            // mic, so ask for one — this re-triggers the browser's permission
            // prompt when the earlier one was dismissed rather than blocked —
            // and ADOPT it as the room's audio, or the room hears nothing while
            // the statement is still transcribed locally.
            const liveAudio = stream.getAudioTracks().filter((t) => t.readyState === "live");
            if (!liveAudio.length) {
                let dedicated = null;
                try {
                    dedicated = await navigator.mediaDevices.getUserMedia({
                        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                    });
                } catch (e) {
                    console.warn("Push-to-talk could not access the microphone:", e);
                    setPttLabel(false, "Hold to Talk");
                    reportMicFailure(e, "Microphone unavailable — you can still type your statement.");
                    showMicFallback();
                    return;
                }
                if (await adoptMicStream(dedicated)) {
                    stream = state.localStream || dedicated;
                }
            }
        }
        // If the user released while we were waiting for the mic, abort — and
        // say the mic is ready so they know to simply press again.
        if (ptt.releasedDuringInit) {
            ptt.releasedDuringInit = false;
            setPttLabel(false, "Hold to Talk");
            setAsrStatus("Microphone ready — press and hold again to speak.");
            return;
        }
        // A previous hold may still be inside its tail-flush window: retire it
        // (and mute its handler) so its onstop can never interfere with this one.
        if (ptt.recorder && ptt.recorder.state !== "inactive") {
            try { ptt.recorder.onstop = null; ptt.recorder.stop(); } catch (_) {}
        }
        ptt.stream = stream;
        ptt.chunks = [];
        // Record AUDIO ONLY: the shared local stream also carries video tracks
        // (added for the WebRTC video mesh), which makes MediaRecorder reject
        // the audio/webm mime type and later breaks the WAV decode in blobToWav.
        const audioOnlyStream = new MediaStream(stream.getAudioTracks());
        try {
            ptt.recorder = new MediaRecorder(audioOnlyStream, { mimeType: "audio/webm" });
        } catch (_) {
            try { ptt.recorder = new MediaRecorder(audioOnlyStream); } catch (_) {
                toast("Recording not supported in this browser.");
                return;
            }
        }
        ptt.recorder.ondataavailable = (e) => { if (e.data && e.data.size) ptt.chunks.push(e.data); };
        ptt.recorder.onstop = pttOnStopped;
        ptt.recorder.start(250);
        ptt.recording = true;
        ptt.startedAt = Date.now();
        // Holding to talk opens the live mic to the room (see applyMicGate) AND
        // re-asserts that mic on every peer connection, so the words being
        // transcribed are also the words the room hears. A peer whose
        // renegotiation was in flight reports back as deferred — its retry is
        // queued, and we say so instead of pretending the room heard it.
        applyMicGate();
        const deferred = await assertMicOnPeers();
        setPttLabel(true, "Recording…");
        setAsrStatus(deferred
            ? "Recording — release to send. Reconnecting your mic to the room…"
            : "Recording — release to send.");
    }

    function pttStop() {
        if (ptt.sr) {
            // Browser speech mode — release finalizes + submits (see onend).
            try { ptt.sr.stop(); } catch (_) {}
            return;
        }
        if (!ptt.recording || !ptt.recorder) {
            // User released before recording actually started (async mic init).
            // Flag it so pttStart aborts when it finally resolves.
            ptt.releasedDuringInit = true;
            return;
        }
        ptt.recording = false;
        // Release = stop being heard immediately (don't wait for the async
        // recorder stop to fire).
        applyMicGate();
        // Tail capture. Chrome's webm/opus encoder still holds the audio of the
        // cluster it is writing, so stopping the instant the key comes up clipped
        // the last syllable off the recording - the classic "it missed the end of
        // my sentence", which is exactly how a statement ends up as a fragment.
        // Ask for the buffered data, let the pause land, then stop. The room
        // stopped hearing the mic a moment ago, so the extra frames only exist in
        // the local recording.
        const rec = ptt.recorder;
        try { if (rec.state === "recording") rec.requestData(); } catch (_) {}
        setTimeout(() => { try { rec.stop(); } catch (_) {} }, PTT_TAIL_MS);
    }

    async function pttOnStopped() {
        const chunks = ptt.chunks;
        ptt.chunks = [];
        const elapsed = Date.now() - ptt.startedAt;
        // Belt-and-braces: recorder stopped without pttStop (edge cases).
        applyMicGate();
        setPttLabel(false);

        if (!chunks.length || elapsed < ptt.minMs) {
            setAsrStatus("");
            return;
        }
        const blob = new Blob(chunks, { type: "audio/webm" });
        setAsrStatus("Transcribing…");
        try {
            const wav = await blobToWav(blob);
            await pttUpload(wav);
        } catch (e) {
            console.warn("Push-to-talk transcription failed:", e);
            toast("Transcription failed — try again.");
        } finally {
            setAsrStatus("");
        }
    }

    async function pttUpload(wavBlob) {
        const fd = new FormData();
        fd.append("room_id", ROOM_ID);
        fd.append("participant_id", state.me.participant_id);
        // When the clip was SPOKEN, in epoch ms. The server measures "is this the
        // same utterance?" against it: transcription takes 10-60 s, so the moment
        // the server stores the entry says nothing about whether the speaker
        // paused or simply spoke two halves of one sentence.
        fd.append("recorded_at", String(ptt.startedAt || Date.now()));
        fd.append("audio", wavBlob, `ptt_${Date.now()}.wav`);
        const res = await fetch("/api/court/transcribe", { method: "POST", body: fd, headers: { "X-Court-Token": state.sessionToken } });
        if (!res.ok) {
            let msg = `Transcription failed (${res.status})`;
            let asrUnavailable = false;
            try {
                const d = await res.json();
                if (d && d.detail) {
                    const det = d.detail;
                    msg = typeof det === "object" ? (det.message || msg) : det;
                    if (typeof det === "object" && det.code === "asr_unavailable") asrUnavailable = true;
                }
            } catch (_) {}
            if (asrUnavailable) {
                ptt.serverAsr = false;
                const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
                ptt.browserAsr = !!SR && window.isSecureContext;
                if (ptt.browserAsr) {
                    msg = "Recordings can't be transcribed on this server — press and hold again and speak: your browser will add it to the transcript.";
                } else {
                    msg += " Type your statement below instead.";
                }
            }
            toast(msg);
        }
        // Server broadcasts the entry to the room via WebSocket — nothing else needed.
    }

    // ---- mic-unavailable text fallback ----
    function showMicFallback() {
        els.statementInput.placeholder = "Type your statement for the record…";
        els.statementInput.focus();
    }

    function setAsrStatus(text) {
        if (!els.asrStatus) return;
        if (text) {
            els.asrStatus.textContent = text;
            els.asrStatus.hidden = false;
        } else {
            els.asrStatus.textContent = "";
            els.asrStatus.hidden = true;
        }
    }

    // ====================================================================
    // END SESSION + ASR AVAILABILITY
    // ====================================================================
    // The Presiding Judge can adjourn the trial for everyone. The server marks
    // the room ended (phase Concluded, new joins refused) and closes every
    // socket; each client lands back on the join card, now showing the
    // official record's download links.
    async function requestEndSession() {
        const isJudge = state.me && state.me.role === "Judge";
        if (!isJudge) {
            toast("Only the Presiding Judge may adjourn the courtroom session.");
            return;
        }
        const ok = window.confirm(
            "Adjourn this trial session for everyone? The transcript and analysis reports will be preserved for download.\n\nYou (Presiding Judge) will be returned to the dashboard."
        );
        if (!ok) return;

        state.iEnded = true;
        if (els.endSessionBtn) els.endSessionBtn.disabled = true;
        const leaveLabel = document.getElementById("leave-btn-label");
        if (leaveLabel) leaveLabel.textContent = "Adjourning…";

        let sentWs = false;
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            try {
                state.ws.send(JSON.stringify({ type: "end_session" }));
                sentWs = true;
            } catch (err) {
                console.warn("WebSocket send end_session failed:", err);
            }
        }

        // Guaranteed REST fallback: always POST to /api/court/rooms/{room_id}/end
        try {
            const res = await fetch(`/api/court/rooms/${ROOM_ID}/end`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Court-Token": state.sessionToken },
                body: JSON.stringify({ ended_by: state.me.name || "The Presiding Judge" }),
            });
            if (res.ok) {
                const data = await res.json();
                handleSessionEnded(data.room || { room_id: ROOM_ID, status: "ended" }, true);
                return;
            }
        } catch (e) {
            console.error("REST end courtroom failed:", e);
        }

        if (!sentWs) {
            if (els.endSessionBtn) els.endSessionBtn.disabled = false;
            if (leaveLabel) leaveLabel.textContent = "Adjourn";
            toast("Could not adjourn courtroom session. Please try again.");
        }
    }

    // Handles Leave / Adjourn call from the bottom control bar
    window.__handleLeaveCall = function () {
        const isJudge = state.me && state.me.role === "Judge";
        if (isJudge) {
            requestEndSession();
        } else {
            const ok = window.confirm(
                "Leave this trial session? You will be taken to the transcript download and exit screen."
            );
            if (ok) {
                handleSessionEnded({ room_id: ROOM_ID, status: "ended" }, false);
            }
        }
    };

    // The join card, dressed as a "session ended" screen.
    function showEndedJoinCard(room, wasJudge = false) {
        // The session is over — a pending pre-entry countdown must not linger.
        stopJoinCountdown();
        const title = (room && room.case_title) || "Trial";
        els.joinCaseTitle.textContent = `${title} — concluded`;

        const joinBackLink = document.getElementById("join-back-link");
        const endedExitBtn = document.getElementById("ended-exit-btn");
        const endedNote = document.getElementById("session-ended-note");

        if (wasJudge) {
            els.joinSubtitle.textContent =
                "The trial session was adjourned. Returning Presiding Judge to the dashboard…";
            if (joinBackLink) joinBackLink.style.display = "";
            if (endedExitBtn) endedExitBtn.style.display = "none";
            if (endedNote) endedNote.textContent = "The court stands adjourned. Preparing your dashboard return…";
        } else {
            els.joinSubtitle.textContent =
                "The Presiding Judge adjourned this session. The official record is preserved below — download your copy and exit.";
            if (joinBackLink) joinBackLink.style.display = "none";
            if (endedExitBtn) endedExitBtn.style.display = "inline-flex";
            if (endedNote) endedNote.textContent = "The court stands adjourned. Official court documents are available for download below.";
        }

        els.joinForm.style.display = "none";
        const warn = document.getElementById("join-media-warning");
        if (warn) warn.style.display = "none";
        const md = els.endedMdLink, pdf = els.endedPdfLink, rep = els.endedReportLink;
        if (md) md.href = `/api/court/rooms/${ROOM_ID}/transcript`;
        if (pdf) pdf.href = `/api/court/rooms/${ROOM_ID}/transcript.pdf`;
        if (rep) rep.href = `/api/court/rooms/${ROOM_ID}/session-report.pdf`;
        if (endedExitBtn) {
            endedExitBtn.onclick = (e) => {
                if (window.opener && !window.opener.closed) {
                    try {
                        window.close();
                        e.preventDefault();
                        return;
                    } catch (_) {}
                }
            };
        }
        if (els.sessionEndedPanel) els.sessionEndedPanel.style.display = "block";
        if (md || pdf || rep || endedExitBtn) lucide.createIcons();
    }

    function handleSessionEnded(room, forcedJudgeState) {
        const wasJudge = (typeof forcedJudgeState === "boolean")
            ? forcedJudgeState
            : Boolean((state.me && state.me.role === "Judge") || state.iEnded);

        // Tear down the live session: peers, local media, analyzers.
        for (const pid of [...state.peers.keys()]) closePeer(pid);
        try { if (state.localStream) state.localStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
        state.localStream = null;
        // Stop watching the self tile's video — the stream is gone now.
        if (state.me) {
            const selfV = videoElFor(state.me.participant_id);
            stopVideoKeepalive(selfV);
        }
        try { stopAutoDictation(); } catch (_) {}
        try { if (ptt.sr) ptt.sr.abort(); } catch (_) {}
        ptt.sr = null;
        // If face analysis is still running, log its session summary to the
        // record before the teardown — the aggregate must survive the adjournment.
        try { stopFaceAnalysis(); } catch (_) {}
        disableFaceCamera();

        // Back to the join card, now showing the ended state.
        els.root.style.display = "none";
        els.joinOverlay.style.display = "";
        hideJoinError();
        showEndedJoinCard(room, wasJudge);
        state.me = null;
        if (state.ws) {
            try { state.ws.onclose = null; state.ws.close(); } catch (_) {}
            state.ws = null;
        }

        if (wasJudge) {
            toast("Session adjourned — returning to dashboard.");
            scheduleReturnToDashboard();
        } else {
            toast("Court adjourned. Official transcript and report preserved below.");
            // Non-judge remains on the download / exit card!
        }
    }

    // Counts down on the ended card, then returns the Judge to the dashboard.
    function scheduleReturnToDashboard() {
        const base = els.joinSubtitle.textContent;
        let n = 5;
        els.joinSubtitle.textContent = `${base} Returning to the dashboard in ${n}s…`;
        const timer = setInterval(() => {
            n -= 1;
            if (n <= 0) {
                clearInterval(timer);
                returnToDashboard();
                return;
            }
            els.joinSubtitle.textContent = `${base} Returning to the dashboard in ${n}s…`;
        }, 1000);
    }

    const DEPLOYED_APP_ORIGIN = "https://anavaya.runs-on.dev";
    const ALLOWED_RETURN_ORIGINS = new Set([
        "https://anavaya.runs-on.dev",
        "https://app-lyart-one-58.vercel.app",
    ]);

    function getDashboardReturnUrl() {
        try {
            const saved = sessionStorage.getItem("anavaya-return-origin");
            if (saved && ALLOWED_RETURN_ORIGINS.has(saved)) {
                return saved + "/dashboard";
            }
        } catch (_) {}
        if (/\.ngrok/i.test(window.location.hostname)) {
            return DEPLOYED_APP_ORIGIN + "/dashboard";
        }
        return "/";
    }

    function applyDashboardReturnLinks() {
        const target = getDashboardReturnUrl();
        window.__anavayaDashboardUrl = target;
        ["join-back-link", "ended-exit-btn"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.setAttribute("href", target);
        });
        document.querySelectorAll('a.ghost-btn[href="/"]').forEach(el => {
            el.setAttribute("href", target);
        });
    }
    applyDashboardReturnLinks();

    // Close this tab and hand focus back to the deployed dashboard (never back to ngrok).
    function returnToDashboard() {
        try {
            if (window.opener && !window.opener.closed) {
                try { window.opener.focus(); } catch (_) {}
                window.close();
                return;
            }
        } catch (_) {}
        window.location.href = getDashboardReturnUrl();
    }

    // Ask the server whether whisper is installed. When it isn't, Hold to Talk
    // switches to the browser's SpeechRecognition (Chrome) so spoken words
    // still reach the official transcript — the record-then-upload path can't
    // work without server ASR.
    async function probeAsr() {
        try {
            const res = await fetch("/api/court/asr-status", { cache: "no-store" });
            const data = res.ok ? await res.json() : null;
            if (data && typeof data.available === "boolean") ptt.serverAsr = data.available;
        } catch (_) {
            ptt.serverAsr = true; // unknown — keep the recorded-clip path; a 503 will flip it
        }
        if (ptt.serverAsr) return;
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        ptt.browserAsr = !!SR && window.isSecureContext;
        if (ptt.browserAsr) {
            toast("Server speech-to-text isn't installed — Hold to Talk will use your browser's speech recognition (Chrome).");
            if (els.pushToTalkBtn) els.pushToTalkBtn.title = "Hold, speak, release — your browser transcribes it into the record";
        } else {
            setAsrStatus(window.isSecureContext
                ? "Server speech-to-text isn't installed and this browser has none — Hold to Talk needs Chrome, or install it with: pip install openai-whisper"
                : "");
        }
    }

    // ---- Hold to Talk over browser SpeechRecognition -------------------
    // While the button is held, Chrome listens (continuous); on release the
    // accumulated words are grammar-corrected via Ollama and sent as this
    // speaker's statement — no server whisper required.
    function pttStartBrowserAsr() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            toast("Speech recognition isn't available in this browser — type your statement instead.");
            showMicFallback();
            return;
        }
        if (ptt.sr) return; // already listening
        const rec = new SR();
        ptt.sr = rec;
        ptt.srText = "";
        ptt.srInterim = "";
        ptt.asrSession += 1;
        rec.lang = "en-IN";
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (ev) => {
            let interim = "";
            let finalSeen = false;
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
                const seg = ev.results[i];
                if (!seg || !seg[0]) continue;
                const t = seg[0].transcript;
                if (seg.isFinal) { ptt.srText = (ptt.srText + " " + t).trim(); finalSeen = true; }
                else interim += t;
            }
            // Interim words are kept as well. Chrome regularly ends a hold without
            // ever promoting the last phrase to a final result, and the old code
            // then submitted NOTHING - the whole hold was lost.
            if (interim) ptt.srInterim = interim;
            else if (finalSeen) ptt.srInterim = "";
            if (interim) setAsrStatus("Listening… " + interim);
        };
        rec.onerror = (ev) => {
            const err = (ev && ev.error) || "";
            if (err === "not-allowed" || err === "service-not-allowed") {
                reportMicFailure(null, "Microphone permission was blocked — click the lock icon beside the address bar and allow Microphone.");
            }
            // 'no-speech' and others end quietly (release with silence = no-op).
        };
        rec.onend = () => {
            if (ptt.sr === rec) ptt.sr = null;
            // The last result of a hold often lands a beat AFTER onend; finalising
            // immediately (the old behaviour) lost those words.
            const session = ptt.asrSession;
            setTimeout(() => pttFinishBrowserAsr(session), BROWSER_ASR_GRACE_MS);
        };
        ptt.recording = true;
        ptt.startedAt = Date.now();
        setPttLabel(true, "Listening…");
        // The browser-ASR hold opens the live mic to the room too — and must
        // re-assert it on every peer, exactly like the whisper hold, or the
        // room hears nothing while the statement is still transcribed.
        applyMicGate();
        assertMicOnPeers();
        try {
            rec.start();
        } catch (_) {
            ptt.sr = null;
            ptt.recording = false;
            // Close the mic again: a hold that never started listening must not
            // leave the room hearing an open mic.
            applyMicGate();
            setPttLabel(false, "Hold to Talk");
            toast("Speech recognition could not start — type your statement instead.");
            showMicFallback();
        }
    }

    function pttFinishBrowserAsr(session) {
        // A newer hold has already started (or this is a stray second call):
        // never touch its state.
        if (session !== undefined && session !== ptt.asrSession) return;
        const wasRecording = ptt.recording;
        ptt.recording = false;
        applyMicGate();
        setPttLabel(false, "Hold to Talk");
        if (!wasRecording) return;
        // Finals first, then whatever the recogniser left as interim.
        const raw = (ptt.srText || ptt.srInterim || "").trim();
        ptt.srText = "";
        ptt.srInterim = "";
        if (!raw) {
            setAsrStatus("");
            return;
        }
        setAsrStatus("Adding to transcript…");
        (async () => {
            let text = raw;
            try {
                const res = await fetch("/api/court/correct-transcript", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    // room_id carries the case context (this trial's names/terms),
                    // so mishearings of them are restored instead of kept.
                    body: JSON.stringify({ text: raw, room_id: ROOM_ID }),
                });
                if (res.ok) {
                    const d = await res.json();
                    if (d && typeof d.corrected === "string" && d.corrected.trim()) text = d.corrected.trim();
                }
            } catch (_) {}
            if (text.trim()) sendStatement(text.slice(0, ASR_TEXT_MAX));
            setAsrStatus("");
        })();
    }

    function setPttLabel(active, text) {
        const btn = els.pushToTalkBtn;
        if (!btn) return;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-label", active ? text : "Hold to talk");
        const icon = document.createElement("i");
        icon.dataset.lucide = active ? "mic-off" : "mic";
        btn.firstElementChild.replaceWith(icon);
        btn.querySelector(".ptt-text").textContent = active ? text : "Hold Space to Speak";
        btn.querySelector(".ptt-touch-text").textContent = active ? text : "Hold to Talk";
        lucide.createIcons();
    }

    // ====================================================================
    // AUTO-TRANSCRIPTION (kept as fallback, disabled by default)
    // ====================================================================
    class AsrUnavailableError extends Error {}

    // Voice-activity detection tuning (RMS of the mic's time-domain data).
    const VAD_SPEECH_THRESHOLD = 0.02; // above this = speech energy
    const VAD_START_FRAMES = 10;       // ~170ms of speech before starting a segment
    const VAD_STOP_FRAMES = 55;        // ~920ms of silence before ending a segment
    const MIN_SEGMENT_MS = 500;        // ignore sub-half-second blips
    const MAX_SEGMENT_MS = 20000;      // hard cap — whisper handles ≤ ~30s

    const autoT = {
        enabled: false,      // user toggle (default off — push-to-talk is primary)
        active: false,       // VAD pipeline running
        usingFallback: false,// browser SpeechRecognition mode in use
        ctx: null,           // AudioContext for the analyser
        src: null,           // MediaStreamSource tap on the local mic
        analyser: null,
        timeData: null,
        recorder: null,      // MediaRecorder for the current segment
        recording: false,
        chunks: [],
        speechFrames: 0,
        silenceFrames: 0,
        segmentStartedAt: 0,
        queue: Promise.resolve(), // serializes uploads (one at a time, in order)
    };

    function renderAutoToggle() {
        // No-op — auto-transcribe button removed in favor of push-to-talk.
    }

    async function toggleAutoTranscribe() {
        // Legacy no-op — push-to-talk is now the primary input.
    }

    async function startAutoTranscription() {
        // Legacy no-op — push-to-talk is now the primary input.
    }

    function stopAutoTranscription() {
        // Legacy no-op — push-to-talk is now the primary input.
    }

    // Convert a recorded WebM/Opus blob to a 16 kHz mono WAV (what whisper needs).
    async function blobToWav(blob) {
        const arrayBuf = await blob.arrayBuffer();
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        let audioBuf;
        try {
            audioBuf = await ctx.decodeAudioData(arrayBuf);
        } finally {
            try { if (ctx.state !== "closed") await ctx.close(); } catch (_) {}
        }
        const targetRate = 16000;
        const outLen = Math.max(1, Math.ceil(audioBuf.duration * targetRate));
        const offline = new OfflineAudioContext(1, outLen, targetRate);
        const src = offline.createBufferSource();
        src.buffer = audioBuf;
        src.connect(offline.destination);
        src.start(0);
        const rendered = await offline.startRendering();
        const raw = rendered.getChannelData(0);
        // Whisper drops the last word of a clip that ends mid-word and can skip
        // the beginning while its decoder settles. A little real silence on both
        // sides removes both failure modes and costs nothing to transcribe.
        const padHead = Math.round(targetRate * 0.10);
        const padTail = Math.round(targetRate * 0.30);
        const channel = new Float32Array(padHead + raw.length + padTail);
        channel.set(raw, padHead);

        const buffer = new ArrayBuffer(44 + channel.length * 2);
        const view = new DataView(buffer);
        const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
        writeStr(0, "RIFF");
        view.setUint32(4, 36 + channel.length * 2, true);
        writeStr(8, "WAVE");
        writeStr(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);          // PCM
        view.setUint16(22, 1, true);          // mono
        view.setUint32(24, targetRate, true);
        view.setUint32(28, targetRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, "data");
        view.setUint32(40, channel.length * 2, true);
        let offset = 44;
        for (let i = 0; i < channel.length; i++) {
            const s = Math.max(-1, Math.min(1, channel[i]));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
            offset += 2;
        }
        return new Blob([view], { type: "audio/wav" });
    }

    // ---- fallback: browser SpeechRecognition, auto-submitting each utterance ----
    let autoDictating = false;
    let recognition = null;
    let finalSpeech = "";
    let dictationInterim = "";   // un-finalised words, submitted if dictation stops
    // Lazily create browser SpeechRecognition (if available).
    try {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SpeechRecognition) {
            recognition = new SpeechRecognition();
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.lang = "en-IN";
            recognition.onresult = (event) => {
                let interim = "";
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const transcript = event.results[i][0].transcript;
                    if (event.results[i].isFinal) {
                        finalSpeech += transcript + " ";
                        autoSubmitSpoken(finalSpeech.trim());
                        finalSpeech = "";
                    } else {
                        interim += transcript;
                    }
                }
                dictationInterim = interim;
                if (interim) setAsrStatus("Listening… " + interim);
            };
            recognition.onerror = () => {};
            recognition.onend = () => { if (autoDictating) try { recognition.start(); } catch (_) {} };
        }
    } catch (_) {}

    function startAutoDictation() {
        if (!recognition) {
            setAsrStatus("Speech-to-text is not supported in this browser — use Chrome.");
            return;
        }
        autoDictating = true;
        finalSpeech = "";
        dictationInterim = "";
        try { recognition.start(); } catch (_) {}
        setAsrStatus("Browser dictation active — your speech is added to the transcript automatically.");
    }

    function stopAutoDictation() {
        autoDictating = false;
        try { if (recognition) recognition.stop(); } catch (_) {}
        // Whatever was still interim when dictation stopped was thrown away by
        // the old code - the last sentence of the session vanished. Submit it.
        const leftover = dictationInterim.trim();
        dictationInterim = "";
        if (leftover) autoSubmitSpoken(leftover);
    }

    async function autoSubmitSpoken(raw) {
        setAsrStatus("Correcting with Ollama LLM…");
        let text = raw.trim();
        try {
            const res = await fetch("/api/court/correct-transcript", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: raw, room_id: ROOM_ID }),
            });
            if (res.ok) {
                const data = await res.json();
                if (data && typeof data.corrected === "string" && data.corrected.trim()) {
                    text = data.corrected.trim();
                }
            }
        } catch (e) {
            console.warn("LLM correction failed, using raw transcript:", e);
        }
        text = text.slice(0, ASR_TEXT_MAX);
        if (text.trim()) sendStatement(text);
        if (autoDictating) setAsrStatus("Browser dictation active — your speech is added to the transcript automatically.");
    }

    // ---- audio playback of recorded clips in the transcript ----
    const clipPlayer = new Audio();

    // Shared playback gain for transcript clips. A quiet courtroom recording
    // (or a distant mic) is often inaudible at unity; a small fixed lift makes
    // the attached .wav clips listenable without touching each clip.
    let clipGain = null;
    const CLIP_GAIN = 1.4;  // ~ +3 dB, same default lift as the live peers

    function ensureClipGain() {
        if (clipGain) return clipGain;
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            ctx.resume().catch(() => {});
            const gain = ctx.createGain();
            gain.gain.value = CLIP_GAIN;
            const src = ctx.createMediaElementSource(clipPlayer);
            src.connect(gain);
            gain.connect(ctx.destination);
            clipGain = { ctx, gain };
        } catch (e) {
            console.warn("Transcript clip playback gain unavailable -", e);
        }
        return clipGain;
    }

    let activeClipBtn = null;

    function toggleClipPlay(btn) {
        const url = btn.dataset.url;
        if (activeClipBtn === btn && !clipPlayer.paused) {
            clipPlayer.pause();
            btn.innerHTML = '<i data-lucide="play"></i>';
            lucide.createIcons();
            activeClipBtn = null;
            return;
        }
        // Make sure the playback gain node is set up on this user gesture
        // (AudioContext may be suspended until a gesture).
        ensureClipGain();
        clipPlayer.src = url;
        clipPlayer.play().catch(() => {});
        if (activeClipBtn) activeClipBtn.innerHTML = '<i data-lucide="play"></i>';
        btn.innerHTML = '<i data-lucide="pause"></i>';
        lucide.createIcons();
        activeClipBtn = btn;
        clipPlayer.onended = () => {
            btn.innerHTML = '<i data-lucide="play"></i>';
            lucide.createIcons();
            if (activeClipBtn === btn) activeClipBtn = null;
        };
    }

    els.transcriptFeed.addEventListener("click", (e) => {
        const btn = e.target.closest(".audio-play");
        if (btn) toggleClipPlay(btn);
    });

    // ====================================================================
    // FACIAL ACTION OBSERVATIONS (MediaPipe landmarks and blendshapes).
    // No inferred stress, nervousness, intentions, recall, or truthfulness.
    const { FACE_LANDMARKS, extractFaceSignals, extractFaceBlendshapes, ensureFacePipeLibs } = window.ChakshuCapture;

    const LOCAL_VIDEO_SOURCE = "__local_video__";

    const face = {
        source: "self",          // "self", LOCAL_VIDEO_SOURCE, or a remote participant_id
        stream: null,
        ownStream: null,         // dedicated camera stream (only when the mesh lacks video)
        ownsStream: false,       // true when we created ownStream ourselves (safe to stop)
        localVideoUrl: "",       // browser-only object URL for local benchmark clips
        localVideoName: "",
        telemetrySamples: [],    // observational telemetry rows (5 Hz cap) for JSON/CSV export
        _lastSampleAt: 0,
        exprEnabled: false,      // opt-in FACS pattern mapping (never emotional certainty)
        _exprSmoothed: {},
        _lastExpr: null,
        _lastExprLabel: "",
        landmarker: null,        // Vision.FaceLandmarker instance (lazy)
        camera: null,            // { stop() } — frame-loop handle for the landmarker
        _raf: null,
        phoneSampleAt: -Infinity,
        phoneRequestAt: -Infinity,
        analyzing: false,
        calibrated: false,
        observer: null,
        stats: { blinks: 0, startedAt: 0 },
        history: { lipOpen: [] },
        activeCues: new Set(),
        cueDurations: {},           // cue name -> seconds active this session
        gauge: 0,
        speaking: false,            // currently speaking (voice OR visible mouth movement)
        audioSpeaking: false,       // speech detected from the audio meter
        visualTalking: false,       // speech inferred from visible mouth movement
        lastSpeakingSeenAt: 0,
        meter: null,                // { ctx, analyser, buf, source } for self mic level
        remoteMeter: null,          // { ctx, analyser, buf, stream } for remote feed level
        sessionStartIso: "",
        meshMode: "contours",       // "full" | "contours" | "hidden"
        headPose: null,             // { yaw, pitch, roll } degrees from facialTransformationMatrixes
        rawBlendshapes: {},         // latest real 52 MediaPipe blendshapes
        temporal: [],               // ring buffer: { jaw, brow, lip, blink }
        timeline: [],               // timestamped observable events
        _timelineCooldowns: {},
        _wasTracking: false,
        _lastGazeLabel: "",
        _lastPoseBucket: "",
        _lastChartDrawAt: 0,
        _lastDiagDrawAt: 0,
        diag: {
            latencyMs: null,
            fpsTimes: [],
            landmarks: 0,
            blendshapes: 0,
            interruptions: 0,
        },
    };

    const phoneCapture = window.ChakshuCapture.bindPhone(
        () => state.videoEnabled && state.localStream,
        () => state.ws
    );

    const CUE_LABELS = Object.fromEntries(Object.entries(window.AnavayaFaceObservations.labels).map(([key, label]) => [key, { label, icon: "scan-face", sev: "mild" }]));

    function faceEl(id) { return document.getElementById(id); }

    function resetFaceMetricsUI() {
        face.activeCues.clear();
        renderFaceLive({ status: "unavailable", reason: "Start observations on a clear face", active: [], actions: {} });
    }

    function setFacePlaceholder(visible, text = "Feed off", icon = "user-round") {
        const placeholder = faceEl("face-placeholder");
        if (!placeholder) return;
        if (visible) {
            placeholder.style.display = "flex";
            placeholder.innerHTML = `<i data-lucide="${icon}"></i><span>${escapeHtml(text)}</span>`;
            lucide.createIcons();
        } else {
            placeholder.style.display = "none";
        }
    }

    async function setupFaceForCurrentSource() {
        const hasFeed = attachFaceSource();
        const startBtn = faceEl("face-start-btn");
        const camBtn = faceEl("face-camera-btn");
        const statePill = faceEl("face-state");

        if (hasFeed) {
            if (statePill) {
                statePill.textContent = "On";
                statePill.classList.add("on");
                statePill.classList.remove("live");
            }
            if (startBtn) startBtn.disabled = false;
            if (camBtn) {
                camBtn.disabled = face.source === LOCAL_VIDEO_SOURCE;
                camBtn.innerHTML = face.source === LOCAL_VIDEO_SOURCE
                    ? '<i data-lucide="film"></i> Local clip'
                    : '<i data-lucide="video-off"></i> Disable';
                camBtn.onclick = face.source === LOCAL_VIDEO_SOURCE ? null : disableFaceCamera;
            }
            try {
                await ensureFacePipeLibs();
                await initFaceMesh();
            } catch (err) {
                console.warn("Could not pre-init face mesh on feed attach:", err);
            }
            if (typeof lucide !== "undefined") lucide.createIcons();
            toast(`Connected to ${subjectInfo().name}'s feed — start analysis to observe visible facial actions.`);
        } else {
            if (startBtn) startBtn.disabled = true;
            if (statePill) {
                statePill.textContent = "Waiting";
                statePill.classList.remove("on", "live");
            }
            if (camBtn) {
                camBtn.disabled = face.source === LOCAL_VIDEO_SOURCE;
                camBtn.innerHTML = face.source === LOCAL_VIDEO_SOURCE
                    ? '<i data-lucide="film"></i> Local clip'
                    : '<i data-lucide="video"></i> Enable Camera';
                camBtn.onclick = face.source === LOCAL_VIDEO_SOURCE ? null : enableFaceCamera;
            }
            if (typeof lucide !== "undefined") lucide.createIcons();
        }
    }

    async function selectAndStartFaceAnalysis(targetPid, autoStart = true) {
        if (!state.me || state.me.role !== "Judge") return;
        const isMe = targetPid === state.me.participant_id || targetPid === "self";
        const sourceVal = isMe ? "self" : targetPid;

        if (face.analyzing && face.source !== sourceVal) stopFaceAnalysis(true);
        face.source = sourceVal;
        const sel = faceEl("face-source");
        if (sel) sel.value = sourceVal;

        // 1. Open drawer to Face tab
        if (typeof window.__openDrawer === "function") {
            window.__openDrawer("face");
        }

        // 2. Unfold panel
        const panel = faceEl("face-analysis");
        if (panel) setPanelCollapsed(panel, false);

        // 3. Reset metrics & overlay
        resetFaceMetricsUI();
        const overlay = faceEl("face-overlay");
        if (overlay) {
            const ctx = overlay.getContext("2d");
            if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
        }

        // 4. Connect feed
        await setupFaceForCurrentSource();

        // 5. Start analysis if requested
        if (autoStart) {
            const hasFeed = attachFaceSource();
            if (hasFeed) {
                startFaceAnalysis();
                toast(`Chakshu AI: Live facial analysis active for ${subjectInfo().name}.`);
            } else if (!isMe) {
                face.autoStartPending = true;
                toast(`Chakshu AI: Waiting for ${subjectInfo().name}'s video to start analysis.`);
            }
        }

        renderStage();
        syncMeetControls();
    }

    function initFacePanel() {
        const panel = faceEl("face-analysis");
        if (!panel) return;
        // Judge-only tool — never reveal it to another role.
        if (!state.me || state.me.role !== "Judge") {
            panel.style.display = "none";
            return;
        }
        panel.style.display = "flex";
        panel.classList.remove("collapsed");
        const toggle = panel.querySelector(".rail-toggle");
        if (toggle) toggle.setAttribute("aria-expanded", "true");
        const body = panel.querySelector(".panel-collapse");
        if (body && "inert" in body) body.inert = false;
        // If the panel was covered by another panel (e.g. the transcript/PDF)
        // while the camera was supposed to keep running, re-affirm the monitor so
        // it recovers rather than staying black until a source change.
        reaffirmAllRoomVideos();
        populateFaceSourceSelect();
        // Background pre-warm MediaPipe landmarker so starting analysis is instantaneous
        ensureFacePipeLibs().then(() => ensureFaceLandmarker()).catch((err) => {
            console.warn("Background MediaPipe pre-warm:", err);
        });
        const camBtn = faceEl("face-camera-btn");
        if (camBtn) camBtn.addEventListener("click", enableFaceCamera);
        const compBtn = faceEl("face-companion-btn");
        if (compBtn) compBtn.addEventListener("click", openCompanionModal);
        document.querySelectorAll("[data-mesh-mode]").forEach(btn => {
            btn.addEventListener("click", () => {
                const next = btn.dataset.meshMode;
                if (next !== "full" && next !== "contours" && next !== "hidden") return;
                face.meshMode = next;
                document.querySelectorAll("[data-mesh-mode]").forEach(b => {
                    b.setAttribute("aria-pressed", String(b.dataset.meshMode === next));
                });
                const overlay = faceEl("face-overlay");
                if (overlay) {
                    const ctx = overlay.getContext("2d");
                    if (ctx) {
                        ctx.clearRect(0, 0, overlay.width, overlay.height);
                        if (next !== "hidden" && face.analyzing && face.smoothLandmarks) {
                            drawFaceOverlay(ctx, face.smoothLandmarks);
                        }
                    }
                }
                const stageMesh = faceEl("stage-face-mesh");
                if (stageMesh && next === "hidden") stageMesh.hidden = true;
            });
        });
        const startBtn = faceEl("face-start-btn");
        if (startBtn) startBtn.addEventListener("click", startFaceAnalysis);
        const stopBtn = faceEl("face-stop-btn");
        if (stopBtn) stopBtn.addEventListener("click", () => stopFaceAnalysis(true));
        initLocalVideoControls();
        initApparentExpressionControls();
        const exportJsonBtn = faceEl("face-export-json");
        if (exportJsonBtn) exportJsonBtn.addEventListener("click", () => exportChakshuTelemetry("json"));
        const exportCsvBtn = faceEl("face-export-csv");
        if (exportCsvBtn) exportCsvBtn.addEventListener("click", () => exportChakshuTelemetry("csv"));
        const srcSel = faceEl("face-source");
        if (srcSel) {
            srcSel.addEventListener("change", async () => {
                if (face.analyzing) stopFaceAnalysis(true);
                const prevSource = face.source;
                face.source = srcSel.value;
                if (prevSource === LOCAL_VIDEO_SOURCE && face.source !== LOCAL_VIDEO_SOURCE) {
                    const v = faceEl("face-video");
                    if (v) { v.pause(); v.removeAttribute("src"); v.load(); }
                }
                syncLocalVideoPanelVisibility();
                resetFaceMetricsUI();
                const overlay = faceEl("face-overlay");
                if (overlay) {
                    const ctx = overlay.getContext("2d");
                    if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
                }
                await setupFaceForCurrentSource();
                renderStage();
                syncMeetControls();
            });
        }
        lucide.createIcons();
    }

    const APPARENT_EXPR_DEFS = [
        { key: "smile_upward", label: "Smile / Upward mouth (AU6+12)" },
        { key: "raised_surprise", label: "Surprise-like (AU1+2+5+26)" },
        { key: "furrowed_stern", label: "Stern brow (AU4+7)" },
        { key: "downturned_somber", label: "Somber-like (AU1+4+15)" },
        { key: "compressed_tension", label: "Pressed lips (AU23+24)" },
        { key: "nose_aversion", label: "Aversion-like (AU9+10)" },
    ];
    const APPARENT_EXPR_THRESHOLD = 22;

    function clamp01(v) {
        return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
    }

    function avgPair(a, b) {
        return ((Number.isFinite(a) ? a : 0) + (Number.isFinite(b) ? b : 0)) / 2;
    }

    // Deterministic FACS Action-Unit mapping from MediaPipe's 52 real blendshapes.
    // Returns 0-100 visual pattern strengths (never emotion probabilities).
    function computeApparentExpressions(blend) {
        if (!blend || Object.keys(blend).length < 10) return null;
        const raw = {
            smile_upward: clamp01(0.65 * avgPair(blend.mouthSmileLeft, blend.mouthSmileRight) + 0.35 * avgPair(blend.cheekSquintLeft, blend.cheekSquintRight)) * 100,
            raised_surprise: clamp01(0.30 * (blend.browInnerUp || 0) + 0.25 * avgPair(blend.browOuterUpLeft, blend.browOuterUpRight) + 0.25 * avgPair(blend.eyeWideLeft, blend.eyeWideRight) + 0.20 * (blend.jawOpen || 0)) * 100,
            furrowed_stern: clamp01(0.55 * avgPair(blend.browDownLeft, blend.browDownRight) + 0.25 * avgPair(blend.eyeSquintLeft, blend.eyeSquintRight) + 0.20 * avgPair(blend.mouthPressLeft, blend.mouthPressRight)) * 100,
            downturned_somber: clamp01(0.50 * avgPair(blend.mouthFrownLeft, blend.mouthFrownRight) + 0.25 * (blend.browInnerUp || 0) + 0.25 * avgPair(blend.browDownLeft, blend.browDownRight)) * 100,
            compressed_tension: clamp01(0.50 * avgPair(blend.mouthPressLeft, blend.mouthPressRight) + 0.25 * (blend.mouthPucker || 0) + 0.25 * avgPair(blend.mouthRollUpper, blend.mouthRollLower)) * 100,
            nose_aversion: clamp01(0.65 * avgPair(blend.noseSneerLeft, blend.noseSneerRight) + 0.35 * avgPair(blend.mouthUpperUpLeft, blend.mouthUpperUpRight)) * 100,
        };
        const alpha = 0.28;
        const scores = {};
        let bestKey = "neutral";
        let bestLabel = "Neutral";
        let bestScore = 0;
        for (const def of APPARENT_EXPR_DEFS) {
            const prev = Number.isFinite(face._exprSmoothed[def.key]) ? face._exprSmoothed[def.key] : raw[def.key];
            const next = prev + (raw[def.key] - prev) * alpha;
            face._exprSmoothed[def.key] = next;
            const rounded = Math.round(next);
            scores[def.key] = rounded;
            if (rounded >= APPARENT_EXPR_THRESHOLD && rounded > bestScore) {
                bestScore = rounded;
                bestKey = def.key;
                bestLabel = def.label;
            }
        }
        return { scores, dominantKey: bestKey, dominantLabel: bestLabel, dominantStrength: bestScore };
    }

    function renderApparentExpressions(expr) {
        if (!face.exprEnabled) return;
        const domEl = faceEl("chakshu-expr-dominant");
        if (!expr) {
            setMetric(domEl, "Insufficient blendshapes");
            document.querySelectorAll("#chakshu-expr-bars .fes-bar-row").forEach(row => {
                const fill = row.querySelector(".fes-bar-fill");
                const val = row.querySelector(".fes-bar-pct");
                if (fill) setStyleIfChanged(fill, "width", "0%");
                if (val && val.textContent !== "—") val.textContent = "—";
            });
            return;
        }
        setMetric(domEl, expr.dominantKey === "neutral" ? "Neutral" : `${expr.dominantLabel} · ${expr.dominantStrength}`);
        document.querySelectorAll("#chakshu-expr-bars .fes-bar-row").forEach(row => {
            const score = expr.scores[row.dataset.expr];
            const fill = row.querySelector(".fes-bar-fill");
            const val = row.querySelector(".fes-bar-pct");
            if (fill) setStyleIfChanged(fill, "width", `${Number.isFinite(score) ? score : 0}%`);
            const txt = Number.isFinite(score) ? String(score) : "—";
            if (val && val.textContent !== txt) val.textContent = txt;
        });
    }

    function initApparentExpressionControls() {
        const toggle = faceEl("chakshu-expr-toggle");
        const content = faceEl("chakshu-expr-content");
        const badge = faceEl("chakshu-expr-state");
        if (!toggle) return;
        toggle.addEventListener("change", () => {
            face.exprEnabled = Boolean(toggle.checked);
            face._exprSmoothed = {};
            face._lastExpr = null;
            face._lastExprLabel = "";
            if (content) content.hidden = !face.exprEnabled;
            if (badge) badge.textContent = face.exprEnabled ? "Experimental · On" : "Experimental · Off";
            if (face.exprEnabled && face.rawBlendshapes) {
                const expr = computeApparentExpressions(face.rawBlendshapes);
                face._lastExpr = expr;
                renderApparentExpressions(expr);
            } else {
                renderApparentExpressions(null);
            }
        });
    }

    function formatClipTime(sec) {
        if (!Number.isFinite(sec) || sec < 0) return "0:00";
        const total = Math.floor(sec);
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${m}:${String(s).padStart(2, "0")}`;
    }

    function syncLocalVideoPanelVisibility() {
        const box = faceEl("face-local-video-controls");
        if (box) box.hidden = face.source !== LOCAL_VIDEO_SOURCE;
    }

    function updateTelemetryExportButtons() {
        const hasSamples = face.telemetrySamples.length > 0;
        const jsonBtn = faceEl("face-export-json");
        const csvBtn = faceEl("face-export-csv");
        if (jsonBtn) jsonBtn.disabled = !hasSamples;
        if (csvBtn) csvBtn.disabled = !hasSamples;
        setMetric(faceEl("diag-samples"), String(face.telemetrySamples.length));
    }

    function revokeLocalVideoUrl() {
        if (face.localVideoUrl) {
            try { URL.revokeObjectURL(face.localVideoUrl); } catch (_) {}
            face.localVideoUrl = "";
            face.localVideoName = "";
        }
    }

    function initLocalVideoControls() {
        const fileInput = faceEl("face-video-file-input");
        const pickBtn = faceEl("face-video-pick-btn");
        const playBtn = faceEl("face-video-play-btn");
        const restartBtn = faceEl("face-video-restart-btn");
        const scrub = faceEl("face-video-scrub");
        const timeEl = faceEl("face-video-time");
        const nameEl = faceEl("face-video-name");
        const video = faceEl("face-video");
        if (!fileInput || !video) return;

        if (pickBtn) pickBtn.addEventListener("click", () => fileInput.click());

        fileInput.addEventListener("change", async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            if (face.analyzing) stopFaceAnalysis(false);
            revokeLocalVideoUrl();
            face.localVideoUrl = URL.createObjectURL(file);
            face.localVideoName = file.name || "local-video";
            if (nameEl) { nameEl.textContent = face.localVideoName; nameEl.title = face.localVideoName; }
            if (face.source !== LOCAL_VIDEO_SOURCE) {
                face.source = LOCAL_VIDEO_SOURCE;
                const sel = faceEl("face-source");
                if (sel) sel.value = LOCAL_VIDEO_SOURCE;
            }
            syncLocalVideoPanelVisibility();
            if (playBtn) playBtn.disabled = false;
            if (restartBtn) restartBtn.disabled = false;
            if (scrub) { scrub.disabled = false; scrub.value = "0"; }
            await setupFaceForCurrentSource();
            toast(`Loaded local clip "${face.localVideoName}" (stays in browser). Click Start Analysis.`);
        });

        const syncPlayIcon = () => {
            if (!playBtn) return;
            playBtn.innerHTML = video.paused ? '<i data-lucide="play"></i>' : '<i data-lucide="pause"></i>';
            if (typeof lucide !== "undefined") lucide.createIcons();
        };

        if (playBtn) {
            playBtn.addEventListener("click", () => {
                if (face.source !== LOCAL_VIDEO_SOURCE || !face.localVideoUrl) return;
                if (video.paused) video.play().catch(() => {});
                else video.pause();
                syncPlayIcon();
            });
        }

        if (restartBtn) {
            restartBtn.addEventListener("click", () => {
                if (face.source !== LOCAL_VIDEO_SOURCE || !face.localVideoUrl) return;
                video.currentTime = 0;
                video.play().catch(() => {});
                syncPlayIcon();
            });
        }

        if (scrub) {
            scrub.addEventListener("input", () => {
                if (face.source !== LOCAL_VIDEO_SOURCE || !Number.isFinite(video.duration) || video.duration <= 0) return;
                video.currentTime = (Number(scrub.value) / 1000) * video.duration;
            });
        }

        video.addEventListener("play", () => { if (face.source === LOCAL_VIDEO_SOURCE) syncPlayIcon(); });
        video.addEventListener("pause", () => { if (face.source === LOCAL_VIDEO_SOURCE) syncPlayIcon(); });
        video.addEventListener("loadedmetadata", () => {
            if (face.source === LOCAL_VIDEO_SOURCE && timeEl) {
                timeEl.textContent = `0:00 / ${formatClipTime(video.duration)}`;
            }
        });
        video.addEventListener("timeupdate", () => {
            if (face.source !== LOCAL_VIDEO_SOURCE) return;
            if (timeEl) timeEl.textContent = `${formatClipTime(video.currentTime)} / ${formatClipTime(video.duration)}`;
            if (scrub && Number.isFinite(video.duration) && video.duration > 0) {
                scrub.value = String(Math.round((video.currentTime / video.duration) * 1000));
            }
        });
        video.addEventListener("ended", () => {
            if (face.source !== LOCAL_VIDEO_SOURCE) return;
            syncPlayIcon();
            if (face.analyzing) {
                toast("Clip ended — export JSON/CSV telemetry or replay.");
            }
        });

        window.addEventListener("beforeunload", revokeLocalVideoUrl);
    }

    function recordTelemetrySample(nowPerf, tracking, blend = {}) {
        if (nowPerf - face._lastSampleAt < 200) return;
        face._lastSampleAt = nowPerf;
        const fps = face.diag.fpsTimes.length >= 2
            ? Number(((face.diag.fpsTimes.length - 1) / Math.max(0.001, (face.diag.fpsTimes[face.diag.fpsTimes.length - 1] - face.diag.fpsTimes[0]) / 1000)).toFixed(1))
            : null;
        const video = faceEl("face-video");
        const isLocalClip = face.source === LOCAL_VIDEO_SOURCE;
        const pose = face.headPose;
        const expr = face.exprEnabled && tracking ? face._lastExpr : null;
        face.telemetrySamples.push({
            t_sec: Number(Math.max(0, (Date.now() - (face.stats.startedAt || Date.now())) / 1000).toFixed(2)),
            media_sec: isLocalClip && video ? Number((video.currentTime || 0).toFixed(2)) : null,
            tracking: Boolean(tracking),
            latency_ms: Number.isFinite(face.diag.latencyMs) ? Number(face.diag.latencyMs.toFixed(1)) : null,
            fps,
            landmarks: face.diag.landmarks || 0,
            blendshapes_count: face.diag.blendshapes || 0,
            yaw_deg: pose ? Number(pose.yaw.toFixed(1)) : null,
            pitch_deg: pose ? Number(pose.pitch.toFixed(1)) : null,
            roll_deg: pose ? Number(pose.roll.toFixed(1)) : null,
            jaw_open: tracking ? Number((blend.jawOpen || 0).toFixed(3)) : null,
            brow_raise: tracking ? Number(Math.max(blend.browInnerUp || 0, ((blend.browOuterUpLeft || 0) + (blend.browOuterUpRight || 0)) / 2).toFixed(3)) : null,
            lip_press: tracking ? Number((((blend.mouthPressLeft || 0) + (blend.mouthPressRight || 0)) / 2).toFixed(3)) : null,
            blink_l: tracking ? Number((blend.eyeBlinkLeft || 0).toFixed(3)) : null,
            blink_r: tracking ? Number((blend.eyeBlinkRight || 0).toFixed(3)) : null,
            apparent_expr: expr ? expr.dominantKey : null,
            apparent_expr_strength: expr ? expr.dominantStrength : null,
        });
        updateTelemetryExportButtons();
    }

    function exportChakshuTelemetry(format) {
        const samples = face.telemetrySamples;
        if (!samples.length) {
            toast("No telemetry samples recorded yet — run Start Analysis first.");
            return;
        }
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const filename = `anavaya-chakshu-telemetry-${stamp}.${format}`;
        let content = "";
        let mime = "application/json";

        if (format === "csv") {
            mime = "text/csv;charset=utf-8";
            const headers = Object.keys(samples[0]);
            const esc = (v) => {
                if (v == null) return "";
                const s = String(v);
                return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
            };
            content = [headers.join(","), ...samples.map((row) => headers.map((k) => esc(row[k])).join(","))].join("\n");
        } else {
            const trackedCount = samples.filter((s) => s.tracking).length;
            const latencies = samples.map((s) => s.latency_ms).filter(Number.isFinite);
            const fpsValues = samples.map((s) => s.fps).filter(Number.isFinite);
            const avg = (arr) => arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null;
            const payload = {
                schema: "anavaya.chakshu.telemetry.v1",
                notice: "Observational tracking geometry and blendshape action strengths only. Not evidence of truthfulness, emotion, stress, credibility, or guilt.",
                source_mode: face.source === LOCAL_VIDEO_SOURCE ? "local_video" : face.source === "self" ? "self_camera" : "remote_participant",
                clip_name: face.source === LOCAL_VIDEO_SOURCE ? face.localVideoName : null,
                apparent_expressions_enabled: Boolean(face.exprEnabled),
                apparent_expression_method: face.exprEnabled ? "Deterministic FACS Action-Unit weighted blendshape scores (0-100 strength, threshold=22, EMA alpha=0.28)" : null,
                exported_at: new Date().toISOString(),
                metrics: {
                    sample_count: samples.length,
                    tracked_samples: trackedCount,
                    tracking_uptime_pct: Number(((trackedCount / samples.length) * 100).toFixed(1)),
                    avg_latency_ms: avg(latencies),
                    max_latency_ms: latencies.length ? Math.max(...latencies) : null,
                    avg_fps: avg(fpsValues),
                    interruptions: face.diag.interruptions || 0,
                    blinks: face.stats.blinks || 0,
                },
                session_summary: sessionSummary(),
                timeline: face.timeline,
                samples,
            };
            content = JSON.stringify(payload, null, 2);
        }

        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast(`Exported ${samples.length} telemetry samples as ${filename}`);
    }

    // ---- MediaPipe lazy-load (mirrors the dashboard Chakshu pattern) ----
    // Which feed the analyzer watches: repopulated from the roster. The
    // selected feed is mirrored onto the panel's #face-video monitor element,
    // so the landmarker always reads one element regardless of source.
    function populateFaceSourceSelect() {
        const sel = faceEl("face-source");
        if (!sel) return;
        const prev = sel.value;
        sel.innerHTML = `<option value="self">My camera</option><option value="${LOCAL_VIDEO_SOURCE}">Local video file (browser-only)</option>`;
        if (state.participants && state.me) {
            for (const p of state.participants) {
                if (p.participant_id === state.me.participant_id) continue;
                const opt = document.createElement("option");
                opt.value = p.participant_id;
                opt.textContent = `${displayRoleFor(p)} — ${p.name}`;
                sel.appendChild(opt);
            }
        }
        if (prev && [...sel.options].some((o) => o.value === prev)) {
            sel.value = prev;
        } else {
            // A departed participant must not silently turn into a self-camera
            // measurement with the previous participant's calibration.
            if (face.source !== "self" && face.source !== LOCAL_VIDEO_SOURCE && face.analyzing) stopFaceAnalysis(true);
            sel.value = "self";
            face.source = "self";
            resetFaceMetricsUI();
        }
        syncLocalVideoPanelVisibility();
    }

    function attachFaceSource() {
        const video = faceEl("face-video");
        const wrap = document.querySelector(".face-video-wrap");
        const status = faceEl("face-source-status");
        if (!video) return false;
        if (wrap) wrap.classList.toggle("mirror", face.source === "self");
        if (status) status.hidden = true;

        if (face.source === LOCAL_VIDEO_SOURCE) {
            stopVideoKeepalive(video);
            if (face.localVideoUrl) {
                video.srcObject = null;
                if (video.getAttribute("src") !== face.localVideoUrl) {
                    video.src = face.localVideoUrl;
                    video.muted = true;
                    video.playsInline = true;
                    video.load();
                }
                setFacePlaceholder(false);
                if (status) {
                    status.textContent = `Local clip ready (${face.localVideoName}). Browser-only — never uploaded.`;
                    status.hidden = false;
                }
                return true;
            }
            video.srcObject = null;
            video.removeAttribute("src");
            setFacePlaceholder(true, "Choose a local video file", "folder-open");
            if (status) {
                status.textContent = "Pick an .mp4 or .webm clip above to test Chakshu locally.";
                status.hidden = false;
            }
            return false;
        }

        if (video.hasAttribute("src")) {
            video.pause();
            video.removeAttribute("src");
            video.load();
        }

        if (face.source === "self") {
            // Reuse the shared mesh stream when it has a camera; otherwise fall
            // back to the dedicated stream requested by enableFaceCamera().
            const selfStream = (state.localStream && state.localStream.getVideoTracks().length)
                ? state.localStream
                : (face.ownStream || null);
            const liveSelfTrack = selfStream && selfStream.getVideoTracks().find((t) => t.readyState === "live");
            if (liveSelfTrack) {
                affirmVideo(video, selfStream);
                startVideoKeepalive(video, selfStream, () => videoHasSrc(video));
                setFacePlaceholder(false);
                if (status) status.hidden = true;
                return true;
            } else {
                affirmVideo(video, null);
                stopVideoKeepalive(video);
                setFacePlaceholder(true, "Camera off", "video-off");
                if (status) {
                    status.textContent = "Your camera is off. Turn on camera or enable feed.";
                    status.hidden = false;
                }
                return false;
            }
        }

        // A remote participant's feed.
        const peer = state.peers.get(face.source);
        const stageEl = videoEls.get(face.source);
        let track = (peer && peer.videoTrack && peer.videoTrack.readyState === "live" ? peer.videoTrack : null)
            || (stageEl && stageEl.srcObject && stageEl.srcObject.getVideoTracks && stageEl.srcObject.getVideoTracks().find((t) => t.readyState === "live"))
            || null;

        // Fallback: inspect peer transceivers / receivers directly if track wasn't cached yet
        if ((!track || track.readyState !== "live") && peer && peer.pc) {
            try {
                const rx = peer.pc.getReceivers().find((r) => r.track && r.track.kind === "video" && r.track.readyState === "live");
                if (rx && rx.track) track = rx.track;
            } catch (_) {}
        }
        if (track && peer && (!peer.videoTrack || peer.videoTrack.readyState !== "live")) {
            peer.videoTrack = track;
        }

        if (track && track.readyState === "live") {
            // Always create a dedicated MediaStream instance for #face-video so
            // playback state and frame decoding never conflict with the stage tile.
            const stream = new MediaStream([track]);
            affirmVideo(video, stream);
            startVideoKeepalive(video, stream, () => videoHasSrc(video));
            setFacePlaceholder(false);
            if (status) status.hidden = true;
            return true;
        } else {
            // No track yet — clear monitor and show clear waiting placeholder
            affirmVideo(video, null);
            stopVideoKeepalive(video);
            const subj = subjectInfo();
            setFacePlaceholder(true, `Waiting for video from ${subj.name}…`, "video-off");
            if (status) {
                status.textContent = `Waiting for video from ${subj.name}…`;
                status.hidden = false;
            }
            return false;
        }
    }

    function refreshFaceSourceIfPending(pid) {
        // The remote's video track just arrived — if the panel is monitoring
        // them, switch the monitor feed over now.
        if (face.source === pid) {
            const attached = attachFaceSource();
            if (attached && !face.analyzing) {
                const startBtn = faceEl("face-start-btn");
                if (startBtn) startBtn.disabled = false;
                const statePill = faceEl("face-state");
                if (statePill) { statePill.textContent = "On"; statePill.classList.add("on"); }
                const camBtn = faceEl("face-camera-btn");
                if (camBtn) {
                    camBtn.innerHTML = '<i data-lucide="video-off"></i> Disable';
                    camBtn.onclick = disableFaceCamera;
                    lucide.createIcons();
                }
                if (face.autoStartPending) {
                    face.autoStartPending = false;
                    startFaceAnalysis();
                    renderStage();
                    syncMeetControls();
                }
            }
        }
    }

    // ---- camera lifecycle -----------------------------------------------
    async function enableFaceCamera() {
        const btn = faceEl("face-camera-btn");
        const statePill = faceEl("face-state");
        try {
            btn.disabled = true;
            btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> Connecting to feed…';
            if (typeof lucide !== "undefined") lucide.createIcons();
            // Self: reuse the shared mesh camera when available; only ask the
            // browser for a dedicated stream if the user joined audio-only.
            // Remote: no permission needed — we mirror their video track.
            if (face.source === "self") {
                const hasLiveMeshTrack = state.localStream && state.localStream.getVideoTracks().some(t => t.readyState === "live");
                if (!hasLiveMeshTrack && !face.ownStream) {
                    try {
                        face.ownStream = await navigator.mediaDevices.getUserMedia({
                            video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, facingMode: "user" },
                        });
                        face.ownsStream = true;
                    } catch (e) {
                        try {
                            face.ownStream = await navigator.mediaDevices.getUserMedia({
                                video: { width: 640, height: 480, facingMode: "user" },
                            });
                            face.ownsStream = true;
                        } catch (e2) {
                            console.warn("Dedicated camera request failed:", e2);
                        }
                    }
                }
            }
            const attached = attachFaceSource();
            const video = faceEl("face-video");
            if (video && video.paused) {
                try { video.play().catch(() => {}); } catch (_) {}
            }
            try {
                await ensureFacePipeLibs();
                await initFaceMesh();
            } catch (meshErr) {
                console.warn("Face mesh background init during enableCamera:", meshErr);
            }
            if (statePill) { statePill.textContent = "On"; statePill.classList.add("on"); }
            const startBtn = faceEl("face-start-btn");
            if (startBtn) startBtn.disabled = !attached;
            btn.innerHTML = '<i data-lucide="video-off"></i> Disable';
            btn.disabled = false;
            btn.onclick = disableFaceCamera;
            if (typeof lucide !== "undefined") lucide.createIcons();
            if (attached) {
                toast("Feed connected — start analysis to observe visible facial actions.");
            } else if (face.source !== "self") {
                toast(`Waiting for ${subjectInfo().name}'s video to become available.`);
            }
        } catch (err) {
            console.error("Face camera error:", err);
            toast("Could not access the selected feed. Check camera permissions.");
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="video"></i> Enable Camera';
            if (typeof lucide !== "undefined") lucide.createIcons();
        }
    }

    function disableFaceCamera() {
        stopFaceAnalysis(true);
        if (face.camera) { try { face.camera.stop(); } catch (_) {} face.camera = null; }
        const video = faceEl("face-video");
        if (face.ownStream && face.ownsStream) {
            face.ownStream.getTracks().forEach((t) => t.stop());
        }
        face.ownStream = null;
        face.ownsStream = false;

        // Completely shut down and detach the facial analysis monitor feed.
        // We never stop state.localStream here so courtroom mesh peers continue
        // receiving video, but #face-video must stop playing immediately.
        if (video) {
            stopVideoKeepalive(video);
            try { video.pause(); } catch (_) {}
            affirmVideo(video, null);
            try { video.srcObject = null; } catch (_) {}
        }
        const overlay = faceEl("face-overlay");
        if (overlay) {
            const ctx = overlay.getContext("2d");
            if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
        }
        const status = faceEl("face-source-status");
        if (status) status.hidden = true;
        resetFaceMetricsUI();

        setFacePlaceholder(true, "Feed off", "user-round");
        const statePill = faceEl("face-state");
        if (statePill) { statePill.textContent = "Off"; statePill.classList.remove("on", "live"); }
        const camBtn = faceEl("face-camera-btn");
        if (camBtn) {
            camBtn.innerHTML = '<i data-lucide="video"></i> Enable Camera';
            camBtn.onclick = enableFaceCamera;
        }
        const startBtn = faceEl("face-start-btn");
        if (startBtn) startBtn.disabled = true;
        const stopBtn = faceEl("face-stop-btn");
        if (stopBtn) stopBtn.disabled = true;
        document.querySelectorAll(".stage-tile.analyzing-face").forEach(t => t.classList.remove("analyzing-face"));
        document.querySelectorAll(".stage-face-hud").forEach(h => h.classList.remove("visible"));
        syncMeetControls();
        renderStage();
        lucide.createIcons();
    }

    // Creates the FaceLandmarker (async — resolves only once the model is
    // loaded, so there is no race sending frames too early). Falls back to the
    // CPU delegate if GPU is unavailable (headless / software rendering).
    async function ensureFaceLandmarker() {
        if (!face._landmarkerPromise) {
            face._landmarkerPromise = window.ChakshuCapture.createLandmarker()
                .then(model => (face.landmarker = model))
                .catch(error => { face._landmarkerPromise = null; throw error; });
        }
        return face._landmarkerPromise;
    }

    // Starts a requestAnimationFrame loop feeding the monitor <video> (local or
    // remote feed) into the landmarker. detectForVideo is synchronous and needs
    // strictly increasing timestamps.
    async function initFaceMesh() {
        const landmarker = await ensureFaceLandmarker();
        if (!landmarker) throw new Error("FaceLandmarker failed to initialise.");
        const video = faceEl("face-video");
        const overlay = faceEl("face-overlay");

        if (face.camera) { try { face.camera.stop(); } catch (_) {} }
        face.camera = {
            stop: () => { if (face._raf) cancelAnimationFrame(face._raf); face._raf = null; },
        };
        let lastTs = 0;
        let lastVideoTime = -1;
        let lastNewFrameAt = performance.now();
        const FACE_INFERENCE_INTERVAL_MS = 16; // Target 60 FPS detection cadence
        const MESH_INTERP_ALPHA = 0.58;        // 60Hz smooth landmark interpolation

        const stepSmoothLandmarks = (target) => {
            if (!target || !target.length) {
                face.smoothLandmarks = null;
                return null;
            }
            if (!face.smoothLandmarks || face.smoothLandmarks.length !== target.length) {
                face.smoothLandmarks = target.map(pt => ({ x: pt.x, y: pt.y, z: pt.z || 0 }));
                return face.smoothLandmarks;
            }
            for (let i = 0; i < target.length; i++) {
                const s = face.smoothLandmarks[i];
                const t = target[i];
                s.x += (t.x - s.x) * MESH_INTERP_ALPHA;
                s.y += (t.y - s.y) * MESH_INTERP_ALPHA;
                s.z += ((t.z || 0) - s.z) * MESH_INTERP_ALPHA;
            }
            return face.smoothLandmarks;
        };

        const loop = () => {
            if (!face.landmarker || !face.camera) return;
            const now = performance.now();
            if (face.analyzing && face.source !== "self" && face.source !== LOCAL_VIDEO_SOURCE) {
                if (now - face.phoneRequestAt > 1000 && state.ws?.readyState === WebSocket.OPEN) {
                    face.phoneRequestAt = now;
                    state.ws.send(JSON.stringify({ type: "phone_face_request", target_participant_id: face.source, session: face.sessionStartIso }));
                }
                if (now - face.phoneSampleAt < 1000) {
                    // Phone sends pre-compression metrics; still draw the aligned mesh on the received video frame.
                    if (face.meshMode !== "hidden" && video && video.readyState >= 2 && !video.paused && video.currentTime !== lastVideoTime && now - lastTs >= Math.max(FACE_INFERENCE_INTERVAL_MS, 66)) {
                        lastVideoTime = video.currentTime;
                        lastNewFrameAt = now;
                        lastTs = now;
                        try {
                            const res = landmarker.detectForVideo(video, now);
                            if (overlay && res.faceLandmarks?.length === 1) {
                                const ctx = overlay.getContext("2d");
                                const scale = Math.min(1, 960 / Math.max(video.videoWidth || 1, video.videoHeight || 1));
                                const w = Math.max(1, Math.round((video.videoWidth || 640) * scale));
                                const h = Math.max(1, Math.round((video.videoHeight || 360) * scale));
                                if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
                                if (ctx) {
                                    ctx.clearRect(0, 0, overlay.width, overlay.height);
                                    face.targetLandmarks = res.faceLandmarks[0];
                                    const sm = stepSmoothLandmarks(res.faceLandmarks[0]);
                                    if (sm) drawFaceOverlay(ctx, sm);
                                    face.diag.landmarks = res.faceLandmarks[0].length;
                                }
                            }
                        } catch (_) {}
                    }
                    face._raf = requestAnimationFrame(loop);
                    return;
                }
                if (Number.isFinite(face.phoneSampleAt)) resetCaptureReference();
            }
            let ranInference = false;
            if (face.analyzing && video && video.readyState >= 2 && !video.paused) {
                if (video.currentTime !== lastVideoTime && now - lastTs >= FACE_INFERENCE_INTERVAL_MS) {
                    lastVideoTime = video.currentTime;
                    lastNewFrameAt = now;
                    lastTs = now;
                    ranInference = true;
                    try {
                        const inferT0 = performance.now();
                        const results = landmarker.detectForVideo(video, now);
                        const inferT1 = performance.now();
                        face.diag.latencyMs = inferT1 - inferT0;
                        face.diag.fpsTimes.push(inferT1);
                        while (face.diag.fpsTimes.length && face.diag.fpsTimes[0] < inferT1 - 1500) {
                            face.diag.fpsTimes.shift();
                        }
                        onFaceMeshResults(results);
                    } catch (e) {
                        console.error("Face landmark inference failed:", e);
                        face.activeCues.clear();
                        face.calibrated = false;
                        face.targetLandmarks = null;
                        face.smoothLandmarks = null;
                        face.history = { lipOpen: [], lipSamples: [] };
                        if (overlay) overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
                        if (face.analyzing && face.observer) renderFaceLive(face.observer.pause(Date.now(), "Tracking failed"));
                    }
                }
            }

            // On intermediate 60Hz display ticks when a 30fps stream hasn't delivered a new video frame yet,
            // interpolate the virtual 468-point mesh toward the latest target so movements stay 60 FPS smooth.
            if (!ranInference && face.analyzing && face.targetLandmarks && overlay) {
                const ctx = overlay.getContext("2d");
                if (ctx) {
                    ctx.clearRect(0, 0, overlay.width, overlay.height);
                    const smoothed = stepSmoothLandmarks(face.targetLandmarks);
                    if (smoothed) {
                        drawFaceOverlay(ctx, smoothed);
                    }
                }
            }

            if (face.analyzing && face.observer && now - lastNewFrameAt > 1500) {
                face.activeCues.clear();
                face.calibrated = false;
                face.targetLandmarks = null;
                face.smoothLandmarks = null;
                face.history = { lipOpen: [], lipSamples: [] };
                if (overlay) overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
                renderFaceLive(face.observer.pause(Date.now(), "Waiting for clear face…"));
            }
            face._raf = requestAnimationFrame(loop);
        };
        face._raf = requestAnimationFrame(loop);
    }

    // ---- analysis lifecycle ---------------------------------------------
    async function startFaceAnalysis() {
        const startBtn = faceEl("face-start-btn");
        const stopBtn = faceEl("face-stop-btn");
        const statePill = faceEl("face-state");

        if (startBtn) {
            startBtn.disabled = true;
            startBtn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> Starting…';
            if (typeof lucide !== "undefined") lucide.createIcons();
        }

        try {
            if (!face.landmarker || !face.camera) {
                await setupFaceForCurrentSource();
            }

            if (!face.landmarker) {
                await ensureFaceLandmarker();
                await initFaceMesh();
            }

            const attached = attachFaceSource();
            const video = faceEl("face-video");
            if (video && video.paused) {
                try { video.play().catch(() => {}); } catch (_) {}
            }

            setFacePlaceholder(false);
            resetFaceMetricsUI();
            face.observer = new window.AnavayaFaceObservations.Engine();
            face.analyzing = true;
            face.calibrated = false;
            face.targetLandmarks = null;
            face.smoothLandmarks = null;


            face.missingSince = null;
            face.lastCameraFeedback = -Infinity;
            face.stats = { blinks: 0, startedAt: Date.now() };
            face.history = { lipOpen: [] };
            face.activeCues.clear();
            face.cueDurations = {};
            face.gauge = 0;
            face.audioSpeaking = false;
            face.visualTalking = false;
            face.speaking = false;
            face.lastSpeakingSeenAt = 0;
            face.phoneSampleAt = -Infinity;
            face.phoneRequestAt = -Infinity;
            face.telemetrySamples = [];
            face._lastSampleAt = 0;
            face._exprSmoothed = {};
            face._lastExpr = null;
            face._lastExprLabel = "";
            updateTelemetryExportButtons();
            face.sessionStartIso = new Date().toISOString();
            attachSpeechMeter();

            if (startBtn) {
                startBtn.disabled = true;
                startBtn.innerHTML = '<i data-lucide="play"></i> Start Analysis';
            }
            if (stopBtn) stopBtn.disabled = false;
            const scoreEl = faceEl("face-score");
            if (scoreEl) scoreEl.textContent = "—";
            const fill = faceEl("face-gauge-fill");
            if (fill) { fill.style.width = "0%"; fill.style.background = "var(--color-low)"; }
            if (statePill) {
                statePill.textContent = "Calibrating…";
                statePill.classList.add("live");
                statePill.classList.remove("on");
            }
            renderFaceCueChips();
            syncMeetControls();
            renderStage();
            if (typeof lucide !== "undefined") lucide.createIcons();
            toast(`Chakshu AI: Live facial analysis active for ${subjectInfo().name}.`);
        } catch (err) {
            console.error("Failed to start facial analysis:", err);
            toast("Could not start facial analysis: " + (err.message || "Model initialization failed"));
            if (startBtn) {
                startBtn.disabled = false;
                startBtn.innerHTML = '<i data-lucide="play"></i> Start Analysis';
                if (typeof lucide !== "undefined") lucide.createIcons();
            }
            if (stopBtn) stopBtn.disabled = true;
        }
    }

    function stopFaceAnalysis(sendSummary = true) {
        if (!face.analyzing) return;
        face.analyzing = false;
        face.phoneSampleAt = -Infinity;
        face.targetLandmarks = null;
        face.smoothLandmarks = null;


        detachSpeechMeter();
        const startBtn = faceEl("face-start-btn");
        if (startBtn) startBtn.disabled = false;
        const stopBtn = faceEl("face-stop-btn");
        if (stopBtn) stopBtn.disabled = true;
        const statePill = faceEl("face-state");
        if (statePill) { statePill.textContent = "Camera on"; statePill.classList.remove("live"); statePill.classList.add("on"); }
        const measured = face.observer ? face.observer.summary() : {};
        const summary = `Facial observations ended: ${measured.visible_sec || 0}s of usable tracking; ${measured.blink_count || 0} completed blinks.`;
        face.activeCues.clear();
        renderFaceCueChips();
        document.querySelectorAll(".stage-tile.analyzing-face").forEach(t => t.classList.remove("analyzing-face"));
        document.querySelectorAll(".stage-face-hud").forEach(h => h.classList.remove("visible"));
        syncMeetControls();
        renderStage();
        renderFaceLive({ status: "unavailable", reason: "Observations stopped", active: [], actions: {} });
        if (sendSummary && face.source !== LOCAL_VIDEO_SOURCE) {
            sendBehaviorEntry(summary);
            sendFaceSummary();
            toast("Face analysis stopped — session aggregate logged.");
        } else if (sendSummary && face.source === LOCAL_VIDEO_SOURCE) {
            toast("Local clip analysis stopped — ready to export JSON/CSV telemetry.");
        }
    }

    // Aggregates the whole analysis run into one object (also sent to the
    // server so the session report and the record carry the balanced view).
    function sessionSummary() {
        const measured = face.observer ? face.observer.summary() : {};
        const subject = subjectInfo();
        return {
            ...measured, subject: subject.name, subject_role: subject.role,
            observer: state.me ? state.me.name : "", participant_id: state.me ? state.me.participant_id : "",
            analyzed_source: face.source, started_at: face.sessionStartIso || "", ended_at: new Date().toISOString(),
            duration_sec: Math.max(0, Math.round((Date.now() - face.stats.startedAt) / 1000)),
            active_durations: measured.counters || {},
        };
    }


    function sendFaceSummary() {
        if (face.source === LOCAL_VIDEO_SOURCE) return;
        if (!state.me || state.me.role !== "Judge") return;
        if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
        const summary = sessionSummary();
        // Fire-and-forget; the server persists it on the room.
        fetch(`/api/court/rooms/${ROOM_ID}/face-summary`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Court-Token": state.sessionToken },
            body: JSON.stringify(summary),
        }).catch(() => {});
    }

    // Who is being analyzed — name + display role for the record.
    function subjectInfo() {
        if (face.source === LOCAL_VIDEO_SOURCE) {
            return { name: face.localVideoName || "Local video", role: "Test clip" };
        }
        if (face.source === "self") {
            return { name: state.me ? state.me.name : "Me", role: state.me ? state.me.display_role : "" };
        }
        const p = (state.participants || []).find((x) => x.participant_id === face.source);
        if (p) {
            return {
                name: p.name,
                role: displayRoleFor(p) || p.role,
            };
        }
        return { name: "Participant", role: "" };
    }

    function meanOf(arr) {
        if (!arr.length) return 0;
        return arr.reduce((a, b) => a + b, 0) / arr.length;
    }
    function stddev(arr) {
        if (arr.length < 2) return 0;
        const m = meanOf(arr);
        return Math.sqrt(arr.reduce((s, v) => s + (v - m) * (v - m), 0) / arr.length);
    }

    // Mouth-aperture variation is an articulation gate, not a tremor or
    // emotion measurement. The caller supplies a 600 ms observation window.
    function lipMotion(window) {
        return { amplitude: window.length < 3 ? 0 : stddev(window) };
    }

    function resetCaptureReference() {
        face.phoneSampleAt = -Infinity;
        face.history = { lipOpen: [], lipSamples: [] };
        face.targetLandmarks = null;
        face.smoothLandmarks = null;
        face.activeCues.clear();
        face.calibrated = false;
        face.observer?.resetReference();
        const overlay = faceEl("face-overlay");
        if (overlay) overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
        const mesh = faceEl("stage-face-mesh");
        if (mesh) mesh.hidden = true;
    }

    function receivePhoneSample(msg) {
        if (!face.analyzing || face.source !== msg.from_participant_id || msg.session !== face.sessionStartIso) return;
        const data = msg.data;
        if (!data || typeof data.visible !== "boolean") return;
        if (data.visible && (!data.signals || !["ear", "gazeX", "lipOpen"].every(k => Number.isFinite(data.signals[k])))) return;
        if (!Number.isFinite(face.phoneSampleAt)) resetCaptureReference();
        face.phoneSampleAt = performance.now();
        if (!data.visible) {
            face.activeCues.clear();
            face.calibrated = false;
            face.history = { lipOpen: [], lipSamples: [] };
        }
        const blend = data.blendshapes || {};
        face.rawBlendshapes = blend;
        face.diag.blendshapes = Object.keys(blend).length;
        const out = data.visible ? ingestFaceSignals(data.signals, blend)
            : face.observer.pause(Date.now(), "Waiting for one clear face");
        const nowPerf = performance.now();
        renderFaceLive(out);
        updateTemporalAndTimeline(out, blend, nowPerf);
        renderTechnicalDiagnostics(nowPerf);
        if (nowPerf - face.lastCameraFeedback >= 500) {
            face.lastCameraFeedback = nowPerf;
            sendAlignmentFeedback(data.visible ? {status: "tracking"} : {status: "searching", guidance: "Bring one face into view"});
        }
    }

    function onFaceMeshResults(results) {
        const overlay = faceEl("face-overlay");
        if (!overlay) return;
        // Match the video aspect ratio so CSS object-fit crops both layers equally.
        const source = faceEl("face-video");
        if (source?.videoWidth && source.videoHeight) {
            const scale = Math.min(1, 960 / Math.max(source.videoWidth, source.videoHeight));
            const width = Math.max(1, Math.round(source.videoWidth * scale));
            const height = Math.max(1, Math.round(source.videoHeight * scale));
            if (overlay.width !== width || overlay.height !== height) {
                overlay.width = width;
                overlay.height = height;
            }
        }
        const ctx = overlay.getContext("2d");
        ctx.clearRect(0, 0, overlay.width, overlay.height);
        if (!face.analyzing) return;
        const faces = results.faceLandmarks || [];
        if (faces.length !== 1 || !window.AnavayaFaceObservations.usableLandmarks(faces[0])) {
            const out = (face.observer || (face.observer = new window.AnavayaFaceObservations.Engine())).pause(Date.now(), faces.length > 1 ? "Multiple faces in frame" : "Tracking paused");
            if (face._wasTracking) {
                face._wasTracking = false;
                face.diag.interruptions += 1;
                pushTimelineEvent(faces.length > 1 ? "Multiple faces detected — tracking paused" : "Tracking interrupted — face not clear", "interrupt", 2500);
            }
            face.diag.landmarks = faces.length ? faces[0].length : 0;
            face.diag.blendshapes = 0;
            face.headPose = null;
            face.history = { lipOpen: [], lipSamples: [] };
            face.activeCues.clear();
            face.calibrated = false;

            face.targetLandmarks = null;
            face.smoothLandmarks = null;

            renderFaceLive(out);
            renderTechnicalDiagnostics();
            const now = performance.now();
            recordTelemetrySample(now, false);
            face.missingSince ??= now;
            if (now - face.missingSince >= 1500 && now - face.lastCameraFeedback >= 500) {
                face.lastCameraFeedback = now;
                const guidance = faces.length > 1 ? "Keep one person in the frame" : faces.length
                    ? "Adjust the camera so both eyes and the mouth are visible" : "Bring the face into view and check the lighting";
                sendAlignmentFeedback({ status: "searching", guidance });
            }
            return;
        }

        const rawLm = faces[0];
        if (!face._wasTracking) {
            face._wasTracking = true;
            pushTimelineEvent("Face tracking initiated", "start", 2000);
        }
        face.targetLandmarks = rawLm;
        if (!face.smoothLandmarks || face.smoothLandmarks.length !== rawLm.length) {
            face.smoothLandmarks = rawLm.map(pt => ({ x: pt.x, y: pt.y, z: pt.z || 0 }));
        } else {
            const alpha = 0.72;
            for (let i = 0; i < rawLm.length; i++) {
                const s = face.smoothLandmarks[i];
                const t = rawLm[i];
                s.x += (t.x - s.x) * alpha;
                s.y += (t.y - s.y) * alpha;
                s.z += ((t.z || 0) - s.z) * alpha;
            }
        }
        const nowPerf = performance.now();

        face.missingSince = null;
        drawFaceOverlay(ctx, face.smoothLandmarks || rawLm);
        const video = faceEl("face-video");
        const ratio = video && video.videoWidth ? video.videoHeight / video.videoWidth : 1;
        const blend = extractFaceBlendshapes(results);
        face.rawBlendshapes = blend;
        face.diag.landmarks = rawLm.length;
        face.diag.blendshapes = Object.keys(blend).length;
        face.headPose = extractHeadPose(results);

        const out = ingestFaceSignals(extractFaceSignals(rawLm, ratio), blend);

        // Keep 60 FPS inference & mesh rendering uninterrupted; throttle DOM/WS updates to ~20 Hz
        recordTelemetrySample(nowPerf, true, blend);
        if (!face._lastDomRenderAt || nowPerf - face._lastDomRenderAt >= 50) {
            face._lastDomRenderAt = nowPerf;
            renderFaceLive(out);
            updateTemporalAndTimeline(out, blend, nowPerf);
            renderTechnicalDiagnostics(nowPerf);
            if (face.source !== LOCAL_VIDEO_SOURCE && nowPerf - face.lastCameraFeedback >= 500) {
                face.lastCameraFeedback = nowPerf;
                sendAlignmentFeedback({ status: "tracking", guidance: "Camera tracking" });
            }
        }
    }

    function ingestFaceSignals(sig, blend = {}) {
        if (!face.observer) face.observer = new window.AnavayaFaceObservations.Engine();
        const now = Date.now();
        face.history.lipSamples = (face.history.lipSamples || []).filter(sample => sample.t >= now - 600);
        face.history.lipSamples.push({ t: now, value: sig.lipOpen });
        face.history.lipOpen = face.history.lipSamples.map(sample => sample.value);
        updateSpeakingState(lipMotion(face.history.lipOpen).amplitude);
        const out = face.observer.update({ timestamp: Date.now(), signals: sig, blendshapes: blend, speaking: face.speaking });
        face.calibrated = out.status === "ready";
        face.activeCues = new Set(out.active);
        face.cueDurations = face.observer.summary().counters;
        face.stats.blinks = face.observer.blinks;
        face.gauge = out.activity;

        return out;
    }

    function setMetric(el, text, cls = "") {
        if (!el) return;
        const nextText = text == null ? "" : String(text);
        if (el.textContent !== nextText) el.textContent = nextText;
        if (el.className !== cls) el.className = cls;
    }

    function setStyleIfChanged(el, prop, value) {
        if (el && el.style[prop] !== value) el.style[prop] = value;
    }

    function renderFaceLive(out) {
        if (!out || typeof out !== "object") out = { status: "unavailable", reason: "Waiting for measurements", active: [], actions: {} };
        const ready = out.status === "ready";
        const stageMesh = faceEl("stage-face-mesh");
        if (stageMesh && out.status === "unavailable") stageMesh.hidden = true;
        const labels = window.AnavayaFaceObservations.labels;
        const actionText = keys => {
            if (!ready) return "—";
            if (!keys.some(key => out.actions[key] != null)) return "Unavailable";
            return out.active.filter(key => keys.includes(key)).map(key => labels[key]).join(", ") || "No sustained action";
        };

        setMetric(faceEl("face-state"), ready ? "Observing" : out.status === "calibrating" ? "Calibrating eyes" : "Tracking unavailable");
        const captureLabel = faceEl("face-input-mode");
        if (captureLabel) captureLabel.textContent = !face.analyzing ? "" : face.source === LOCAL_VIDEO_SOURCE ? "Local video · browser-only" : face.source === "self" ? "Local camera" : Number.isFinite(face.phoneSampleAt) ? "Phone camera · before streaming" : "Streamed video";
        setMetric(faceEl("fm-expression"), Object.values(out.actions).some(Number.isFinite) ? (out.active.map(k => labels[k]).join(", ") || "No sustained action") : "Not assessable");
        setMetric(faceEl("face-score"), ready && out.activity !== null ? `${out.activity}/100` : "—");
        const fill = faceEl("face-gauge-fill");
        if (fill) {
            setStyleIfChanged(fill, "width", `${ready ? out.activity || 0 : 0}%`);
            setStyleIfChanged(fill, "background", "var(--color-accent, #C9A227)");
        }
        setMetric(faceEl("fes-primary-badge"), ready ? "Independent action strengths; not probabilities" : out.reason);
        document.querySelectorAll(".fes-bar-row").forEach(row => {
            const value = out.actions[row.dataset.action];
            const fillEl = row.querySelector(".fes-bar-fill");
            if (fillEl) {
                setStyleIfChanged(fillEl, "width", `${value || 0}%`);
                setStyleIfChanged(fillEl, "boxShadow", "none");
            }
            const pctEl = row.querySelector(".fes-bar-pct");
            const nextPctText = value == null ? "—" : `${value}`;
            if (pctEl && pctEl.textContent !== nextPctText) pctEl.textContent = nextPctText;
        });
        document.querySelectorAll(".stage-face-hud.visible").forEach(hud => {
            const scoreEl = hud.querySelector(".face-hud-score");
            if (scoreEl && scoreEl.textContent !== "") scoreEl.textContent = "";
            const labelEl = hud.querySelector(".face-hud-label");
            const nextLabel = out.active.map(k => labels[k]).join(", ") || (ready ? "Observing" : out.reason);
            if (labelEl && labelEl.textContent !== nextLabel) labelEl.textContent = nextLabel;
            const nextCls = "stage-face-hud visible level-low";
            if (hud.className !== nextCls) hud.className = nextCls;
        });

        setMetric(faceEl("fm-confidence"), out.reason);
        setMetric(faceEl("fm-blinks"), ready ? `${out.blinks} total · ${out.blinkRate === null ? "collecting rate" : out.blinkRate + "/min"}` : "—");
        setMetric(faceEl("fm-gaze"), ready ? out.gaze + " (approx.)" : "—");
        if (face.headPose && ready) {
            const fmtDeg = (v) => `${v >= 0 ? "+" : ""}${Math.round(v)}°`;
            setMetric(faceEl("fm-headpose"), `${fmtDeg(face.headPose.yaw)} / ${fmtDeg(face.headPose.pitch)} / ${fmtDeg(face.headPose.roll)}`);
        } else {
            setMetric(faceEl("fm-headpose"), "—");
        }
        setMetric(faceEl("fm-speaking"), ready ? face.audioSpeaking ? "Audio activity" : face.visualTalking ? "Mouth movement" : "No speech activity detected" : "—");
        setMetric(faceEl("fm-lips"), actionText(["mouth_open", "mouth_frown", "smile", "lip_press"]));
        setMetric(faceEl("fm-brows"), actionText(["brow_raise", "brow_lower"]));
        renderFaceCueChips();
    }

    function extractHeadPose(results) {
        const mats = results && results.facialTransformationMatrixes;
        if (!mats || !mats.length || !mats[0] || !mats[0].data) return null;
        const m = mats[0].data; // 4x4 column-major matrix
        if (m.length < 16) return null;
        const sy = Math.sqrt(m[0] * m[0] + m[1] * m[1]);
        const singular = sy < 1e-6;
        let pitch, yaw, roll;
        if (!singular) {
            pitch = Math.atan2(m[6], m[10]);
            yaw = Math.atan2(-m[2], sy);
            roll = Math.atan2(m[1], m[0]);
        } else {
            pitch = Math.atan2(-m[9], m[5]);
            yaw = Math.atan2(-m[2], sy);
            roll = 0;
        }
        const toDeg = 180 / Math.PI;
        return { yaw: yaw * toDeg, pitch: pitch * toDeg, roll: roll * toDeg };
    }

    function pushTimelineEvent(text, key, cooldownMs = 3000) {
        const now = Date.now();
        if (face._timelineCooldowns[key] && now - face._timelineCooldowns[key] < cooldownMs) return;
        face._timelineCooldowns[key] = now;
        const t = new Date(now).toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
        face.timeline.unshift({ t, text });
        if (face.timeline.length > 24) face.timeline.length = 24;
        const ul = faceEl("chakshu-timeline");
        if (ul) {
            ul.innerHTML = face.timeline
                .map(ev => `<li><span class="tl-time">${escapeHtml(ev.t)}</span><span>${escapeHtml(ev.text)}</span></li>`)
                .join("");
        }
    }

    const BS_GROUPS = [
        { title: "Eyes", keys: ["eyeBlinkLeft", "eyeBlinkRight", "eyeWideLeft", "eyeWideRight", "eyeSquintLeft", "eyeSquintRight", "eyeLookUpLeft", "eyeLookUpRight", "eyeLookDownLeft", "eyeLookDownRight", "eyeLookInLeft", "eyeLookInRight", "eyeLookOutLeft", "eyeLookOutRight"] },
        { title: "Eyebrows", keys: ["browInnerUp", "browOuterUpLeft", "browOuterUpRight", "browDownLeft", "browDownRight"] },
        { title: "Mouth & Lips", keys: ["mouthSmileLeft", "mouthSmileRight", "mouthFrownLeft", "mouthFrownRight", "mouthPressLeft", "mouthPressRight", "mouthPucker", "mouthFunnel", "mouthStretchLeft", "mouthStretchRight", "mouthClose", "mouthDimpleLeft", "mouthDimpleRight", "mouthLowerDownLeft", "mouthLowerDownRight", "mouthUpperUpLeft", "mouthUpperUpRight", "mouthLeft", "mouthRight", "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper"] },
        { title: "Jaw & Cheeks", keys: ["jawOpen", "jawForward", "jawLeft", "jawRight", "cheekPuff", "cheekSquintLeft", "cheekSquintRight", "noseSneerLeft", "noseSneerRight"] },
    ];

    function formatBsName(k) {
        return k.replace(/([A-Z])/g, " $1").replace(/^./, s => s.toUpperCase()).replace(/Left$/, " L").replace(/Right$/, " R");
    }

    function updateTemporalAndTimeline(out, blend, nowPerf) {
        const jaw = Math.round((blend.jawOpen || 0) * 100);
        const brow = Math.round(Math.max(blend.browInnerUp || 0, ((blend.browOuterUpLeft || 0) + (blend.browOuterUpRight || 0)) / 2) * 100);
        const lip = Math.round((((blend.mouthPressLeft || 0) + (blend.mouthPressRight || 0)) / 2) * 100);
        const blink = Math.round((((blend.eyeBlinkLeft || 0) + (blend.eyeBlinkRight || 0)) / 2) * 100);

        if (out.status === "ready") {
            if (face.headPose) {
                const bucket = Math.abs(face.headPose.yaw) > 18 ? (face.headPose.yaw > 0 ? "turned-right" : "turned-left")
                    : Math.abs(face.headPose.pitch) > 14 ? (face.headPose.pitch > 0 ? "tilted-down" : "tilted-up") : "center";
                if (bucket !== face._lastPoseBucket && face._lastPoseBucket) {
                    pushTimelineEvent(`Head orientation changed (${bucket.replace("-", " ")})`, "pose", 3500);
                }
                face._lastPoseBucket = bucket;
            }
            if (out.gaze && out.gaze !== face._lastGazeLabel && face._lastGazeLabel) {
                pushTimelineEvent(`Approx. gaze shifted to ${out.gaze}`, "gaze", 3500);
            }
            face._lastGazeLabel = out.gaze;
            if (jaw > 35 || lip > 35) {
                pushTimelineEvent(jaw > 35 ? "Jaw/mouth opening movement observed" : "Lip press movement observed", "mouth", 4000);
            }
        }

        if (nowPerf - face._lastChartDrawAt >= 120) {
            face._lastChartDrawAt = nowPerf;
            face.temporal.push({ jaw, brow, lip, blink });
            if (face.temporal.length > 96) face.temporal.shift();
            drawTemporalChart();
            renderBlendshapeGroups(blend);
            if (face.exprEnabled) {
                const expr = out.status === "ready" ? computeApparentExpressions(blend) : null;
                face._lastExpr = expr;
                renderApparentExpressions(expr);
                if (expr && expr.dominantLabel !== face._lastExprLabel && face._lastExprLabel) {
                    pushTimelineEvent(`Apparent expression pattern shifted: ${expr.dominantLabel}`, "expr", 4500);
                }
                if (expr) face._lastExprLabel = expr.dominantLabel;
            }
        }
    }

    function drawTemporalChart() {
        const canvas = faceEl("chakshu-temporal-chart");
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        const W = canvas.width, H = canvas.height;
        ctx.clearRect(0, 0, W, H);
        // Subtle horizontal reference lines
        ctx.strokeStyle = "rgba(167, 161, 152, 0.16)";
        ctx.lineWidth = 1;
        for (const frac of [0.25, 0.5, 0.75]) {
            const y = Math.round(H * frac) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
            ctx.stroke();
        }
        const data = face.temporal;
        if (data.length < 2) return;
        const series = [
            { key: "jaw", color: "#4fc3d9" },
            { key: "brow", color: "#d4aa53" },
            { key: "lip", color: "#4ba77e" },
            { key: "blink", color: "#e6a23c" },
        ];
        const step = W / 95;
        const startX = W - (data.length - 1) * step;
        for (const s of series) {
            ctx.beginPath();
            ctx.strokeStyle = s.color;
            ctx.lineWidth = 1.4;
            for (let i = 0; i < data.length; i++) {
                const x = startX + i * step;
                const y = H - 4 - (Math.min(100, data[i][s.key] || 0) / 100) * (H - 8);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }
    }

    function renderBlendshapeGroups(blend) {
        const wrap = faceEl("chakshu-bs-groups");
        if (!wrap) return;
        const keys = Object.keys(blend || {});
        if (!keys.length) return;
        wrap.innerHTML = BS_GROUPS.map(group => {
            const activeRows = group.keys
                .filter(k => Number.isFinite(blend[k]))
                .map(k => ({ k, v: Math.round(blend[k] * 100) }))
                .sort((a, b) => b.v - a.v)
                .slice(0, 6);
            if (!activeRows.length) return "";
            return `<div class="chakshu-bs-group"><h5>${group.title}</h5>${activeRows.map(r => `<div class="chakshu-bs-row"><span>${escapeHtml(formatBsName(r.k))}</span><div class="fes-bar-track"><div class="fes-bar-fill" style="width:${r.v}%;"></div></div><em>${r.v}</em></div>`).join("")}</div>`;
        }).join("");
    }

    function renderTechnicalDiagnostics(nowPerf = performance.now()) {
        if (nowPerf - face._lastDiagDrawAt < 250) return;
        face._lastDiagDrawAt = nowPerf;
        const fpsTimes = face.diag.fpsTimes;
        const fps = fpsTimes.length >= 2
            ? Math.round(((fpsTimes.length - 1) * 1000) / Math.max(1, fpsTimes[fpsTimes.length - 1] - fpsTimes[0]))
            : 0;
        const delegate = window.ChakshuCapture?.getDelegate?.() || "—";
        const video = faceEl("face-video");
        const camReady = Boolean(video && video.srcObject && video.readyState >= 2);
        setMetric(faceEl("diag-latency"), face.diag.latencyMs !== null ? `${face.diag.latencyMs.toFixed(1)} ms` : "—");
        setMetric(faceEl("diag-fps"), fps > 0 ? `${fps} FPS` : "—");
        setMetric(faceEl("diag-landmarks"), `${face.diag.landmarks} / 478`);
        setMetric(faceEl("diag-blendshapes"), `${face.diag.blendshapes} / 52`);
        setMetric(faceEl("diag-camera"), camReady ? "Active" : "Standby");
        setMetric(faceEl("diag-delegate"), face.landmarker ? delegate : "Loading");
        setMetric(faceEl("diag-interruptions"), String(face.diag.interruptions));
    }

    function renderFaceCueChips() {
        const wrap = faceEl("face-cues");
        if (!wrap) return;
        const keys = [...face.activeCues].sort();
        const cueKey = (face.analyzing ? "1:" : "0:") + keys.join(",");
        if (face._lastCueKey === cueKey) return;
        face._lastCueKey = cueKey;

        if (!keys.length) {
            wrap.innerHTML = face.analyzing ? '<span class="face-note" style="margin:0;">No active cues</span>' : "";
            return;
        }
        wrap.innerHTML = keys.map((k) => {
            const c = CUE_LABELS[k] || { label: k, icon: "activity", sev: "mild" };
            return `<span class="cue-chip ${c.sev}"><i data-lucide="${c.icon}"></i> ${c.label}</span>`;
        }).join("");
        if (typeof lucide !== "undefined" && lucide.createIcons) {
            lucide.createIcons({ root: wrap });
        }
    }

    // Canonical 468-point MediaPipe FaceMesh contour groups & wireframe triangulation
    const FACE_MESH_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
    const FACE_MESH_BROW_L = [[70, 63, 105, 66, 107], [46, 53, 52, 65, 55]];
    const FACE_MESH_BROW_R = [[300, 293, 334, 296, 336], [276, 283, 282, 295, 285]];
    const FACE_MESH_EYE_L = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
    const FACE_MESH_EYE_R = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398];
    const FACE_MESH_NOSE = [
        [168, 6, 197, 195, 5, 4, 1, 19, 94, 2],
        [98, 97, 2, 326, 327],
        [129, 49, 131, 134, 51, 5, 281, 363, 360, 279, 358]
    ];
    const FACE_MESH_CHEEKS = [
        [234, 123, 50, 101, 100, 47, 114, 128],
        [454, 352, 280, 330, 329, 277, 343, 357],
        [116, 117, 118, 119, 120, 121, 128],
        [345, 346, 347, 348, 349, 350, 357],
        [50, 205, 206, 216, 212, 202, 204],
        [280, 425, 426, 436, 432, 422, 424]
    ];
    const FACE_MESH_LIPS_OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
    const FACE_MESH_LIPS_INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
    // The runtime supplies the same landmark numbering used by detectForVideo.
    // Adjacent triangles share edges, so cache each undirected edge once.
    let meshEdges;
    function getMeshEdges() {
        if (meshEdges) return meshEdges;
        const triangles = window.Vision?.FaceLandmarker?.FACE_LANDMARKS_TESSELATION;
        if (!triangles?.length) return [];
        const seen = new Set();
        meshEdges = triangles.filter(({ start, end }) => {
            const key = Math.min(start, end) * 512 + Math.max(start, end);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        return meshEdges;
    }

    function drawFaceOverlay(ctx, lm) {
        if (!ctx || !lm || lm.length < 468) return;
        const W = ctx.canvas.width, H = ctx.canvas.height;
        const mode = face.meshMode || "contours";
        const stageMesh = faceEl("stage-face-mesh");
        if (mode === "hidden") {
            ctx.clearRect(0, 0, W, H);
            if (stageMesh) stageMesh.hidden = true;
            return;
        }
        const L = FACE_LANDMARKS;
        ctx.save();

        const tracePolyline = (idxs, close = false) => {
            let started = false;
            for (let i = 0; i < idxs.length; i++) {
                const p = lm[idxs[i]];
                if (!p) continue;
                const x = p.x * W, y = p.y * H;
                if (!started) { ctx.moveTo(x, y); started = true; }
                else ctx.lineTo(x, y);
            }
            if (close && started) ctx.closePath();
        };

        // 1. Ultra-fine muted cyan triangulated mesh (FULL MESH mode only — clean & uncluttered)
        if (mode === "full") {
            ctx.lineWidth = 0.55;
            ctx.strokeStyle = "rgba(79, 195, 217, 0.17)";
            ctx.beginPath();
            for (const { start, end } of getMeshEdges()) {
                const a = lm[start], b = lm[end];
                if (!a || !b) continue;
                ctx.moveTo(a.x * W, a.y * H);
                ctx.lineTo(b.x * W, b.y * H);
            }
            ctx.stroke();
        }

        // 2. Refined jawline / face oval + cheekbone guides (cyan neutral linework)
        ctx.lineWidth = mode === "contours" ? 1.15 : 0.85;
        ctx.strokeStyle = mode === "contours" ? "rgba(79, 195, 217, 0.48)" : "rgba(79, 195, 217, 0.34)";
        ctx.beginPath();
        tracePolyline(FACE_MESH_OVAL, true);
        if (mode === "full") {
            for (let i = 0; i < FACE_MESH_CHEEKS.length; i++) {
                tracePolyline(FACE_MESH_CHEEKS[i], false);
            }
        }
        ctx.stroke();

        // 3. Nose bridge & alar tip contours (subtle cyan)
        ctx.lineWidth = 0.95;
        ctx.strokeStyle = "rgba(79, 195, 217, 0.42)";
        ctx.beginPath();
        for (let i = 0; i < FACE_MESH_NOSE.length; i++) {
            tracePolyline(FACE_MESH_NOSE[i], false);
        }
        ctx.stroke();

        // 4. Brow arches (antique gold accent)
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = "rgba(212, 170, 83, 0.72)";
        ctx.beginPath();
        for (let i = 0; i < FACE_MESH_BROW_L.length; i++) tracePolyline(FACE_MESH_BROW_L[i], false);
        for (let i = 0; i < FACE_MESH_BROW_R.length; i++) tracePolyline(FACE_MESH_BROW_R[i], false);
        ctx.stroke();

        // 5. Eye loops & lip contours (crisp antique gold highlight)
        ctx.lineWidth = 1.15;
        ctx.strokeStyle = "rgba(212, 170, 83, 0.82)";
        ctx.beginPath();
        tracePolyline(FACE_MESH_EYE_L, true);
        tracePolyline(FACE_MESH_EYE_R, true);
        tracePolyline(FACE_MESH_LIPS_OUTER, true);
        tracePolyline(FACE_MESH_LIPS_INNER, true);
        ctx.stroke();

        // 6. Subtle key landmark dots (eyes, lips, nose tip, chin)
        ctx.fillStyle = "rgba(79, 195, 217, 0.78)";
        ctx.beginPath();
        [4, 152, 33, 133, 362, 263, 61, 291, 13, 14].forEach(idx => {
            const p = lm[idx];
            if (!p) return;
            const x = p.x * W, y = p.y * H;
            ctx.moveTo(x + 1.6, y);
            ctx.arc(x, y, 1.6, 0, 2 * Math.PI);
        });
        ctx.fill();

        // 7. Iris rings & pupil centers (restrained cyan/emerald)
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = "rgba(75, 167, 126, 0.85)";
        ctx.fillStyle = "rgba(79, 195, 217, 0.92)";
        ctx.beginPath();
        [
            [L.leftIris, 469],
            [L.rightIris, 474]
        ].forEach(([centerIdx, edgeIdx]) => {
            const c = lm[centerIdx];
            if (!c) return;
            const cx = c.x * W, cy = c.y * H;
            const e = lm[edgeIdx];
            const r = e ? Math.max(2.5, Math.hypot((e.x - c.x) * W, (e.y - c.y) * H)) : 3.5;
            ctx.moveTo(cx + r, cy);
            ctx.arc(cx, cy, r, 0, 2 * Math.PI);
        });
        ctx.stroke();

        ctx.beginPath();
        [L.leftIris, L.rightIris].forEach((idx) => {
            const c = lm[idx];
            if (!c) return;
            const cx = c.x * W, cy = c.y * H;
            ctx.moveTo(cx + 1.8, cy);
            ctx.arc(cx, cy, 1.8, 0, 2 * Math.PI);
        });
        ctx.fill();

        ctx.restore();

        if (!stageMesh) return;
        const stageTrack = stageMesh.parentElement.querySelector("video")?.srcObject?.getVideoTracks()[0];
        const sourceTrack = faceEl("face-video")?.srcObject?.getVideoTracks()[0];
        stageMesh.hidden = !stageTrack || stageTrack !== sourceTrack;
        if (stageMesh.hidden) return;
        if (stageMesh.width !== W || stageMesh.height !== H) {
            stageMesh.width = W;
            stageMesh.height = H;
        }
        const stageCtx = stageMesh.getContext("2d");
        stageCtx.globalCompositeOperation = "copy";
        stageCtx.drawImage(ctx.canvas, 0, 0);
    }

    // ---- logging to the official record ----


    // ---- speech detection (is the analyzed feed actually talking?) ----
    // Self: the local mic track's level via an AnalyserNode. Remote: the
    // peer's incoming <audio> element through the same mechanism. Speech
    // detects audio or mouth activity; it is not a mental-state measurement.
    function attachSpeechMeter() {
        detachSpeechMeter();
        if (face.source === LOCAL_VIDEO_SOURCE) return;
        try {
            if (face.source === "self") {
                const stream = (state.localStream && state.localStream.getAudioTracks().length)
                    ? state.localStream : null;
                if (!stream) return;
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                ctx.resume().catch(() => {});
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 512;
                const sourceNode = ctx.createMediaStreamSource(stream);
                sourceNode.connect(analyser);
                face.meter = { ctx, analyser, buf: new Uint8Array(analyser.fftSize), sourceNode, stream };
            } else {
                // Remote: REUSE the peer's live gain chain (speaker glow / volume
                // boost). Creating a second MediaElementSource for the same
                // <audio> element throws, and closing that context would silence
                // the participant for everyone — so never do either.
                const peer = state.peers.get(face.source);
                if (!peer || !peer.gain || !peer.gain.ctx || !peer.gain.gain) return;
                const ctx = peer.gain.ctx;
                let analyser;
                let ownConnection = null;
                if (peer.speaker && peer.speaker.analyser) {
                    analyser = peer.speaker.analyser; // already tapped - share it
                } else {
                    analyser = ctx.createAnalyser();
                    analyser.fftSize = 512;
                    peer.gain.gain.connect(analyser);
                    ownConnection = peer.gain.gain;
                }
                face.remoteMeter = {
                    ctx, analyser,
                    buf: new Uint8Array(analyser.fftSize),
                    owner: face.source,
                    source: ownConnection,   // only disconnect if we made the tap
                    ownCtx: false,           // the context belongs to the peer
                };
            }
        } catch (e) {
            console.warn("Face speech meter unavailable — voice gate OFF for this run (visible mouth movement still counts).", e);
            // No meter ⇒ the audio half of the speaking gate stays silent. The
            // visual half keeps the analysis honest instead of dead.
        }
    }

    function detachSpeechMeter() {
        // Self meter: the context and nodes are ours, so disconnect and close.
        if (face.meter) {
            try {
                if (face.meter.sourceNode && typeof face.meter.sourceNode.disconnect === "function") {
                    face.meter.sourceNode.disconnect();
                }
                if (face.meter.analyser && typeof face.meter.analyser.disconnect === "function") {
                    face.meter.analyser.disconnect();
                }
                if (face.meter.ctx && face.meter.ctx.state !== "closed") {
                    face.meter.ctx.close().catch(() => {});
                }
            } catch (_) {}
            face.meter = null;
        }
        // Remote meter: the context + analyser belong to the peer (live
        // playback). Only undo the tap we made ourselves.
        if (face.remoteMeter) {
            try {
                if (face.remoteMeter.source && face.remoteMeter.analyser) {
                    face.remoteMeter.source.disconnect(face.remoteMeter.analyser);
                }
                if (face.remoteMeter.analyser && typeof face.remoteMeter.analyser.disconnect === "function") {
                    face.remoteMeter.analyser.disconnect();
                }
                if (face.remoteMeter.ownCtx && face.remoteMeter.ctx && face.remoteMeter.ctx.state !== "closed") {
                    face.remoteMeter.ctx.close().catch(() => {});
                }
            } catch (_) {}
            face.remoteMeter = null;
        }
    }

    function updateSpeakingState(lipAmplitude) {
        const now = Date.now();
        let level = 0;
        const m = face.source === "self" ? face.meter : face.remoteMeter;
        if (m && m.analyser) {
            m.analyser.getByteTimeDomainData(m.buf);
            let sum = 0;
            for (let i = 0; i < m.buf.length; i++) {
                const v = (m.buf[i] - 128) / 128;
                sum += v * v;
            }
            level = Math.sqrt(sum / m.buf.length); // RMS 0..1
        }
        const SPEAK_RMS = 0.045; // audio-activity threshold, not verified speech
        const audioActive = level > SPEAK_RMS;

        // Conservative articulation gate for muted feeds. This fixed threshold
        // is not a speech classifier and needs real-camera validation.
        const visualActive = lipAmplitude > 0.0042;

        face.audioSpeaking = audioActive;
        face.visualTalking = visualActive;

        const HOLD_MS = 900; // speech lag before "quiet"
        if (audioActive || visualActive) {
            face.speaking = true;
            face.lastSpeakingSeenAt = now;
        } else if (face.speaking && now - (face.lastSpeakingSeenAt || 0) > HOLD_MS) {
            face.speaking = false;
        }
    }

    function sendBehaviorEntry(text) {
        // Only the presiding judge may log a behavioral observation.
        if (!state.me || state.me.role !== "Judge") return;
        if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
        state.ws.send(JSON.stringify({ type: "behavior", text }));
    }

    // ====================================================================
    // ACTIONS (UI)
    // ====================================================================
    async function copyInvite() {
        const url = await buildInviteUrl(ROOM_ID);
        try {
            await navigator.clipboard.writeText(url);
            toast("Invite link copied to clipboard");
        } catch {
            // Fallback: select a temporary input.
            const tmp = document.createElement("input");
            tmp.value = url;
            document.body.appendChild(tmp);
            tmp.select();
            document.execCommand("copy");
            document.body.removeChild(tmp);
            toast("Invite link copied");
        }
    }

    async function getCompanionUrl() {
        const inviteUrl = await buildInviteUrl(ROOM_ID);
        let base = inviteUrl.replace(/\/court\/[^\/]+$/, `/court/${ROOM_ID}/companion`);
        try {
            const res = await fetch(`/api/court/rooms/${encodeURIComponent(ROOM_ID)}/companion-token`, {
                method: "POST",
                cache: "no-store",
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.token) {
                    base += `?pair=${encodeURIComponent(data.token)}`;
                }
            }
        } catch (err) {
            console.warn("Could not issue companion pairing token:", err);
        }
        return base;
    }

    function updateDeviceBannerUI() {
        const pill = $("device-mode-pill");
        const banner = $("device-companion-banner");
        const isMobile = Boolean(state.clientDevice && state.clientDevice.isMobile);
        const companionLive = Boolean(state.companionCameraActive);

        if (pill) {
            pill.style.display = "inline-flex";
            if (isMobile) {
                pill.textContent = "📱 Mobile 60 FPS";
                pill.className = "device-mode-pill is-mobile";
            } else if (companionLive) {
                pill.textContent = "📱 Phone Cam 60 FPS";
                pill.className = "device-mode-pill is-mobile";
            } else {
                pill.textContent = "💻 Laptop · Phone Cam Recommended";
                pill.className = "device-mode-pill";
            }
        }

        if (banner) {
            const shouldShow = !isMobile && !companionLive && !state.companionBannerDismissed;
            banner.style.display = shouldShow ? "flex" : "none";
        }
    }

    function updateCompanionStatus() {
        updateDeviceBannerUI();
        const status = $("companion-qr-status");
        const label = $("companion-status-lbl");
        if (!status || !label) return;
        status.classList.toggle("connected", Boolean(state.companionCameraActive));
        if (state.companionCameraActive) label.textContent = "Phone video connected";
        else if (state.participants.some(p => p.role === "Companion")) {
            label.textContent = "Phone joined. Waiting for video…";
        } else label.textContent = "Waiting for phone to scan…";
    }

    function activateCompanionCamera(pid) {
        if (state.companionCameraActive === pid) return;
        state.companionCameraActive = pid;
        state.localStream?.getVideoTracks().forEach(track => { track.enabled = false; });
        updateCompanionStatus();
        renderStage();
        if (state.me?.role !== "Judge") return;
        if (face.analyzing) stopFaceAnalysis(true);
        face.autoStartPending = false;
        populateFaceSourceSelect();
        const select = faceEl("face-source");
        if (select) select.value = pid;
        face.source = pid;
        resetFaceMetricsUI();
        setupFaceForCurrentSource();
    }

    async function openCompanionModal() {
        const modal = $("companion-modal");
        if (!modal) return;
        const roomPill = $("companion-room-pill");
        if (roomPill && ROOM_ID) roomPill.textContent = `Room ${ROOM_ID}`;
        const companionUrl = await getCompanionUrl();
        const input = $("companion-url-input");
        if (input) input.value = companionUrl;
        const hostNote = $("companion-host-note");
        if (hostNote) {
            const isNgrok = /\.ngrok/i.test(window.location.hostname);
            hostNote.textContent = isNgrok
                ? `Signaling host: ${window.location.origin} — required for live phone WebRTC video.`
                : `Signaling host: ${window.location.origin}. Ensure your phone can reach this HTTPS origin.`;
        }
        if (typeof lucide !== "undefined" && lucide.createIcons) {
            lucide.createIcons({ root: modal });
        }

        const qrBox = $("companion-qr-code");
        if (qrBox && window.QRCode) {
            qrBox.innerHTML = "";
            new window.QRCode(qrBox, {
                text: companionUrl,
                width: 200,
                height: 200,
                colorDark: "#000000",
                colorLight: "#ffffff",
                correctLevel: window.QRCode.CorrectLevel.L
            });
        }

        updateCompanionStatus();

        modal.style.display = "flex";
        modal.setAttribute("aria-hidden", "false");
    }

    function closeCompanionModal() {
        const modal = $("companion-modal");
        if (!modal) return;
        modal.style.display = "none";
        modal.setAttribute("aria-hidden", "true");
    }

    async function copyCompanionLink() {
        const input = $("companion-url-input");
        const url = (input && input.value) ? input.value : await getCompanionUrl();
        try {
            await navigator.clipboard.writeText(url);
            toast("Companion Cam link copied to clipboard");
        } catch {
            if (input) {
                input.select();
                document.execCommand("copy");
                toast("Companion Cam link copied");
            }
        }
    }

    function sendAlignmentFeedback(alignment) {
        if (face.source && face.source !== "self" && face.source !== LOCAL_VIDEO_SOURCE && state.ws && state.ws.readyState === WebSocket.OPEN) {
            state.ws.send(JSON.stringify({
                type: "alignment_feedback",
                target_participant_id: face.source,
                alignment
            }));
        }
    }

    function downloadTranscript() {
        window.location.href = `/api/court/rooms/${ROOM_ID}/transcript`;
    }

    function downloadTranscriptPdf() {
        window.location.href = `/api/court/rooms/${ROOM_ID}/transcript.pdf`;
    }

    // ====================================================================
    // UTIL
    // ====================================================================
    function showJoinError(text) {
        // Every join failure path lands here — drop the countdown with the error
        // so it can never cover the retry card.
        stopJoinCountdown();
        els.joinError.textContent = text;
        els.joinError.style.display = "block";
    }
    function hideJoinError() {
        els.joinError.style.display = "none";
    }

    let toastTimer = null;
    function toast(text) {
        els.toast.textContent = text;
        els.toast.style.display = "block";
        // Reflow to restart animation.
        void els.toast.offsetWidth;
        els.toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            els.toast.classList.remove("show");
            setTimeout(() => { els.toast.style.display = "none"; }, 300);
        }, 2600);
    }

    function escapeHtml(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
    }

    // Clean up on unload: stop tracks, cancel rAF loops, close peers and AudioContexts.
    window.addEventListener("beforeunload", () => {
        // 1. Cancel active requestAnimationFrame loops
        if (face && face._raf) {
            try { cancelAnimationFrame(face._raf); } catch (_) {}
            face._raf = null;
        }
        if (scrollRafId) {
            try { cancelAnimationFrame(scrollRafId); } catch (_) {}
            scrollRafId = null;
        }
        // Stop all video keepalives
        try {
            for (const [video] of videoKeepalive.entries()) {
                stopVideoKeepalive(video);
            }
        } catch (_) {}

        // 2. Cleanly stop all local media tracks
        if (state.localStream) {
            try {
                state.localStream.getTracks().forEach((t) => {
                    try { t.stop(); } catch (_) {}
                });
            } catch (_) {}
        }
        disableFaceCamera();

        // 3. Close WebRTC peer connections
        for (const pid of [...state.peers.keys()]) {
            try { closePeer(pid); } catch (_) {}
        }

        // 4. Clean up Web Audio nodes and contexts
        detachSpeechMeter();
        if (clipGain) {
            try {
                if (clipGain.gain && typeof clipGain.gain.disconnect === "function") clipGain.gain.disconnect();
                if (clipGain.ctx && clipGain.ctx.state !== "closed") clipGain.ctx.close();
            } catch (_) {}
            clipGain = null;
        }
        try { clipPlayer.pause(); } catch (_) {}

        // 5. Clean up dictation and WebSocket
        stopAutoTranscription();
        stopAutoDictation();
        try { if (state.ws) state.ws.close(); } catch (_) {}
    });

    // Test seam for _courtroom_face_check.cjs: lets an automated check drive the
    // analyzer with synthetic signals (a still face, articulation, visible facial actions on a
    // face) instead of a webcam. Nothing in the product reads this.
    window.__anavayaFace = {
        extract: extractFaceSignals,
        ingest: ingestFaceSignals,
        onResults: onFaceMeshResults,   // full path: extract + score + render
        start: startFaceAnalysis,
        stop: stopFaceAnalysis,
        disableCamera: disableFaceCamera,
        resetMetrics: resetFaceMetricsUI,
        initPanel: initFacePanel,
        state: face,
        lipMotion: lipMotion,
    };

    // Test seam for _courtroom_transcript_check.cjs: push a server message (as
    // received over the socket) into the real handler, so the transcript's
    // replace-in-place behaviour can be checked without a live ASR round trip.
    window.__anavayaCourt = {
        pushMessage: handleMessage,
        state: state,
        face: face,
        renderStage: renderStage,
        renderCourt: renderCourt,
        syncMeetControls: syncMeetControls,
        renderFaceLive: renderFaceLive,
        onFaceMeshResults: onFaceMeshResults,
        selectAndStartFaceAnalysis: selectAndStartFaceAnalysis,
    };

    init();
})();
