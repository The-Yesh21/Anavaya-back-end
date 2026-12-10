import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildTreeChoreography,
  computeMatchedCameraFor2DView,
  sampleChoreographyAtTime,
} from "../../src/dashboard/components/tree3d/openmotionChoreography.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const TREE = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "public/dashboard/api/tree.json"), "utf8"));

function layoutFullTree(root, nodeWidth = 212, nodeHeight = 82, colGap = 68) {
  function place(model, depth, parent, childIndex) {
    const n = {
      id: model.id,
      x: depth * (nodeWidth + colGap),
      y: 0,
      label: model.name || String(model.id),
      caption: model.type === "leaf" ? "Outcome" : "Rule",
      parent,
      childIndex,
      model,
    };
    const kids = model.children || [];
    const upper = kids[0] ? place(kids[0], depth + 1, n, 0) : [];
    const lower = kids[1] ? place(kids[1], depth + 1, n, 1) : [];
    if (upper.length && lower.length) {
      const bottom = new Map();
      for (const c of upper) bottom.set(c.x, Math.max(bottom.get(c.x) ?? -Infinity, c.y));
      let sep = 0;
      for (const c of lower) {
        const edge = bottom.get(c.x);
        if (edge !== undefined) sep = Math.max(sep, edge - c.y + nodeHeight + 18);
      }
      for (const c of upper) c.y -= sep / 2;
      for (const c of lower) c.y += sep / 2;
    }
    return [n, ...upper, ...lower];
  }
  const nodes = place(root, 0, undefined, undefined);
  const minY = Math.min(...nodes.map((n) => n.y));
  for (const n of nodes) n.y -= minY;

  const edges = nodes
    .filter((n) => n.parent)
    .map((n) => {
      const p = n.parent;
      const x1 = p.x + nodeWidth;
      const x2 = n.x;
      const y1 = p.y + nodeHeight / 2;
      const y2 = n.y + nodeHeight / 2;
      const mid = (x1 + x2) / 2;
      return {
        id: n.id,
        parentId: p.id,
        childIndex: n.childIndex ?? 0,
        x1,
        y1,
        cx1: mid,
        cy1: y1,
        cx2: mid,
        cy2: y2,
        x2,
        y2,
        midX: mid,
        midY: (y1 + y2) / 2,
        isRouteEdge: false,
        stepIndex: -1,
        ruleLabel: n.childIndex === 0 ? "No" : "Yes",
      };
    });
  return { nodes, edges };
}

test("Multi-case OpenMotion 3D choreography across High, Medium, and Low CART routes", () => {
  const { nodes, edges } = layoutFullTree(TREE);

  // Build 3 authentic traces directly from real tree.json topology:
  // 1) Root -> right(1) -> ... wait trace concrete paths on tree.json:
  // Path A (High): 0 -> 34(right) -> 35(left) -> 36(left) -> 37(left leaf High)
  // Path B (Medium): 0 -> 1(left) -> 27(right) -> 28(left) -> 29(left leaf Medium)
  // Path C (Low): 0 -> 1(left) -> 2(left) -> 10(right) -> 11(left) -> 12(left) -> 13(left) -> 14(left leaf Low)
  const cases = [
    {
      name: "High Priority (0 -> 34 -> 35 -> 36 -> 37)",
      steps: [
        { node_id: 0, type: "decision", direction: "right", result: "Yes", condition: "Broad Case Type is 'Violent'" },
        { node_id: 34, type: "decision", direction: "left", result: "No", condition: "Severity is 'No Injury'" },
        { node_id: 35, type: "decision", direction: "left", result: "No", condition: "Severity is 'Minor'" },
        { node_id: 36, type: "decision", direction: "left", result: "No", condition: "Keyword 'court' <= 0.012" },
        { node_id: 37, type: "leaf", result: "High", branch: "High" },
      ],
      expectedPriority: "High",
    },
    {
      name: "Medium Priority (0 -> 1 -> 27 -> 28 -> 29)",
      steps: [
        { node_id: 0, type: "decision", direction: "left", result: "No", condition: "Broad Case Type is 'Violent'" },
        { node_id: 1, type: "decision", direction: "right", result: "Yes", condition: "Influence is 'High'" },
        { node_id: 27, type: "decision", direction: "left", result: "No", condition: "Severity is 'Fatal'" },
        { node_id: 28, type: "decision", direction: "left", result: "No", condition: "Keyword 'requiring legal' <= 0.113" },
        { node_id: 29, type: "leaf", result: "Medium", branch: "Medium" },
      ],
      expectedPriority: "Medium",
    },
    {
      name: "Low Priority (0 -> 1 -> 2 -> 10 -> 11 -> 12 -> 13 -> 14)",
      steps: [
        { node_id: 0, type: "decision", direction: "left", result: "No", condition: "Broad Case Type is 'Violent'" },
        { node_id: 1, type: "decision", direction: "left", result: "No", condition: "Influence is 'High'" },
        { node_id: 2, type: "decision", direction: "right", result: "Yes", condition: "Severity is 'No Injury'" },
        { node_id: 10, type: "decision", direction: "left", result: "No", condition: "Vulnerability is 'High'" },
        { node_id: 11, type: "decision", direction: "left", result: "No", condition: "Legal Category is 'Property/Land'" },
        { node_id: 12, type: "decision", direction: "left", result: "No", condition: "Legal Category is 'Insolvency/Debt'" },
        { node_id: 13, type: "decision", direction: "left", result: "No", condition: "Keyword 'concerning' <= 0.213" },
        { node_id: 14, type: "leaf", result: "Low", branch: "Low" },
      ],
      expectedPriority: "Low",
    },
  ];

  const targetView = { x: 40, y: 24, scale: 1.05 };
  const matched2DCam = computeMatchedCameraFor2DView(targetView, 1280, 720, 4.0);

  for (const tc of cases) {
    const activeSet = new Set(tc.steps.map((s) => s.node_id));
    const caseEdges = edges.map((e) => ({
      ...e,
      isRouteEdge: activeSet.has(e.id) && activeSet.has(e.parentId),
    }));
    const script = buildTreeChoreography(nodes, caseEdges, tc.steps, 212, 82, tc.expectedPriority);
    assert.ok(script, `Script should compile for ${tc.name}`);
    assert.equal(script.beats.length, tc.steps.length - 1);
    assert.equal(script.terminalPriority, tc.expectedPriority);

    // Scene 1: establishing reveal & extrusion ramp
    const fStart = sampleChoreographyAtTime(script, 0.2, matched2DCam);
    assert.equal(fStart.phase, "scene1_reveal");
    assert.ok(fStart.extrusionFactor > 0 && fStart.extrusionFactor <= 1);

    // Scene 2: verify per-junction horizontal head shake (rejected branch), vertical head nod (accepted branch, even on 'No'/'left'), and gold path growth
    for (const beat of script.beats) {
      const tReject = (beat.inspectEnd + beat.rejectEnd) / 2;
      const fReject = sampleChoreographyAtTime(script, tReject, matched2DCam);
      assert.equal(fReject.phase, "scene2_evaluate");
      assert.ok(fReject.dimmedEdgeIds.size >= 0);

      // Peak of horizontal head shake during reject phase
      const tShakePeak = beat.inspectEnd + (beat.rejectEnd - beat.inspectEnd) * 0.48;
      const fShake = sampleChoreographyAtTime(script, tShakePeak, matched2DCam);
      assert.ok(Math.abs(fShake.headYawOffset) > 0.05, `${tc.name} beat ${beat.nodeId} should shake horizontally`);

      // Peak of vertical head nod during accept phase (even when selected branch is 'No' / 'left'!)
      const tNodPeak = beat.rejectEnd + (beat.acceptEnd - beat.rejectEnd) * 0.45;
      const fNod = sampleChoreographyAtTime(script, tNodPeak, matched2DCam);
      assert.ok(Math.abs(fNod.headPitchOffset) > 0.05, `${tc.name} beat ${beat.nodeId} should nod vertically`);

      // Mid-walk along actual Bezier spline
      const tWalk = (beat.acceptEnd + beat.walkEnd) / 2;
      const fWalk = sampleChoreographyAtTime(script, tWalk, matched2DCam);
      assert.equal(fWalk.phase, "scene2_walk");
      assert.ok(fWalk.characterSpeedRatio > 0.5);
      assert.ok((fWalk.illuminatedEdgeProgress.get(beat.selectedEdgeChildId) ?? 0) > 0.1);
    }

    // Scene 4: terminal outcome highlighted cleanly
    const fTerm = sampleChoreographyAtTime(script, script.scene2End + 0.5, matched2DCam);
    assert.equal(fTerm.phase, "scene4_terminal");
    assert.equal(fTerm.activeNodeId, script.terminalNodeId);
    assert.ok(fTerm.illuminatedNodeIds.has(script.terminalNodeId));

    // Scene 5: seamless 3D-to-2D convergence (FOV -> 4 deg ortho-equivalent, up -> (0,1,0), extrusion -> 0.015, character faded -> 0)
    const fEnd = sampleChoreographyAtTime(script, script.totalDuration, matched2DCam);
    assert.equal(fEnd.phase, "complete");
    assert.ok(Math.abs(fEnd.extrusionFactor - 0.015) < 0.01);
    assert.equal(fEnd.characterOpacity, 0);
    assert.ok(Math.abs(fEnd.cameraFov - matched2DCam.fov) < 0.05);
    assert.ok(Math.abs(fEnd.cameraUp.x) < 1e-4 && Math.abs(fEnd.cameraUp.y - 1) < 1e-4);
    assert.ok(fEnd.cameraPos.distanceTo(matched2DCam.position) < 1e-3);
  }
});
