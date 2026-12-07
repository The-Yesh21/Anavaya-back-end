import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, Maximize2, RotateCcw } from "lucide-react";
import archivedTree from "../../../public/dashboard/api/tree.json";
import { Badge } from "@astryxdesign/core/Badge";
import { priorityBadgeVariant } from "../api";
import type { PathStep, TreeNode, WholeCaseAnalysis } from "../types";

interface Props {
  treeData: TreeNode | null;
  isLoading: boolean;
  caseTitle?: string | undefined;
  activePriority?: string | undefined;
  decision?: WholeCaseAnalysis | undefined;
  activePathSteps: PathStep[];
}

interface GraphNode {
  id: number;
  x: number;
  y: number;
  label: string;
  caption: string;
  parent?: GraphNode;
  step?: PathStep;
  model?: TreeNode;
}

const nodeWidth = 224;
const nodeHeight = 64;
type Point = { x: number; y: number };
type View = Point & { scale: number };

function zoomAt(view: View, factor: number, from: Point, to = from): View {
  const scale = Math.max(.12, Math.min(4, view.scale * factor));
  const ratio = scale / view.scale;
  return { scale, x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio };
}

function stepLabel(step: PathStep) {
  if (step.type === "leaf") return (step.result || step.branch || "") + " priority";
  const condition = step.condition || step.feature_clean || step.title || step.feature || "Decision rule";
  const match = condition.match(/^(Broad case type|Severity) is '([^']+)'$/i);
  if (!match) return condition;
  if (match[1]?.toLowerCase() === "broad case type") return `Was the case classified as ${match[2]?.toLowerCase()}?`;
  if (match[2] === "No Injury") return "Was no injury recorded?";
  return `Was the injury classified as ${match[2]?.toLowerCase()}?`;
}

function caseReason(decision: Props["decision"], steps: PathStep[], priority?: string) {
  if (!priority) return "Run the case analysis to see its assigned priority and the facts behind it.";
  const facts = decision?.features;
  const rules = steps.filter(s => s.type !== "leaf").map(s => s.condition || stepLabel(s)).join(" ");
  const reasons: string[] = [];
  if (facts?.crime_type && /broad case type|crime type/i.test(rules))
    reasons.push(`The case was classified as ${facts.crime_type.toLowerCase()}.`);
  if (facts?.severity && /severity|injury/i.test(rules))
    reasons.push(({ Major: "The evidence records a major injury.", Minor: "The evidence records a minor injury.", Fatal: "The evidence records a death.", "No Injury": "The case record lists no injury." })[facts.severity] || `The recorded severity was ${facts.severity.toLowerCase()}.`);
  if (facts?.vulnerability && /vulnerab/i.test(rules)) reasons.push(`The recorded vulnerability of the people involved was ${facts.vulnerability.toLowerCase()}.`);
  if (facts?.influence && /influence|power imbalance/i.test(rules)) reasons.push(`The recorded power imbalance was ${facts.influence.toLowerCase()}.`);
  if (reasons.length) return reasons.join(" ");
  return decision?.priority_justification || decision?.rationale || "This record has no saved explanation for its priority.";
}

// A node number is local to one model. Verify each branch and the final verdict
// before painting a saved trace onto either the live tree or its archived snapshot.
function followsTrace(root: TreeNode | null, steps: PathStep[], priority?: string) {
  if (!root || !steps.length) return false;
  let node: TreeNode | undefined = root;
  for (const [index, step] of steps.entries()) {
    if (!node || node.id !== step.node_id) return false;
    if (index === steps.length - 1) {
      return node.type === "leaf" && node.predicted_class === (step.result || step.branch || priority)
        && (!priority || node.predicted_class === priority);
    }
    if (node.type !== "decision") return false;
    const nextId = steps[index + 1]?.node_id;
    const children: TreeNode[] = node.children || [];
    node = step.direction === "left" ? children[0] : step.direction === "right" ? children[1]
      : children.find(child => child.id === nextId);
  }
  return false;
}

export function DecisionTreeTab({treeData, isLoading, caseTitle, activePriority, decision, activePathSteps}: Props) {
  const [mode, setMode] = useState<"path" | "all">("all");
  const matchingTree = useMemo(() => [treeData, archivedTree as TreeNode].find(tree =>
    followsTrace(tree, activePathSteps, activePriority)), [treeData, activePathSteps, activePriority]);
  const fullTree = matchingTree || treeData;
  const path = activePathSteps.length > 0 && (mode === "path" || !matchingTree);
  const traceById = useMemo(() => new Map(activePathSteps.map(step => [step.node_id, step])), [activePathSteps]);
  const [selected, setSelected] = useState<number | null>(null);
  const [replay, setReplay] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({x: 0, y: 0, scale: 1});
  const graph = useMemo(() => {
    const nodes: GraphNode[] = [];
    if (path) {
      activePathSteps.forEach((step, i) => {
        const n: GraphNode = { id: step.node_id, x: 0, y: i * 88, step, label: stepLabel(step),
          caption: step.type === "leaf" ? "Case priority" : `Check ${i + 1} · ${step.result || step.branch || "Evaluated"}` };
        if (i) n.parent = nodes[i - 1]!;
        nodes.push(n);
      });
    } else if (fullTree) {
      let leaf = 0;
      function place(model: TreeNode, depth: number, parent?: GraphNode): GraphNode {
        const n: GraphNode = { id: model.id, x: depth * 286, y: 0, model,
          label: model.type === "leaf" ? `${model.predicted_class} priority` : model.readable_condition || model.name,
          caption: model.type === "leaf" ? "Outcome" : "Decision rule" };
        const step = traceById.get(model.id);
        if (matchingTree && step) {
          n.step = step;
          n.label = stepLabel(step);
          n.caption = step.type === "leaf" ? "Assigned priority" : `Case path · ${step.result || step.branch || "Evaluated"}`;
        }
        if (parent) n.parent = parent;
        nodes.push(n);
        const kids = (model.children || []).map(child => place(child, depth + 1, n));
        n.y = kids.length ? (kids[0]!.y + kids[kids.length - 1]!.y) / 2 : leaf++ * 86;
        return n;
      }
      place(fullTree, 0);
      if (matchingTree) {
        // Keep the case route on a vertical spine; preserve sibling order at each level.
        const centers = new Map(nodes.filter(n => n.step).map(n => [n.x, n.y]));
        const lastCenter = centers.get(Math.max(...centers.keys())) ?? 0;
        for (const n of nodes) {
          const depth = n.x / 286;
          n.x = (n.y - (centers.get(n.x) ?? lastCenter)) * (nodeWidth + 36) / 86;
          n.y = depth * 100;
        }
        const left = Math.min(...nodes.map(n => n.x));
        for (const n of nodes) n.x -= left;
      }
    }
    return {nodes, width: Math.max(0, ...nodes.map(n => n.x)) + nodeWidth,
      height: Math.max(0, ...nodes.map(n => n.y)) + nodeHeight};
  }, [path, activePathSteps, fullTree, matchingTree, traceById]);
  const fit = useCallback((overview = true) => {
    const el = viewport.current;
    if (!el) return;
    const w = el.clientWidth, h = el.clientHeight;
    const focus = overview ? [] : graph.nodes.filter(n => n.step);
    const left = focus.length ? Math.min(...focus.map(n => n.x)) : 0;
    const top = focus.length ? Math.min(...focus.map(n => n.y)) : 0;
    const width = focus.length ? Math.max(...focus.map(n => n.x)) + nodeWidth - left : graph.width;
    const height = focus.length ? Math.max(...focus.map(n => n.y)) + nodeHeight - top : graph.height;
    const scale = Math.max(.12, Math.min(1.2, (w - 32) / width, (h - 32) / height));
    setView({scale, x: (w-width*scale)/2-left*scale, y: (h-height*scale)/2-top*scale});
  }, [graph, path]);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(() => fit(false));
    observer.observe(el); fit(false);
    return () => observer.disconnect();
  }, [fit]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const points = new Map<number, Point>();
    let moved = false;
    function point(e: MouseEvent): Point {
      const box = el!.getBoundingClientRect();
      return {x: e.clientX - box.left, y: e.clientY - box.top};
    }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const anchor = point(e);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el!.clientHeight : 1);
      setView(v => zoomAt(v, Math.exp(-Math.max(-240, Math.min(240, delta)) * .0025), anchor));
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
      if (!moved && Math.hypot(next.x-old.x, next.y-old.y) < 3) return;
      moved = true;
      points.set(e.pointerId, next);
      const other = [...points].find(([id]) => id !== e.pointerId)?.[1];
      if (!other) {
        setView(v => ({...v, x:v.x+next.x-old.x, y:v.y+next.y-old.y}));
        return;
      }
      const middle = (p: Point) => ({x:(p.x+other.x)/2, y:(p.y+other.y)/2});
      const ratio = Math.hypot(next.x-other.x,next.y-other.y) / Math.max(1,Math.hypot(old.x-other.x,old.y-other.y));
      setView(v => zoomAt(v,ratio,middle(old),middle(next)));
    }
    function release(e: PointerEvent) { points.delete(e.pointerId); }
    function click(e: MouseEvent) { if (moved && e.detail) { e.stopPropagation(); moved = false; } }
    el.addEventListener("wheel", wheel, {passive:false});
    el.addEventListener("pointerdown",down); el.addEventListener("pointermove",move);
    el.addEventListener("lostpointercapture",release); el.addEventListener("pointerup",release);
    el.addEventListener("pointercancel",release); el.addEventListener("click",click,true);
    return () => {
      el.removeEventListener("wheel",wheel); el.removeEventListener("pointerdown",down);
      el.removeEventListener("pointermove",move); el.removeEventListener("lostpointercapture",release);
      el.removeEventListener("pointerup",release); el.removeEventListener("pointercancel",release);
      el.removeEventListener("click",click,true);
    };
  }, []);
  const inspect = graph.nodes.find(n => n.id === selected) || graph.nodes[0];
  function zoom(factor: number) {
    const el = viewport.current;
    if (el) setView(v => zoomAt(v,factor,{x:el.clientWidth/2,y:el.clientHeight/2}));
  }
  return <section className="decision-explorer">
    <header>
      <div className="decision-verdict"><h2>{caseTitle ? `${caseTitle} case priority` : "Case priority"}</h2>
        {activePriority && <Badge label={`${activePriority} priority`} variant={priorityBadgeVariant(activePriority)}/>}
      </div>
      <p><strong>Reason. </strong>{caseReason(decision, activePathSteps, activePriority)}</p>
      {!activePathSteps.length && activePriority && <p>The individual decision steps were not saved for this case.</p>}
    </header>
    <div className="decision-tools">
      <div>{activePathSteps.length > 0 && <button aria-pressed={path} onClick={() => {setMode("path"); setSelected(null);}}>Case path</button>}
        <button disabled={!!activePathSteps.length && !matchingTree} aria-pressed={!path} onClick={() => {setMode("all"); setSelected(null);}}>Full model tree</button></div>
      <div><button aria-label="Zoom out" onClick={() => zoom(1/1.25)}><Minus size={16}/></button>
        <button aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus size={16}/></button>
        <button onClick={() => fit()}><Maximize2 size={15}/> Fit view</button>
        {path && <button onClick={() => {setReplay(r => r+1);fit(false);}}><RotateCcw size={15}/> Replay</button>}</div>
    </div>
    {activePathSteps.length > 0 && !matchingTree && !isLoading && <small>Only the recorded branch is available for this version of the decision tree.</small>}
    <div ref={viewport} className="decision-viewport" aria-label={path ? "Saved case decision path" : "Full decision tree"}>
      {!graph.nodes.length && <p>{isLoading ? "Loading the tree…" : "Tree unavailable."}</p>}
      <div key={replay} className="decision-world" data-has-trace={activePathSteps.length > 0} style={{width:graph.width,height:graph.height,transform:`translate(${view.x}px,${view.y}px) scale(${view.scale})`}}>
        <svg width={graph.width} height={graph.height} aria-hidden="true">
          {graph.nodes.map(n => {
            const p = n.parent;
            if (!p) return null;
            const x = p.x+nodeWidth, y = p.y+nodeHeight/2, endY = n.y+nodeHeight/2;
            return <path key={n.id} data-case-route={!!n.step && !!p.step} d={path || matchingTree ? `M${p.x+nodeWidth/2} ${p.y+nodeHeight} C${p.x+nodeWidth/2} ${(p.y+nodeHeight+n.y)/2},${n.x+nodeWidth/2} ${(p.y+nodeHeight+n.y)/2},${n.x+nodeWidth/2} ${n.y}` : `M${x} ${y} C${x+30} ${y},${n.x-30} ${endY},${n.x} ${endY}`}/>;
          })}
        </svg>
        {graph.nodes.map((n,i) => <button key={n.id} className="decision-node" data-case-route={!!n.step} aria-pressed={inspect?.id===n.id}
          title={n.label} style={{left:n.x,top:n.y,width:nodeWidth,height:nodeHeight,animationDelay:path && replay ? `${i*110}ms` : undefined}}
          data-priority={(n.step?.type === "leaf" ? n.step.result || n.step.branch : n.model?.predicted_class)?.toLowerCase()} data-replay={path && replay>0} onClick={() => setSelected(n.id)}>
          <small>{n.caption}</small><strong>{n.label}</strong></button>)}
      </div>
    </div>
    <footer><small>Drag to pan. Scroll or pinch inside the tree to zoom.</small>
      {inspect && <p><strong>{inspect.step ? "Case path" : "Model node "+inspect.id}</strong> · {inspect.label}
        {inspect.step?.result && inspect.step.type !== "leaf" && ` · ${inspect.step.result}`}
        {inspect.model && ` · ${inspect.model.samples} training samples`}</p>}
      {inspect?.model && <small>{Object.entries(inspect.model.class_counts || {}).map(([k,v]) => `${k}: ${v}`).join(" · ")}</small>}
    </footer>
  </section>;
}
