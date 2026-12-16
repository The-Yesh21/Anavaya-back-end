import { useEffect, useRef, useState } from "react";
import { Bot, FileText, FolderKanban, Network, Pause, Play, Video } from "lucide-react";
import { Reveal } from "./Reveal";
import { ScrollStack } from "./ScrollStack";

const features = [
  {
    icon: Bot,
    title: "Hybrid AI Pipeline",
    text: "Local language models extract facts while deterministic rules evaluate severity and vulnerability cleanly.",
  },
  {
    icon: Network,
    title: "Interactive D3 Decision Tree",
    text: "Inspect every rule node, threshold, and path explaining why a filing received High, Medium, or Low priority.",
  },
  {
    icon: FolderKanban,
    title: "Multi-Exhibit Case Merge",
    text: "Combine multiple FIRs, charge sheets, and transcripts into one unified whole-case triage evaluation.",
  },
  {
    icon: Video,
    title: "Live Courtroom & Transcription",
    text: "Conduct WebRTC sessions with live Whisper transcription and optional non-scoring visual notes.",
  },
  {
    icon: FileText,
    title: "Auditable PDF Dossiers",
    text: "Export printable reports combining case summaries, CART trace paths, constitutional checks, and BERE bail analysis.",
  },
];

export function Features() {
  return (
    <section className="px-5 py-14 sm:px-8 lg:px-10 md:py-20">
      <div className="mx-auto max-w-[1320px]">
        <Reveal>
          <div>
            <p className="eyebrow">Capabilities</p>
            <h2 className="heading-section mt-2 text-foreground">
              Key features
            </h2>
          </div>
        </Reveal>

        <ScrollStack items={features} label="Key features" />
      </div>
    </section>
  );
}

const stack = [
  "Python",
  "FastAPI",
  "scikit-learn",
  "PyTorch",
  "Ollama",
  "D3.js",
  "WebRTC",
  "Whisper ASR",
  "EasyOCR",
  "Tailwind CSS",
  "PyMuPDF",
  "MediaPipe",
];

export function TechStack() {
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(true);
  const [docHidden, setDocHidden] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry) setInView(entry.isIntersecting);
    }, { threshold: 0.02 });
    io.observe(el);
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const effectivelyPaused = paused || !inView || docHidden;

  return (
    <section ref={sectionRef} className="border-y border-border/80 bg-surface/60 py-12">
      <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-center gap-x-5 gap-y-3 px-5 sm:px-8 lg:px-10">
        <p className="eyebrow">Engineered with</p>
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          aria-pressed={paused}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {paused ? (
            <Play className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          ) : (
            <Pause className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          )}
          <span>{paused ? "Resume scrolling" : "Pause scrolling"}</span>
        </button>
      </div>

      <div
        className="relative mt-6 overflow-hidden"
        onFocusCapture={() => setPaused(true)}
        onMouseEnter={() => setPaused(true)}
      >
        <ul
          className="animate-marquee flex w-max list-none gap-4 [animation-duration:48s]"
          style={effectivelyPaused ? { animationPlayState: "paused" } : undefined}
        >
          {stack.map((tech) => (
            <li
              key={tech}
              className="rounded-lg border border-border bg-card px-5 py-2 text-sm font-medium whitespace-nowrap text-foreground/90"
            >
              {tech}
            </li>
          ))}
          {stack.map((tech) => (
            <li
              key={`dup-${tech}`}
              aria-hidden="true"
              className="rounded-lg border border-border bg-card px-5 py-2 text-sm font-medium whitespace-nowrap text-foreground/90"
            >
              {tech}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
