import type { CSSProperties } from "react";
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FastForward,
  Maximize,
  Maximize2,
  Minimize,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  XCircle,
} from "lucide-react";
import archivedTree from "../../../public/dashboard/api/tree.json";
import { Badge } from "@astryxdesign/core/Badge";
import { priorityBadgeVariant } from "../api";
import type { PathStep, TreeNode, WholeCaseAnalysis } from "../types";
import type { TreeGraphEdgeInput, TwoDViewTarget } from "./tree3d/openmotionChoreography";
import type { PlaybackHudState } from "./tree3d/Tree3DViewport";

const Tree3DViewport = lazy(() =>
  import("./tree3d/Tree3DViewport").then((m) => ({ default: m.Tree3DViewport }))
);

interface Props {
  treeData: TreeNode | null;
  isLoading: boolean;
  caseTitle?: string | undefined;
  activePriority?: string | undefined;
  decision?: WholeCaseAnalysis | undefined;
  activePathSteps: PathStep[];
  isImmersive?: boolean | undefined;
  onToggleImmersive?: (() => void) | undefined;
}

interface GraphNode {
  id: number;
  x: number;
  y: number;
  label: string;
  caption: string;
  parent?: GraphNode;
  childIndex?: 0 | 1;
  step?: PathStep;
  model?: TreeNode;
}

type Point = { x: number; y: number };
type View = Point & { scale: number };

const FEATURE_CATEGORY_LABELS: Record<string, string> = {
  case_category: "Legal category",
  crime_type: "Broad case type",
  severity: "Severity",
  vulnerability: "Vulnerability",
  influence: "Influence",
};

function zoomAt(view: View, factor: number, from: Point, to = from): View {
  const scale = Math.max(0.12, Math.min(4, view.scale * factor));
  const ratio = scale / view.scale;
  return { scale, x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio };
}

function parseOheFeature(feature?: string): { categoryLabel: string; value: string } | null {
  if (!feature || feature.endsWith("_enc")) return null;
  for (const [prefix, categoryLabel] of Object.entries(FEATURE_CATEGORY_LABELS)) {
    if (feature.startsWith(`${prefix}_`)) {
      return { categoryLabel, value: feature.slice(prefix.length + 1) };
    }
  }
  return null;
}

function formatThreshold(threshold?: number): string {
  if (threshold === undefined || Number.isNaN(threshold)) return "";
  if (Math.abs(threshold - 0.5) < 1e-6) return "0.5";
  if (Math.abs(threshold) < 0.01) return threshold.toFixed(3);
  return threshold.toFixed(2);
}

function formatPositiveOheRule(categoryLabel: string, value: string): string {
  if (categoryLabel === "Severity" && value === "No Injury") return "No injury recorded";
  return `${categoryLabel} is '${value}'`;
}

function formatModelNode(model: TreeNode): { label: string; caption: string } {
  if (model.type === "leaf") {
    return {
      label: `${model.predicted_class || "Unknown"} priority`,
      caption: "Outcome",
    };
  }

  const ohe = parseOheFeature(model.feature);
  if (ohe) {
    return {
      label: formatPositiveOheRule(ohe.categoryLabel, ohe.value),
      caption: ohe.categoryLabel,
    };
  }

  if (
    model.split_kind === "encoder" ||
    model.feature?.endsWith("_enc") ||
    (model.left_values?.length ?? 0) > 0
  ) {
    const baseKey = model.feature?.replace(/_enc$/, "") ?? "";
    const baseLabel = FEATURE_CATEGORY_LABELS[baseKey] || model.feature_clean || "Category rule";
    const values = model.left_values?.length
      ? model.left_values.join(", ")
      : model.readable_condition || "";
    return {
      label: values ? `${baseLabel} in [${values}]` : model.name,
      caption: baseLabel,
    };
  }

  const rawKeyword = model.feature
    ? model.feature.replace(/_/g, " ")
    : model.feature_clean || model.name;
  const thr = formatThreshold(model.threshold);
  return {
    label: thr ? `Keyword '${rawKeyword}' <= ${thr}` : `Keyword '${rawKeyword}'`,
    caption: "Keyword rule",
  };
}

function stepLabel(step: PathStep): string {
  if (step.type === "leaf") return `${step.result || step.branch || ""} priority`.trim();

  const ohe = parseOheFeature(step.feature);
  if (ohe) {
    return formatPositiveOheRule(ohe.categoryLabel, ohe.value);
  }

  const rawCondition = (
    step.condition ||
    step.feature_clean ||
    step.title ||
    step.feature ||
    "Decision rule"
  ).replace(/Influence\s*\/\s*power imbalance/gi, "Influence");

  const catMatch = rawCondition.match(
    /^(Legal category|Broad case type|Severity|Vulnerability|Influence)\s+is\s+'([^']+)'$/i
  );
  if (catMatch) {
    const category = catMatch[1]!;
    const value = catMatch[2]!;
    const normalizedCategory =
      Object.values(FEATURE_CATEGORY_LABELS).find(
        (label) => label.toLowerCase() === category.toLowerCase()
      ) || category;
    return formatPositiveOheRule(normalizedCategory, value);
  }

  const kwMatch = rawCondition.match(
    /^(?:Keyword\s+'([^']+)'|(.+?))\s+score\s*<=\s*([0-9.]+)$/i
  );
  if (kwMatch) {
    const term = kwMatch[1] ?? kwMatch[2] ?? "term";
    const num = Number(kwMatch[3]);
    const formatted = Number.isFinite(num) ? formatThreshold(num) : kwMatch[3];
    return `Keyword '${term}' <= ${formatted}`;
  }

  return rawCondition;
}

function branchEdgeLabel(
  parentModel: TreeNode | undefined,
  childIndex: 0 | 1 | undefined,
  parentStep?: PathStep
): string {
  if (parentModel && childIndex !== undefined) {
    if (childIndex === 0 && parentModel.left_label) return parentModel.left_label;
    if (childIndex === 1 && parentModel.right_label) return parentModel.right_label;

    const ohe = parseOheFeature(parentModel.feature);
    if (parentModel.split_kind === "ohe" || ohe) {
      return childIndex === 0 ? "No" : "Yes";
    }

    if (
      parentModel.split_kind === "encoder" ||
      parentModel.feature?.endsWith("_enc") ||
      (parentModel.left_values?.length ?? 0) > 0
    ) {
      if (childIndex === 0) {
        return parentModel.left_values?.length === 1
          ? parentModel.left_values[0]!
          : "Matches";
      }
      return "Other";
    }

    const op = parentModel.operator || "<=";
    const invOp = op === "<=" ? ">" : op === "<" ? ">=" : ">";
    const thr = formatThreshold(parentModel.threshold);
    if (thr) return `${childIndex === 0 ? op : invOp} ${thr}`;
    return childIndex === 0 ? "Lower" : "Higher";
  }

  return (
    parentStep?.result ||
    parentStep?.branch ||
    (parentStep?.direction === "left"
      ? "Left"
      : parentStep?.direction === "right"
        ? "Right"
        : "")
  );
}

function formatEffectLabel(effect?: string): string | null {
  if (!effect) return null;
  const normalized = effect.toLowerCase();
  if (normalized === "raised") return "Raised priority";
  if (normalized === "lowered") return "Lowered priority";
  if (normalized === "neutral") return "Neutral split";
  if (normalized === "outcome") return "Final outcome";
  return effect;
}

function caseReason(decision: Props["decision"], steps: PathStep[], priority?: string) {
  if (!priority) return "Run the case analysis to see its assigned priority and the facts behind it.";
  const facts = decision?.features;
  const rules = steps
    .filter((s) => s.type !== "leaf")
    .map((s) => s.condition || stepLabel(s))
    .join(" ");
  const reasons: string[] = [];
  if (facts?.crime_type && /broad case type|crime type/i.test(rules)) {
    reasons.push(`The case was classified as ${facts.crime_type.toLowerCase()}.`);
  }
  if (facts?.severity && /severity|injury/i.test(rules)) {
    reasons.push(
      (
        {
          Major: "The evidence records a major injury.",
          Minor: "The evidence records a minor injury.",
          Fatal: "The evidence records a death.",
          "No Injury": "The case record lists no injury.",
        } as Record<string, string>
      )[facts.severity] || `The recorded severity was ${facts.severity.toLowerCase()}.`
    );
  }
  if (facts?.vulnerability && /vulnerab/i.test(rules)) {
    reasons.push(
      `The recorded vulnerability of the people involved was ${facts.vulnerability.toLowerCase()}.`
    );
  }
  if (facts?.influence && /influence|power imbalance/i.test(rules)) {
    reasons.push(`The recorded power imbalance was ${facts.influence.toLowerCase()}.`);
  }
  if (reasons.length) return reasons.join(" ");
  return (
    decision?.priority_justification ||
    decision?.rationale ||
    "This record has no saved explanation for its priority."
  );
}

// A node number is local to one model. Verify each branch and the final verdict
// before painting a saved trace onto either the live tree or its archived snapshot.
function followsTrace(root: TreeNode | null, steps: PathStep[], priority?: string) {
  if (!root || !steps.length) return false;
  let node: TreeNode | undefined = root;
  for (const [index, step] of steps.entries()) {
    if (!node || node.id !== step.node_id) return false;
    if (index === steps.length - 1) {
      return (
        node.type === "leaf" &&
        node.predicted_class === (step.result || step.branch || priority) &&
        (!priority || node.predicted_class === priority)
      );
    }
    if (node.type !== "decision") return false;
    const nextId = steps[index + 1]?.node_id;
    const children: TreeNode[] = node.children || [];
    node =
      step.direction === "left"
        ? children[0]
        : step.direction === "right"
          ? children[1]
          : children.find((child) => child.id === nextId);
  }
  return false;
}

function AnimatedConnection({
  curve,
  delay,
  duration,
  replayKey,
}: {
  curve: string;
  delay: number;
  duration: number;
  replayKey: string;
}) {
  const trailRef = useRef<SVGPathElement>(null);
  const sparkRef = useRef<SVGCircleElement>(null);
  const [pathLen, setPathLen] = useState(0);

  useLayoutEffect(() => {
    const trailEl = trailRef.current;
    const sparkEl = sparkRef.current;
    if (!trailEl) return;

    const totalLen = Math.max(1, trailEl.getTotalLength());
    setPathLen(totalLen);

    if (!sparkEl) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      sparkEl.style.opacity = "0";
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const safeDuration = Math.max(1, duration);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      if (elapsed < delay) {
        sparkEl.style.opacity = "0";
        rafId = requestAnimationFrame(tick);
        return;
      }
      const progress = (elapsed - delay) / safeDuration;
      if (progress <= 1) {
        const pt = trailEl.getPointAtLength(progress * totalLen);
        sparkEl.setAttribute("cx", pt.x.toFixed(2));
        sparkEl.setAttribute("cy", pt.y.toFixed(2));
        sparkEl.style.opacity = "1";
        rafId = requestAnimationFrame(tick);
        return;
      }
      sparkEl.style.opacity = "0";
    };

    sparkEl.style.opacity = "0";
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [curve, delay, duration, replayKey]);

  return (
    <g
      className="graph-connection"
      style={
        {
          "--depart": `${delay}ms`,
          "--travel-time": `${duration}ms`,
        } as CSSProperties
      }
    >
      <path d={curve} className="graph-track" />
      <path
        ref={trailRef}
        d={curve}
        data-case-route="true"
        className="graph-trail"
        style={
          {
            "--path-len": pathLen > 0 ? pathLen : 1000,
          } as CSSProperties
        }
      />
      <circle ref={sparkRef} r={5.5} className="graph-spark" style={{ opacity: 0 }} />
    </g>
  );
}

export function DecisionTreeTab({
  treeData,
  isLoading,
  caseTitle,
  activePriority,
  decision,
  activePathSteps,
  isImmersive,
  onToggleImmersive,
}: Props) {
  const [mode, setMode] = useState<"path" | "all">("all");
  const matchingTree = useMemo(
    () =>
      [treeData, archivedTree as TreeNode].find((tree) =>
        followsTrace(tree, activePathSteps, activePriority)
      ),
    [treeData, activePathSteps, activePriority]
  );
  const fullTree = matchingTree || treeData || (archivedTree as TreeNode);
  const traceMatchesFullTree = useMemo(
    () => followsTrace(fullTree, activePathSteps, activePriority),
    [fullTree, activePathSteps, activePriority]
  );
  const hasRoute = activePathSteps.length > 0;
  const path = hasRoute && mode === "path";
  const traceById = useMemo(
    () => new Map(activePathSteps.map((step) => [step.node_id, step])),
    [activePathSteps]
  );
  const [selected, setSelected] = useState<number | null>(null);
  const [replay, setReplay] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [availableWidth, setAvailableWidth] = useState(640);
  const [viewportDims, setViewportDims] = useState({ w: 800, h: 460 });
  const focusModeRef = useRef<"overview" | "route" | "manual">("route");
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== "undefined"
      ? Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      : false
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const hasVisibleTraceInitial = traceMatchesFullTree && hasRoute;
  const [is3DActive, setIs3DActive] = useState(
    () => !prefersReducedMotion && hasVisibleTraceInitial
  );
  const [is3DPlaying, setIs3DPlaying] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [skip3DNonce, setSkip3DNonce] = useState(0);
  const [jumpStep, setJumpStep] = useState<number | null>(null);
  const [seekNonce, setSeekNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudState, setHudState] = useState<PlaybackHudState>({
    phase: "scene1_reveal",
    evalStage: "reveal",
    stepIndex: 0,
    totalSteps: Math.max(1, activePathSteps.length),
    ruleLabel: activePathSteps[0]?.condition || "Initializing root rule",
    thoughtTitle: "Inspecting Root Case Rule",
    thoughtReason: "Preparing the case decision trace across the CART tree.",
    featureBadge: "CART Trace",
    progress: 0,
    isComplete: false,
  });

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      setAvailableWidth(el.clientWidth);
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setViewportDims({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const count = Math.max(1, activePathSteps.length);
  const pathGap = 32;
  const treeColumnGap = 68;
  const nodeWidth = path
    ? Math.max(112, Math.min(196, (availableWidth - 32 - pathGap * (count - 1)) / count))
    : 212;
  const nodeHeight = path ? 156 : 82;

  const graph = useMemo(() => {
    const nodes: GraphNode[] = [];
    if (path) {
      activePathSteps.forEach((step, i) => {
        const n: GraphNode = {
          id: step.node_id,
          x: i * (nodeWidth + pathGap),
          y: 0,
          step,
          label: stepLabel(step),
          caption:
            step.type === "leaf"
              ? "Case priority"
              : `Check ${i + 1} · ${step.result || step.branch || "Evaluated"}`,
        };
        if (i) {
          n.parent = nodes[i - 1]!;
          const prevStep = activePathSteps[i - 1];
          n.childIndex = prevStep?.direction === "right" ? 1 : 0;
        }
        nodes.push(n);
      });
    } else if (fullTree) {
      // Lay out each subtree independently. Its shape stays fixed across cases and zoom levels.
      function place(
        model: TreeNode,
        depth: number,
        parent?: GraphNode,
        childIndex?: 0 | 1
      ): GraphNode[] {
        const formatted = formatModelNode(model);
        const n: GraphNode = {
          id: model.id,
          x: depth * (nodeWidth + treeColumnGap),
          y: 0,
          model,
          label: formatted.label,
          caption: formatted.caption,
        };
        if (parent) n.parent = parent;
        if (childIndex !== undefined) n.childIndex = childIndex;
        const step = traceById.get(model.id);
        if (traceMatchesFullTree && step) {
          n.step = step;
          n.label = stepLabel(step);
          n.caption =
            step.type === "leaf"
              ? "Assigned priority"
              : `Case path · ${step.result || step.branch || "Evaluated"}`;
        }
        const children = model.children || [];
        const upper = children[0] ? place(children[0], depth + 1, n, 0) : [];
        const lower = children[1] ? place(children[1], depth + 1, n, 1) : [];
        if (upper.length && lower.length) {
          const bottom = new Map<number, number>();
          for (const child of upper) {
            bottom.set(child.x, Math.max(bottom.get(child.x) ?? -Infinity, child.y));
          }
          let separation = 0;
          for (const child of lower) {
            const edge = bottom.get(child.x);
            if (edge !== undefined) {
              separation = Math.max(separation, edge - child.y + nodeHeight + 18);
            }
          }
          for (const child of upper) child.y -= separation / 2;
          for (const child of lower) child.y += separation / 2;
        }
        return [n, ...upper, ...lower];
      }
      nodes.push(...place(fullTree, 0));
      const top = Math.min(...nodes.map((n) => n.y));
      for (const n of nodes) n.y -= top;
    }
    return {
      nodes,
      width: Math.max(0, ...nodes.map((n) => n.x)) + nodeWidth,
      height: Math.max(0, ...nodes.map((n) => n.y)) + nodeHeight,
    };
  }, [path, activePathSteps, fullTree, traceMatchesFullTree, traceById, nodeWidth, nodeHeight]);

  const fit = useCallback(
    (overview = !path, minScaleOverride?: number) => {
      const el = viewport.current;
      if (!el || !graph.nodes.length) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      focusModeRef.current = overview ? "overview" : "route";
      const focus = overview ? [] : graph.nodes.filter((n) => n.step);
      const left = focus.length ? Math.min(...focus.map((n) => n.x)) : 0;
      const top = focus.length ? Math.min(...focus.map((n) => n.y)) : 0;
      const width = Math.max(
        1,
        focus.length ? Math.max(...focus.map((n) => n.x)) + nodeWidth - left : graph.width
      );
      const height = Math.max(
        1,
        focus.length ? Math.max(...focus.map((n) => n.y)) + nodeHeight - top : graph.height
      );
      const rawScale = Math.min((w - 36) / width, (h - 36) / height);
      const floor = minScaleOverride ?? (!overview && focus.length ? 0.92 : 0.22);
      const ceil = !overview && focus.length ? 1.35 : 1.15;
      const scale = Math.max(floor, Math.min(ceil, rawScale));
      const scaledW = width * scale;
      const scaledH = height * scale;
      setView({
        scale,
        x: (scaledW <= w - 36 ? (w - scaledW) / 2 : 20) - left * scale,
        y: (scaledH <= h - 36 ? (h - scaledH) / 2 : 20) - top * scale,
      });
    },
    [graph, path, nodeWidth, nodeHeight]
  );

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const initialOverview = !(traceMatchesFullTree && hasRoute) && !path;
    fit(initialOverview);
    const observer = new ResizeObserver(() => {
      const nw = el.clientWidth;
      const nh = el.clientHeight;
      if (Math.abs(nw - lastSizeRef.current.w) < 6 && Math.abs(nh - lastSizeRef.current.h) < 6) {
        return;
      }
      lastSizeRef.current = { w: nw, h: nh };
      if (focusModeRef.current !== "manual") {
        fit(focusModeRef.current === "overview");
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit, path, traceMatchesFullTree, hasRoute]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const points = new Map<number, Point>();
    let moved = false;
    function point(e: MouseEvent): Point {
      const box = el!.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      focusModeRef.current = "manual";
      const anchor = point(e);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el!.clientHeight : 1);
      setView((v) => zoomAt(v, Math.exp(-Math.max(-240, Math.min(240, delta)) * 0.0025), anchor));
    }
    function down(e: PointerEvent) {
      if (e.button !== 0) return;
      if (!points.size) moved = false;
      points.set(e.pointerId, point(e));
      (e.target as Element).setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
      const old = points.get(e.pointerId);
      if (!old) return;
      const next = point(e);
      if (!moved && Math.hypot(next.x - old.x, next.y - old.y) < 3) return;
      moved = true;
      points.set(e.pointerId, next);
      const other = [...points].find(([id]) => id !== e.pointerId)?.[1];
      if (!other) {
        focusModeRef.current = "manual";
        setView((v) => ({ ...v, x: v.x + next.x - old.x, y: v.y + next.y - old.y }));
        return;
      }
      const middle = (p: Point) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
      const ratio =
        Math.hypot(next.x - other.x, next.y - other.y) /
        Math.max(1, Math.hypot(old.x - other.x, old.y - other.y));
      setView((v) => zoomAt(v, ratio, middle(old), middle(next)));
    }
    function release(e: PointerEvent) {
      points.delete(e.pointerId);
    }
    function click(e: MouseEvent) {
      if (moved && e.detail) {
        e.stopPropagation();
        moved = false;
      }
    }
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("lostpointercapture", release);
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("click", click, true);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("lostpointercapture", release);
      el.removeEventListener("pointerup", release);
      el.removeEventListener("pointercancel", release);
      el.removeEventListener("click", click, true);
    };
  }, []);

  // Each arrival lights its station/node before the next connection starts to draw.
  const travelMs = Math.min(500, 3000 / Math.max(1, count - 1));
  const startMs = 150;
  const worldKey = `${path ? "path" : "all"}-${replay}-${caseTitle || ""}-${activePathSteps
    .map((s) => s.node_id)
    .join(",")}`;
  const hasVisibleTrace = path ? hasRoute : traceMatchesFullTree && hasRoute;
  const inspect =
    graph.nodes.find((n) => n.id === selected) ||
    graph.nodes.find((n) => n.step) ||
    graph.nodes[0];

  function zoom(factor: number) {
    focusModeRef.current = "manual";
    const el = viewport.current;
    if (el) setView((v) => zoomAt(v, factor, { x: el.clientWidth / 2, y: el.clientHeight / 2 }));
  }

  function resetReadableZoom() {
    fit(false, 1.05);
  }

  const classCounts = inspect?.model?.class_counts;
  const totalClassCount = classCounts
    ? Object.values(classCounts).reduce((sum, v) => sum + (Number(v) || 0), 0)
    : 0;
  const inspectEffect = formatEffectLabel(inspect?.step?.effect || inspect?.step?.impact);

  const edges = useMemo<(TreeGraphEdgeInput & { d: string })[]>(
    () =>
      graph.nodes
        .filter((n) => n.parent)
        .map((n) => {
          const p = n.parent!;
          const x = p.x + (path ? nodeWidth / 2 : nodeWidth);
          const endX = n.x + (path ? nodeWidth / 2 : 0);
          const y = p.y + (path ? 24 : nodeHeight / 2);
          const endY = n.y + (path ? 24 : nodeHeight / 2);
          const mid = (x + endX) / 2;
          const midY = (y + endY) / 2;
          const d = `M${x} ${y} C${mid} ${y},${mid} ${endY},${endX} ${endY}`;
          const isRouteEdge = Boolean(n.step && p.step);
          const stepIndex = isRouteEdge ? activePathSteps.indexOf(n.step!) : -1;
          const ruleLabel = branchEdgeLabel(p.model, n.childIndex, p.step);
          return {
            id: n.id,
            parentId: p.id,
            childIndex: n.childIndex ?? 0,
            x1: x,
            y1: y,
            cx1: mid,
            cy1: y,
            cx2: mid,
            cy2: endY,
            x2: endX,
            y2: endY,
            d,
            midX: mid,
            midY,
            isRouteEdge,
            stepIndex,
            ruleLabel,
          };
        }),
    [graph.nodes, path, nodeWidth, nodeHeight, activePathSteps]
  );

  // Target 2D view used for Scene 5 exact pixel convergence
  const target2DView = useMemo<TwoDViewTarget>(() => {
    if (!graph.nodes.length) return { x: 0, y: 0, scale: 1 };
    const w = Math.max(320, viewportDims.w);
    const h = Math.max(320, viewportDims.h);
    const overview = !hasVisibleTrace;
    const focus = overview ? [] : graph.nodes.filter((n) => n.step);
    const left = focus.length ? Math.min(...focus.map((n) => n.x)) : 0;
    const top = focus.length ? Math.min(...focus.map((n) => n.y)) : 0;
    const width = Math.max(
      1,
      focus.length ? Math.max(...focus.map((n) => n.x)) + nodeWidth - left : graph.width
    );
    const height = Math.max(
      1,
      focus.length ? Math.max(...focus.map((n) => n.y)) + nodeHeight - top : graph.height
    );
    const rawScale = Math.min((w - 36) / width, (h - 36) / height);
    const floor = !overview && focus.length ? 0.92 : 0.22;
    const ceil = !overview && focus.length ? 1.35 : 1.15;
    const scale = Math.max(floor, Math.min(ceil, rawScale));
    const scaledW = width * scale;
    const scaledH = height * scale;
    return {
      scale,
      x: (scaledW <= w - 36 ? (w - scaledW) / 2 : 20) - left * scale,
      y: (scaledH <= h - 36 ? (h - scaledH) / 2 : 20) - top * scale,
    };
  }, [graph, viewportDims, hasVisibleTrace, nodeWidth, nodeHeight]);

  const launchFullTree3D = useCallback(() => {
    setMode("all");
    setSelected(null);
    if (!prefersReducedMotion && traceMatchesFullTree && hasRoute) {
      setIs3DActive(true);
      setIs3DPlaying(true);
      setJumpStep(null);
      setReplay((r) => r + 1);
    } else {
      setIs3DActive(false);
    }
  }, [prefersReducedMotion, traceMatchesFullTree, hasRoute]);

  const handle3DHudUpdate = useCallback(
    (hud: PlaybackHudState) => {
      setHudState(hud);
      // Pre-align underlying 2D tree view smoothly right as Scene 5 flattening begins
      if (hud.phase === "scene5_flatten") {
        focusModeRef.current = "route";
        setView(target2DView);
      }
      if (hud.phase === "scene2_evaluate" || hud.phase === "scene4_terminal") {
        const step = activePathSteps[hud.stepIndex];
        if (step) setSelected(step.node_id);
      }
    },
    [target2DView, activePathSteps]
  );

  const handle3DCompleteTo2D = useCallback((matchedView: TwoDViewTarget) => {
    focusModeRef.current = "route";
    setView(matchedView);
    setIs3DActive(false);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const totalRouteSteps = activePathSteps.length;
  const activeRouteIndex = useMemo(() => {
    if (!totalRouteSteps) return 0;
    if (!path && hasVisibleTrace && is3DActive && !prefersReducedMotion) {
      return Math.max(0, Math.min(totalRouteSteps - 1, hudState.stepIndex));
    }
    const selIdx = activePathSteps.findIndex((s) => s.node_id === inspect?.id);
    return selIdx >= 0 ? selIdx : 0;
  }, [totalRouteSteps, path, hasVisibleTrace, is3DActive, prefersReducedMotion, hudState.stepIndex, activePathSteps, inspect?.id]);

  const seekToDecision = useCallback(
    (stepIdx: number) => {
      if (!activePathSteps.length) return;
      const clamped = Math.max(0, Math.min(activePathSteps.length - 1, stepIdx));
      const targetStep = activePathSteps[clamped];
      if (targetStep) setSelected(targetStep.node_id);
      if (!path && traceMatchesFullTree && is3DActive && !prefersReducedMotion) {
        setJumpStep(clamped);
        setSeekNonce((n) => n + 1);
      } else if (!path && traceMatchesFullTree) {
        setJumpStep(clamped);
        setSeekNonce((n) => n + 1);
        setHudState((prev) => ({
          ...prev,
          stepIndex: clamped,
          progress: activePathSteps.length > 1 ? clamped / (activePathSteps.length - 1) : 1,
        }));
      }
    },
    [activePathSteps, path, traceMatchesFullTree, is3DActive, prefersReducedMotion]
  );

  const stageLabelForPanel = (stage: PlaybackHudState["evalStage"]): string => {
    switch (stage) {
      case "reveal":
        return "Overview";
      case "inspect":
        return "Inspecting Rule";
      case "reject":
        return "Rejected Branch";
      case "accept":
        return "Selected Branch";
      case "walk":
        return "Traversing";
      case "terminal":
        return "Final Outcome";
      default:
        return "2D View";
    }
  };

  // Derive synchronized Explainability Panel fields from live 3D HUD or selected 2D node
  const isShowing3DHud = !path && hasVisibleTrace && is3DActive && !prefersReducedMotion;
  const activePanelStep = activePathSteps[activeRouteIndex] ?? inspect?.step;
  const panelIsLeaf = activePanelStep?.type === "leaf" || (!activePanelStep && inspect?.model?.type === "leaf");
  const panelDirection = activePanelStep?.direction === "right" ? "right" : activePanelStep?.direction === "left" ? "left" : null;
  const panelOtherDirection = panelDirection === "left" ? "right" : panelDirection === "right" ? "left" : null;
  const panelFeatureName =
    (isShowing3DHud ? hudState.featureName : undefined) ||
    activePanelStep?.feature_clean ||
    activePanelStep?.feature?.replace(/_/g, " ") ||
    inspect?.caption ||
    "Model node";
  const panelConditionText =
    (isShowing3DHud ? hudState.conditionText : undefined) ||
    (activePanelStep ? stepLabel(activePanelStep) : inspect?.label || "Select a node");
  const panelCaseValue =
    (isShowing3DHud ? hudState.caseFeatureValue : undefined) ||
    activePanelStep?.case_value ||
    activePanelStep?.value_display ||
    "";
  const panelSelectedLabel =
    (isShowing3DHud ? hudState.selectedBranchLabel : undefined) ||
    activePanelStep?.result ||
    activePanelStep?.branch ||
    (panelDirection === "left" ? "No / ≤ threshold" : panelDirection === "right" ? "Yes / > threshold" : "Selected");
  const panelRejectedLabel =
    (isShowing3DHud ? hudState.rejectedBranchLabel : undefined) ||
    (panelOtherDirection === "left" ? "No / ≤ threshold" : panelOtherDirection === "right" ? "Yes / > threshold" : "Alternative");
  const panelSelectedPriority =
    (isShowing3DHud ? hudState.selectedBranchPriority : undefined) ||
    (panelDirection && activePanelStep?.branch_priorities ? activePanelStep.branch_priorities[panelDirection] : undefined);
  const panelRejectedPriority =
    (isShowing3DHud ? hudState.rejectedBranchPriority : undefined) ||
    (panelOtherDirection && activePanelStep?.branch_priorities ? activePanelStep.branch_priorities[panelOtherDirection] : undefined);
  const panelReasonText =
    isShowing3DHud && hudState.thoughtReason
      ? hudState.thoughtReason
      : activePanelStep?.counterfactual_note ||
        activePanelStep?.counterfactual ||
        (activePanelStep
          ? `Case fact matched the '${panelSelectedLabel}' branch.`
          : inspect?.model
            ? `${inspect.model.samples} training samples reached this node.`
            : "Inspect any node along the tree to see its exact rule and sample split.");
  const panelCounterfactual =
    activePanelStep?.counterfactual_note || activePanelStep?.counterfactual || "";
  const panelLeafPriority =
    (panelIsLeaf
      ? activePanelStep?.result || activePanelStep?.branch || inspect?.model?.predicted_class || activePriority
      : undefined) || undefined;

  return (
    <section className="decision-explorer" data-immersive={isImmersive ? "true" : "false"}>
      {/* Zone 1: Compact Header & View Selector */}
      <header className="decision-zone-header">
        <div className="decision-header-copy">
          <div className="decision-verdict">
            <h2>Decision Tree Analysis</h2>
            {activePriority && (
              <Badge
                label={`${activePriority} priority`}
                variant={priorityBadgeVariant(activePriority)}
              />
            )}
          </div>
          <p className="decision-header-rationale">
            {caseReason(decision, activePathSteps, activePriority)}
          </p>
          {!hasRoute && activePriority && (
            <small className="decision-missing-note">
              Individual decision steps were not saved for this case.
            </small>
          )}
        </div>

        <div className="decision-view-selector" role="group" aria-label="Decision tree view mode">
          <button
            type="button"
            aria-pressed={!path}
            onClick={() => {
              setMode("all");
              setIs3DActive(false);
            }}
          >
            Full model tree
          </button>
          {hasRoute && (
            <button
              type="button"
              aria-pressed={path}
              onClick={() => {
                setIs3DActive(false);
                setMode("path");
                setSelected(null);
              }}
            >
              Case graph
            </button>
          )}
          {!path && hasVisibleTrace && !prefersReducedMotion && (
            <button
              type="button"
              aria-pressed={is3DActive}
              onClick={() => {
                if (is3DActive) {
                  setIs3DActive(false);
                } else {
                  launchFullTree3D();
                }
              }}
              title={is3DActive ? "Switch to interactive 2D tree" : "Launch cinematic 3D decision walkthrough"}
            >
              {is3DActive ? "2D View" : "3D Tour"}
            </button>
          )}
          {onToggleImmersive && (
            <button
              type="button"
              aria-pressed={Boolean(isImmersive)}
              onClick={onToggleImmersive}
              title={isImmersive ? "Exit immersive workspace (Esc)" : "Expand tree workspace"}
            >
              {isImmersive ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              {isImmersive ? "Exit immersive" : "Immersive"}
            </button>
          )}
        </div>
      </header>

      {hasRoute && !matchingTree && !isLoading && (
        <div className="decision-notice" role="status">
          The saved trace for this case belongs to a previous model snapshot. Explore the Full model
          tree freely, or switch to Case graph to step through the recorded path.
        </div>
      )}

      {/* Zones 2 & 3: Primary Visualization Canvas + Dedicated Rule Evaluation Panel */}
      <div className="decision-workspace-grid">
        <div className="decision-canvas-col">
          <div
            ref={viewport}
            className="decision-viewport"
            aria-label={path ? "Saved case decision path" : "Full decision tree"}
          >
            {!graph.nodes.length && (
              <p className="decision-empty-msg">
                {isLoading ? "Loading the tree…" : "Tree unavailable."}
              </p>
            )}
            <div
              key={worldKey}
              className="decision-world"
              data-path-graph={path}
              data-has-trace={hasVisibleTrace}
              style={{
                width: graph.width,
                height: graph.height,
                transform: `translate(${view.x}px,${view.y}px) scale(${view.scale})`,
              }}
            >
              <svg width={graph.width} height={graph.height} aria-hidden="true">
                {edges.map((edge) =>
                  edge.isRouteEdge && edge.stepIndex > 0 ? (
                    <AnimatedConnection
                      key={edge.id}
                      curve={edge.d}
                      delay={startMs + (edge.stepIndex - 1) * travelMs}
                      duration={travelMs}
                      replayKey={worldKey}
                    />
                  ) : (
                    <path key={edge.id} data-case-route="false" d={edge.d} />
                  )
                )}
              </svg>

              {edges.map(
                (edge) =>
                  edge.ruleLabel && (
                    <span
                      key={`pill-${edge.id}`}
                      className="branch-rule-pill"
                      data-case-route={edge.isRouteEdge}
                      style={{ left: edge.midX, top: edge.midY }}
                      aria-hidden="true"
                    >
                      {edge.ruleLabel}
                    </span>
                  )
              )}

              {graph.nodes.map((n) => {
                const stepIdx = n.step ? activePathSteps.indexOf(n.step) : -1;
                const arrivalDelay = stepIdx >= 0 ? startMs + stepIdx * travelMs : 0;
                const nodePriority = (
                  n.step?.type === "leaf" ? n.step.result || n.step.branch : n.model?.predicted_class
                )?.toLowerCase();
                return (
                  <button
                    key={n.id}
                    type="button"
                    className="decision-node"
                    data-case-route={Boolean(n.step)}
                    aria-pressed={inspect?.id === n.id}
                    title={n.label}
                    style={
                      {
                        left: n.x,
                        top: n.y,
                        width: nodeWidth,
                        height: nodeHeight,
                        "--arrival": `${arrivalDelay}ms`,
                      } as CSSProperties
                    }
                    data-priority={nodePriority}
                    onClick={() => setSelected(n.id)}
                  >
                    {path && n.step && (
                      <span aria-hidden="true" className="graph-station">
                        {n.step.type === "leaf" ? "✓" : stepIdx + 1}
                      </span>
                    )}
                    <small>
                      {path ? (n.step?.type === "leaf" ? "Outcome" : n.step?.result || n.step?.branch) : n.caption}
                    </small>
                    <strong>{n.label}</strong>
                    {!path && n.model && (
                      <small className="decision-node-meta">
                        {n.model.samples} {n.model.samples === 1 ? "sample" : "samples"}
                        {n.model.predicted_class ? ` · ${n.model.predicted_class}` : ""}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>

            {!path && hasVisibleTrace && is3DActive && !prefersReducedMotion && (
              <Suspense fallback={null}>
                <Tree3DViewport
                  nodes={graph.nodes}
                  edges={edges}
                  activePathSteps={activePathSteps}
                  nodeWidth={nodeWidth}
                  nodeHeight={nodeHeight}
                  activePriority={activePriority}
                  isPlaying={is3DPlaying}
                  speed={playbackSpeed}
                  replayNonce={replay}
                  skipNonce={skip3DNonce}
                  jumpToStep={jumpStep}
                  seekNonce={seekNonce}
                  target2DView={target2DView}
                  onHudUpdate={handle3DHudUpdate}
                  onCompleteTo2D={handle3DCompleteTo2D}
                  onFallbackTo2D={() => setIs3DActive(false)}
                />
              </Suspense>
            )}

            {/* Floating Camera Controls (bottom-right inside canvas) */}
            <div className="decision-camera-controls" role="toolbar" aria-label="Camera controls">
              <button
                type="button"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => {
                  if (is3DActive) setIs3DActive(false);
                  zoom(1 / 1.3);
                }}
              >
                <Minus size={14} />
              </button>
              <button
                type="button"
                className="decision-zoom-reset"
                onClick={() => {
                  if (is3DActive) setIs3DActive(false);
                  resetReadableZoom();
                }}
                title="Click to reset zoom to readable 105%"
                aria-label={`Zoom ${Math.round(view.scale * 100)} percent. Click to reset.`}
              >
                {Math.round(view.scale * 100)}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => {
                  if (is3DActive) setIs3DActive(false);
                  zoom(1.3);
                }}
              >
                <Plus size={14} />
              </button>
              <span className="decision-cam-sep" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  setIs3DActive(false);
                  fit(true);
                }}
                title={path ? "Fit entire case path" : "Fit full model tree"}
                aria-label={path ? "Fit path" : "Fit tree"}
              >
                <Maximize2 size={14} />
                <span className="decision-cam-label">{path ? "Fit path" : "Fit tree"}</span>
              </button>
              {!path && hasVisibleTrace && (
                <button
                  type="button"
                  onClick={() => {
                    setIs3DActive(false);
                    fit(false, 1.0);
                  }}
                  title="Focus active decision route"
                  aria-label="Focus route"
                >
                  <Crosshair size={14} />
                  <span className="decision-cam-label">Focus route</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen viewport"}
                title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
              >
                {isFullscreen ? <Minimize size={14} /> : <Maximize size={14} />}
              </button>
            </div>
          </div>

          <div className="decision-legend" aria-label="Decision tree legend">
            <span className="decision-legend-item">
              <i className="decision-swatch" data-priority="high" /> High leaf
            </span>
            <span className="decision-legend-item">
              <i className="decision-swatch" data-priority="medium" /> Medium leaf
            </span>
            <span className="decision-legend-item">
              <i className="decision-swatch" data-priority="low" /> Low leaf
            </span>
            {hasVisibleTrace && (
              <span className="decision-legend-item">
                <i className="decision-swatch" data-route="true" /> Selected route
              </span>
            )}
            <span className="decision-legend-item decision-legend-hint">
              {path ? "Drag to pan · Scroll to zoom" : "Upper: No / ≤ · Lower: Yes / > · Drag to pan"}
            </span>
          </div>
        </div>

        {/* Zone 3: Dedicated Rule Evaluation & Explainability Panel */}
        <aside className="decision-explain-panel" aria-label="Rule evaluation and explanation">
          <div className="decision-explain-top">
            <div className="decision-explain-meta">
              <span className="decision-step-badge">
                {totalRouteSteps > 0
                  ? `Decision ${Math.min(totalRouteSteps, activeRouteIndex + 1)} / ${totalRouteSteps}`
                  : inspect
                    ? `Node ${inspect.id}`
                    : "Overview"}
              </span>
              {isShowing3DHud ? (
                <span className="decision-stage-pill" data-stage={hudState.evalStage}>
                  {stageLabelForPanel(hudState.evalStage)}
                </span>
              ) : inspectEffect ? (
                <span
                  className="decision-effect-pill"
                  data-effect={(inspect?.step?.effect || inspect?.step?.impact || "").toLowerCase()}
                >
                  {inspectEffect}
                </span>
              ) : null}
            </div>

            <h3 className="decision-explain-title">
              {panelIsLeaf
                ? `${panelLeafPriority || "Final"} Priority Outcome`
                : panelFeatureName}
            </h3>
            <p className="decision-explain-rule">{panelConditionText}</p>
          </div>

          {(panelCaseValue || activePanelStep?.condition) && (
            <div className="decision-explain-kv">
              {panelCaseValue && (
                <div className="decision-kv-row">
                  <span>Case value</span>
                  <strong>{panelCaseValue}</strong>
                </div>
              )}
              {!panelIsLeaf && (
                <div className="decision-kv-row">
                  <span>Rule condition</span>
                  <strong>{panelConditionText}</strong>
                </div>
              )}
              {inspect?.model && (
                <div className="decision-kv-row">
                  <span>Training samples</span>
                  <strong>{inspect.model.samples}</strong>
                </div>
              )}
            </div>
          )}

          {!panelIsLeaf && activePanelStep && (
            <div className="decision-branches-stack">
              <div
                className="decision-branch-card"
                data-state="selected"
                data-active={isShowing3DHud && (hudState.evalStage === "accept" || hudState.evalStage === "walk") ? "true" : "false"}
              >
                <div className="decision-branch-head">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>Selected branch</span>
                  {panelSelectedPriority && (
                    <em data-priority={panelSelectedPriority.toLowerCase()}>
                      {panelSelectedPriority}
                    </em>
                  )}
                </div>
                <strong>{panelSelectedLabel}</strong>
                <p>Matches the extracted case value for this rule.</p>
              </div>

              <div
                className="decision-branch-card"
                data-state="rejected"
                data-active={isShowing3DHud && hudState.evalStage === "reject" ? "true" : "false"}
              >
                <div className="decision-branch-head">
                  <XCircle size={15} aria-hidden="true" />
                  <span>Rejected branch</span>
                  {panelRejectedPriority && (
                    <em data-priority={panelRejectedPriority.toLowerCase()}>
                      {panelRejectedPriority}
                    </em>
                  )}
                </div>
                <strong>{panelRejectedLabel}</strong>
                <p>Did not match the evaluated condition for this case.</p>
              </div>
            </div>
          )}

          <div className="decision-explain-body">
            <span className="decision-explain-label">
              {panelIsLeaf ? "Priority rationale" : "Evaluation note"}
            </span>
            <p>{panelReasonText}</p>
            {panelCounterfactual && panelCounterfactual !== panelReasonText && (
              <p className="decision-counterfactual">{panelCounterfactual}</p>
            )}
          </div>

          {inspect?.model && classCounts && (
            <div className="decision-counts-wrap">
              <span className="decision-explain-label">Sample distribution at node</span>
              <div className="decision-counts-badges">
                {(["High", "Medium", "Low"] as const).map((cls) => (
                  <span key={cls} className="decision-count-pill" data-priority={cls.toLowerCase()}>
                    {cls}: {classCounts[cls] ?? 0}
                  </span>
                ))}
              </div>
              {totalClassCount > 0 && (
                <div className="decision-dist-bar" aria-label="Class sample distribution">
                  {(["High", "Medium", "Low"] as const).map((cls) => {
                    const val = Number(classCounts[cls] ?? 0);
                    if (!val) return null;
                    return (
                      <span
                        key={cls}
                        data-priority={cls.toLowerCase()}
                        style={{ width: `${(val / totalClassCount) * 100}%` }}
                        title={`${cls}: ${val} / ${totalClassCount}`}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Zone 4: Interactive Playback Timeline & Controls */}
      {hasRoute && (
        <footer className="decision-timeline-bar" aria-label="Decision route playback timeline">
          <div className="decision-playback-controls">
            <button
              type="button"
              disabled={activeRouteIndex <= 0}
              onClick={() => seekToDecision(activeRouteIndex - 1)}
              aria-label="Previous decision"
              title="Previous decision"
            >
              <ChevronLeft size={15} />
              <span>Prev</span>
            </button>

            {!path && hasVisibleTrace && !prefersReducedMotion ? (
              <button
                type="button"
                className="decision-play-btn"
                aria-pressed={is3DActive && is3DPlaying}
                onClick={() => {
                  if (!is3DActive) {
                    launchFullTree3D();
                  } else {
                    setIs3DPlaying((p) => !p);
                  }
                }}
              >
                {is3DActive && is3DPlaying ? <Pause size={15} /> : <Play size={15} />}
                <span>{is3DActive ? (is3DPlaying ? "Pause" : "Resume") : "Play 3D"}</span>
              </button>
            ) : null}

            <button
              type="button"
              disabled={activeRouteIndex >= totalRouteSteps - 1}
              onClick={() => seekToDecision(activeRouteIndex + 1)}
              aria-label="Next decision"
              title="Next decision"
            >
              <span>Next</span>
              <ChevronRight size={15} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (!path && !prefersReducedMotion && traceMatchesFullTree) {
                  launchFullTree3D();
                } else {
                  setReplay((r) => r + 1);
                  setSelected(activePathSteps[0]?.node_id ?? null);
                }
              }}
              title="Replay decision trace"
            >
              <RotateCcw size={14} />
              <span>Replay</span>
            </button>
          </div>

          <div className="decision-timeline-track" role="tablist" aria-label="Decision steps">
            <span className="decision-timeline-rail" aria-hidden="true">
              <span
                className="decision-timeline-fill"
                style={{
                  width: `${
                    isShowing3DHud
                      ? Math.round(hudState.progress * 100)
                      : totalRouteSteps > 1
                        ? Math.round((activeRouteIndex / (totalRouteSteps - 1)) * 100)
                        : 100
                  }%`,
                }}
              />
            </span>
            {activePathSteps.map((step, idx) => {
              const isLeaf = step.type === "leaf";
              const isActive = idx === activeRouteIndex;
              const isCompleted = idx < activeRouteIndex;
              const leafPrio = isLeaf ? (step.result || step.branch || activePriority || "").toLowerCase() : "";
              return (
                <button
                  key={`${step.node_id}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className="decision-timeline-marker"
                  data-state={isActive ? "active" : isCompleted ? "completed" : "upcoming"}
                  data-leaf={isLeaf ? "true" : "false"}
                  data-priority={leafPrio || undefined}
                  title={`Step ${idx + 1}: ${stepLabel(step)}`}
                  onClick={() => seekToDecision(idx)}
                >
                  <span className="decision-marker-dot" aria-hidden="true">
                    {isLeaf ? "★" : idx + 1}
                  </span>
                  <span className="decision-marker-label">
                    {isLeaf ? step.result || "Outcome" : step.feature_clean || `Rule ${idx + 1}`}
                  </span>
                </button>
              );
            })}
          </div>

          {!path && hasVisibleTrace && !prefersReducedMotion && (
            <div className="decision-playback-end">
              <button
                type="button"
                onClick={() =>
                  setPlaybackSpeed((s) => (s === 0.75 ? 1 : s === 1 ? 1.5 : s === 1.5 ? 2 : 0.75))
                }
                title="Cycle playback speed"
              >
                {playbackSpeed}x
              </button>
              {is3DActive && (
                <button
                  type="button"
                  onClick={() => setSkip3DNonce((n) => n + 1)}
                  title="Flatten 3D model smoothly into 2D tree"
                >
                  <FastForward size={14} />
                  <span>Skip to 2D</span>
                </button>
              )}
            </div>
          )}
        </footer>
      )}
    </section>
  );
}
