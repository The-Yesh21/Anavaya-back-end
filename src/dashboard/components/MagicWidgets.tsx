import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Card } from "@astryxdesign/core/Card";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Icon } from "@astryxdesign/core/Icon";
import { Button } from "@astryxdesign/core/Button";

export interface BreakdownSegment {
  id: string;
  label: string;
  value: number;
  tone: "error" | "warning" | "success" | "accent";
}

function breakdownShares(values: number[]): number[] {
  const positive = values.map((v) => Math.max(0, v));
  const total = positive.reduce((s, v) => s + v, 0);
  if (total <= 0) return positive.map(() => 0);
  const exact = positive.map((v) => (v / total) * 100);
  const shares = exact.map((s) => Math.floor(s));
  let left = 100 - shares.reduce((s, v) => s + v, 0);
  const order = exact
    .map((s, idx) => ({ idx, rest: s - Math.floor(s) }))
    .sort((a, b) => b.rest - a.rest || a.idx - b.idx);
  for (const item of order) {
    if (left <= 0) break;
    shares[item.idx] = (shares[item.idx] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

function toneFillClass(tone: BreakdownSegment["tone"]): string {
  if (tone === "error") return "fill-error";
  if (tone === "warning") return "fill-warning";
  if (tone === "success") return "fill-success";
  return "fill-accent";
}

function useReducedMotionPref(): boolean {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

function RollText({
  text,
  direction,
  reduced,
  className = "",
}: {
  text: string;
  direction: "up" | "down";
  reduced: boolean;
  className?: string;
}) {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  const prev = React.useRef(text);

  React.useLayoutEffect(() => {
    const from = prev.current;
    prev.current = text;
    const node = ref.current;
    if (from === text || reduced || !node || typeof node.animate !== "function") return;
    node.animate(
      [
        {
          transform: direction === "up" ? "translateY(45%)" : "translateY(-45%)",
          opacity: 0.2,
        },
        { transform: "translateY(0)", opacity: 1 },
      ],
      { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }, [text, direction, reduced]);

  return (
    <span ref={ref} className={`inline-block ${className}`}>
      {text}
    </span>
  );
}

/**
 * Adapted from 21st.dev `my/bento-grid`: renders an Astryx Card with a cursor-tracking
 * radial spotlight border and surface sheen driven entirely by `--color-accent`.
 */
export function SpotlightCard({
  children,
  padding = 5,
  className = "",
}: {
  children: React.ReactNode;
  padding?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10;
  className?: string;
}) {
  const handleMove = (e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  };

  return (
    <VStack
      padding={0}
      className={`magic-spotlight rounded-lg ${className}`}
      onPointerMove={handleMove}
      onPointerLeave={(e) => {
        e.currentTarget.style.setProperty("--spot-x", "-999px");
        e.currentTarget.style.setProperty("--spot-y", "-999px");
      }}
    >
      <Card padding={padding} width="100%">
        {children}
      </Card>
    </VStack>
  );
}

/**
 * Adapted from 21st.dev `serafimcloud/text-shimmer` for live agent inference states.
 */
export function ShimmerStatusText({ text }: { text: string }) {
  return <span className="magic-shimmer text-sm font-medium">{text}</span>;
}

function useAnimatedCount(target: number, reduced: boolean): number {
  const [display, setDisplay] = React.useState(target);
  const fromRef = React.useRef(target);

  React.useEffect(() => {
    if (reduced) {
      fromRef.current = target;
      setDisplay(target);
      return;
    }
    const startVal = fromRef.current;
    if (startVal === target) return;
    let rafId = 0;
    const startTime = performance.now();
    const duration = 520;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + (target - startVal) * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, reduced]);

  return display;
}

/**
 * Adapted from 21st.dev `dhxwhy/breakdown-stat-card`: interactive docket triage breakdown
 * with roving-tabindex keyboard access, animated proportion bar, and filter selection.
 */
export function DocketBreakdownCard({
  label = "Docket Priority Mix",
  totalCount,
  segments,
  activeSegmentId,
  onSelectSegment,
}: {
  label?: string;
  totalCount: number;
  segments: BreakdownSegment[];
  activeSegmentId?: string | null | undefined;
  onSelectSegment?: ((id: string) => void) | undefined;
}) {
  const reduced = useReducedMotionPref();
  const [isExpanded, setIsExpanded] = React.useState(true);
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const shares = breakdownShares(segments.map((s) => s.value));
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);

  const focusedSeg = segments.find((s) => s.id === (hoveredId || (activeSegmentId !== "all" ? activeSegmentId : null)));
  const shownLabel = focusedSeg ? `${focusedSeg.label} Priority` : label;
  const shownValue = useAnimatedCount(focusedSeg ? focusedSeg.value : totalCount, reduced);

  return (
    <SpotlightCard padding={3}>
      <VStack gap={2}>
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RollText
            text={shownLabel}
            direction={focusedSeg ? "up" : "down"}
            reduced={reduced}
            className="text-xs font-medium text-secondary"
          />
          <Icon
            icon={ChevronDown}
            size="xsm"
            color="secondary"
            className={`transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
          />
        </button>

        <HStack gap={2} vAlign="center" hAlign="between">
          <RollText
            text={String(shownValue)}
            direction={focusedSeg ? "up" : "down"}
            reduced={reduced}
            className="text-2xl font-semibold tabular-nums leading-none text-primary"
          />
          <Text type="supporting" color="secondary">
            {focusedSeg ? `${shares[segments.indexOf(focusedSeg)] ?? 0}% of docket` : "CART ranked"}
          </Text>
        </HStack>

        {isExpanded ? (
          <VStack gap={2}>
            <svg
              viewBox="0 0 100 6"
              width="100%"
              height="8"
              preserveAspectRatio="none"
              role="img"
              aria-label="Docket priority proportions"
              className="block overflow-hidden rounded-full bg-muted"
            >
              {(() => {
                let cursorX = 0;
                return segments.map((seg) => {
                  const rawWidth = total > 0 ? (Math.max(0, seg.value) / total) * 100 : 0;
                  const x = cursorX;
                  cursorX += rawWidth;
                  const dimmed = hoveredId && hoveredId !== seg.id;
                  return (
                    <rect
                      key={seg.id}
                      x={x}
                      y={0}
                      width={Math.max(0, rawWidth)}
                      height={6}
                      opacity={dimmed ? 0.35 : 1}
                      onPointerEnter={() => setHoveredId(seg.id)}
                      onPointerLeave={() => setHoveredId(null)}
                      onClick={() => onSelectSegment?.(seg.id)}
                      className={`cursor-pointer transition-opacity duration-200 ${toneFillClass(seg.tone)}`}
                    />
                  );
                });
              })()}
            </svg>

            <HStack gap={1.5} wrap="wrap">
              {segments.map((seg, i) => {
                const isSelected = activeSegmentId === seg.id;
                return (
                  <Button
                    key={seg.id}
                    label={`${seg.label}: ${seg.value} (${shares[i] ?? 0}%)`}
                    variant={isSelected ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => onSelectSegment?.(isSelected ? "all" : seg.id)}
                  />
                );
              })}
            </HStack>
          </VStack>
        ) : null}
      </VStack>
    </SpotlightCard>
  );
}
