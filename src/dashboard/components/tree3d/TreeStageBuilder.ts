/**
 * 3D Decision Tree Environment Builder for ANAVAYA.
 *
 * Converts the entire live CART graph (`nodes` + `edges`) into extruded 3D rule panels,
 * navigable cubic-Bezier walkways with progressive antique-gold illumination (`setDrawRange`),
 * branch rule plaques, and soft institutional studio lighting.
 * Supports smooth runtime flattening (`extrusionFactor: 1 -> 0`) for Scene 5.
 */

import * as THREE from "three";
import {
  WORLD_SCALE,
  makeBezierCurve3D,
  pxToWorld,
  type TreeGraphEdgeInput,
  type TreeGraphNodeInput,
} from "./openmotionChoreography";

export interface ThemePalette {
  isDark: boolean;
  canvasBg: string;
  cardBg: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  gold: string;
  goldBg: string;
  neutralEdge: string;
  high: string;
  medium: string;
  low: string;
}

export function getInstitutionalPalette(isDark: boolean): ThemePalette {
  if (isDark) {
    return {
      isDark: true,
      canvasBg: "#121110",
      cardBg: "#1C1A17",
      cardBorder: "#3A342C",
      textPrimary: "#F0EDE7",
      textSecondary: "#A7A198",
      gold: "#D4AA53",
      goldBg: "#2E2618",
      neutralEdge: "#565047",
      high: "#E85D68",
      medium: "#E6A23C",
      low: "#4BA77E",
    };
  }
  return {
    isDark: false,
    canvasBg: "#f7f6f2",
    cardBg: "#ffffff",
    cardBorder: "#dfd9ce",
    textPrimary: "#202124",
    textSecondary: "#6b6b70",
    gold: "#956b25",
    goldBg: "#f0e6d2",
    neutralEdge: "#b8b3a8",
    high: "#b42332",
    medium: "#b7791f",
    low: "#287a50",
  };
}

function priorityHex(priority: string | undefined, palette: ThemePalette): string | null {
  const p = String(priority || "").toLowerCase();
  if (p === "high") return palette.high;
  if (p === "medium") return palette.medium;
  if (p === "low") return palette.low;
  return null;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) {
    lines.push(cur);
  }
  const usedWords = lines.join(" ").split(/\s+/).length;
  if (usedWords < words.length && lines.length > 0) {
    let last = lines[lines.length - 1]!;
    while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

function createNodeCardTexture(
  node: TreeGraphNodeInput,
  palette: ThemePalette,
  isHighlighted: boolean
): THREE.CanvasTexture {
  const w = 512;
  const h = 200;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    // Card background
    ctx.fillStyle = isHighlighted ? palette.goldBg : palette.cardBg;
    ctx.fillRect(0, 0, w, h);

    // Subtle institutional inset border
    ctx.strokeStyle = isHighlighted ? palette.gold : palette.cardBorder;
    ctx.lineWidth = isHighlighted ? 7 : 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    // Priority left stripe matching 2D `.decision-node[data-priority]`
    const pColor = priorityHex(
      node.step?.type === "leaf"
        ? node.step.result || node.step.branch
        : node.model?.predicted_class,
      palette
    );
    if (pColor) {
      ctx.fillStyle = pColor;
      ctx.fillRect(0, 0, 12, h);
    }

    const leftPad = pColor ? 28 : 22;
    ctx.textBaseline = "top";

    // Caption line
    ctx.fillStyle = isHighlighted ? palette.gold : palette.textSecondary;
    ctx.font = "600 23px Inter, system-ui, -apple-system, sans-serif";
    ctx.fillText(node.caption.slice(0, 42), leftPad, 22);

    // Rule / Outcome heading (up to 2 crisp wrapped lines)
    ctx.fillStyle = palette.textPrimary;
    ctx.font = "600 29px Inter, system-ui, -apple-system, sans-serif";
    const lines = wrapTextLines(ctx, node.label, w - leftPad - 20, 2);
    lines.forEach((line, idx) => {
      ctx.fillText(line, leftPad, 62 + idx * 36);
    });

    // Metadata footer (sample count & predicted class)
    if (node.model) {
      const sampleStr = `${node.model.samples} ${node.model.samples === 1 ? "sample" : "samples"}${
        node.model.predicted_class ? ` · ${node.model.predicted_class}` : ""
      }`;
      ctx.fillStyle = palette.textSecondary;
      ctx.font = "500 21px Inter, system-ui, -apple-system, sans-serif";
      ctx.fillText(sampleStr, leftPad, h - 38);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createEdgePillTexture(
  label: string,
  palette: ThemePalette,
  active: boolean
): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const r = 28;
    ctx.beginPath();
    ctx.roundRect(4, 6, w - 8, h - 12, r);
    ctx.fillStyle = active ? palette.goldBg : palette.cardBg;
    ctx.fill();
    ctx.lineWidth = active ? 4 : 2;
    ctx.strokeStyle = active ? palette.gold : palette.cardBorder;
    ctx.stroke();

    ctx.fillStyle = active ? palette.textPrimary : palette.textSecondary;
    ctx.font = "600 25px Inter, system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const clipped = label.length > 18 ? `${label.slice(0, 17)}…` : label;
    ctx.fillText(clipped, w / 2, h / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface NodeVisualHandle {
  nodeId: number;
  slabMesh: THREE.Mesh;
  decalMesh: THREE.Mesh;
  slabMat: THREE.MeshStandardMaterial;
  decalMat: THREE.MeshBasicMaterial;
  baseTex: THREE.CanvasTexture;
  activeTex: THREE.CanvasTexture;
  isHighlighted: boolean;
}

interface EdgeVisualHandle {
  childId: number;
  baseMesh: THREE.Mesh;
  baseMat: THREE.MeshStandardMaterial;
  goldMesh?: THREE.Mesh | undefined;
  goldMat?: THREE.MeshStandardMaterial | undefined;
  totalIndexCount: number;
  pillMesh?: THREE.Mesh | undefined;
  pillMat?: THREE.MeshBasicMaterial | undefined;
  pillBaseTex?: THREE.CanvasTexture | undefined;
  pillActiveTex?: THREE.CanvasTexture | undefined;
  isPillActive: boolean;
}

export class TreeStage3D {
  public readonly group = new THREE.Group();
  private readonly floorMesh: THREE.Mesh;
  private readonly floorMat: THREE.ShadowMaterial;
  private readonly nodeHandles = new Map<number, NodeVisualHandle>();
  private readonly edgeHandles = new Map<number, EdgeVisualHandle>();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly slabHeight = 0.085;

  constructor(
    nodes: TreeGraphNodeInput[],
    edges: TreeGraphEdgeInput[],
    nodeWidth: number,
    nodeHeight: number,
    palette: ThemePalette
  ) {
    this.group.name = "anavaya-tree-3d";
    const track = <T extends { dispose: () => void }>(item: T): T => {
      this.disposables.push(item);
      return item;
    };

    // Soft transparent ground shadow catcher plane (always blends perfectly with canvasBg!)
    this.floorMat = track(new THREE.ShadowMaterial({ opacity: palette.isDark ? 0.34 : 0.14 }));
    const floorGeo = track(new THREE.PlaneGeometry(180, 180));
    this.floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    this.floorMesh.position.set(10, -10, -0.002);
    this.floorMesh.receiveShadow = true;
    this.group.add(this.floorMesh);

    // Build shared rounded slab geometry sized to nodeWidth x nodeHeight
    const w3 = nodeWidth * WORLD_SCALE;
    const h3 = nodeHeight * WORLD_SCALE;
    const cornerR = 0.09;
    const shape = new THREE.Shape();
    shape.moveTo(-w3 / 2 + cornerR, -h3 / 2);
    shape.lineTo(w3 / 2 - cornerR, -h3 / 2);
    shape.quadraticCurveTo(w3 / 2, -h3 / 2, w3 / 2, -h3 / 2 + cornerR);
    shape.lineTo(w3 / 2, h3 / 2 - cornerR);
    shape.quadraticCurveTo(w3 / 2, h3 / 2, w3 / 2 - cornerR, h3 / 2);
    shape.lineTo(-w3 / 2 + cornerR, h3 / 2);
    shape.quadraticCurveTo(-w3 / 2, h3 / 2, -w3 / 2, h3 / 2 - cornerR);
    shape.lineTo(-w3 / 2, -h3 / 2 + cornerR);
    shape.quadraticCurveTo(-w3 / 2, -h3 / 2, -w3 / 2 + cornerR, -h3 / 2);

    const slabGeo = track(
      new THREE.ExtrudeGeometry(shape, {
        depth: this.slabHeight,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2,
      })
    );
    const decalGeo = track(new THREE.PlaneGeometry(w3 * 0.98, h3 * 0.96));

    // Create 3D extruded nodes
    for (const n of nodes) {
      const center = pxToWorld(n.x + nodeWidth / 2, n.y + nodeHeight / 2, 0);
      const slabMat = track(
        new THREE.MeshStandardMaterial({
          color: palette.isDark ? 0x262a33 : 0xebe6dc,
          roughness: 0.55,
          metalness: 0.08,
        })
      );
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      slabMesh.position.set(center.x, center.y, 0);
      slabMesh.castShadow = true;
      slabMesh.receiveShadow = true;
      this.group.add(slabMesh);

      const baseTex = track(createNodeCardTexture(n, palette, false));
      const activeTex = track(createNodeCardTexture(n, palette, true));
      const decalMat = track(
        new THREE.MeshBasicMaterial({
          map: baseTex,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        })
      );
      const decalMesh = new THREE.Mesh(decalGeo, decalMat);
      decalMesh.position.set(center.x, center.y, this.slabHeight + 0.014);
      this.group.add(decalMesh);

      this.nodeHandles.set(n.id, {
        nodeId: n.id,
        slabMesh,
        decalMesh,
        slabMat,
        decalMat,
        baseTex,
        activeTex,
        isHighlighted: false,
      });
    }

    // Create 3D navigable spline paths + branch rule pills
    const pillGeo = track(new THREE.PlaneGeometry(0.76, 0.19));
    for (const edge of edges) {
      const curve = makeBezierCurve3D(edge, 0.03);
      const baseGeo = track(new THREE.TubeGeometry(curve, 26, 0.015, 6, false));
      const baseMat = track(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(palette.neutralEdge),
          roughness: 0.65,
          metalness: 0.1,
          transparent: true,
          opacity: 0.78,
        })
      );
      const baseMesh = new THREE.Mesh(baseGeo, baseMat);
      baseMesh.receiveShadow = true;
      this.group.add(baseMesh);

      let goldMesh: THREE.Mesh | undefined;
      let goldMat: THREE.MeshStandardMaterial | undefined;
      let totalIndexCount = 0;

      if (edge.isRouteEdge) {
        const goldGeo = track(new THREE.TubeGeometry(curve, 32, 0.025, 8, false));
        totalIndexCount = goldGeo.index ? goldGeo.index.count : goldGeo.getAttribute("position")!.count;
        goldGeo.setDrawRange(0, 0);
        goldMat = track(
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(palette.gold),
            emissive: new THREE.Color(palette.gold),
            emissiveIntensity: 0.32,
            roughness: 0.3,
            metalness: 0.65,
          })
        );
        goldMesh = new THREE.Mesh(goldGeo, goldMat);
        goldMesh.position.z = 0.008;
        goldMesh.castShadow = true;
        this.group.add(goldMesh);
      }

      let pillMesh: THREE.Mesh | undefined;
      let pillMat: THREE.MeshBasicMaterial | undefined;
      let pillBaseTex: THREE.CanvasTexture | undefined;
      let pillActiveTex: THREE.CanvasTexture | undefined;

      if (edge.ruleLabel) {
        const midPt = pxToWorld(edge.midX, edge.midY, 0.09);
        pillBaseTex = track(createEdgePillTexture(edge.ruleLabel, palette, false));
        pillActiveTex = track(createEdgePillTexture(edge.ruleLabel, palette, true));
        pillMat = track(
          new THREE.MeshBasicMaterial({
            map: pillBaseTex,
            transparent: true,
            opacity: 0.94,
          })
        );
        pillMesh = new THREE.Mesh(pillGeo, pillMat);
        pillMesh.position.copy(midPt);
        this.group.add(pillMesh);
      }

      this.edgeHandles.set(edge.id, {
        childId: edge.id,
        baseMesh,
        baseMat,
        goldMesh,
        goldMat,
        totalIndexCount,
        pillMesh,
        pillMat,
        pillBaseTex,
        pillActiveTex,
        isPillActive: false,
      });
    }
  }

  public applyFrameState(
    illuminatedNodeIds: Set<number>,
    currentFocusNodeId: number | null,
    illuminatedEdgeProgress: Map<number, number>,
    rejectedActiveEdgeIds: Set<number>,
    dimmedEdgeIds: Set<number>,
    extrusionFactor: number,
    flattenProgress: number,
    palette: ThemePalette
  ): void {
    const extZ = Math.max(0.015, extrusionFactor);
    const goldColor = new THREE.Color(palette.gold);
    const rejectColor = new THREE.Color(palette.high);
    const neutralEdgeColor = new THREE.Color(palette.neutralEdge);
    const neutralSlabColor = new THREE.Color(palette.isDark ? 0x26231f : 0xebe6dc);

    this.floorMat.opacity = (palette.isDark ? 0.36 : 0.14) * Math.max(0, 1 - flattenProgress * 1.25);

    for (const handle of this.nodeHandles.values()) {
      const lit = illuminatedNodeIds.has(handle.nodeId);
      const focused = currentFocusNodeId === handle.nodeId;
      handle.slabMesh.scale.z = extZ;
      handle.decalMesh.position.z = (this.slabHeight + 0.014) * extZ + 0.002;

      if (lit !== handle.isHighlighted) {
        handle.isHighlighted = lit;
        handle.decalMat.map = lit ? handle.activeTex : handle.baseTex;
        handle.decalMat.needsUpdate = true;
      }

      handle.slabMat.color.copy(lit ? goldColor : neutralSlabColor);
      handle.slabMat.emissive.copy(focused ? goldColor : new THREE.Color(0x000000));
      handle.slabMat.emissiveIntensity = focused ? 0.25 : 0;
    }

    for (const eh of this.edgeHandles.values()) {
      eh.baseMesh.scale.z = extZ;
      const isRejectedNow = rejectedActiveEdgeIds.has(eh.childId);
      const dimmed = dimmedEdgeIds.has(eh.childId);
      const progress = illuminatedEdgeProgress.get(eh.childId) ?? 0;

      if (isRejectedNow) {
        eh.baseMat.color.copy(rejectColor);
        eh.baseMat.emissive.copy(rejectColor);
        eh.baseMat.emissiveIntensity = 0.42;
        eh.baseMat.opacity = 0.96;
      } else {
        eh.baseMat.color.copy(neutralEdgeColor);
        eh.baseMat.emissive.setHex(0x000000);
        eh.baseMat.emissiveIntensity = 0;
        eh.baseMat.opacity = dimmed ? 0.22 : progress > 0 ? 0.35 : 0.78;
      }
      if (eh.goldMesh) {
        eh.goldMesh.scale.z = extZ;
        eh.goldMesh.position.z = 0.008 * extZ;
        const count = Math.floor(eh.totalIndexCount * Math.max(0, Math.min(1, progress)));
        // Round to multiple of 3 triangles for clean WebGL drawRange
        eh.goldMesh.geometry.setDrawRange(0, count - (count % 3));
      }

      if (eh.pillMesh && eh.pillMat && eh.pillBaseTex && eh.pillActiveTex) {
        eh.pillMesh.position.z = THREE.MathUtils.lerp(0.09, 0.025, flattenProgress);
        const pillActive = progress > 0.05;
        if (pillActive !== eh.isPillActive) {
          eh.isPillActive = pillActive;
          eh.pillMat.map = pillActive ? eh.pillActiveTex : eh.pillBaseTex;
          eh.pillMat.needsUpdate = true;
        }
        eh.pillMat.opacity = isRejectedNow ? 1 : dimmed ? 0.34 : 0.95;
      }
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
