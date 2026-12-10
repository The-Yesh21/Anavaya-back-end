import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";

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

function toneColorVar(tone: BreakdownSegment["tone"]): string {
  if (tone === "error") return "var(--color-error)";
  if (tone === "warning") return "var(--color-warning)";
  if (tone === "success") return "var(--color-success)";
  return "var(--color-accent)";
}

/**
 * Institutional bordered container surface compatible with Astryx Card spacing tokens.
 */
export function SpotlightCard({
  children,
  padding = 5,
}: {
  children: React.ReactNode;
  padding?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10;
  className?: string;
}) {
  return (
    <Card padding={padding} width="100%" elevation="none">
      {children}
    </Card>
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
  const [isExpanded, setIsExpanded] = React.useState(true);
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const shares = breakdownShares(segments.map((s) => s.value));
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);

  const focusedSeg = segments.find(
    (s) => s.id === (hoveredId || (activeSegmentId !== "all" ? activeSegmentId : null))
  );
  const shownLabel = focusedSeg ? `${focusedSeg.label} Priority` : label;
  const shownValue = focusedSeg ? focusedSeg.value : totalCount;

  return (
    <div className="anv-mix-card">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((v) => !v)}
        className="anv-mix-header"
      >
        <span className="anv-mix-title">{shownLabel}</span>
        <span className="anv-mix-header-meta">
          <strong className="anv-mix-total">{shownValue}</strong>
          <span className="anv-mix-sub">
            {focusedSeg ? `${shares[segments.indexOf(focusedSeg)] ?? 0}%` : "total"}
          </span>
          <Icon
            icon={ChevronDown}
            size="xsm"
            color="secondary"
            className={`transition-transform duration-150 ${isExpanded ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {isExpanded ? (
        <div className="anv-mix-body">
          <div className="anv-mix-bar" role="img" aria-label="Docket priority proportions">
            {segments.map((seg) => {
              const pct = total > 0 ? (Math.max(0, seg.value) / total) * 100 : 0;
              const dimmed = hoveredId && hoveredId !== seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  title={`${seg.label}: ${seg.value} cases`}
                  aria-label={`Filter by ${seg.label} priority (${seg.value})`}
                  style={{
                    width: `${pct}%`,
                    backgroundColor: toneColorVar(seg.tone),
                    opacity: dimmed ? 0.35 : 1,
                  }}
                  onPointerEnter={() => setHoveredId(seg.id)}
                  onPointerLeave={() => setHoveredId(null)}
                  onClick={() => onSelectSegment?.(activeSegmentId === seg.id ? "all" : seg.id)}
                  className="anv-mix-bar-seg"
                />
              );
            })}
          </div>

          <div className="anv-mix-stats">
            {segments.map((seg, i) => {
              const isSelected = activeSegmentId === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  data-selected={isSelected ? "true" : "false"}
                  data-tone={seg.tone}
                  onPointerEnter={() => setHoveredId(seg.id)}
                  onPointerLeave={() => setHoveredId(null)}
                  onClick={() => onSelectSegment?.(isSelected ? "all" : seg.id)}
                  className="anv-mix-stat"
                >
                  <span className="anv-mix-stat-head">
                    <span
                      className="anv-priority-dot"
                      style={{ backgroundColor: toneColorVar(seg.tone) }}
                      aria-hidden="true"
                    />
                    <span>{seg.label}</span>
                  </span>
                  <span className="anv-mix-stat-val">
                    <strong>{seg.value}</strong>
                    <span className="anv-mix-stat-pct">{shares[i] ?? 0}%</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
