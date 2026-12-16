import { useIsMobile } from "@/hooks/use-mobile";
import { LandingDialog } from "./LandingDialog";
import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Clock, Gavel, Layers, Pause, Play, Target, AlertTriangle, X, ShieldAlert } from "lucide-react";
import { Reveal, CountUp } from "./Reveal";
import { MODEL_METRICS } from "@/data/model-metrics";
import { InfiniteSpiral, SpiralItem } from "@/components/ui/InfiniteSpiral";

interface HistoricDelayCase extends SpiralItem {
  reference: string;
  fullDossier: {
    victim: string;
    jurisdiction: string;
    duration: string;
    outcome: string;
    constitutionalViolation: string;
    reference: string;
    narrative: string;
    systemicFailure: string;
    anavayaMitigation: string;
  };
}

const NATIONAL_STATISTICS = [
  {
    source: "NCRB Prison Statistics India",
    stat: "77.1% undertrial share",
    title: "Over 4.3 lakh unconvicted inmates",
    detail:
      "NCRB reporting notes ~131% prison occupancy nationally, with more than three-quarters of inmates awaiting completion of inquiry or trial rather than serving sentences.",
  },
  {
    source: "National Judicial Data Grid (NJDG)",
    stat: "~5.1 crore pending cases",
    title: "Multi-year civil and criminal dockets",
    detail:
      "Without systematic intake triage, urgent liberty petitions compete directly with routine filings across Supreme Court, High Court, and District Court registries.",
  },
] as const;

const delayedJusticeCases: HistoricDelayCase[] = [
  {
    id: "case-machal-lalung",
    tag: "Undertrial Detention",
    stat: "54 Years (1951–2005)",
    title: "Machal Lalung · Never Brought to Trial",
    description: "Arrested at age 23 in 1951 and certified fit for trial in 1967, but records remained untracked until Supreme Court intervention in 2005 at age 77.",
    article: "Art. 21 Speedy Trial",
    reference: "Suo Motu Writ / SC Intervention (2005)",
    fullDossier: {
      victim: "Machal Lalung (Tiwa Tribe, Assam)",
      jurisdiction: "Guwahati High Court / Supreme Court of India",
      duration: "54 Years (1951 – 2005)",
      outcome: "Released at age 77 following Supreme Court intervention; passed away shortly after release.",
      constitutionalViolation: "Article 21 (Personal Liberty & Speedy Trial) and Article 14 (Equal Protection)",
      reference: "Reported judicial record, National Human Rights & Supreme Court intervention (2005)",
      narrative: "Arrested at age 23 in Morigaon, Assam. Although doctors certified him fit to stand trial in 1967, his case file was not tracked across transfers and remained pending for over five decades without charges being read in open court.",
      systemicFailure: "Absence of periodic registry audits and inter-institutional tracking for unrepresented undertrial detainees.",
      anavayaMitigation: "Anavaya flags long-pending undertrial filings against statutory thresholds so custody matters surface for judicial review instead of stagnating.",
    },
  },
  {
    id: "case-vishnu-tiwari",
    tag: "Criminal Appeal",
    stat: "20 Years (2000–2021)",
    title: "Vishnu Tiwari · Acquitted on Appeal",
    description: "Arrested in 2000 and convicted in 2003; his jail appeal remained listed under clerical defects for 16 years until full acquittal in March 2021.",
    article: "Art. 39A Legal Aid",
    reference: "Allahabad High Court (March 2021 Acquittal)",
    fullDossier: {
      victim: "Vishnu Tiwari (Lalitpur, Uttar Pradesh)",
      jurisdiction: "High Court of Judicature at Allahabad",
      duration: "20 Years Incarcerated (2000 – 2021)",
      outcome: "Unanimously acquitted by the Division Bench in March 2021 after 20 years in custody.",
      constitutionalViolation: "Article 21 (Personal Liberty) and Article 39A (Free Legal Aid)",
      reference: "High Court of Judicature at Allahabad, Criminal Appeal decision (March 2021)",
      narrative: "Submitted an appeal from prison in 2005 following a 2003 conviction. Ministerial defects remained unresolved without active representation for 16 years until taken up by legal aid.",
      systemicFailure: "Paperwork defects stalling substantive liberty appeals from unrepresented prisoners in registry queues.",
      anavayaMitigation: "Surfaces unrepresented custody and liberty appeals alongside extracted statutory facts for prompt judicial scrutiny.",
    },
  },
  {
    id: "case-uphaar-tragedy",
    tag: "Mass Casualty Trial",
    stat: "24 Years (1997–2021)",
    title: "Uphaar Cinema Fire · 59 Fatalities",
    description: "Following the 1997 fire claiming 59 lives, families attended hundreds of hearings across main trials, appeals, and evidence-tampering proceedings.",
    article: "Art. 14 Parity",
    reference: "Sushil Ansal v. State / AVUT Proceedings (1997–2021)",
    fullDossier: {
      victim: "59 Victims & Association of Victims of Uphaar Tragedy (AVUT)",
      jurisdiction: "Delhi Trial Court / Delhi High Court / Supreme Court of India",
      duration: "24 Years (1997 – 2021)",
      outcome: "Main negligence proceedings and subsequent evidence-tampering proceedings spanned more than two decades.",
      constitutionalViolation: "Article 14 (Equal Access) & Article 21 (Timely Criminal Remedy)",
      reference: "Delhi Courts & Supreme Court judgments (Sushil Ansal / AVUT litigation)",
      narrative: "Families pursued accountability across over 700 hearings marked by repeated procedural challenges, stays, and related prosecutions extending over two decades.",
      systemicFailure: "Severe resource disparity and recurring interlocutory adjournments delaying substantive trials.",
      anavayaMitigation: "Identifies fatal injury indicators and structural party asymmetry cleanly in the triage summary for bench review.",
    },
  },
  {
    id: "case-jagjivan-yadav",
    tag: "Untracked Custody",
    stat: "38 Years (1968–2006)",
    title: "Jagjivan Ram Yadav · Record Loss",
    description: "Arrested in 1968 after a neighborhood scuffle and sent for psychiatric observation; misplaced court records left him detained until 2006.",
    article: "Art. 21 Review",
    reference: "Faizabad Custody Release Record (2006)",
    fullDossier: {
      victim: "Jagjivan Ram Yadav (Faizabad, Uttar Pradesh)",
      jurisdiction: "Faizabad Sessions Court",
      duration: "38 Years Incarcerated (1968 – 2006)",
      outcome: "Released in 2006 after legal aid advocates documented that his trial file had been untracked since 1970.",
      constitutionalViolation: "Article 21 (Right to Personal Liberty)",
      reference: "Published judicial reporting, Faizabad District Jail custody review (2006)",
      narrative: "Following a 1968 arrest and hospital psychiatric evaluation, his file was lost during record transfers, leaving him detained without periodic judicial review until age 70.",
      systemicFailure: "Manual paper transfer gaps between medical institutions, prisons, and court registries.",
      anavayaMitigation: "Digital exhibit provenance and deterministic case metadata keep every custody record searchable and auditable.",
    },
  },
  {
    id: "case-bhopal-gas",
    tag: "Mass Tort Petitions",
    stat: "40+ Years Pending",
    title: "Bhopal Gas Disaster · Exposure Claims",
    description: "Hundreds of thousands of toxic gas exposure victims navigated decades of jurisdiction, settlement review, and curative proceedings since 1984.",
    article: "Art. 21 Relief",
    reference: "Union Carbide Corp. v. Union of India (1989 / Curative 2023)",
    fullDossier: {
      victim: "Exposed Residents of Bhopal (1984 Methyl Isocyanate Leak)",
      jurisdiction: "Supreme Court of India / Special Tribunals",
      duration: "40+ Years (1984 – Present)",
      outcome: "Settlement orders (1989), subsequent disbursement disputes, and Supreme Court Constitution Bench curative judgment (2023).",
      constitutionalViolation: "Article 21 (Life, Health & Timely Environmental Remedy)",
      reference: "AIR 1990 SC 273 & Constitution Bench Curative Petition (2023)",
      narrative: "Following the December 1984 industrial disaster, compensation, medical categorization, and liability proceedings spanned nearly four decades of appellate litigation.",
      systemicFailure: "Absence of rapid multi-document categorization separating acute medical-harm claims from routine civil motions.",
      anavayaMitigation: "Highlights severe bodily harm, hazardous exposure, and vulnerable petitioner parameters consistently at intake.",
    },
  },
  {
    id: "case-hussainara-khatoon",
    tag: "Speedy Trial Precedent",
    stat: "40,000 Undertrials Cited",
    title: "Hussainara Khatoon · 1979 Habeas Writ",
    description: "Supreme Court landmark establishing the right to speedy trial under Article 21 after revelations of thousands held beyond maximum sentences.",
    article: "AIR 1979 SC 1360",
    reference: "Hussainara Khatoon v. Home Secretary, State of Bihar (1979)",
    fullDossier: {
      victim: "Undertrial Detainees in Bihar Jails",
      jurisdiction: "Supreme Court of India (AIR 1979 SC 1360)",
      duration: "Detentions exceeding statutory maximum sentences prior to 1979",
      outcome: "Established speedy trial and free legal aid as integral components of Article 21 personal liberty.",
      constitutionalViolation: "Article 21 (Speedy Trial as Fundamental Right)",
      reference: "Hussainara Khatoon (I–VI) v. State of Bihar, (1980) 1 SCC 81 / AIR 1979 SC 1360",
      narrative: "A habeas corpus petition based on documented jail records revealed men, women, and children confined without trial longer than the maximum sentence prescribed for their alleged offences.",
      systemicFailure: "No structured mechanism tracking elapsed detention against statutory investigation and trial limits.",
      anavayaMitigation: "BERE detention calculation tracks first remand, charge-sheet chronology, and undertrial limits directly against BNSS/CrPC thresholds.",
    },
  },
];

export function ProblemBand() {
  const isMobile = useIsMobile({ includeTouch: true });
  const [showCaseList, setShowCaseList] = useState(false);
  const [spiralPaused, setSpiralPaused] = useState(false);
  const [spiralPosition, setSpiralPosition] = useState(0);
  const [selectedCase, setSelectedCase] = useState<HistoricDelayCase | null>(null);

  const caseCount = delayedJusticeCases.length;
  const currentIndex = ((spiralPosition % caseCount) + caseCount) % caseCount;
  const currentCase = delayedJusticeCases[currentIndex];
  const activeMode = isMobile || spiralPaused ? "manual" : "all";

  return (
    <section id="problem" className="relative isolate px-5 py-14 sm:px-8 lg:px-10 md:py-20">
      <div className="relative mx-auto max-w-[1320px] border-y border-border py-12 md:py-16 text-center">
        <Reveal>
          <div className="inline-flex items-center gap-2 rounded-full border border-priority-high/30 bg-priority-high/10 px-4 py-1.5 text-xs font-semibold tracking-[0.18em] uppercase text-priority-high">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Historic court delays</span>
          </div>
        </Reveal>

        <Reveal delay={90}>
          <h2 className="heading-section mx-auto mt-5 max-w-4xl text-balance text-foreground">
            When a case waits
          </h2>
        </Reveal>

        <Reveal delay={150}>
          <p className="body-1 mx-auto mt-3 max-w-2xl text-muted-foreground">
            Verified individual court records show the real-world impact of multi-decade delays when liberty and urgent protection filings sit unsorted.
          </p>
        </Reveal>

        <Reveal delay={200}>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2" aria-label="Spiral navigation controls">
              <button
                type="button"
                aria-label="Previous historic case"
                onClick={() => {
                  setSpiralPaused(true);
                  setSpiralPosition((p) => p - 1);
                }}
                className="inline-flex size-10 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              {!isMobile && (
                <button
                  type="button"
                  onClick={() => setSpiralPaused((p) => !p)}
                  aria-pressed={spiralPaused}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {spiralPaused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{spiralPaused ? "Resume motion" : "Pause spiral"}</span>
                </button>
              )}
              <button
                type="button"
                aria-label="Next historic case"
                onClick={() => {
                  setSpiralPaused(true);
                  setSpiralPosition((p) => p + 1);
                }}
                className="inline-flex size-10 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowCaseList(!showCaseList)}
              className="inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-primary transition-colors hover:border-primary/45 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {showCaseList ? "Show case spiral" : "View structured case list"}
            </button>
          </div>

          {showCaseList ? (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-left" aria-label="Historic court delay cases">
              {delayedJusticeCases.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedCase(item)}
                    className="flex h-full w-full flex-col justify-between gap-2 rounded-xl border border-border bg-card p-5 text-left transition-colors hover:border-primary/45 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <div>
                      <span className="text-xs font-semibold text-priority-high">{item.stat}</span>
                      <p className="mt-1 font-display text-base font-semibold text-foreground">{item.title}</p>
                      <p className="mt-1.5 text-sm text-muted-foreground line-clamp-2">{item.description}</p>
                    </div>
                    <span className="font-mono text-xs text-primary/80">{item.reference}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-4 flex flex-col items-center justify-center">
              <div className={`relative w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-card/40 ${isMobile ? "h-[280px]" : "h-[440px]"}`}>
                <InfiniteSpiral
                  items={delayedJusticeCases}
                  speed={0.42}
                  direction="up"
                  animationMode={activeMode}
                  manualPosition={spiralPosition}
                  radius={isMobile ? 72 : 210}
                  cardWidth={316}
                  cardHeight={182}
                  verticalSpacing={88}
                  perspective={1200}
                  cardsPerTurn={6}
                  rotation={isMobile ? 0 : 10}
                  cardTilt={0}
                  cardRadius={12}
                  centerScale={1.12}
                  edgeFade={0.42}
                  edgeBlur={isMobile ? 0 : 2.5}
                  pauseOnHover={true}
                  className="h-full w-full min-h-0!"
                  onItemClick={(item) => setSelectedCase(item as HistoricDelayCase)}
                />
              </div>

              {currentCase && (
                <div className="mt-3 flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-card/60 px-4 py-2.5 text-left">
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-semibold text-primary">Selected: </span>
                    <span className="text-sm font-medium text-foreground">{currentCase.title}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCase(currentCase)}
                    className="min-h-10 rounded-lg border border-primary/35 bg-primary/[0.08] px-3.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    Open case summary ({currentIndex + 1}/{caseCount})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* National aggregate statistics separated clearly from individual case histories */}
          <div className="mt-8 grid gap-4 text-left sm:grid-cols-2">
            {NATIONAL_STATISTICS.map((stat) => (
              <div key={stat.source} className="rounded-xl border border-border bg-card/80 p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{stat.source}</p>
                <p className="mt-1.5 font-display text-xl font-bold text-foreground">{stat.stat} — {stat.title}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{stat.detail}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </div>

      {/* Historic Delay Case Detail Modal */}
      {selectedCase && (
        <LandingDialog titleId="modal-delay-case-title" onDismiss={() => setSelectedCase(null)}>
          <div className="relative w-full max-w-2xl rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-2xl">
            <button
              type="button"
              onClick={() => setSelectedCase(null)}
              className="absolute top-5 right-5 inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              aria-label="Close case summary"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 pr-12">
              <span className="rounded-md border border-priority-high/30 bg-priority-high/10 px-2.5 py-1 text-xs font-semibold text-priority-high">
                {selectedCase.tag}
              </span>
              <span className="font-display text-base font-bold text-priority-high">
                {selectedCase.stat}
              </span>
            </div>

            <div className="mt-4">
              <h3 id="modal-delay-case-title" className="font-display text-xl sm:text-2xl font-bold text-foreground">
                {selectedCase.fullDossier.victim}
              </h3>
              <p className="mt-1 text-xs font-medium text-primary">
                {selectedCase.fullDossier.jurisdiction} · {selectedCase.fullDossier.duration}
              </p>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                Source: {selectedCase.fullDossier.reference}
              </p>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
              <div className="rounded-xl border border-border bg-surface/60 p-3.5">
                <span className="block text-xs font-semibold text-foreground">Constitutional Issue</span>
                <span className="mt-1 block text-xs text-priority-high font-medium">{selectedCase.fullDossier.constitutionalViolation}</span>
              </div>
              <div className="rounded-xl border border-border bg-surface/60 p-3.5">
                <span className="block text-xs font-semibold text-foreground">Recorded Outcome</span>
                <span className="mt-1 block text-xs text-muted-foreground">{selectedCase.fullDossier.outcome}</span>
              </div>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <div className="border-l-2 border-primary/60 pl-3.5 py-0.5">
                <span className="block text-xs font-semibold uppercase tracking-wider text-primary mb-1">
                  Case Chronology
                </span>
                <p className="text-foreground/90 leading-relaxed">
                  {selectedCase.fullDossier.narrative}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-surface/50 p-3.5 text-xs">
                <span className="block font-semibold text-foreground mb-0.5">Observed Procedural Bottleneck</span>
                <p className="text-muted-foreground leading-relaxed">{selectedCase.fullDossier.systemicFailure}</p>
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-primary/30 bg-primary/[0.06] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="text-xs">
                <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-primary">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Anavaya Triage Role</span>
                </span>
                <p className="mt-1 font-medium text-foreground/90 leading-relaxed">
                  {selectedCase.fullDossier.anavayaMitigation}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCase(null)}
                className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer self-end sm:self-auto flex-shrink-0"
              >
                Close
              </button>
            </div>
          </div>
        </LandingDialog>
      )}
    </section>
  );
}

/* Figures come from the evaluation run (src/data/model-metrics.ts), not from copy,
   so the headline bar cannot drift from what the shipped model actually scored. */
const { headline, corpus } = MODEL_METRICS;

const SUPPORTED_CATEGORIES = [
  "Excise",
  "Customs",
  "Insolvency",
  "Constitutional",
  "Property",
  "Criminal",
  "Company",
  "Civil",
] as const;

const stats = [
  {
    icon: Target,
    display: `${(headline.holdoutAccuracy * 100).toFixed(1)}%`,
    label: `Accuracy on ${headline.holdoutRows} held-out judgments`,
    href: "#model-accuracy",
  },
  {
    icon: Layers,
    value: corpus.total_rows,
    suffix: "",
    label: "Deduplicated training corpus rows",
  },
  {
    icon: Clock,
    display: "< 2 sec",
    label: "End-to-end priority classification",
  },
  {
    icon: Gavel,
    value: 8,
    suffix: "",
    label: "Supported legal matter categories",
    expandableCategories: true,
  },
] as const;

export function StatsBar() {
  const [showCategories, setShowCategories] = useState(false);

  return (
    <section className="px-5 py-14 sm:px-8 lg:px-10 md:py-18">
      <div className="glass-panel mx-auto max-w-[1320px] overflow-hidden rounded-2xl border border-border">
        <div className="grid grid-cols-2 lg:grid-cols-4">
          {stats.map((stat, i) => {
            const Icon = stat.icon;
            const body = (
              <div className="group flex flex-col items-center">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/[0.08] text-primary">
                  <Icon className="h-4.5 w-4.5" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <p className="font-display tnum mt-3.5 text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                  {"display" in stat ? stat.display : <CountUp value={stat.value} suffix={stat.suffix} />}
                </p>
                <p className="mt-2 text-xs sm:text-sm leading-snug text-muted-foreground">
                  {stat.label}
                </p>
                {"expandableCategories" in stat && (
                  <button
                    type="button"
                    aria-expanded={showCategories}
                    onClick={() => setShowCategories((v) => !v)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span>{showCategories ? "Hide list" : "View 8 categories"}</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showCategories ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                )}
              </div>
            );
            return (
              <Reveal
                key={stat.label}
                delay={i * 90}
                className="border-b border-border/80 odd:border-r lg:border-b-0 lg:border-r lg:last:border-r-0 [&:nth-last-child(-n+2)]:border-b-0 lg:[&:nth-last-child(-n+2)]:border-b-0"
              >
                {"href" in stat ? (
                  <a
                    href={stat.href}
                    className="block h-full cursor-pointer px-5 py-7 text-center transition-colors duration-200 hover:bg-primary/[0.05] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {body}
                    <span className="sr-only"> — view evaluation tables</span>
                  </a>
                ) : (
                  <div className="px-5 py-7 text-center">{body}</div>
                )}
              </Reveal>
            );
          })}
        </div>
        {showCategories && (
          <div className="border-t border-border bg-surface/60 px-5 py-3.5 text-center">
            <p className="text-xs font-medium text-muted-foreground">
              Trained CART matter categories:{" "}
              <span className="text-foreground">{SUPPORTED_CATEGORIES.join(" · ")}</span>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
