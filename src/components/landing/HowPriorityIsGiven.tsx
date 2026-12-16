import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  Binary,
  ChevronDown,
  Code2,
  FileText,
  GitBranch,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
} from "lucide-react";
import { Reveal } from "./Reveal";

type CaseScenarioId = "child-missing" | "commercial-tax" | "civil-land";

interface CaseScenario {
  id: CaseScenarioId;
  tabLabel: string;
  badge: string;
  title: string;
  court: string;
  rawText: string;
  qwenExtraction: {
    main_parties: string;
    case_category: string;
    crime_type: string;
    severity: string;
    vulnerability: string;
    influence: string;
    plain_summary: string;
  };
  vectorEncoding: {
    feature: string;
    rawValue: string;
    encodedNum: number;
    description: string;
  }[];
  treeDecision: {
    rootSplit: string;
    rootPassed: boolean;
    subSplit: string;
    subPassed: boolean;
    finalSplit?: string;
    finalPassed?: boolean;
    leafPriority: "High" | "Medium" | "Low";
    leafColor: string;
    rationale: string;
    scheduledAction: string;
  };
}

const SCENARIOS: CaseScenario[] = [
  {
    id: "child-missing",
    tabLabel: "1. Child Missing (Sec 363 IPC)",
    badge: "Urgent Criminal & Liberty",
    title: "State v. Unknown (9-Year-Old Minor Abduction)",
    court: "Special POCSO / Sessions Court",
    rawText:
      "FIR No. 412/2026 registered under Section 363 IPC at 19:40 hrs. Complainant states his 9-year-old daughter was abducted from the community playground. Eyewitness CCTV reveals an unidentified adult leading the minor toward a non-registered vehicle. No ransom call received. Immediate tracing and search mandate sought.",
    qwenExtraction: {
      main_parties: "State of Maharashtra vs. Unknown Accused (Victim: 9yo Minor)",
      case_category: "Criminal / Violent",
      crime_type: "Kidnapping / Child Endangerment",
      severity: "Major",
      vulnerability: "High (Minor / Endangered Child)",
      influence: "Low (Indigent Family vs. Unknown Fugitive)",
      plain_summary:
        "Nine-year-old child abducted from a public playground by an unknown individual. Immediate police search operation and judicial surveillance mandate required.",
    },
    vectorEncoding: [
      { feature: "severity=Major", rawValue: "Major", encodedNum: 1, description: "One-hot indicator (21 structured binary columns total)" },
      { feature: "vulnerability=High", rawValue: "High", encodedNum: 1, description: "One-hot minor / vulnerable party column" },
      { feature: "influence=Low", rawValue: "Low", encodedNum: 1, description: "One-hot party asymmetry indicator" },
      { feature: "category=Criminal", rawValue: "Criminal", encodedNum: 1, description: "One-hot category indicator (8 trained classes)" },
      { feature: "tfidf_bigrams (220 cols)", rawValue: "abduction / minor", encodedNum: 241, description: "TF-IDF n-grams complete the 241-feature CART vector" },
    ],
    treeDecision: {
      rootSplit: "Structured Indicator: severity=Major or vulnerability=High present?",
      rootPassed: true,
      subSplit: "Child / Personal Liberty Branch Condition Satisfied?",
      subPassed: true,
      leafPriority: "High",
      leafColor: "var(--priority-high)",
      rationale:
        "Split matched: Major harm indicator paired with High vulnerability triggers urgent Tier 1 classification under the trained CART rule path.",
      scheduledAction: "Priority Day-1 Bench Review — Listed Ahead of Routine Non-Urgent Filings",
    },
  },
  {
    id: "commercial-tax",
    tabLabel: "2. Commercial Tax Dispute",
    badge: "Revenue & Commercial",
    title: "Kaveri Auto Traders v. Commissioner of State Taxes",
    court: "Commercial Appellate Division",
    rawText:
      "Writ Petition under Article 226 challenging statutory assessment order dated 14.02.2026 imposing Rs. 45,20,000/- penalty for alleged mismatch in Input Tax Credit (ITC) under Section 16(2) of State GST Act. Petitioner contends reconciliation filings were rejected without personal hearing.",
    qwenExtraction: {
      main_parties: "M/s Kaveri Auto Traders v. Commissioner of State Taxes",
      case_category: "Excise / Tax",
      crime_type: "Financial / Revenue",
      severity: "No Injury",
      vulnerability: "Low (Commercial Entity)",
      influence: "Medium (Tax Authority vs Enterprise)",
      plain_summary:
        "Commercial dispute over Rs. 45.2 Lakh GST input tax credit penalty imposed without adequate personal hearing under Section 16(2).",
    },
    vectorEncoding: [
      { feature: "severity=No Injury", rawValue: "No Injury", encodedNum: 1, description: "One-hot injury severity indicator" },
      { feature: "vulnerability=Low", rawValue: "Low", encodedNum: 1, description: "Commercial corporate entity indicator" },
      { feature: "influence=Medium", rawValue: "Medium", encodedNum: 1, description: "State tax assessment agency indicator" },
      { feature: "category=Excise", rawValue: "Excise / Tax", encodedNum: 1, description: "One-hot category indicator" },
      { feature: "tfidf_bigrams (220 cols)", rawValue: "gst / assessment", encodedNum: 241, description: "Text features appended to 21 structured columns" },
    ],
    treeDecision: {
      rootSplit: "Acute Bodily Harm or Minor Vulnerability Flagged?",
      rootPassed: false,
      subSplit: "Custody / Article 21 Detention Indicator Present?",
      subPassed: false,
      finalSplit: "Revenue / Institutional Asymmetry Branch Matched?",
      finalPassed: true,
      leafPriority: "Medium",
      leafColor: "var(--priority-medium)",
      rationale:
        "No physical injury or child vulnerability found, but commercial tax authority dispute assigns Medium priority without displacing acute Tier 1 cases.",
      scheduledAction: "Supervisory Commercial Bench — Scheduled in 7–14 day window",
    },
  },
  {
    id: "civil-land",
    tabLabel: "3. Civil Boundary Injunction",
    badge: "Routine Civil Dispute",
    title: "Ramappa v. Somanna & Ors. (Survey No. 42/B Injunction)",
    court: "Junior Civil Court / Munsiff",
    rawText:
      "Original Civil Suit for permanent prohibitory injunction restraining defendants from erecting a stone boundary wall across agricultural partition pathway in Survey No. 42/B measuring 1.2 acres. No interim violence reported; peaceful status-quo maintained by village panchayat.",
    qwenExtraction: {
      main_parties: "Ramappa s/o Hanumantappa v. Somanna & Ors.",
      case_category: "Property / Land",
      crime_type: "Civil Property",
      severity: "No Injury",
      vulnerability: "Low (Equally Landed Private Parties)",
      influence: "Low (Private Neighbor Dispute)",
      plain_summary:
        "Civil partition suit seeking permanent injunction to prevent boundary fence construction along 1.2-acre agricultural land pathway.",
    },
    vectorEncoding: [
      { feature: "severity=No Injury", rawValue: "No Injury", encodedNum: 1, description: "One-hot non-injurious indicator" },
      { feature: "vulnerability=Low", rawValue: "Low", encodedNum: 1, description: "Equal private property owners" },
      { feature: "influence=Low", rawValue: "Low", encodedNum: 1, description: "Symmetric civil litigants" },
      { feature: "category=Property", rawValue: "Property / Land", encodedNum: 1, description: "One-hot category indicator" },
      { feature: "tfidf_bigrams (220 cols)", rawValue: "boundary / injunction", encodedNum: 241, description: "Text features appended to form 241-feature vector" },
    ],
    treeDecision: {
      rootSplit: "Acute Bodily Harm or Minor Vulnerability Flagged?",
      rootPassed: false,
      subSplit: "Custody / Article 21 Detention Indicator Present?",
      subPassed: false,
      finalSplit: "Revenue / Institutional Asymmetry Branch Matched?",
      finalPassed: false,
      leafPriority: "Low",
      leafColor: "var(--priority-low)",
      rationale:
        "No bodily harm, vulnerable party status, or institutional power asymmetry detected. Routed to routine civil adjudication.",
      scheduledAction: "Standard Civil Calendar — Scheduled in 30–60 day window",
    },
  },
];

const STEPS = [
  {
    num: "01",
    icon: FileText,
    name: "Document Intake & Extraction",
    engine: "PyMuPDF · pypdf · EasyOCR",
    input: "FIR / Petition PDF or scan",
    output: "Clean plain-text exhibit",
    summary:
      "Extracts clean text layers from PDF filings and runs OCR fallback for scanned exhibits while preserving sections and dates.",
    technicalNote: "Multi-document upload preserves individual exhibit provenance before case-level aggregation.",
  },
  {
    num: "02",
    icon: BrainCircuit,
    name: "Structured Fact Extraction",
    engine: "Local Ollama · Qwen 2.5 (3B)",
    input: "Exhibit plain text",
    output: "5 structured JSON fields",
    summary:
      "Engine 1 extracts category, offence type, severity, vulnerability, and influence plus a neutral case summary.",
    technicalNote: "Strict separation boundary: the LLM NEVER predicts priority or outputs legal verdicts.",
  },
  {
    num: "03",
    icon: SlidersHorizontal,
    name: "241-Feature Vector Encoding",
    engine: "OneHotEncoder + TF-IDF + Rules",
    input: "Normalized case parameters + text",
    output: "241 numeric CART features",
    summary:
      "Produces 21 binary OneHotEncoder columns across the 5 categorical parameters plus 220 TF-IDF text n-grams (241 total features).",
    technicalNote: "Target priority classes use LabelEncoder internally; feature inputs rely on OneHotEncoder + TfidfVectorizer.",
  },
  {
    num: "04",
    icon: GitBranch,
    name: "CART Priority Tree",
    engine: "White-Box scikit-learn CART",
    input: "241-feature vector",
    output: "High / Medium / Low + path",
    summary:
      "Engine 2 evaluates deterministic binary split thresholds down to an inspectable leaf node and records every condition checked.",
    technicalNote: "100% reproducible: identical extracted parameters produce the exact same priority and branch trace.",
  },
];

export function HowPriorityIsGiven() {
  const [activeScenarioId, setActiveScenarioId] = useState<CaseScenarioId>("child-missing");
  const [activeStepTab, setActiveStepTab] = useState<number>(0);
  const [expandedSteps, setExpandedSteps] = useState<boolean>(false);

  const scenario: CaseScenario =
    SCENARIOS.find((s) => s.id === activeScenarioId) ?? (SCENARIOS[0] as CaseScenario);

  return (
    <section className="relative px-5 py-14 sm:px-8 lg:px-10 md:py-20">
      <div className="mx-auto w-full max-w-[1320px]">
        {/* Section Header */}
        <Reveal>
          <span className="eyebrow">Two-Engine Architecture</span>
          <h2 className="heading-section mt-2 max-w-3xl">
            How Anavaya assigns priority
          </h2>
          <p className="body-1 mt-3 max-w-2xl text-muted-foreground">
            Engine 1 reads and structures case facts using local extraction. Engine 2 evaluates those structured facts deterministically inside a white-box CART decision tree.
          </p>
        </Reveal>

        {/* 4-Stage Architectural Pipeline */}
        <div className="mt-10">
          <Reveal delay={90}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-foreground">From filing to priority</h3>
              </div>
              <button
                type="button"
                aria-expanded={expandedSteps}
                onClick={() => setExpandedSteps((v) => !v)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-primary hover:border-primary/45 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span>{expandedSteps ? "Hide implementation notes" : "Show implementation notes"}</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${expandedSteps ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
            </div>
          </Reveal>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              return (
                <Reveal key={step.num} delay={120 + idx * 60}>
                  <div className="glass-panel flex h-full flex-col justify-between rounded-xl border border-border p-5">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-primary">STEP {step.num}</span>
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-primary/25 bg-primary/[0.08] text-primary">
                          <Icon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                        </span>
                      </div>
                      <h4 className="font-display mt-3 text-base font-bold text-foreground">{step.name}</h4>
                      <p className="mt-0.5 font-mono text-xs text-primary/90">{step.engine}</p>
                      <p className="mt-2.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">{step.summary}</p>
                      {expandedSteps && (
                        <p className="mt-2.5 rounded-lg border border-border/70 bg-surface/60 p-2.5 text-xs text-muted-foreground">
                          {step.technicalNote}
                        </p>
                      )}
                    </div>
                    <dl className="mt-4 space-y-1 border-t border-border/60 pt-3 text-xs">
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Input:</dt>
                        <dd className="font-medium text-foreground text-right">{step.input}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Output:</dt>
                        <dd className="font-medium text-primary text-right">{step.output}</dd>
                      </div>
                    </dl>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>

        {/* Interactive "Trace a sample case" Real Inspection Terminal */}
        <div className="mt-14">
          <Reveal delay={180}>
            <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">Interactive Inspection</p>
                <h3 className="font-display mt-1 text-2xl sm:text-3xl font-bold">
                  Trace a sample case
                </h3>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Step through how a sample filing moves from raw text into a priority decision.
                </p>
              </div>

              {/* Scenario Switcher Tabs */}
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-1">
                {SCENARIOS.map((sc) => {
                  const active = sc.id === activeScenarioId;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setActiveScenarioId(sc.id);
                        setActiveStepTab(0);
                      }}
                      className={`min-h-9 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {sc.badge}
                    </button>
                  );
                })}
              </div>
            </div>
          </Reveal>

          {/* Interactive Inspection Workspace Card */}
          <div className="glass-panel mt-5 overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface/50 px-5 py-4">
              <div>
                <span className="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {scenario.court}
                </span>
                <h4 className="font-display mt-1 text-base sm:text-lg font-bold text-foreground">{scenario.title}</h4>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Priority decision:</span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: `color-mix(in oklab, ${scenario.treeDecision.leafColor} 16%, transparent)`,
                    color: scenario.treeDecision.leafColor,
                    border: `1px solid ${scenario.treeDecision.leafColor}`,
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: scenario.treeDecision.leafColor }} aria-hidden="true" />
                  {scenario.treeDecision.leafPriority} Priority
                </span>
              </div>
            </div>

            {/* Progress indicator & Stepper Tabs */}
            <div className="border-b border-border bg-surface/30 px-5 pt-3 pb-3">
              <div className="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-border/60" aria-hidden="true">
                <div
                  className="h-full bg-primary transition-all duration-200"
                  style={{ width: `${((activeStepTab + 1) / 4) * 100}%` }}
                />
              </div>
              <div className="flex gap-2 overflow-x-auto">
                {[
                  { idx: 0, label: "1. Raw case brief", icon: FileText },
                  { idx: 1, label: "2. Structured extraction", icon: BrainCircuit },
                  { idx: 2, label: "3. Feature normalization", icon: Binary },
                  { idx: 3, label: "4. Priority decision", icon: GitBranch },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeStepTab === tab.idx;
                  return (
                    <button
                      key={tab.idx}
                      type="button"
                      onClick={() => setActiveStepTab(tab.idx)}
                      className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                        active
                          ? "border-primary bg-primary/[0.12] text-primary"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Stage Body Details */}
            <div className="p-5 sm:p-6">
              {activeStepTab === 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-mono flex items-center gap-1.5">
                      <Terminal className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> INGESTION LAYER · TEXT EXTRACT
                    </span>
                    <span>PyMuPDF / pypdf extraction</span>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-4 font-mono text-xs sm:text-sm leading-relaxed text-foreground">
                    <p>{scenario.rawText}</p>
                  </div>
                </div>
              )}

              {activeStepTab === 1 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-mono flex items-center gap-1.5">
                      <Code2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> LOCAL OLLAMA · STRUCTURED EXTRACTION
                    </span>
                    <span className="text-primary font-semibold">Strict Rule: Never Outputs Priority</span>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-border bg-background p-4 font-mono text-xs leading-relaxed text-foreground">
                    <pre className="whitespace-pre-wrap">
{`{
  "main_parties": "${scenario.qwenExtraction.main_parties}",
  "case_category": "${scenario.qwenExtraction.case_category}",
  "crime_type": "${scenario.qwenExtraction.crime_type}",
  "severity": "${scenario.qwenExtraction.severity}",
  "vulnerability": "${scenario.qwenExtraction.vulnerability}",
  "influence": "${scenario.qwenExtraction.influence}",
  "plain_summary": "${scenario.qwenExtraction.plain_summary}"
}`}
                    </pre>
                  </div>
                </div>
              )}

              {activeStepTab === 2 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-mono flex items-center gap-1.5">
                      <Binary className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> OneHotEncoder (21 cols) + TF-IDF (220 cols)
                    </span>
                    <span>Total Vector Width: 241 Features</span>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-surface font-mono text-muted-foreground">
                        <tr>
                          <th className="px-3.5 py-2.5">Feature Slice</th>
                          <th className="px-3.5 py-2.5">Extracted Value</th>
                          <th className="px-3.5 py-2.5 text-right">Value / Width</th>
                          <th className="px-3.5 py-2.5">Role in 241-Feature Matrix</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {scenario.vectorEncoding.map((v) => (
                          <tr key={v.feature} className="hover:bg-surface/40">
                            <td className="px-3.5 py-2.5 font-mono font-medium text-primary">{v.feature}</td>
                            <td className="px-3.5 py-2.5 text-foreground">{v.rawValue}</td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-foreground">{v.encodedNum}</td>
                            <td className="px-3.5 py-2.5 text-muted-foreground">{v.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeStepTab === 3 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-mono flex items-center gap-1.5">
                      <GitBranch className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> CART DECISION TREE · DETERMINISTIC TRACE
                    </span>
                    <span>241-Feature Classifier</span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className={`rounded-xl border p-4 ${scenario.treeDecision.rootPassed ? "border-primary bg-primary/[0.08]" : "border-border bg-surface/50"}`}>
                      <span className="font-mono text-xs uppercase text-muted-foreground">Node 0</span>
                      <p className="font-display mt-1 text-sm font-bold text-foreground">{scenario.treeDecision.rootSplit}</p>
                      <span className={`mt-3 inline-block rounded px-2 py-0.5 text-xs font-semibold ${scenario.treeDecision.rootPassed ? "bg-primary text-primary-foreground" : "bg-surface text-muted-foreground border border-border"}`}>
                        {scenario.treeDecision.rootPassed ? "YES" : "NO"}
                      </span>
                    </div>

                    <div className={`rounded-xl border p-4 ${scenario.treeDecision.subPassed ? "border-primary bg-primary/[0.08]" : "border-border bg-surface/50"}`}>
                      <span className="font-mono text-xs uppercase text-muted-foreground">Node 1</span>
                      <p className="font-display mt-1 text-sm font-bold text-foreground">{scenario.treeDecision.subSplit}</p>
                      <span className={`mt-3 inline-block rounded px-2 py-0.5 text-xs font-semibold ${scenario.treeDecision.subPassed ? "bg-primary text-primary-foreground" : "bg-surface text-muted-foreground border border-border"}`}>
                        {scenario.treeDecision.subPassed ? "YES" : "NO"}
                      </span>
                    </div>

                    <div
                      className="rounded-xl border p-4"
                      style={{
                        borderColor: scenario.treeDecision.leafColor,
                        backgroundColor: `color-mix(in oklab, ${scenario.treeDecision.leafColor} 10%, transparent)`,
                      }}
                    >
                      <span className="font-mono text-xs uppercase text-foreground">Final Leaf</span>
                      <p className="font-display mt-1 text-lg font-bold" style={{ color: scenario.treeDecision.leafColor }}>
                        {scenario.treeDecision.leafPriority} Priority
                      </p>
                      <p className="mt-2 text-xs text-foreground/85">{scenario.treeDecision.scheduledAction}</p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-surface/50 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Decision Path Rationale</span>
                    </div>
                    <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">
                      {scenario.treeDecision.rationale}
                    </p>
                  </div>
                </div>
              )}

              {/* Consistent Previous / Next Step Controls */}
              <div className="mt-5 flex items-center justify-between border-t border-border pt-4">
                <button
                  type="button"
                  disabled={activeStepTab === 0}
                  onClick={() => setActiveStepTab((t) => Math.max(0, t - 1))}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-xs font-medium text-foreground transition-colors hover:border-primary/45 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <span className="text-xs text-muted-foreground">Stage {activeStepTab + 1} of 4</span>
                <button
                  type="button"
                  disabled={activeStepTab === 3}
                  onClick={() => setActiveStepTab((t) => Math.min(3, t + 1))}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/[0.1] px-3.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Next</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
