import { useState } from "react";
import { Pause, Play, RotateCcw, Scale, SlidersHorizontal } from "lucide-react";
import { Reveal } from "./Reveal";
import { TechText } from "@/components/ui/TechText";

type WordmarkKey = "ANAVAYA" | "JUSTICE" | "CONSTITUTION 21";
type IntroMode = "assemble" | "type";

const WORDMARKS: { id: WordmarkKey; label: string; tag: string; description: string }[] = [
  {
    id: "ANAVAYA",
    label: "ANAVAYA",
    tag: "Core Engine",
    description: "Deterministic judicial triage and case priority architecture.",
  },
  {
    id: "JUSTICE",
    label: "JUSTICE",
    tag: "Rule of Law",
    description: "Transparent, auditable, and explainable decision paths.",
  },
  {
    id: "CONSTITUTION 21",
    label: "CONSTITUTION 21",
    tag: "Article 21 Mandate",
    description: "Protection of life, personal liberty, and timely judicial hearing.",
  },
];

export function TechWordmarkShowcase() {
  const [selectedWord, setSelectedWord] = useState<WordmarkKey>("ANAVAYA");
  const [introMode, setIntroMode] = useState<IntroMode>("assemble");
  const [paused, setPaused] = useState<boolean>(false);
  const [replayKey, setReplayKey] = useState<number>(0);
  const [showInspector, setShowInspector] = useState<boolean>(false);
  const [guides, setGuides] = useState<boolean>(false);

  const activeMeta = WORDMARKS.find((w) => w.id === selectedWord) ?? WORDMARKS[0]!;

  const handleReplay = () => {
    setPaused(false);
    setReplayKey((k) => k + 1);
  };

  const handleReset = () => {
    setSelectedWord("ANAVAYA");
    setIntroMode("assemble");
    setPaused(false);
    setGuides(false);
    setReplayKey((k) => k + 1);
  };

  return (
    <section
      id="wordmark-showcase"
      className="relative isolate overflow-hidden px-5 py-14 sm:px-8 lg:px-10 md:py-20"
      aria-label="Interactive Anavaya Wordmark Showcase"
    >
      <div className="mx-auto max-w-[1320px]">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/[0.06] px-3.5 py-1 text-xs font-semibold tracking-wider text-primary uppercase">
                <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Identity &amp; Typography</span>
              </span>
              <h2 className="heading-section mt-3 text-foreground">
                Explore the Anavaya wordmark
              </h2>
            </div>
            <p className="body-1 max-w-md text-muted-foreground">
              {activeMeta.description} Drag letters or replay the construction motion.
            </p>
          </div>
        </Reveal>

        {/* Simplified Public Controls */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Wordmark selection">
            {WORDMARKS.map((item) => {
              const active = selectedWord === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedWord(item.id);
                    setPaused(false);
                    setReplayKey((k) => k + 1);
                  }}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                    active
                      ? "border-primary bg-primary/[0.12] text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span className="font-mono uppercase tracking-wider">{item.label}</span>
                  <span className="rounded px-1.5 py-0.5 text-xs bg-surface text-muted-foreground">
                    {item.tag}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["assemble", "type"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={introMode === mode}
                onClick={() => {
                  setIntroMode(mode);
                  setPaused(false);
                  setReplayKey((k) => k + 1);
                }}
                className={`min-h-10 rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                  introMode === mode
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {mode}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-pressed={paused}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/45"
            >
              {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{paused ? "Play" : "Pause"}</span>
            </button>

            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/45"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Replay</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="min-h-10 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Interactive Canvas Stage */}
        <div className="relative mt-5 overflow-hidden rounded-xl border border-border bg-card p-6 md:p-8">
          <div className="relative h-44 sm:h-52 md:h-64 w-full touch-pan-y text-foreground dark:text-[#F4E8D1]">
            <TechText
              key={`${selectedWord}-${introMode}-${replayKey}`}
              text={selectedWord}
              fontFamily='"Inter Tight", ui-sans-serif, system-ui, sans-serif'
              fontWeight={700}
              fontSize={selectedWord === "CONSTITUTION 21" ? 96 : 124}
              letterSpacing={-0.025}
              color="currentColor"
              accentColor="#A68B5B"
              align="center"
              reach={200}
              softness={0.7}
              dashLength={4}
              dashGap={2}
              strokeWidth={1.5}
              lineStyle="dashed"
              reveal="letter"
              specks={10}
              selection={false}
              labels={guides}
              draggable={true}
              bounce={0.4}
              sweep={false}
              speed={paused ? 0 : 1}
              clickKick={true}
              intro={introMode}
              introDuration={1.4}
              guides={guides}
              className="h-full w-full"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
            <span>Drag glyphs or click any character to nudge spring motion.</span>
            {import.meta.env.DEV && (
              <button
                type="button"
                aria-expanded={showInspector}
                onClick={() => {
                  setShowInspector((s) => !s);
                  setGuides((g) => !g);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showInspector ? "Hide vector inspector" : "Vector inspector (dev)"}</span>
              </button>
            )}
          </div>

          {import.meta.env.DEV && showInspector && (
            <div className="mt-3 flex flex-wrap gap-4 rounded-lg border border-border bg-surface p-3 font-mono text-xs text-muted-foreground">
              <span>DAMPING: 0.40</span>
              <span>SPECKS: 10 EA</span>
              <span>STROKE: 1.5PX / DASHED 4:2</span>
              <span>MODE: {introMode.toUpperCase()}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
