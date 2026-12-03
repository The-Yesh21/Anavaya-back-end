import { useEffect, useMemo, useRef, useState } from "react";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { VStack, HStack, StackItem } from "@astryxdesign/core/Stack";
import { Section } from "@astryxdesign/core/Section";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import {
  GitBranch,
  Maximize2,
  MousePointerClick,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PathStep, TreeNode } from "../types";
import { priorityBadgeVariant } from "../api";

interface PositionedNode {
  data: TreeNode;
  x: number;
  y: number;
  depth: number;
  parent?: PositionedNode | undefined;
}

interface PositionedLink {
  source: PositionedNode;
  target: PositionedNode;
  isActive: boolean;
}

interface DecisionTreeTabProps {
  treeData: TreeNode | null;
  isLoading: boolean;
  caseTitle?: string | undefined;
  activePriority?: string | undefined;
  activePathNodeIds: number[];
  activePathSteps: PathStep[];
}

function layoutBinaryTree(root: TreeNode): {
  nodes: PositionedNode[];
  links: PositionedLink[];
  width: number;
  height: number;
} {
  let leafIndex = 0;
  const rowStep = 56;
  const colStep = 185;

  function build(node: TreeNode, depth: number, parent?: PositionedNode): PositionedNode {
    const pos: PositionedNode = { data: node, x: depth * colStep + 205, y: 0, depth, parent };
    const kids = node.children || [];
    if (!kids.length) {
      pos.y = leafIndex * rowStep + 48;
      leafIndex += 1;
      nodes.push(pos);
      return pos;
    }
    const builtKids = kids.map((child) => build(child, depth + 1, pos));
    const first = builtKids[0];
    const last = builtKids[builtKids.length - 1];
    pos.y = first && last ? (first.y + last.y) / 2 : 48;
    nodes.push(pos);
    for (const k of builtKids) {
      links.push({ source: pos, target: k, isActive: false });
    }
    return pos;
  }

  const nodes: PositionedNode[] = [];
  const links: PositionedLink[] = [];
  build(root, 0);

  const maxX = nodes.reduce((acc, n) => Math.max(acc, n.x), 0) + 260;
  const maxY = nodes.reduce((acc, n) => Math.max(acc, n.y), 0) + 64;
  return { nodes, links, width: Math.max(640, maxX), height: Math.max(360, maxY) };
}

function findNode(node: TreeNode | null, id: number): TreeNode | null {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function nodeStrokeClass(node: TreeNode): string {
  if (node.type === "leaf") {
    const p = String(node.predicted_class || "").toLowerCase();
    if (p === "high") return "stroke-error text-error";
    if (p === "medium") return "stroke-warning text-warning";
    return "stroke-success text-success";
  }
  return "stroke-accent text-accent";
}

function nodeFillClass(node: TreeNode, isActive: boolean): string {
  if (!isActive) return "fill-surface";
  if (node.type === "leaf") {
    const p = String(node.predicted_class || "").toLowerCase();
    if (p === "high") return "fill-error";
    if (p === "medium") return "fill-warning";
    return "fill-success";
  }
  return "fill-accent";
}

export function DecisionTreeTab({
  treeData,
  isLoading,
  caseTitle,
  activePriority,
  activePathNodeIds,
  activePathSteps,
}: DecisionTreeTabProps) {
  const isWide = useMediaQuery("(min-width: 960px)");
  const containerRef = useRef<HTMLElement | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null);
  const [hoveredNode, setHoveredNode] = useState<TreeNode | null>(null);
  const [viewMode, setViewMode] = useState<"all" | "path">("all");
  const [traceReplayKey, setTraceReplayKey] = useState(0);
  const [transform, setTransform] = useState({ x: 24, y: 20, scale: 0.72 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 24,
    origY: 20,
  });

  const activeSet = useMemo(() => new Set(activePathNodeIds), [activePathNodeIds]);

  const layout = useMemo(() => {
    if (!treeData) return null;
    return layoutBinaryTree(treeData);
  }, [treeData]);

  const visibleNodes = useMemo(() => {
    if (!layout) return [];
    if (viewMode === "path" && activeSet.size > 0) {
      return layout.nodes.filter((n) => activeSet.has(n.data.id));
    }
    return layout.nodes;
  }, [layout, viewMode, activeSet]);

  const visibleLinks = useMemo(() => {
    if (!layout) return [];
    return layout.links
      .map((l) => ({
        ...l,
        isActive: activeSet.has(l.source.data.id) && activeSet.has(l.target.data.id),
      }))
      .filter((l) => (viewMode === "path" && activeSet.size > 0 ? l.isActive : true));
  }, [layout, viewMode, activeSet]);

  const inspectedNode = useMemo(() => {
    if (!treeData) return null;
    if (selectedNodeId !== null) return findNode(treeData, selectedNodeId);
    if (activePathNodeIds.length > 0) {
      const leafId = activePathNodeIds[activePathNodeIds.length - 1];
      return leafId !== undefined ? findNode(treeData, leafId) : treeData;
    }
    return treeData;
  }, [treeData, selectedNodeId, activePathNodeIds]);

  function fitToView() {
    if (!layout || !containerRef.current) {
      setTransform({ x: 20, y: 20, scale: 0.68 });
      return;
    }
    const cw = Math.max(320, containerRef.current.clientWidth || 720);
    const ch = Math.max(280, containerRef.current.clientHeight || 460);
    const scaleX = (cw - 48) / layout.width;
    const scaleY = (ch - 48) / layout.height;
    const nextScale = Math.max(0.22, Math.min(1.15, Math.min(scaleX, scaleY)));
    const offsetY = Math.max(12, (ch - layout.height * nextScale) / 2);
    setTransform({ x: 20, y: offsetY, scale: nextScale });
  }

  useEffect(() => {
    fitToView();
  }, [layout, viewMode]);

  useEffect(() => {
    const leafId = activePathNodeIds[activePathNodeIds.length - 1];
    if (leafId !== undefined) {
      setSelectedNodeId(leafId);
    } else if (viewMode === "path") {
      setViewMode("all");
    }
  }, [activePathNodeIds]);

  const inspectedStep = useMemo(() => {
    if (!inspectedNode) return null;
    return activePathSteps.find((s) => s.node_id === inspectedNode.id) || null;
  }, [inspectedNode, activePathSteps]);

  const totalSamples = useMemo(() => {
    if (!inspectedNode) return 0;
    const counts = Object.values(inspectedNode.class_counts || {});
    const sum = counts.reduce((acc, v) => acc + v, 0);
    return sum || inspectedNode.samples || 0;
  }, [inspectedNode]);

  const inspectorContent = (
    <VStack gap={4}>
      <HStack gap={2} vAlign="center">
        <Icon icon={MousePointerClick} size="sm" color="accent" />
        <Heading level={4} accessibilityLevel={3}>
          Node Inspector
        </Heading>
      </HStack>

      {!inspectedNode ? (
        <Text type="supporting" color="secondary">
          Select any decision split or leaf node on the canvas to read its rule in plain English.
        </Text>
      ) : (
        <VStack gap={4}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge label={`Node ${inspectedNode.id}`} variant="neutral" />
            <Badge
              label={
                inspectedNode.type === "leaf"
                  ? `${inspectedNode.predicted_class} Leaf`
                  : "Decision Split"
              }
              variant={
                inspectedNode.type === "leaf"
                  ? priorityBadgeVariant(inspectedNode.predicted_class)
                  : "info"
              }
            />
          </HStack>

          <VStack gap={1}>
            <Heading level={5} accessibilityLevel={4}>
              {inspectedNode.type === "leaf"
                ? `Assigns ${inspectedNode.predicted_class} Priority`
                : inspectedNode.feature_clean || inspectedNode.name}
            </Heading>
            <Text type="supporting" color="secondary">
              {inspectedNode.type === "leaf"
                ? "Terminal leaf node of the scikit-learn CART model. Priority is assigned strictly by tree membership, never by the LLM."
                : `Split rule: ${inspectedNode.name}`}
            </Text>
          </VStack>

          {inspectedStep ? (
            <Section variant="muted" padding={3}>
              <VStack gap={1}>
                <Text type="label" weight="semibold">
                  Traversed in active case
                </Text>
                <Text type="supporting" color="secondary">
                  Branch taken: {inspectedStep.branch || "evaluated"}
                  {inspectedStep.impact ? ` · impact: ${inspectedStep.impact}` : ""}
                </Text>
                {inspectedStep.counterfactual ? (
                  <Text type="supporting" color="secondary">
                    {inspectedStep.counterfactual}
                  </Text>
                ) : null}
              </VStack>
            </Section>
          ) : null}

          <Divider />

          <VStack gap={2}>
            <HStack hAlign="between" vAlign="center">
              <Text type="label" weight="semibold">
                Training distribution
              </Text>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                n = {inspectedNode.samples}
              </Text>
            </HStack>

            {(["High", "Medium", "Low"] as const).map((cls) => {
              const count = inspectedNode.class_counts?.[cls] ?? 0;
              const pct = totalSamples > 0 ? Math.round((count / totalSamples) * 100) : 0;
              const variant =
                cls === "High" ? "error" : cls === "Medium" ? "warning" : "success";
              return (
                <ProgressBar
                  key={cls}
                  label={`${cls} (${count})`}
                  value={pct}
                  hasValueLabel
                  variant={variant}
                />
              );
            })}
          </VStack>
        </VStack>
      )}
    </VStack>
  );

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4} isScrollable={!isWide}>
          <VStack gap={3} height={isWide ? "100%" : "auto"}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Icon icon={GitBranch} size="sm" color="accent" />
                <Heading level={4} accessibilityLevel={3}>
                  Interactive Decision Tree
                </Heading>
                {caseTitle ? (
                  <Text type="supporting" color="secondary" maxLines={1}>
                    {caseTitle}
                  </Text>
                ) : null}
                {activePriority ? (
                  <Badge
                    label={`${activePriority} Priority`}
                    variant={priorityBadgeVariant(activePriority)}
                  />
                ) : null}
              </HStack>

              <HStack gap={2} vAlign="center" wrap="wrap">
                {activePathNodeIds.length > 0 ? (
                  <SegmentedControl
                    value={viewMode}
                    onChange={(v) => setViewMode(v === "path" ? "path" : "all")}
                    label="Tree filter mode"
                    size="sm"
                  >
                    <SegmentedControlItem value="all" label="All nodes" />
                    <SegmentedControlItem value="path" label="Active path" />
                  </SegmentedControl>
                ) : null}
                <IconButton
                  label="Zoom out"
                  tooltip="Zoom out"
                  variant="secondary"
                  size="sm"
                  icon={<Icon icon={ZoomOut} size="sm" />}
                  onClick={() =>
                    setTransform((t) => ({ ...t, scale: Math.max(0.18, +(t.scale * 0.85).toFixed(3)) }))
                  }
                />
                <IconButton
                  label="Zoom in"
                  tooltip="Zoom in"
                  variant="secondary"
                  size="sm"
                  icon={<Icon icon={ZoomIn} size="sm" />}
                  onClick={() =>
                    setTransform((t) => ({ ...t, scale: Math.min(2.2, +(t.scale * 1.18).toFixed(3)) }))
                  }
                />
                <Button
                  label="Fit view"
                  variant="secondary"
                  size="sm"
                  icon={<Icon icon={Maximize2} size="sm" />}
                  onClick={fitToView}
                />
                {activePathNodeIds.length > 0 ? (
                  <Button
                    label="Replay trace"
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={RotateCcw} size="sm" />}
                    onClick={() => setTraceReplayKey((k) => k + 1)}
                  />
                ) : null}
              </HStack>
            </HStack>

            <Card padding={0} height={isWide ? "100%" : 360} minHeight={360}>
              <VStack
                ref={containerRef}
                height="100%"
                minHeight={360}
                className="relative overflow-hidden select-none"
                onWheel={(e) => {
                  e.preventDefault();
                  const delta = e.deltaY < 0 ? 1.1 : 0.9;
                  setTransform((t) => ({
                    ...t,
                    scale: Math.max(0.18, Math.min(2.2, +(t.scale * delta).toFixed(3))),
                  }));
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  dragRef.current = {
                    active: true,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: transform.x,
                    origY: transform.y,
                  };
                }}
                onPointerMove={(e) => {
                  if (!dragRef.current.active) return;
                  const dx = e.clientX - dragRef.current.startX;
                  const dy = e.clientY - dragRef.current.startY;
                  setTransform((t) => ({
                    ...t,
                    x: dragRef.current.origX + dx,
                    y: dragRef.current.origY + dy,
                  }));
                }}
                onPointerUp={() => {
                  dragRef.current.active = false;
                }}
                onPointerLeave={() => {
                  dragRef.current.active = false;
                }}
              >
                {isLoading ? (
                  <VStack hAlign="center" vAlign="center" height="100%" padding={6}>
                    <Text color="secondary">Loading deterministic Decision Tree…</Text>
                  </VStack>
                ) : !layout ? (
                  <VStack hAlign="center" vAlign="center" height="100%" padding={6}>
                    <Text color="secondary">Decision tree data unavailable.</Text>
                  </VStack>
                ) : (
                  <svg
                    key={`${traceReplayKey}-${activePathNodeIds.join(",")}`}
                    width="100%"
                    height="100%"
                    role="img"
                    aria-label="Global CART Decision Tree structure"
                    className="block cursor-grab active:cursor-grabbing"
                  >
                    <g transform={`translate(${transform.x},${transform.y}) scale(${transform.scale})`}>
                      {visibleLinks.map((link) => {
                        const midX = (link.source.x + link.target.x) / 2;
                        const d = `M ${link.source.x} ${link.source.y} C ${midX} ${link.source.y}, ${midX} ${link.target.y}, ${link.target.x} ${link.target.y}`;
                        const hasPath = activeSet.size > 0;
                        const traceStyle = link.isActive
                          ? ({ "--trace-d": `${link.source.depth * 130}ms` } as React.CSSProperties)
                          : undefined;
                        return (
                          <path
                            key={`${link.source.data.id}-${link.target.data.id}`}
                            d={d}
                            pathLength={100}
                            fill="none"
                            strokeWidth={link.isActive ? 2.6 : 1.3}
                            opacity={hasPath && !link.isActive ? 0.22 : 0.9}
                            style={traceStyle}
                            className={`${link.isActive ? "stroke-accent ms-tree-link-trace" : "stroke-border"}`}
                          />
                        );
                      })}

                      {visibleNodes.map((n) => {
                        const hasPath = activeSet.size > 0;
                        const isActive = activeSet.has(n.data.id);
                        const isSelected = inspectedNode?.id === n.data.id;
                        const isLeaf = n.data.type === "leaf";
                        const isActiveLeaf = isActive && isLeaf;
                        const traceStyle = isActive
                          ? ({ "--trace-d": `${n.depth * 130}ms` } as React.CSSProperties)
                          : undefined;
                        const shortLabel =
                          n.data.name.length > 26
                            ? `${n.data.name.slice(0, 24)}…`
                            : n.data.name;

                        return (
                          <g
                            key={n.data.id}
                            transform={`translate(${n.x},${n.y})`}
                            opacity={hasPath && !isActive ? 0.35 : 1}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setSelectedNodeId(n.data.id);
                            }}
                            onMouseEnter={() => setHoveredNode(n.data)}
                            onMouseLeave={() => setHoveredNode(null)}
                            className="cursor-pointer"
                          >
                            <circle r={15} fill="transparent" />
                            {isActiveLeaf ? (
                              <circle
                                r={14}
                                strokeWidth={1.5}
                                fill="none"
                                className={`${nodeStrokeClass(n.data)} ms-leaf-pulse-ring`}
                              />
                            ) : null}
                            <circle
                              r={isSelected ? 9 : isLeaf ? 7.5 : 6}
                              strokeWidth={isSelected ? 2.6 : 1.8}
                              style={traceStyle}
                              className={`${nodeStrokeClass(n.data)} ${nodeFillClass(n.data, isActive)} ${
                                isActive ? "ms-tree-node-trace" : ""
                              }`}
                            />
                            <text
                              dy="0.32em"
                              x={n.data.children?.length ? -12 : 12}
                              textAnchor={n.data.children?.length ? "end" : "start"}
                              fontSize="12.5"
                              fontWeight={isActive || isSelected ? 600 : 400}
                              className="fill-primary"
                            >
                              {shortLabel}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  </svg>
                )}

                {hoveredNode ? (
                  <Section
                    variant="section"
                    padding={2}
                    dividers={["top"]}
                    className="pointer-events-none"
                  >
                    <HStack gap={3} vAlign="center" wrap="wrap">
                      <Text type="label" weight="semibold" hasTabularNumbers>
                        Node #{hoveredNode.id}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {hoveredNode.type === "leaf"
                          ? `Leaf verdict: ${hoveredNode.predicted_class}`
                          : hoveredNode.name}
                      </Text>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        Samples: {hoveredNode.samples}
                      </Text>
                    </HStack>
                  </Section>
                ) : null}
              </VStack>
            </Card>
            {!isWide ? (
              <Section variant="muted" padding={4}>
                {inspectorContent}
              </Section>
            ) : null}
          </VStack>
        </LayoutContent>
      }
      end={
        isWide ? (
          <LayoutPanel width={320} hasDivider padding={4} isScrollable label="Node Inspector">
            {inspectorContent}
          </LayoutPanel>
        ) : undefined
      }
    />
  );
}
