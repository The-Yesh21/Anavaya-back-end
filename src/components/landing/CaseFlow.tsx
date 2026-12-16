import { useEffect, useState, type CSSProperties } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useInView } from "./Reveal";
import "./case-flow.css";

const groups = [
  { title: "Criminal", x: 16, y: 88 },
  { title: "Property / Land", x: 268, y: 88 },
  { title: "General Civil", x: 16, y: 214 },
  { title: "Insolvency / Debt", x: 268, y: 214 },
] as const;
const files = [
  { label: "Land title dispute", group: 1, slot: 0 },
  { label: "Robbery complaint", group: 0, slot: 0 },
  { label: "Contract dispute", group: 2, slot: 0 },
  { label: "Homicide report", group: 0, slot: 1 },
  { label: "Bank insolvency petition", group: 3, slot: 0 },
  { label: "Boundary dispute", group: 1, slot: 1 },
] as const;
type Scene = "waiting" | "sorting" | "filed";

export function CaseFlow() {
  const { ref, inView } = useInView<HTMLDivElement>(0.25);
  const [scene, setScene] = useState<Scene>("waiting");
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!inView || paused) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timers: number[] = [];
    const play = () => {
      timers.forEach(window.clearTimeout);
      timers.length = 0;
      setScene(motion.matches ? "filed" : "waiting");
      if (!motion.matches && !document.hidden) {
        timers.push(window.setTimeout(() => setScene("sorting"), 2200));
        timers.push(window.setTimeout(() => setScene("filed"), 4000));
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        timers.forEach(window.clearTimeout);
        timers.length = 0;
      } else {
        play();
      }
    };
    play();
    motion.addEventListener("change", play);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      timers.forEach(window.clearTimeout);
      motion.removeEventListener("change", play);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [inView, run, paused]);

  return (
    <section aria-labelledby="case-flow-heading" className="border-y border-border bg-secondary/35 px-5 py-14 sm:px-8 lg:px-10 md:py-20">
      <div ref={ref} className="mx-auto grid max-w-[1320px] items-center gap-8 lg:grid-cols-[0.82fr_1.18fr] lg:gap-14">
        <div>
          <p className="eyebrow">Intake classification</p>
          <h2 id="case-flow-heading" className="heading-section mt-2 text-foreground">One queue. Different cases.</h2>
          <p className="mt-4 max-w-md text-sm sm:text-base leading-relaxed text-muted-foreground">
            Watch six chronological filings arrive in order, then separate cleanly into legal subject groups.
          </p>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
            Subject grouping organizes filings by domain; separate CART decision rules weigh severity and vulnerability to assign High, Medium, or Low priority.
          </p>
        </div>
        <figure className="rounded-xl border border-border bg-card p-3.5 text-card-foreground sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-1 pb-3">
            <figcaption className="text-sm font-semibold text-foreground">
              {scene === "waiting"
                ? "1 · Chronological intake queue"
                : scene === "sorting"
                  ? "2 · Grouping into domain buckets"
                  : "3 · Ready for CART priority evaluation"}
            </figcaption>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-pressed={paused}
                className="case-replay inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{paused ? "Resume" : "Pause"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(false);
                  setRun((n) => n + 1);
                }}
                className="case-replay inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/[0.08] px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Replay</span>
              </button>
            </div>
          </div>
          <svg
            key={run}
            className="case-flow-board mt-2"
            data-scene={scene}
            data-started={inView}
            data-paused={paused}
            viewBox="0 0 520 328"
            role="img"
            aria-label="Six sample files accumulate in chronological order, then move into criminal, property and land, general civil, and insolvency and debt groups."
          >
            <g className="flow-destinations">
              {groups.map((g) => (
                <g key={g.title} className="flow-dest-card" transform={`translate(${g.x} ${g.y - 48})`}>
                  <rect width="236" height="114" rx="8" fill="var(--secondary)" stroke="var(--border)" />
                  <text x="12" y="25" fill="var(--foreground)" fontSize="15" fontWeight="600">{g.title}</text>
                </g>
              ))}
            </g>
            {files.map((file, i) => {
              const group = groups[file.group];
              return (
                <g
                  key={file.label}
                  className="flow-file"
                  style={{
                    "--i": i,
                    "--queue-x": `${94 + i * 17}px`,
                    "--queue-y": `${36 + i * 34}px`,
                    "--file-x": `${group.x + 12}px`,
                    "--file-y": `${group.y - 12 + file.slot * 36}px`,
                  } as CSSProperties}
                >
                  <g className="flow-arrival">
                    <path d="M0 5 Q0 1 4 1 H39 L46 5 H205 Q211 5 211 11 V29 Q211 33 206 33 H5 Q0 33 0 28Z" fill="var(--card)" stroke="var(--primary)" />
                    <text x="10" y="23" fill="var(--muted-foreground)" fontSize="12">{String(i + 1).padStart(2, "0")}</text>
                    <text x="34" y="23" fill="var(--foreground)" fontSize="13.5">{file.label}</text>
                  </g>
                </g>
              );
            })}
          </svg>
        </figure>
      </div>
    </section>
  );
}
