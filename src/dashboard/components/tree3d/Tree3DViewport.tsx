import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { PathStep } from "../../types";
import {
  buildTreeChoreography,
  computeMatchedCameraFor2DView,
  sampleChoreographyAtTime,
  type ScenePhase,
  type ThoughtStage,
  type TreeChoreographyScript,
  type TreeGraphEdgeInput,
  type TreeGraphNodeInput,
  type TwoDViewTarget,
} from "./openmotionChoreography";
import { SentinelCharacter } from "./SentinelCharacter";
import { getInstitutionalPalette, TreeStage3D } from "./TreeStageBuilder";

export interface PlaybackHudState {
  phase: ScenePhase;
  evalStage: ThoughtStage;
  stepIndex: number;
  totalSteps: number;
  ruleLabel: string;
  thoughtTitle: string;
  thoughtReason: string;
  featureBadge: string;
  featureName?: string | undefined;
  caseFeatureValue?: string | undefined;
  conditionText?: string | undefined;
  selectedBranchLabel?: string | undefined;
  rejectedBranchLabel?: string | undefined;
  selectedBranchPriority?: string | undefined;
  rejectedBranchPriority?: string | undefined;
  progress: number;
  isComplete: boolean;
}

interface Tree3DViewportProps {
  nodes: TreeGraphNodeInput[];
  edges: TreeGraphEdgeInput[];
  activePathSteps: PathStep[];
  nodeWidth: number;
  nodeHeight: number;
  activePriority?: string | undefined;
  isPlaying: boolean;
  speed: number;
  replayNonce: number;
  skipNonce: number;
  jumpToStep: number | null;
  seekNonce?: number | undefined;
  target2DView: TwoDViewTarget;
  onHudUpdate: (hud: PlaybackHudState) => void;
  onCompleteTo2D: (matchedView: TwoDViewTarget) => void;
  onFallbackTo2D: () => void;
}

function detectDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement;
  const attr = root.getAttribute("data-theme") || document.body.getAttribute("data-theme");
  if (attr === "dark") return true;
  if (attr === "light") return false;
  return root.classList.contains("dark");
}

function phaseBadgeText(phase: ScenePhase): string {
  switch (phase) {
    case "scene1_reveal":
      return "Scene 1 · Establishing 3D Model";
    case "scene2_evaluate":
      return "Scene 2 · Feature & Branch Check";
    case "scene2_walk":
      return "Scene 2 · Traversing Route";
    case "scene4_terminal":
      return "Scene 4 · Priority Outcome";
    case "scene5_flatten":
      return "Scene 5 · Aligning to 2D";
    default:
      return "Complete";
  }
}

function thoughtStageLabel(stage: ThoughtStage): string {
  switch (stage) {
    case "reveal":
      return "Model Intro";
    case "inspect":
      return "Inspecting Feature";
    case "reject":
      return "Rejecting Path";
    case "accept":
      return "Picking Path";
    case "walk":
      return "Moving to Next Node";
    case "terminal":
      return "Priority Leaf";
    default:
      return "2D Handover";
  }
}

export function Tree3DViewport({
  nodes,
  edges,
  activePathSteps,
  nodeWidth,
  nodeHeight,
  activePriority,
  isPlaying,
  speed,
  replayNonce,
  skipNonce,
  jumpToStep,
  seekNonce,
  target2DView,
  onHudUpdate,
  onCompleteTo2D,
  onFallbackTo2D,
}: Tree3DViewportProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const thoughtRef = useRef<HTMLDivElement>(null);
  const [overlayAlpha, setOverlayAlpha] = useState(1);
  const [hudOverlay, setHudOverlay] = useState<PlaybackHudState>({
    phase: "scene1_reveal",
    evalStage: "reveal",
    stepIndex: 0,
    totalSteps: Math.max(1, activePathSteps.length),
    ruleLabel: activePathSteps[0]?.condition || "Initializing root decision",
    thoughtTitle: "Inspecting Root Case Rule",
    thoughtReason: "Preparing the case decision trace across the CART tree.",
    featureBadge: "CART Trace",
    progress: 0,
    isComplete: false,
  });

  // Mutable live refs for 60 FPS loop without React re-renders
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const targetViewRef = useRef(target2DView);
  targetViewRef.current = target2DView;
  const callbacksRef = useRef({ onHudUpdate, onCompleteTo2D, onFallbackTo2D });
  callbacksRef.current = { onHudUpdate, onCompleteTo2D, onFallbackTo2D };

  const scriptRef = useRef<TreeChoreographyScript | null>(null);
  const timelineTimeRef = useRef(0);
  const skippingFastRef = useRef(false);
  const completedEmittedRef = useRef(false);

  // Build scene graph once per topology/trace/replay
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const script = buildTreeChoreography(
      nodes,
      edges,
      activePathSteps,
      nodeWidth,
      nodeHeight,
      activePriority || "Medium"
    );
    scriptRef.current = script;
    if (!script) {
      callbacksRef.current.onFallbackTo2D();
      return;
    }

    timelineTimeRef.current = 0;
    skippingFastRef.current = false;
    completedEmittedRef.current = false;
    setOverlayAlpha(1);

    const palette = getInstitutionalPalette(detectDarkTheme());

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
        alpha: false,
      });
    } catch {
      callbacksRef.current.onFallbackTo2D();
      return;
    }

    const width = Math.max(320, host.clientWidth);
    const height = Math.max(320, host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(palette.canvasBg);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.08, 450);
    camera.up.set(0, 0.22, 0.975).normalize();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enableRotate = true;
    controls.enablePan = true;
    controls.maxPolarAngle = Math.PI * 0.48;

    // Restrained institutional three-point + hemisphere studio lighting
    const hemi = new THREE.HemisphereLight(
      palette.isDark ? 0xd9dfef : 0xfffdf8,
      palette.isDark ? 0x1a1c22 : 0xd8d1c2,
      palette.isDark ? 0.85 : 0.95
    );
    hemi.position.set(0, 0, 20);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, palette.isDark ? 1.15 : 1.1);
    keyLight.position.set(-4, -8, 16);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1536, 1536);
    const sBound = Math.max(script.treeBoundsSize3D.width, script.treeBoundsSize3D.height) * 0.75;
    keyLight.shadow.camera.left = script.treeCenter3D.x - sBound;
    keyLight.shadow.camera.right = script.treeCenter3D.x + sBound;
    keyLight.shadow.camera.top = script.treeCenter3D.y + sBound;
    keyLight.shadow.camera.bottom = script.treeCenter3D.y - sBound;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.018;
    keyLight.target.position.copy(script.treeCenter3D);
    scene.add(keyLight, keyLight.target);

    const rimLight = new THREE.DirectionalLight(0xe5cfa1, 0.45);
    rimLight.position.set(script.treeCenter3D.x + 10, script.treeCenter3D.y + 8, 8);
    scene.add(rimLight);

    const stage = new TreeStage3D(nodes, edges, nodeWidth, nodeHeight, palette);
    scene.add(stage.group);

    const sentinel = new SentinelCharacter(0.56);
    scene.add(sentinel.root);

    // Smooth camera state & reusable 3D->2D projection scratch vector
    const curCamPos = new THREE.Vector3();
    const curLookAt = new THREE.Vector3();
    const projectedHead = new THREE.Vector3();
    let camInitialized = false;
    let lastDispatchedKey = "";
    let lastTimestamp = performance.now();
    let clockTime = 0;
    let rafId = 0;

    // Watch container resizing & theme changes cleanly
    const resizeObs = new ResizeObserver(() => {
      const nw = Math.max(200, host.clientWidth);
      const nh = Math.max(200, host.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    resizeObs.observe(host);

    const tick = (now: number) => {
      if (document.hidden) {
        lastTimestamp = now;
        rafId = requestAnimationFrame(tick);
        return;
      }
      const rawDt = Math.min(0.15, Math.max(0, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      clockTime += rawDt;

      if (isPlayingRef.current || skippingFastRef.current) {
        const effSpeed = skippingFastRef.current ? 3.0 : speedRef.current;
        timelineTimeRef.current = Math.min(
          script.totalDuration,
          timelineTimeRef.current + rawDt * effSpeed
        );
      }

      const matchedCam = computeMatchedCameraFor2DView(
        targetViewRef.current,
        Math.max(200, host.clientWidth),
        Math.max(200, host.clientHeight),
        4.0
      );

      const frame = sampleChoreographyAtTime(script, timelineTimeRef.current, matchedCam);

      // Push stage & character poses
      stage.applyFrameState(
        frame.illuminatedNodeIds,
        frame.currentFocusNodeId,
        frame.illuminatedEdgeProgress,
        frame.rejectedActiveEdgeIds,
        frame.dimmedEdgeIds,
        frame.extrusionFactor,
        frame.flattenProgress,
        palette
      );

      sentinel.updatePose({
        position: frame.characterPos,
        bodyYaw: frame.characterBodyYaw,
        speedRatio: isPlayingRef.current ? frame.characterSpeedRatio : 0,
        headYawOffset: frame.headYawOffset,
        headPitchOffset: frame.headPitchOffset,
        opacity: frame.characterOpacity,
        clockTime,
      });

      // Choreography camera drive when playing (or during Scene 5 finish); OrbitControls when paused!
      controls.enabled = !isPlayingRef.current && !skippingFastRef.current && frame.phase !== "scene5_flatten";
      if (isPlayingRef.current || skippingFastRef.current || frame.phase === "scene5_flatten" || !camInitialized) {
        if (!camInitialized) {
          curCamPos.copy(frame.cameraPos);
          curLookAt.copy(frame.cameraLookAt);
          camInitialized = true;
        } else {
          // Tighter follow during Scene 5 dolly-zoom to guarantee pixel lock
          const smoothRate = frame.phase === "scene5_flatten" ? 1 - Math.exp(-rawDt * 18) : 1 - Math.exp(-rawDt * 5.2);
          curCamPos.lerp(frame.cameraPos, smoothRate);
          curLookAt.lerp(frame.cameraLookAt, smoothRate);
        }
        camera.position.copy(curCamPos);
        camera.up.copy(frame.cameraUp);
        if (Math.abs(camera.fov - frame.cameraFov) > 0.01) {
          camera.fov = frame.cameraFov;
          camera.updateProjectionMatrix();
        }
        controls.target.copy(curLookAt);
        camera.lookAt(curLookAt);
      } else {
        controls.update();
      }

      // Project 3D anchor cleanly above Sentinel's head into viewport pixels without React re-renders
      const thoughtEl = thoughtRef.current;
      if (thoughtEl) {
        const vw = Math.max(200, host.clientWidth);
        const vh = Math.max(200, host.clientHeight);
        camera.updateMatrixWorld();
        projectedHead.set(frame.characterPos.x, frame.characterPos.y, frame.characterPos.z + 0.92);
        projectedHead.project(camera);
        const inFront =
          projectedHead.z >= -1 &&
          projectedHead.z <= 1 &&
          frame.characterOpacity > 0.14 &&
          frame.phase !== "scene5_flatten" &&
          frame.phase !== "complete";
        if (inFront) {
          const halfBubble = Math.min(176, vw * 0.42);
          const rawX = (projectedHead.x * 0.5 + 0.5) * vw;
          const rawY = (-projectedHead.y * 0.5 + 0.5) * vh - 12;
          const clampedX = Math.max(halfBubble + 12, Math.min(vw - halfBubble - 12, rawX));
          const clampedY = Math.max(132, Math.min(vh - 96, rawY));
          thoughtEl.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -100%)`;
          thoughtEl.style.opacity = String(Math.min(1, frame.characterOpacity));
        } else {
          thoughtEl.style.opacity = "0";
        }
      }

      // Reduce shadow opacity cleanly during Scene 5 so 3D vanishes imperceptibly into 2D
      keyLight.intensity = (palette.isDark ? 1.15 : 1.1) * (1 - frame.flattenProgress * 0.7);
      hemi.intensity = (palette.isDark ? 0.85 : 0.95) + frame.flattenProgress * 0.35;

      // Dispatch throttled discrete HUD update ONLY when step, evaluation stage, or phase changes
      const hudKey = `${frame.phase}:${frame.evalStage}:${frame.activeStepIndex}:${frame.activeRuleLabel}`;
      if (hudKey !== lastDispatchedKey) {
        lastDispatchedKey = hudKey;
        const progress =
          script.totalDuration > 0
            ? Math.min(1, Math.max(0, timelineTimeRef.current / script.totalDuration))
            : 0;
        const hud: PlaybackHudState = {
          phase: frame.phase,
          evalStage: frame.evalStage,
          stepIndex: frame.activeStepIndex,
          totalSteps: script.routeNodeIds.length,
          ruleLabel: frame.activeRuleLabel,
          thoughtTitle: frame.thoughtTitle,
          thoughtReason: frame.thoughtReason,
          featureBadge: frame.featureBadge,
          featureName: frame.featureName,
          caseFeatureValue: frame.caseFeatureValue,
          conditionText: frame.conditionText,
          selectedBranchLabel: frame.selectedBranchLabel,
          rejectedBranchLabel: frame.rejectedBranchLabel,
          selectedBranchPriority: frame.selectedBranchPriority,
          rejectedBranchPriority: frame.rejectedBranchPriority,
          progress,
          isComplete: frame.phase === "complete",
        };
        setHudOverlay(hud);
        callbacksRef.current.onHudUpdate(hud);
      }

      // Trigger smooth Scene 5 completion handoff
      if (timelineTimeRef.current >= script.totalDuration - 0.01 && !completedEmittedRef.current) {
        completedEmittedRef.current = true;
        setOverlayAlpha(0);
        window.setTimeout(() => {
          callbacksRef.current.onCompleteTo2D(targetViewRef.current);
        }, 280);
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      controls.dispose();
      stage.dispose();
      sentinel.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
    };
    // Note: intentionally rebuild WebGL world ONLY when tree topology, active path, or replayNonce changes
  }, [nodes, edges, activePathSteps, nodeWidth, nodeHeight, activePriority, replayNonce]);

  // Smooth fast-forward into Scene 5 flatten when user clicks Skip to 2D
  useEffect(() => {
    if (skipNonce === 0) return;
    const script = scriptRef.current;
    if (!script) {
      callbacksRef.current.onFallbackTo2D();
      return;
    }
    if (timelineTimeRef.current < script.scene4End) {
      timelineTimeRef.current = script.scene4End;
    }
    skippingFastRef.current = true;
  }, [skipNonce]);

  // Allow user to jump directly to a specific step along the timeline
  useEffect(() => {
    if (jumpToStep === null || !scriptRef.current) return;
    const script = scriptRef.current;
    if (jumpToStep >= script.beats.length) {
      timelineTimeRef.current = script.scene2End;
    } else if (script.beats[jumpToStep]) {
      timelineTimeRef.current = script.beats[jumpToStep]!.evaluateStart;
    }
    skippingFastRef.current = false;
  }, [jumpToStep, seekNonce]);

  return (
    <div
      className="decision-3d-layer"
      style={{ opacity: overlayAlpha }}
      data-phase={hudOverlay.phase}
    >
      <div ref={hostRef} className="decision-3d-canvas-host" />
      <div
        ref={thoughtRef}
        className="decision-3d-thought"
        data-stage={hudOverlay.evalStage}
        aria-hidden="true"
      >
        <div className="decision-3d-thought-head">
          <span className="decision-3d-thought-stage">
            {thoughtStageLabel(hudOverlay.evalStage)}
          </span>
          <span className="decision-3d-thought-badge">{hudOverlay.featureBadge}</span>
        </div>
        <span className="decision-3d-thought-stem" />
      </div>
      <div className="decision-3d-hud" aria-live="polite">
        <span className="decision-3d-phase">{phaseBadgeText(hudOverlay.phase)}</span>
        <span className="decision-3d-rule">
          Step {Math.min(hudOverlay.totalSteps, hudOverlay.stepIndex + 1)} / {hudOverlay.totalSteps} ·{" "}
          <strong>{hudOverlay.thoughtTitle}</strong>
        </span>
      </div>
    </div>
  );
}
