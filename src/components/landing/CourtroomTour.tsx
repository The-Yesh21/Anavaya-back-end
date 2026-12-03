import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { APP_URL } from "./constants";
import type { mountCourtroom } from "./courtroomView";
import "./courtroom-tour.css";

const stops = [
  [
    "Hybrid AI Pipeline",
    "Read the filing",
    "Anavaya extracts facts from filings so court staff can see the evidence behind each priority.",
  ],
  [
    "Live D3.js Dashboard",
    "Follow the decision",
    "Inspect each split in the Decision Tree and trace how the case reached its priority.",
  ],
  [
    "Case Management",
    "Bring the evidence together",
    "Attach multiple filings to one case and review a single verdict across the combined evidence.",
  ],
  [
    "Live Courtroom",
    "Hear both sides",
    "Run a mock hearing with role-based video, live transcription, and a session export.",
  ],
  [
    "Auto-Generated Reports",
    "Take the record with you",
    "Download the decision path and constitutional analysis together in a PDF.",
  ],
] as const;

export function CourtroomTour() {
  const section = useRef<HTMLElement>(null),
    stage = useRef<HTMLDivElement>(null);
  const progress = useRef(0),
    pauseRef = useRef(false);
  const view = useRef<ReturnType<typeof mountCourtroom> | null>(null);
  const [active, setActive] = useState(0),
    [paused, setPaused] = useState(false),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = section.current!,
      host = stage.current!;
    let disposed = false;
    function onScroll() {
      const sticky = el.firstElementChild as HTMLElement;
      const range = el.offsetHeight - sticky.offsetHeight;
      const top = parseFloat(getComputedStyle(sticky).top) || 0;
      progress.current = Math.max(
        0,
        Math.min(1, (top - el.getBoundingClientRect().top) / Math.max(1, range)),
      );
      setActive(Math.round(progress.current * (stops.length - 1)));
      view.current?.refresh();
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    import("./courtroomView")
      .then(({ mountCourtroom }) => {
        if (!disposed)
          view.current = mountCourtroom(
            host,
            () => progress.current,
            () => pauseRef.current,
          );
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      view.current?.dispose();
      view.current = null;
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);
  function go(index: number) {
    const el = section.current!,
      sticky = el.firstElementChild as HTMLElement;
    const top = parseFloat(getComputedStyle(sticky).top) || 0;
    window.scrollTo({
      top:
        scrollY +
        el.getBoundingClientRect().top -
        top +
        ((el.offsetHeight - sticky.offsetHeight) * index) / (stops.length - 1),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }
  const [name, title, body] = stops[active]!;
  return (
    <section
      id="features"
      className="court-tour"
      ref={section}
      aria-label="Anavaya courtroom and features"
    >
      <div className="court-stage">
        <header className="court-mast">
          <h1>Inside the courtroom</h1>
          <a href={APP_URL}>
            Open dashboard <ArrowUpRight size={16} />
          </a>
        </header>
        <div className="court-layout">
          <div className="court-content">
            <p className="court-feature">{name}</p>
            <h2>{title}</h2>
            <p className="court-description">{body}</p>
            <div className="court-controls" aria-label="Explore features">
              <button
                aria-label="Previous feature"
                disabled={active === 0}
                onClick={() => go(active - 1)}
              >
                <ChevronLeft />
              </button>
              <span>
                {active + 1} / {stops.length}
              </span>
              <button
                aria-label="Next feature"
                disabled={active === stops.length - 1}
                onClick={() => go(active + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
          <figure
            className="court-model"
            aria-label="Cutaway courtroom with a judge and gavel, a witness, two lawyers, six jurors and the public gallery"
          >
            <div ref={stage} className="court-canvas" />
            {!failed && (
              <button
                className="court-pause"
                aria-label={paused ? "Resume courtroom motion" : "Pause courtroom motion"}
                aria-pressed={paused}
                onClick={() => {
                  pauseRef.current = !paused;
                  setPaused(!paused);
                  view.current?.refresh();
                }}
              >
                {paused ? <Play size={15} /> : <Pause size={15} />}
              </button>
            )}
          </figure>
        </div>
        <nav className="court-stops" aria-label="Courtroom features">
          {stops.map(([label], i) => (
            <button
              key={label}
              aria-current={i === active ? "step" : undefined}
              onClick={() => go(i)}
            >
              <i aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
    </section>
  );
}
