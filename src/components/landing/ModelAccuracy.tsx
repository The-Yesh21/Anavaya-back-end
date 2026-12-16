import { useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Clock,
  FlaskConical,
  Layers3,
  Scale,
  ShieldCheck,
  ShieldQuestion,
  Sigma,
  TerminalSquare,
  Zap,
} from "lucide-react";
import { Reveal } from "./Reveal";
import { MODEL_METRICS } from "@/data/model-metrics";

const { headline, confusionMatrix, perClass, holdoutPerClass, corpus, model, cvPerFold, generatedAt } =
  MODEL_METRICS;

const pct = (n: number, dp = 2) => `${(n * 100).toFixed(dp)}%`;
const int = (n: number) => n.toLocaleString("en-IN");

/* The LabelEncoder emits target classes alphabetically (High, Low, Medium). Present them
   in tier order instead, permuting the matrix rows and columns cleanly. */
const TIER_ORDER = ["High", "Medium", "Low"] as const;
const order = TIER_ORDER.filter((t) => confusionMatrix.labels.includes(t)).map((t) => ({
  label: t,
  i: confusionMatrix.labels.indexOf(t),
}));
const orderedLabels = order.map((o) => o.label);
const orderedMatrix = order.map((r) => order.map((c) => confusionMatrix.matrix[r.i]?.[c.i] ?? 0));
const byTier = (rows: typeof perClass) =>
  orderedLabels.map((l) => rows.find((r) => r.label === l)).filter((r): r is (typeof perClass)[number] => !!r);

const offDiagonal = confusionMatrix.matrix.reduce(
  (sum, row, r) => sum + row.reduce((s, cell, c) => (r === c ? s : s + cell), 0),
  0,
);

const rawSum = corpus.synthetic_and_templates + corpus.constitutional + corpus.real_judgments;
const duplicatesRemoved = Math.max(0, rawSum - corpus.total_rows);

const PRIORITY_SWATCH: Record<string, string> = {
  High: "var(--priority-high)",
  Medium: "var(--priority-medium)",
  Low: "var(--priority-low)",
};

const IMPACT_METRICS = [
  {
    icon: Zap,
    stat: "< 2.5s",
    label: "Single-case triage pipeline",
    detail: "PDF text parsing, local LLM fact extraction, and CART inference timed locally vs manual registry intake (typically 14–45 days).",
  },
  {
    icon: ShieldCheck,
    stat: "Day 1",
    label: "Immediate urgency detection",
    detail: "Article 21 & child-safety indicators are evaluated at intake instead of waiting behind chronological filings.",
  },
  {
    icon: Scale,
    stat: "100%",
    label: "Deterministic CART output",
    detail: "Reproducible white-box decision tree rules; local language models extract facts only and never set priority.",
  },
  {
    icon: Clock,
    stat: "< 1.0s",
    label: "Trial transcription latency",
    detail: "Per-utterance streaming Whisper ASR inside the virtual courtroom workspace vs multi-week manual stenography.",
  },
] as const;

const COMPARISON_ROWS = [
  {
    pillar: "Case intake & triage",
    legacy: "14–45 days manual registry scrutiny (estimated court norm)",
    anavaya: "< 2.5s automated PyMuPDF + Qwen extraction + CART inference",
  },
  {
    pillar: "Queue prioritization",
    legacy: "Strict chronological FIFO filing order regardless of urgency",
    anavaya: "Deterministic escalation for severe harm, custody, or vulnerable parties",
  },
  {
    pillar: "Multi-exhibit review",
    legacy: "Manual cross-referencing across physical case binders",
    anavaya: "Structured exhibit provenance, entity merge, and contradiction checks",
  },
  {
    pillar: "Decision auditability",
    legacy: "Opaque listing order with minimal documented reasoning",
    anavaya: "Inspectable CART rule path with statutory references per filing",
  },
  {
    pillar: "Virtual courtroom & notes",
    legacy: "Disconnected video links and manual post-hearing minutes",
    anavaya: "WebRTC room, live Whisper ASR notes, and optional non-scoring Chakshu cues",
  },
] as const;

/** Technical figures for the deep-dive ML tab */
const technicalCards = [
  {
    icon: FlaskConical,
    value: pct(headline.holdoutAccuracy),
    label: "Out-of-domain accuracy",
    detail: `Trained on synthetic and constitutional rows only, then tested on ${int(
      headline.holdoutRows,
    )} real court judgments the model had never seen. This is the primary generalization benchmark.`,
    emphasis: true,
  },
  {
    icon: Sigma,
    value: pct(headline.cvMeanAccuracy),
    label: `${headline.cvFolds}-fold cross-validation`,
    detail: `Mean across ${headline.cvFolds} stratified folds, ±${(headline.cvStd * 100).toFixed(
      2,
    )} points. Low variance confirms the decision tree does not overfit to any one corpus slice.`,
  },
  {
    icon: Layers3,
    value: pct(headline.policyFidelity),
    label: "Policy fidelity",
    detail: `How exactly the shipped tree reproduces the written court-priority policy across all ${int(
      corpus.total_rows,
    )} rows. Macro F1 ${headline.policyMacroF1.toFixed(4)}.`,
  },
  {
    icon: ShieldQuestion,
    value: pct(headline.baselineAccuracy),
    label: "Baseline to beat",
    detail: `What a naive model scores by guessing "${headline.baselineClass}" on every case. Published to anchor the evaluation.`,
  },
] as const;

const reportedAt = new Date(generatedAt).toLocaleDateString("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

function ConfusionMatrix() {
  const labels = orderedLabels;
  const matrix = orderedMatrix;
  const rowTotals = matrix.map((row) => row.reduce((a, b) => a + b, 0));

  return (
    <figure className="glass-panel rounded-xl border border-border p-5 sm:p-6">
      <figcaption>
        <span className="eyebrow">Diagnostic matrix</span>
        <h3 className="font-display mt-1.5 text-lg sm:text-xl font-semibold text-foreground">Confusion Matrix</h3>
        <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">
          Rows show the written policy tier; columns show what the CART model predicted across {int(corpus.total_rows)} deduplicated corpus rows.{" "}
          {offDiagonal === 1
            ? "The single off-diagonal disagreement (1 row) is shown below."
            : `${int(offDiagonal)} off-diagonal disagreements appear below.`}
        </p>
      </figcaption>

      <div className="mt-4 overflow-x-auto rounded-lg border border-border bg-surface/40">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <caption className="sr-only">
            Confusion matrix of the deployed decision tree across {int(corpus.total_rows)} corpus rows.
          </caption>
          <thead>
            <tr className="border-b border-border bg-surface">
              <th scope="col" className="px-2.5 py-2 text-left text-xs font-semibold text-muted-foreground">
                Policy \ Pred
              </th>
              {labels.map((label) => (
                <th key={label} scope="col" className="px-2 py-2 text-right text-xs font-semibold text-muted-foreground">
                  {label}
                </th>
              ))}
              <th scope="col" className="px-2.5 py-2 text-right text-xs font-semibold text-muted-foreground">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {labels.map((rowLabel, r) => (
              <tr key={rowLabel} className="border-t border-border/60">
                <th scope="row" className="px-2.5 py-2.5 text-left font-medium text-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: PRIORITY_SWATCH[rowLabel] ?? "var(--primary)" }}
                    />
                    {rowLabel}
                  </span>
                </th>
                {labels.map((colLabel, c) => {
                  const count = matrix[r]?.[c] ?? 0;
                  const agrees = r === c;
                  return (
                    <td
                      key={colLabel}
                      className={
                        agrees
                          ? "tnum border-l border-border/60 bg-primary/[0.12] px-2 py-2.5 text-right font-bold text-foreground"
                          : count > 0
                            ? "tnum border-l border-border/60 bg-destructive/[0.08] px-2 py-2.5 text-right font-semibold text-destructive"
                            : "tnum border-l border-border/60 px-2 py-2.5 text-right text-muted-foreground/50"
                      }
                    >
                      {count === 0 ? "—" : int(count)}
                    </td>
                  );
                })}
                <td className="tnum border-l border-border/60 bg-surface/40 px-2.5 py-2.5 text-right font-medium text-muted-foreground">
                  {int(rowTotals[r] ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function PerClassTable({
  rows,
  title,
  blurb,
}: {
  rows: typeof perClass;
  title: string;
  blurb: string;
}) {
  return (
    <figure className="glass-panel rounded-xl border border-border p-5 sm:p-6">
      <figcaption>
        <span className="eyebrow">Tier performance</span>
        <h3 className="font-display mt-1.5 text-lg sm:text-xl font-semibold text-foreground">{title}</h3>
        <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">{blurb}</p>
      </figcaption>

      <div className="mt-4 overflow-x-auto rounded-lg border border-border bg-surface/40">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <caption className="sr-only">{title}. Precision, recall, F1 score and support per priority tier.</caption>
          <thead>
            <tr className="border-b border-border bg-surface">
              {["Tier", "Prec", "Rec", "F1", "Cases"].map((h, i) => (
                <th
                  key={h}
                  scope="col"
                  className={`px-2 py-2 text-xs font-semibold text-muted-foreground ${
                    i === 0 ? "text-left" : "text-right"
                  }`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-border/60">
                <th scope="row" className="px-2.5 py-2.5 text-left font-medium text-foreground">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold"
                    style={{
                      backgroundColor: `color-mix(in oklab, ${PRIORITY_SWATCH[row.label] ?? "var(--primary)"} 12%, transparent)`,
                      color: PRIORITY_SWATCH[row.label] ?? "var(--primary)",
                      border: `1px solid color-mix(in oklab, ${PRIORITY_SWATCH[row.label] ?? "var(--primary)"} 30%, transparent)`,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: PRIORITY_SWATCH[row.label] ?? "var(--primary)" }}
                    />
                    {row.label}
                  </span>
                </th>
                <td className="tnum px-2 py-2.5 text-right text-foreground">{row.precision.toFixed(3)}</td>
                <td className="tnum px-2 py-2.5 text-right text-foreground">{row.recall.toFixed(3)}</td>
                <td className="tnum px-2 py-2.5 text-right font-semibold text-primary">{row.f1.toFixed(3)}</td>
                <td className="tnum px-2.5 py-2.5 text-right text-muted-foreground">{int(row.support)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

const modelFacts = [
  { k: "Estimator", v: model.type },
  { k: "Depth", v: `${model.actual_depth} of max ${model.max_depth ?? "∞"}` },
  { k: "Leaves", v: int(model.leaves) },
  { k: "Features", v: `${int(model.n_features)} (21 OneHot + 220 TF-IDF)` },
  {
    k: "Raw Dataset",
    v: `${int(rawSum)} rows (${int(corpus.synthetic_and_templates)} synthetic + ${int(corpus.constitutional)} constitutional + ${int(corpus.real_judgments)} real judgments)`,
  },
  {
    k: "Deduplicated Corpus",
    v: `${int(corpus.total_rows)} unique rows (${int(duplicatesRemoved)} exact feature/text duplicates removed)`,
  },
];

export function ModelAccuracy() {
  const [activeTab, setActiveTab] = useState<"comparison" | "diagnostics">("comparison");
  const [showMethodology, setShowMethodology] = useState(false);

  return (
    <section id="accuracy" className="relative px-5 py-14 sm:px-8 lg:px-10 md:py-20">
      <div className="mx-auto w-full max-w-[1320px]">
        <Reveal>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <span className="eyebrow">Evaluation &amp; Benchmarks</span>
              <h2 className="heading-section mt-2 max-w-2xl text-foreground">
                Performance and model checks
              </h2>
              <p className="mt-2 max-w-2xl text-sm sm:text-base text-muted-foreground">
                Compare intake workflows or inspect held-out CART model verification tables.
              </p>
            </div>

            <div className="inline-flex self-start rounded-xl border border-border bg-surface p-1">
              <button
                type="button"
                aria-pressed={activeTab === "comparison"}
                onClick={() => setActiveTab("comparison")}
                className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                  activeTab === "comparison"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>System Comparison</span>
              </button>
              <button
                type="button"
                aria-pressed={activeTab === "diagnostics"}
                onClick={() => setActiveTab("diagnostics")}
                className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                  activeTab === "diagnostics"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Model Verification</span>
              </button>
            </div>
          </div>
        </Reveal>

        {activeTab === "comparison" ? (
          <div className="mt-8 space-y-6">
            {/* Compact 4-Metric Summary Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {IMPACT_METRICS.map((m) => {
                const Icon = m.icon;
                return (
                  <div key={m.label} className="rounded-xl border border-border bg-card p-5">
                    <div className="flex items-center justify-between">
                      <Icon className="h-4.5 w-4.5 text-primary" aria-hidden="true" />
                      <span className="font-display text-2xl font-bold text-foreground">{m.stat}</span>
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-foreground">{m.label}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{m.detail}</p>
                  </div>
                );
              })}
            </div>

            {/* Compact Scannable Comparison Table / Rows */}
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="grid grid-cols-1 divide-y divide-border">
                {COMPARISON_ROWS.map((row) => (
                  <div key={row.pillar} className="grid gap-3 p-4 sm:p-5 md:grid-cols-[0.26fr_0.37fr_0.37fr] md:items-center">
                    <p className="text-sm font-semibold text-foreground">{row.pillar}</p>
                    <p className="text-xs sm:text-sm text-muted-foreground">
                      <span className="font-medium text-foreground/80">Traditional: </span>
                      {row.legacy}
                    </p>
                    <p className="text-xs sm:text-sm text-foreground/90">
                      <span className="font-medium text-primary">Anavaya: </span>
                      {row.anavaya}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Core Invariant Callout */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 sm:p-6 md:flex-row md:items-center">
              <div className="max-w-3xl">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">Core Architecture Invariant</p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  Local LLMs extract and summarize case exhibits; only the deterministic CART Decision Tree calculates High, Medium, or Low priority.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("diagnostics")}
                className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-primary/40 bg-primary/[0.1] px-4 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
              >
                <FlaskConical className="h-4 w-4" aria-hidden="true" />
                <span>Inspect Verification Tables</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-8 space-y-6">
            {/* Compact 4-Card Evaluation Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {technicalCards.map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.label}
                    className={`rounded-xl border bg-card p-5 ${
                      "emphasis" in card && card.emphasis ? "border-primary/45" : "border-border"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Icon className="h-4.5 w-4.5 text-primary" aria-hidden="true" />
                      <span className="font-display tnum text-2xl font-bold text-foreground">{card.value}</span>
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-foreground">{card.label}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{card.detail}</p>
                  </div>
                );
              })}
            </div>

            {/* Responsive Tables */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="min-w-0">
                <ConfusionMatrix />
              </div>
              <div className="min-w-0">
                <PerClassTable
                  rows={byTier(holdoutPerClass.length > 0 ? holdoutPerClass : perClass)}
                  title="Per-tier scores on held-out judgments"
                  blurb={`Evaluated on ${int(headline.holdoutRows)} real judgments held out from training. Prioritizes High-tier recall so urgent filings are not missed.`}
                />
              </div>
            </div>

            {/* Collapsible Methodology & Deduplication Explanation */}
            <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="eyebrow">Methodology &amp; Dataset Accounting</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Separates {pct(headline.holdoutAccuracy)} held-out real-judgment accuracy from {pct(headline.policyFidelity)} deterministic policy fidelity across {int(corpus.total_rows)} unique rows ({int(rawSum)} raw rows minus {int(duplicatesRemoved)} exact duplicates removed).
                  </p>
                </div>
                <button
                  type="button"
                  aria-expanded={showMethodology}
                  onClick={() => setShowMethodology((v) => !v)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-primary hover:border-primary/45"
                >
                  <span>{showMethodology ? "Hide details" : "Inspect model spec & CLI"}</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${showMethodology ? "rotate-180" : ""}`} aria-hidden="true" />
                </button>
              </div>

              {showMethodology && (
                <div className="mt-5 grid gap-5 border-t border-border pt-5 lg:grid-cols-[1.35fr_0.65fr]">
                  <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                    {modelFacts.map((f) => (
                      <div key={f.k} className="border-b border-border/60 pb-2.5">
                        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{f.k}</dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">{f.v}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="rounded-xl border border-border bg-surface/50 p-4">
                    <div className="flex items-center gap-2">
                      <TerminalSquare className="h-4 w-4 text-primary" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-foreground">Reproduce Locally</h3>
                    </div>
                    <pre className="mt-3 overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground">
                      <code>python case_priority_system/scripts/evaluate_model.py</code>
                    </pre>
                    <p className="tnum mt-3 text-xs text-muted-foreground">
                      5-Fold CV: {cvPerFold.map((f) => f.toFixed(3)).join(" · ")} · {reportedAt}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
