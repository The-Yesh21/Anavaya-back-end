/**
 * OpenMotion Director Choreography & Scene Sequencer for ANAVAYA's 3D Full Model Tree.
 *
 * Translates any live CART decision tree topology (`nodes` + `edges`) and evaluated
 * case trace (`activePathSteps`) into a deterministic 5-Scene 3D motion script:
 *   Scene 1: Full Tree Transformation & Establishing Reveal
 *   Scene 2: Dynamic Per-Node Character Traversal (Approach -> Inspect Rule -> Reject Unselected Branch -> Accept Selected Branch -> Walk Spline)
 *   Scene 3: Damped Camera Follow, Dolly & Junction Orbiting (continuous across traversal)
 *   Scene 4: Terminal Leaf Outcome & Pullback Overview
 *   Scene 5: Seamless 3D-to-2D Dolly-Zoom Flatten & Pixel-Exact View Handoff
 */

import * as THREE from "three";
import type { PathStep, TreeNode } from "../../types";

export const WORLD_SCALE = 0.01;

export interface TreeGraphNodeInput {
  id: number;
  x: number;
  y: number;
  label: string;
  caption: string;
  parent?: TreeGraphNodeInput | undefined;
  childIndex?: 0 | 1 | undefined;
  step?: PathStep | undefined;
  model?: TreeNode | undefined;
}

export interface TreeGraphEdgeInput {
  id: number;
  parentId: number;
  childIndex: 0 | 1;
  x1: number;
  y1: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x2: number;
  y2: number;
  midX: number;
  midY: number;
  isRouteEdge: boolean;
  stepIndex: number;
  ruleLabel: string;
}

export interface TwoDViewTarget {
  x: number;
  y: number;
  scale: number;
}

export type ScenePhase =
  | "scene1_reveal"
  | "scene2_evaluate"
  | "scene2_walk"
  | "scene4_terminal"
  | "scene5_flatten"
  | "complete";

export type ThoughtStage =
  | "reveal"
  | "inspect"
  | "reject"
  | "accept"
  | "walk"
  | "terminal"
  | "flatten";

export interface JunctionBeat {
  stepIndex: number;
  nodeId: number;
  ruleLabel: string;
  featureName: string;
  caseFeatureValue: string;
  conditionText: string;
  selectedBranchLabel: string;
  rejectedBranchLabel: string;
  selectedBranchPriority: string;
  rejectedBranchPriority: string;
  selectedDirection: "left" | "right";
  selectedEdgeChildId: number;
  rejectedEdgeChildId?: number | undefined;
  decisionPoint3D: THREE.Vector3;
  ruleLookTarget3D: THREE.Vector3;
  rejectedLookTarget3D?: THREE.Vector3 | undefined;
  selectedLookTarget3D: THREE.Vector3;
  curveToNext?: THREE.CurvePath<THREE.Vector3> | undefined;
  bridgeFraction: number;
  // Timings in seconds relative to timeline start
  evaluateStart: number;
  inspectEnd: number;
  rejectEnd: number;
  acceptEnd: number;
  walkEnd: number;
}

export interface TreeChoreographyScript {
  beats: JunctionBeat[];
  routeNodeIds: number[];
  routeEdgeChildIds: number[];
  terminalNodeId: number;
  terminalPoint3D: THREE.Vector3;
  terminalLookTarget3D: THREE.Vector3;
  terminalPriority: string;
  terminalEvidence: string;
  treeCenter3D: THREE.Vector3;
  treeBoundsSize3D: { width: number; height: number };
  // Scene timestamp boundaries (seconds at 1.0x speed)
  scene1End: number;
  scene2End: number;
  scene4End: number;
  scene5End: number;
  totalDuration: number;
}

export interface SampledChoreographyFrame {
  time: number;
  phase: ScenePhase;
  evalStage: ThoughtStage;
  activeStepIndex: number;
  activeNodeId: number;
  activeRuleLabel: string;
  thoughtTitle: string;
  thoughtReason: string;
  featureBadge: string;
  // Character transform & procedural motion state
  characterPos: THREE.Vector3;
  characterBodyYaw: number; // Radians around world +Z (0 = facing +X)
  characterSpeedRatio: number; // 0..1 walk cycle speed intensity
  headYawOffset: number; // Local yaw relative to body
  headPitchOffset: number; // Local pitch (vertical nod)
  characterOpacity: number;
  // Visual states keyed by nodeId / edgeChildId
  illuminatedNodeIds: Set<number>;
  currentFocusNodeId: number | null;
  illuminatedEdgeProgress: Map<number, number>; // childId -> 0..1 progress
  rejectedActiveEdgeIds: Set<number>; // crimson flash during Phase 3 reject
  dimmedEdgeIds: Set<number>;
  // Rich decision metadata for the dedicated Rule Evaluation panel
  featureName?: string | undefined;
  caseFeatureValue?: string | undefined;
  conditionText?: string | undefined;
  selectedBranchLabel?: string | undefined;
  rejectedBranchLabel?: string | undefined;
  selectedBranchPriority?: string | undefined;
  rejectedBranchPriority?: string | undefined;
  // Scene 5 flattening & camera target
  extrusionFactor: number; // 1.0 (full 3D) -> 0.0 (flat 2D)
  flattenProgress: number; // 0.0 -> 1.0 inside Scene 5
  cameraPos: THREE.Vector3;
  cameraLookAt: THREE.Vector3;
  cameraUp: THREE.Vector3;
  cameraFov: number;
}

export function pxToWorld(pxX: number, pxY: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3(pxX * WORLD_SCALE, -pxY * WORLD_SCALE, z);
}

export function makeBezierCurve3D(edge: TreeGraphEdgeInput, z = 0.03): THREE.CubicBezierCurve3 {
  return new THREE.CubicBezierCurve3(
    pxToWorld(edge.x1, edge.y1, z),
    pxToWorld(edge.cx1, edge.cy1, z),
    pxToWorld(edge.cx2, edge.cy2, z),
    pxToWorld(edge.x2, edge.y2, z)
  );
}

/**
 * Compute exact 3D camera center, distance, and FOV that matches a 2D DOM View `{x, y, scale}`
 * pixel-for-pixel at Scene 5 completion.
 */
export function computeMatchedCameraFor2DView(
  view: TwoDViewTarget,
  viewportWidth: number,
  viewportHeight: number,
  fovDeg = 4.0
): { position: THREE.Vector3; lookAt: THREE.Vector3; fov: number } {
  const safeScale = Math.max(0.05, view.scale);
  const safeH = Math.max(100, viewportHeight);
  const safeW = Math.max(100, viewportWidth);
  const camX = ((safeW / 2 - view.x) / safeScale) * WORLD_SCALE;
  const camY = -((safeH / 2 - view.y) / safeScale) * WORLD_SCALE;
  const frustumH = (safeH * WORLD_SCALE) / safeScale;
  const halfRad = THREE.MathUtils.degToRad(fovDeg * 0.5);
  const dist = frustumH / (2 * Math.tan(halfRad));
  return {
    position: new THREE.Vector3(camX, camY, dist),
    lookAt: new THREE.Vector3(camX, camY, 0),
    fov: fovDeg,
  };
}

function easeInOutCubic(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - u, 3);
}

function easeInOutQuint(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 16 * u * u * u * u * u : 1 - Math.pow(-2 * u + 2, 5) / 2;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function angleInXY(from: THREE.Vector3, to: THREE.Vector3): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

/**
 * Compile the full tree + evaluated trace into a continuous OpenMotion Director timeline.
 */
export function buildTreeChoreography(
  nodes: TreeGraphNodeInput[],
  edges: TreeGraphEdgeInput[],
  activePathSteps: PathStep[],
  nodeWidth: number,
  nodeHeight: number,
  fallbackPriority = "Medium"
): TreeChoreographyScript | null {
  if (!nodes.length || !activePathSteps.length) return null;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const childrenByParent = new Map<number, TreeGraphNodeInput[]>();
  for (const n of nodes) {
    if (n.parent) {
      const list = childrenByParent.get(n.parent.id) || [];
      list.push(n);
      childrenByParent.set(n.parent.id, list);
    }
  }
  const edgeByChildId = new Map(edges.map((e) => [e.id, e]));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x + nodeWidth);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y + nodeHeight);
  }
  const treeCenter3D = pxToWorld((minX + maxX) / 2, (minY + maxY) / 2, 0);
  const treeBoundsSize3D = {
    width: Math.max(1, (maxX - minX) * WORLD_SCALE),
    height: Math.max(1, (maxY - minY) * WORLD_SCALE),
  };

  // Timing budgets (calm, readable judicial pacing)
  const scene1End = 1.9;
  const inspectDur = 0.85;
  const rejectDur = 0.95;
  const acceptDur = 1.05;
  const walkBaseDur = 1.15;

  let cursor = scene1End;
  const beats: JunctionBeat[] = [];
  const routeNodeIds: number[] = [];
  const routeEdgeChildIds: number[] = [];

  for (let i = 0; i < activePathSteps.length; i++) {
    const step = activePathSteps[i]!;
    routeNodeIds.push(step.node_id);
    const node = nodeMap.get(step.node_id);
    if (!node) continue;

    if (i === activePathSteps.length - 1) {
      break; // Terminal leaf handled in Scene 4
    }

    const nextStep = activePathSteps[i + 1];
    const kids = (childrenByParent.get(node.id) || []).sort(
      (a, b) => (a.childIndex ?? 0) - (b.childIndex ?? 0)
    );
    const selectedChild =
      kids.find((k) => k.id === nextStep?.node_id) ||
      (step.direction === "right" ? kids[1] : kids[0]) ||
      kids[0];
    const rejectedChild = kids.find((k) => selectedChild && k.id !== selectedChild.id);

    const selectedEdge = selectedChild ? edgeByChildId.get(selectedChild.id) : undefined;
    const rejectedEdge = rejectedChild ? edgeByChildId.get(rejectedChild.id) : undefined;
    if (selectedChild) routeEdgeChildIds.push(selectedChild.id);

    // Character stops cleanly at the outgoing junction platform just right of the rule tablet
    const decisionPoint3D = pxToWorld(node.x + nodeWidth + 24, node.y + nodeHeight / 2, 0.08);
    const ruleLookTarget3D = pxToWorld(node.x + nodeWidth * 0.52, node.y + nodeHeight / 2, 0.14);

    let selectedLookTarget3D = pxToWorld(node.x + nodeWidth + 78, node.y + nodeHeight / 2, 0.04);
    let curveToNext: THREE.CurvePath<THREE.Vector3> | undefined;
    let bridgeFraction = 1.0;

    if (selectedEdge && selectedChild) {
      // Build continuous non-clipping path: junction -> trimmed edge bridge -> child bottom boardwalk -> next junction
      const bridgeCurve = new THREE.CubicBezierCurve3(
        pxToWorld(selectedEdge.x1 + 22, selectedEdge.y1, 0.08),
        pxToWorld(selectedEdge.cx1, selectedEdge.cy1, 0.08),
        pxToWorld(selectedEdge.cx2, selectedEdge.cy2, 0.08),
        pxToWorld(selectedEdge.x2 - 32, selectedEdge.y2, 0.08)
      );
      selectedLookTarget3D = bridgeCurve.getPoint(0.28);

      const walkPath = new THREE.CurvePath<THREE.Vector3>();
      walkPath.add(bridgeCurve);
      const bridgeLen = bridgeCurve.getLength();
      let totalLen = bridgeLen;

      if (i + 1 < activePathSteps.length - 1) {
        // Skirt gracefully well clear below the child slab so Sentinel never clips any corner
        const skirtCurve = new THREE.CatmullRomCurve3([
          pxToWorld(selectedEdge.x2 - 32, selectedEdge.y2, 0.08),
          pxToWorld(selectedChild.x - 10, selectedChild.y + nodeHeight + 30, 0.08),
          pxToWorld(selectedChild.x + nodeWidth + 10, selectedChild.y + nodeHeight + 30, 0.08),
          pxToWorld(selectedChild.x + nodeWidth + 24, selectedEdge.y2, 0.08),
        ]);
        walkPath.add(skirtCurve);
        totalLen += skirtCurve.getLength();
      } else {
        // Approach cleanly left of terminal leaf plinth without clipping
        const finalApproach = new THREE.LineCurve3(
          pxToWorld(selectedEdge.x2 - 32, selectedEdge.y2, 0.08),
          pxToWorld(selectedChild.x - 28, selectedChild.y + nodeHeight / 2, 0.08)
        );
        walkPath.add(finalApproach);
        totalLen += finalApproach.getLength();
      }

      bridgeFraction = totalLen > 0 ? bridgeLen / totalLen : 1.0;
      curveToNext = walkPath;
    } else if (selectedChild) {
      selectedLookTarget3D = pxToWorld(selectedChild.x - 14, selectedChild.y + nodeHeight / 2, 0.08);
    }

    let rejectedLookTarget3D: THREE.Vector3 | undefined;
    if (rejectedEdge) {
      rejectedLookTarget3D = makeBezierCurve3D(rejectedEdge, 0.08).getPoint(0.28);
    } else if (rejectedChild) {
      rejectedLookTarget3D = pxToWorld(rejectedChild.x, rejectedChild.y + nodeHeight / 2, 0.08);
    }

    const evaluateStart = cursor;
    const inspectEnd = evaluateStart + inspectDur;
    const rejectEnd = inspectEnd + (rejectedChild ? rejectDur : 0.25);
    const acceptEnd = rejectEnd + acceptDur;
    const curveLen = curveToNext ? curveToNext.getLength() : 2.5;
    const walkDur = Math.max(0.95, Math.min(2.1, walkBaseDur * (curveLen / 3.2)));
    const walkEnd = acceptEnd + walkDur;

    const selDir: "left" | "right" = step.direction === "right" ? "right" : "left";
    const rejDir: "left" | "right" = selDir === "right" ? "left" : "right";
    const rawFeature =
      step.feature_clean?.trim() ||
      step.title?.replace(/^Split on\s+/i, "").trim() ||
      step.feature?.trim() ||
      node.label;
    const conditionText = step.condition?.trim() || node.label;
    const selectedBranchLabel =
      selectedEdge?.ruleLabel?.trim() ||
      step.result?.trim() ||
      step.branch?.trim() ||
      (selDir === "right" ? "Yes / >" : "No / <=");
    const rejectedBranchLabel =
      rejectedEdge?.ruleLabel?.trim() ||
      (selectedBranchLabel.toLowerCase() === "yes"
        ? "No"
        : selectedBranchLabel.toLowerCase() === "no"
          ? "Yes"
          : "Alternate");
    const caseFeatureValue =
      step.case_value?.trim() ||
      step.value_display?.trim() ||
      selectedBranchLabel;
    const selectedBranchPriority = step.branch_priorities?.[selDir]?.trim() || "";
    const rejectedBranchPriority = step.branch_priorities?.[rejDir]?.trim() || "";

    beats.push({
      stepIndex: i,
      nodeId: node.id,
      ruleLabel: node.label,
      featureName: rawFeature,
      caseFeatureValue,
      conditionText,
      selectedBranchLabel,
      rejectedBranchLabel,
      selectedBranchPriority,
      rejectedBranchPriority,
      selectedDirection: selDir,
      selectedEdgeChildId: selectedChild ? selectedChild.id : -1,
      rejectedEdgeChildId: rejectedChild?.id,
      decisionPoint3D,
      ruleLookTarget3D,
      rejectedLookTarget3D,
      selectedLookTarget3D,
      curveToNext,
      bridgeFraction,
      evaluateStart,
      inspectEnd,
      rejectEnd,
      acceptEnd,
      walkEnd,
    });

    cursor = walkEnd;
  }

  const lastStep = activePathSteps[activePathSteps.length - 1]!;
  const terminalNode = nodeMap.get(lastStep.node_id) || nodes[nodes.length - 1]!;
  // Stop just left of the terminal leaf plinth so the outcome badge & priority label stay unobstructed
  const terminalPoint3D = pxToWorld(
    terminalNode.x - 28,
    terminalNode.y + nodeHeight / 2,
    0.08
  );
  const terminalLookTarget3D = pxToWorld(
    terminalNode.x + nodeWidth * 0.48,
    terminalNode.y + nodeHeight / 2,
    0.14
  );
  const terminalPriority =
    lastStep.result || lastStep.branch || terminalNode.model?.predicted_class || fallbackPriority;
  const terminalEvidence =
    lastStep.case_value?.trim() ||
    lastStep.value_display?.trim() ||
    (terminalNode.model?.samples ? `${terminalNode.model.samples} training samples matched` : "terminal leaf matched");

  const scene2End = cursor;
  const scene4End = scene2End + 2.5;
  const scene5End = scene4End + 2.1;

  return {
    beats,
    routeNodeIds,
    routeEdgeChildIds,
    terminalNodeId: terminalNode.id,
    terminalPoint3D,
    terminalLookTarget3D,
    terminalPriority,
    terminalEvidence,
    treeCenter3D,
    treeBoundsSize3D,
    scene1End,
    scene2End,
    scene4End,
    scene5End,
    totalDuration: scene5End,
  };
}

/**
 * Sample every animated property at timeline timestamp `time` (seconds) + target final 2D camera.
 */
export function sampleChoreographyAtTime(
  script: TreeChoreographyScript,
  rawTime: number,
  matched2DCamera: { position: THREE.Vector3; lookAt: THREE.Vector3; fov: number }
): SampledChoreographyFrame {
  const time = Math.max(0, Math.min(script.totalDuration, rawTime));
  const illuminatedNodeIds = new Set<number>();
  const illuminatedEdgeProgress = new Map<number, number>();
  const rejectedActiveEdgeIds = new Set<number>();
  const dimmedEdgeIds = new Set<number>();

  const firstBeat = script.beats[0];
  const rootPos = firstBeat ? firstBeat.decisionPoint3D.clone() : script.terminalPoint3D.clone();

  // Establishing shot metrics (frames entire CART tree cleanly above HUD)
  const overviewDist = Math.max(script.treeBoundsSize3D.width * 0.94, script.treeBoundsSize3D.height * 1.08, 8.2);
  const wideCamPos = new THREE.Vector3(
    script.treeCenter3D.x - overviewDist * 0.12,
    script.treeCenter3D.y - overviewDist * 0.44,
    overviewDist * 0.94
  );
  const wideLookAt = new THREE.Vector3(script.treeCenter3D.x, script.treeCenter3D.y - 0.15, 0);

  const rootCloseCamPos = new THREE.Vector3(rootPos.x - 1.05, rootPos.y - 2.75, 2.55);
  const rootCloseLookAt = new THREE.Vector3(rootPos.x + 0.08, rootPos.y, 0.12);
  const defaultUp = new THREE.Vector3(0, 0.22, 0.975).normalize();
  const flat2DUp = new THREE.Vector3(0, 1, 0);

  // ---- SCENE 1: Full Tree Transformation & Establishing Dolly ----
  if (time <= script.scene1End) {
    const p = easeInOutCubic(time / script.scene1End);
    const introLead = Math.min(1, p * 1.65);
    const camBlend = easeInOutCubic(Math.max(0, (p - 0.35) / 0.65));

    if (firstBeat) illuminatedNodeIds.add(firstBeat.nodeId);

    const charPos = rootPos.clone();
    charPos.x -= (1 - easeOutCubic(p)) * 0.55;
    return {
      time,
      phase: "scene1_reveal",
      evalStage: "reveal",
      activeStepIndex: 0,
      activeNodeId: firstBeat?.nodeId ?? script.terminalNodeId,
      activeRuleLabel: firstBeat?.ruleLabel ?? "Root Decision",
      thoughtTitle: "Inspecting Root Case Rule",
      thoughtReason: firstBeat
        ? `Checking ${firstBeat.featureName} ('${firstBeat.caseFeatureValue}') first to trace why the CART model predicts ${script.terminalPriority} priority.`
        : `Tracing the case decision path to ${script.terminalPriority} priority.`,
      featureBadge: firstBeat ? `${firstBeat.featureName}: ${firstBeat.caseFeatureValue}` : "CART Trace",
      characterPos: charPos,
      characterBodyYaw: 0,
      characterSpeedRatio: p < 0.7 ? (1 - p) * 0.65 : 0,
      headYawOffset: Math.sin(time * 2.5) * 0.08 * (1 - p),
      headPitchOffset: 0,
      characterOpacity: Math.min(1, p * 2.2),
      illuminatedNodeIds,
      currentFocusNodeId: firstBeat?.nodeId ?? null,
      illuminatedEdgeProgress,
      rejectedActiveEdgeIds,
      dimmedEdgeIds,
      featureName: firstBeat?.featureName,
      caseFeatureValue: firstBeat?.caseFeatureValue,
      conditionText: firstBeat?.conditionText,
      selectedBranchLabel: firstBeat?.selectedBranchLabel,
      rejectedBranchLabel: firstBeat?.rejectedBranchLabel,
      selectedBranchPriority: firstBeat?.selectedBranchPriority,
      rejectedBranchPriority: firstBeat?.rejectedBranchPriority,
      extrusionFactor: introLead,
      flattenProgress: 0,
      cameraPos: wideCamPos.clone().lerp(rootCloseCamPos, camBlend),
      cameraLookAt: wideLookAt.clone().lerp(rootCloseLookAt, camBlend),
      cameraUp: defaultUp.clone(),
      cameraFov: THREE.MathUtils.lerp(42, 38, camBlend),
    };
  }

  // Accumulate completed beats up to `time`
  for (const beat of script.beats) {
    if (time >= beat.evaluateStart) {
      illuminatedNodeIds.add(beat.nodeId);
    }
    if (beat.rejectedEdgeChildId !== undefined) {
      if (time >= beat.inspectEnd && time <= beat.rejectEnd) {
        rejectedActiveEdgeIds.add(beat.rejectedEdgeChildId);
      } else if (time > beat.rejectEnd) {
        dimmedEdgeIds.add(beat.rejectedEdgeChildId);
      }
    }
    if (time >= beat.walkEnd) {
      illuminatedEdgeProgress.set(beat.selectedEdgeChildId, 1);
    } else if (time >= beat.acceptEnd) {
      const walkU = (time - beat.acceptEnd) / Math.max(0.01, beat.walkEnd - beat.acceptEnd);
      const bridgeU = Math.min(1, easeInOutCubic(walkU) / Math.max(0.1, beat.bridgeFraction));
      illuminatedEdgeProgress.set(beat.selectedEdgeChildId, bridgeU);
    }
  }

  // ---- SCENE 2: Per-Node Evaluation + Spline Walk ----
  if (time <= script.scene2End && script.beats.length > 0) {
    const activeBeat =
      script.beats.find((b) => time <= b.walkEnd) || script.beats[script.beats.length - 1]!;
    const ruleAngle = angleInXY(activeBeat.decisionPoint3D, activeBeat.ruleLookTarget3D);
    const rejectAngle = activeBeat.rejectedLookTarget3D
      ? angleInXY(activeBeat.decisionPoint3D, activeBeat.rejectedLookTarget3D)
      : activeBeat.selectedDirection === "left"
        ? -0.75
        : 0.75;
    const selectAngle = angleInXY(activeBeat.decisionPoint3D, activeBeat.selectedLookTarget3D);

    let charPos = activeBeat.decisionPoint3D.clone();
    let bodyYaw = 0;
    let speedRatio = 0;
    let headYaw = 0;
    let headPitch = 0;
    let phase: ScenePhase = "scene2_evaluate";
    let junctionOrbit = 0;

    let evalStage: ThoughtStage = "inspect";
    let thoughtTitle = activeBeat.conditionText;
    let thoughtReason = "";
    let featureBadge = `${activeBeat.featureName}: ${activeBeat.caseFeatureValue}`;

    if (time <= activeBeat.inspectEnd) {
      // Substep 2.1: Turn attention to node's decision rule
      evalStage = "inspect";
      const u = easeInOutCubic((time - activeBeat.evaluateStart) / (activeBeat.inspectEnd - activeBeat.evaluateStart));
      bodyYaw = lerpAngle(0, ruleAngle * 0.35, u);
      headYaw = lerpAngle(0, ruleAngle * 0.65, u);
      headPitch = Math.sin(u * Math.PI) * 0.08;
      junctionOrbit = -0.25 * u;
      thoughtTitle = `Checking ${activeBeat.featureName}`;
      thoughtReason = `Case record has ${activeBeat.featureName} = '${activeBeat.caseFeatureValue}'. Testing: ${activeBeat.conditionText}.`;
    } else if (time <= activeBeat.rejectEnd) {
      // Substep 2.2: Turn toward unselected branch & shake head horizontally
      evalStage = "reject";
      const raw = (time - activeBeat.inspectEnd) / (activeBeat.rejectEnd - activeBeat.inspectEnd);
      const turnU = easeOutCubic(Math.min(1, raw * 2.4));
      bodyYaw = lerpAngle(ruleAngle * 0.35, rejectAngle * 0.65, turnU);
      const shakeWindow = Math.max(0, (raw - 0.18) / 0.82);
      const dampedShake = Math.sin(shakeWindow * Math.PI * 4) * (1 - shakeWindow) * 0.44;
      headYaw = lerpAngle(ruleAngle * 0.65, rejectAngle * 0.35, turnU) + dampedShake;
      junctionOrbit = THREE.MathUtils.lerp(-0.25, 0.25, raw);
      featureBadge = `Skip '${activeBeat.rejectedBranchLabel}'${
        activeBeat.rejectedBranchPriority ? ` · ${activeBeat.rejectedBranchPriority}` : ""
      }`;
      thoughtTitle = `Rejecting '${activeBeat.rejectedBranchLabel}' Branch`;
      thoughtReason = `Because this case has ${activeBeat.featureName} = '${activeBeat.caseFeatureValue}', the '${activeBeat.rejectedBranchLabel}' branch does not match.`;
    } else if (time <= activeBeat.acceptEnd) {
      // Substep 2.3: Turn toward selected branch & nod head vertically in acceptance
      evalStage = "accept";
      const raw = (time - activeBeat.rejectEnd) / (activeBeat.acceptEnd - activeBeat.rejectEnd);
      const turnU = easeOutCubic(Math.min(1, raw * 2.2));
      bodyYaw = lerpAngle(rejectAngle * 0.65, selectAngle, turnU);
      headYaw = lerpAngle(rejectAngle * 0.35, 0, turnU);
      const nodWindow = Math.max(0, (raw - 0.2) / 0.8);
      headPitch = -Math.sin(nodWindow * Math.PI * 2) * 0.28 * (1 - nodWindow * 0.35);
      junctionOrbit = THREE.MathUtils.lerp(0.25, 0.05, raw);
      featureBadge = `Pick '${activeBeat.selectedBranchLabel}'${
        activeBeat.selectedBranchPriority ? ` → ${activeBeat.selectedBranchPriority}` : ""
      }`;
      thoughtTitle = `Picking '${activeBeat.selectedBranchLabel}' Path`;
      thoughtReason = `Because ${activeBeat.featureName} is '${activeBeat.caseFeatureValue}' in this case, I pick the '${activeBeat.selectedBranchLabel}' path${
        activeBeat.selectedBranchPriority ? ` (leaning ${activeBeat.selectedBranchPriority})` : ""
      }.`;
    } else {
      // Substep 2.4: Natural acceleration & deceleration walking along cubic Bezier edge
      phase = "scene2_walk";
      evalStage = "walk";
      const raw = (time - activeBeat.acceptEnd) / Math.max(0.01, activeBeat.walkEnd - activeBeat.acceptEnd);
      const u = easeInOutCubic(raw);
      // Instantaneous speed bell curve (0 at ends -> 1 mid-edge)
      speedRatio = Math.sin(Math.min(1, raw) * Math.PI);
      if (activeBeat.curveToNext) {
        charPos = activeBeat.curveToNext.getPointAt(u);
        const tangent = activeBeat.curveToNext.getTangentAt(u);
        bodyYaw = Math.atan2(tangent.y, tangent.x);
      } else {
        charPos = activeBeat.decisionPoint3D.clone().lerp(script.terminalPoint3D, u);
        bodyYaw = angleInXY(activeBeat.decisionPoint3D, script.terminalPoint3D);
      }
      headPitch = 0.04 * speedRatio;
      thoughtTitle = `Taking '${activeBeat.selectedBranchLabel}' Branch`;
      thoughtReason = `Following '${activeBeat.selectedBranchLabel}' because ${activeBeat.featureName} = '${activeBeat.caseFeatureValue}'.`;
    }

    // Focus camera subtly biases toward current rule card & both outgoing forks
    const camLookTarget = charPos.clone().lerp(activeBeat.ruleLookTarget3D, phase === "scene2_evaluate" ? 0.46 : 0.24);
    camLookTarget.z = 0.12;
    const camPos = new THREE.Vector3(
      camLookTarget.x - 1.05 + junctionOrbit * 0.65,
      camLookTarget.y - 2.75,
      phase === "scene2_evaluate" ? 2.45 : 2.75
    );

    return {
      time,
      phase,
      evalStage,
      activeStepIndex: activeBeat.stepIndex,
      activeNodeId: activeBeat.nodeId,
      activeRuleLabel: activeBeat.ruleLabel,
      thoughtTitle,
      thoughtReason,
      featureBadge,
      characterPos: charPos,
      characterBodyYaw: bodyYaw,
      characterSpeedRatio: speedRatio,
      headYawOffset: headYaw,
      headPitchOffset: headPitch,
      characterOpacity: 1,
      illuminatedNodeIds,
      currentFocusNodeId: phase === "scene2_evaluate" ? activeBeat.nodeId : null,
      illuminatedEdgeProgress,
      rejectedActiveEdgeIds,
      dimmedEdgeIds,
      featureName: activeBeat.featureName,
      caseFeatureValue: activeBeat.caseFeatureValue,
      conditionText: activeBeat.conditionText,
      selectedBranchLabel: activeBeat.selectedBranchLabel,
      rejectedBranchLabel: activeBeat.rejectedBranchLabel,
      selectedBranchPriority: activeBeat.selectedBranchPriority,
      rejectedBranchPriority: activeBeat.rejectedBranchPriority,
      extrusionFactor: 1,
      flattenProgress: 0,
      cameraPos: camPos,
      cameraLookAt: camLookTarget,
      cameraUp: defaultUp.clone(),
      cameraFov: 38,
    };
  }

  // Mark entire route up to terminal leaf illuminated
  illuminatedNodeIds.add(script.terminalNodeId);
  for (const eId of script.routeEdgeChildIds) illuminatedEdgeProgress.set(eId, 1);

  const termStartCamPos = new THREE.Vector3(
    script.terminalLookTarget3D.x - 1.3,
    script.terminalLookTarget3D.y - 3.2,
    3.05
  );
  const termPullbackCamPos = new THREE.Vector3(
    script.treeCenter3D.x - overviewDist * 0.08,
    script.treeCenter3D.y - overviewDist * 0.28,
    overviewDist * 0.96
  );

  // ---- SCENE 4: Terminal Leaf Outcome & Pullback ----
  if (time <= script.scene4End) {
    const raw = (time - script.scene2End) / Math.max(0.01, script.scene4End - script.scene2End);
    const ackU = Math.min(1, raw / 0.35);
    const pullU = easeInOutCubic(Math.max(0, (raw - 0.25) / 0.75));
    const faceLeafYaw = angleInXY(script.terminalPoint3D, script.terminalLookTarget3D);
    const ackNod = -Math.sin(ackU * Math.PI * 2) * 0.22 * (1 - ackU * 0.4);

    return {
      time,
      phase: "scene4_terminal",
      evalStage: "terminal",
      activeStepIndex: Math.max(0, script.routeNodeIds.length - 1),
      activeNodeId: script.terminalNodeId,
      activeRuleLabel: `${script.terminalPriority} Priority`,
      thoughtTitle: `Leaf Reached · ${script.terminalPriority} Priority`,
      thoughtReason: `Across ${Math.max(1, script.beats.length)} case features evaluated along this path, the record resolves to ${script.terminalPriority} priority (${script.terminalEvidence}).`,
      featureBadge: `${script.terminalPriority} Leaf`,
      characterPos: script.terminalPoint3D.clone(),
      characterBodyYaw: faceLeafYaw,
      characterSpeedRatio: 0,
      headYawOffset: 0,
      headPitchOffset: ackNod,
      characterOpacity: 1,
      illuminatedNodeIds,
      currentFocusNodeId: script.terminalNodeId,
      illuminatedEdgeProgress,
      rejectedActiveEdgeIds,
      dimmedEdgeIds,
      extrusionFactor: 1,
      flattenProgress: 0,
      cameraPos: termStartCamPos.clone().lerp(termPullbackCamPos, pullU),
      cameraLookAt: script.terminalLookTarget3D.clone().lerp(script.treeCenter3D, pullU),
      cameraUp: defaultUp.clone(),
      cameraFov: THREE.MathUtils.lerp(38, 40, pullU),
    };
  }

  // ---- SCENE 5: Seamless 3D-to-2D Dolly-Zoom Flatten ----
  const flatRaw = (time - script.scene4End) / Math.max(0.01, script.scene5End - script.scene4End);
  const f = easeInOutQuint(flatRaw);

  // Compute dolly-zoom FOV & camera distance to continuously converge onto matched2DCamera
  const startFov = 40;
  const endFov = matched2DCamera.fov;
  const currentFov = THREE.MathUtils.lerp(startFov, endFov, f);

  // Keep apparent frustum height matching smoothly while zooming to narrow FOV
  const startDist = termPullbackCamPos.z;
  const startFrustumH = 2 * startDist * Math.tan(THREE.MathUtils.degToRad(startFov * 0.5));
  const targetFrustumH =
    2 * matched2DCamera.position.z * Math.tan(THREE.MathUtils.degToRad(endFov * 0.5));
  const curFrustumH = THREE.MathUtils.lerp(startFrustumH, targetFrustumH, f);
  const curZ = curFrustumH / (2 * Math.tan(THREE.MathUtils.degToRad(currentFov * 0.5)));

  const camX = THREE.MathUtils.lerp(termPullbackCamPos.x, matched2DCamera.position.x, f);
  const camY = THREE.MathUtils.lerp(termPullbackCamPos.y, matched2DCamera.position.y, f);
  const lookAt = script.treeCenter3D.clone().lerp(matched2DCamera.lookAt, f);
  const camUp = defaultUp.clone().lerp(flat2DUp, f).normalize();

  return {
    time,
    phase: time >= script.scene5End - 0.001 ? "complete" : "scene5_flatten",
    evalStage: "flatten",
    activeStepIndex: Math.max(0, script.routeNodeIds.length - 1),
    activeNodeId: script.terminalNodeId,
    activeRuleLabel: `${script.terminalPriority} Priority`,
    thoughtTitle: `Locking ${script.terminalPriority} Priority Route`,
    thoughtReason: `Settling the highlighted decision trace into the interactive 2D model tree.`,
    featureBadge: `${script.terminalPriority} Priority`,
    characterPos: script.terminalPoint3D.clone(),
    characterBodyYaw: angleInXY(script.terminalPoint3D, script.terminalLookTarget3D),
    characterSpeedRatio: 0,
    headYawOffset: 0,
    headPitchOffset: 0,
    characterOpacity: Math.max(0, 1 - flatRaw * 2.2),
    illuminatedNodeIds,
    currentFocusNodeId: script.terminalNodeId,
    illuminatedEdgeProgress,
    rejectedActiveEdgeIds,
    dimmedEdgeIds,
    extrusionFactor: Math.max(0.015, 1 - f),
    flattenProgress: f,
    cameraPos: new THREE.Vector3(camX, camY, curZ),
    cameraLookAt: lookAt,
    cameraUp: camUp,
    cameraFov: currentFov,
  };
}
