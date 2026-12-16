import { useCallback, useState, useMemo } from "react";
import {
  ArrowRight,
  ChevronDown,
  Clock,
  FileUp,
  Gavel,
  RotateCcw,
  Scale,
} from "lucide-react";
import { Reveal } from "./Reveal";
import { APP_URL } from "./constants";
import { EvidenceUploadLoader } from "../ui/EvidenceUploadLoader";

export type SeverityType = "No Injury" | "Minor" | "Major / Fatal";
export type VulnerabilityType = "Standard / Corporate" | "Impoverished / Undertrial" | "Child / Exploited";
export type ImbalanceType = "Equal Standing" | "Severe Asymmetry";
export type CategoryType = "Criminal / Violent" | "Constitutional / Writ" | "Excise / Tax" | "Property / Land";

interface CasePreset {
  id: string;
  badge: string;
  statutoryTag: string;
  title: string;
  summary: string;
  category: CategoryType;
  severity: SeverityType;
  vulnerability: VulnerabilityType;
  imbalance: ImbalanceType;
}

const PRESETS: CasePreset[] = [
  {
    id: "child-missing",
    badge: "Child Endangerment",
    statutoryTag: "Sec 363/364A IPC",
    title: "9-Year-Old Child Missing from Public Park (Sec 363/364A IPC · Sec 137 BNS)",
    summary:
      "A minor was abducted from a community playground. CCTV footage shows an unknown individual leading the child away. Immediate investigative triage required before trail goes cold.",
    category: "Criminal / Violent",
    severity: "Major / Fatal",
    vulnerability: "Child / Exploited",
    imbalance: "Severe Asymmetry",
  },
  {
    id: "fatal-violent",
    badge: "Fatal Violent Crime",
    statutoryTag: "Sec 302 IPC / 103 BNS",
    title: "Armed Homicide & Fatal Assault (Sec 302 IPC / Sec 103 BNS)",
    summary:
      "Fatal violent altercation resulting in casualty. Eyewitness depositions recorded; fast-track sessions listing required under BNSS §251 to avert witness intimidation.",
    category: "Criminal / Violent",
    severity: "Major / Fatal",
    vulnerability: "Standard / Corporate",
    imbalance: "Severe Asymmetry",
  },
  {
    id: "pocso-child",
    badge: "POCSO Protection",
    statutoryTag: "Sec 4/6 POCSO",
    title: "Aggravated Minor Exploitation & Abuse (Sections 4 & 6 POCSO Act)",
    summary:
      "Child victim of sexual assault. Section 35 POCSO Act explicitly mandates recording deposition within 30 days and priority bench disposal within 1 year.",
    category: "Criminal / Violent",
    severity: "Major / Fatal",
    vulnerability: "Child / Exploited",
    imbalance: "Severe Asymmetry",
  },
  {
    id: "undertrial-bail",
    badge: "Article 21 Habeas / Bail",
    statutoryTag: "Sec 436A CrPC",
    title: "5 Years Incarceration Without Trial (Hussainara Mandate · Sec 436A CrPC)",
    summary:
      "Impoverished undertrial detained on unproven petty theft charges for 60 consecutive months without a single substantive hearing date.",
    category: "Constitutional / Writ",
    severity: "Major / Fatal",
    vulnerability: "Impoverished / Undertrial",
    imbalance: "Severe Asymmetry",
  },
  {
    id: "gst-commercial",
    badge: "Commercial Fraud & Tax",
    statutoryTag: "Sec 420 IPC / CCA",
    title: "Rs. 45 Lakh Input Tax Credit Discrepancy (Sec 420 IPC / Comm. Courts Act)",
    summary:
      "Disputed supplier invoices and GST filing reconciliation between two solvent manufacturing firms. Pure contractual accounting dispute with zero bodily harm.",
    category: "Excise / Tax",
    severity: "No Injury",
    vulnerability: "Standard / Corporate",
    imbalance: "Equal Standing",
  },
  {
    id: "land-boundary",
    badge: "Civil Property Dispute",
    statutoryTag: "Order 39 CPC",
    title: "Agricultural Boundary Injunction Between Adjoining Farmlands (Order 39 CPC)",
    summary:
      "Survey boundary demarcation discrepancy over 0.25 acres between private titleholders. Title documents on record with no threat to physical occupancy.",
    category: "Property / Land",
    severity: "No Injury",
    vulnerability: "Standard / Corporate",
    imbalance: "Equal Standing",
  },
];

export function TriageSandbox() {
  const [selectedPresetId, setSelectedPresetId] = useState<string>("child-missing");
  const [category, setCategory] = useState<CategoryType>("Criminal / Violent");
  const [severity, setSeverity] = useState<SeverityType>("Major / Fatal");
  const [vulnerability, setVulnerability] = useState<VulnerabilityType>("Child / Exploited");
  const [imbalance, setImbalance] = useState<ImbalanceType>("Severe Asymmetry");
  const [isEvidenceLoaderOpen, setIsEvidenceLoaderOpen] = useState(false);
  const [extraEvidenceCount, setExtraEvidenceCount] = useState(0);
  const handleEvidenceComplete = useCallback(() => setExtraEvidenceCount((count) => count + 3), []);

  const activePreset = PRESETS.find((p) => p.id === selectedPresetId) ?? null;
  const [fallbackPresetId, setFallbackPresetId] = useState<string>("child-missing");
  const [showContextPath, setShowContextPath] = useState(false);
  const [showComparison, setShowComparison] = useState(true);

  // Load a preset
  const handleSelectPreset = (p: CasePreset) => {
    setSelectedPresetId(p.id);
    setFallbackPresetId(p.id);
    setCategory(p.category);
    setSeverity(p.severity);
    setVulnerability(p.vulnerability);
    setImbalance(p.imbalance);
  };

  const handleResetToPreset = () => {
    const target = PRESETS.find((p) => p.id === fallbackPresetId) ?? PRESETS[0];
    if (target) handleSelectPreset(target);
  };

  // Determine priority deterministically (mirrors CART decision tree logic & statutory engine)
  const triageResult = useMemo(() => {
    const isFatalOrMajor = severity === "Major / Fatal";
    const isChildOrUndertrial = vulnerability !== "Standard / Corporate";
    const isViolent = category === "Criminal / Violent";
    const isConstitutional = category === "Constitutional / Writ";

    // 1. Compute Priority Tier
    // High Priority Conditions (Articles 21, 23, 24)
    // Severe Power Imbalance acts as a constitutional multiplier under Article 14
    const isHigh =
      isFatalOrMajor ||
      isChildOrUndertrial ||
      isViolent ||
      (imbalance === "Severe Asymmetry" && severity === "Minor");

    const isMedium =
      !isHigh &&
      (severity === "Minor" ||
        isConstitutional ||
        category === "Excise / Tax" ||
        imbalance === "Severe Asymmetry");

    const tier: "High" | "Medium" | "Low" = isHigh
      ? "High"
      : isMedium
      ? "Medium"
      : "Low";

    // 2. Derive Statutory Sections
    let statutory = {
      primary: "Order 39 Rules 1 & 2 CPC · Specific Relief Act §38",
      statute: "Code of Civil Procedure, 1908 & Specific Relief Act, 1963",
      secondary: "Section 53A Transfer of Property Act 1882",
      tag: "Property / Land Injunction",
    };

    if (selectedPresetId === "child-missing") {
      statutory = {
        primary: "Section 363 / 364A IPC · Section 137(2) BNS",
        statute: "Indian Penal Code 1860 / Bharatiya Nyaya Sanhita 2023",
        secondary: "Bachpan Bachao Mandate & CrPC §154 Tracking",
        tag: "Kidnapping / Missing Person",
      };
    } else if (selectedPresetId === "fatal-violent") {
      statutory = {
        primary: "Section 302 IPC / Section 103 BNS",
        statute: "Indian Penal Code 1860 / Bharatiya Nyaya Sanhita 2023",
        secondary: "Code of Criminal Procedure §309 / BNSS §251",
        tag: "Homicide / Fatal Offense",
      };
    } else if (selectedPresetId === "pocso-child") {
      statutory = {
        primary: "Sections 4 & 6 POCSO Act 2012 · Section 376 IPC / Sec 64 BNS",
        statute: "Protection of Children from Sexual Offences Act, 2012",
        secondary: "Mandatory In-Camera Recording (POCSO §35)",
        tag: "Child Protection / Sexual Assault",
      };
    } else if (selectedPresetId === "undertrial-bail") {
      statutory = {
        primary: "Section 436A CrPC / Section 479 BNSS · Article 21",
        statute: "Code of Criminal Procedure 1973 / Bharatiya Nagarik Suraksha Sanhita 2023",
        secondary: "Hussainara Khatoon Directive on Undertrial Liberty",
        tag: "Unconstitutional Incarceration",
      };
    } else if (selectedPresetId === "gst-commercial") {
      statutory = {
        primary: "Section 420 IPC / Commercial Courts Act 2015",
        statute: "Indian Penal Code 1860 & Commercial Courts Act, 2015",
        secondary: "Sections 67 & 132 Central GST Act 2017",
        tag: "Commercial / Fiscal Discrepancy",
      };
    } else if (selectedPresetId === "land-boundary") {
      statutory = {
        primary: "Order 39 Rules 1 & 2 CPC · Specific Relief Act §38",
        statute: "Code of Civil Procedure, 1908 & Specific Relief Act, 1963",
        secondary: "Section 53A Transfer of Property Act 1882",
        tag: "Civil Property Injunction",
      };
    } else {
      // Dynamic computation based on active tactile controls
      if (category === "Criminal / Violent") {
        if (vulnerability === "Child / Exploited") {
          statutory = {
            primary: "Sections 4 & 6 POCSO Act 2012 · Section 363 IPC",
            statute: "Protection of Children from Sexual Offences Act, 2012",
            secondary: "Section 137(2) BNS · Special POCSO Jurisdiction",
            tag: "Child Protection / Bodily Safety",
          };
        } else if (severity === "Major / Fatal") {
          statutory = {
            primary: "Section 302 IPC / Section 103 BNS",
            statute: "Indian Penal Code 1860 / Bharatiya Nyaya Sanhita 2023",
            secondary: "Code of Criminal Procedure §309 / BNSS §251",
            tag: "Fatal / Grievous Violence",
          };
        } else {
          statutory = {
            primary: "Sections 324 & 326 IPC / Sections 117 & 118 BNS",
            statute: "Indian Penal Code 1860 / Bharatiya Nyaya Sanhita 2023",
            secondary: "Cognizable Offense · Bail Verification under CrPC §437",
            tag: "Grievous Hurt / Armed Assault",
          };
        }
      } else if (category === "Constitutional / Writ") {
        if (vulnerability === "Impoverished / Undertrial") {
          statutory = {
            primary: "Section 436A CrPC / Section 479 BNSS · Article 21",
            statute: "Code of Criminal Procedure 1973 / Bharatiya Nagarik Suraksha Sanhita 2023",
            secondary: "Habeas Corpus & Hussainara Speedy Trial Doctrine",
            tag: "Undertrial Personal Liberty",
          };
        } else {
          statutory = {
            primary: "Articles 226 & 227 of the Constitution of India",
            statute: "Constitution of India",
            secondary: "Supervisory High Court Writ Review",
            tag: "Constitutional Remedy",
          };
        }
      } else if (category === "Excise / Tax") {
        statutory = {
          primary: "Section 420 IPC / Commercial Courts Act 2015",
          statute: "Indian Penal Code 1860 & Commercial Courts Act, 2015",
          secondary: "Sections 67 & 132 Central GST Act 2017",
          tag: "Revenue / Commercial Adjudication",
        };
      } else {
        statutory = {
          primary: "Order 39 Rules 1 & 2 CPC · Specific Relief Act §38",
          statute: "Code of Civil Procedure, 1908 & Specific Relief Act, 1963",
          secondary: "Section 53A Transfer of Property Act 1882",
          tag: "Realty Injunction & Boundary Title",
        };
      }
    }

    // 3. Compute Turnaround Time Targets (without unverified percentages)
    let tat = {
      hearingWindow: "24–72 Hours",
      disposalTarget: "30–90 Days",
      riskLevel: "Immediate Life / Liberty Risk",
    };

    if (tier === "Medium") {
      tat = {
        hearingWindow: "7–14 Days",
        disposalTarget: "90–180 Days",
        riskLevel: "Elevated Economic / Rights Impact",
      };
    } else if (tier === "Low") {
      tat = {
        hearingWindow: "30–60 Days",
        disposalTarget: "180–365 Days",
        riskLevel: "Standard Civil / Property Schedule",
      };
    }

    const contributingFactors = [
      category.split(" / ")[0],
      `Harm: ${severity}`,
      `Vulnerability: ${vulnerability.split(" / ")[0]}`,
      `Balance: ${imbalance}`,
    ];

    const tracePath = [
      `Rule 1 · Harm Severity = "${severity}" → ${isFatalOrMajor ? "Triggers Tier 1 branch" : "Check vulnerability & category"}`,
      `Rule 2 · Party Vulnerability = "${vulnerability.split(" / ")[0]}" → ${isChildOrUndertrial ? "Protective custody / child safeguard matched" : "No special vulnerability elevation"}`,
      `Rule 3 · Category "${category.split(" / ")[0]}" + Balance "${imbalance}" → Assigned ${tier} Priority`,
    ];

    // 4. Return Tier-Consistent Assessment Details
    if (tier === "High") {
      const waitDays = category === "Criminal / Violent" ? "~7.4 Years (illustrative)" : "~5.8 Years (illustrative)";
      const legacyPosition = category === "Criminal / Violent" ? 18420 : 14190;
      return {
        tier,
        statutory,
        tat,
        contributingFactors,
        tracePath,
        color: "var(--priority-high)",
        badgeText: "High Priority · Tier 1",
        queueApproach: "Priority Intervention Track",
        urgencyConsideration: "Evaluated immediately on intake facts",
        legacyQueue: `~#${legacyPosition.toLocaleString()} in FIFO queue`,
        legacyWait: waitDays,
        docketPosition: "Tier 1 Priority Queue",
        articleEngaged: isChildOrUndertrial
          ? "Articles 21 & 24 (Personal Liberty & Child Protection)"
          : imbalance === "Severe Asymmetry"
          ? "Articles 14 & 21 (Procedural Equality & Life Protection)"
          : "Article 21 (Personal Liberty & Timely Review)",
        rationale:
          imbalance === "Severe Asymmetry"
            ? "Critical bodily harm or liberty risk combined with structural party asymmetry places this matter in Tier 1 under rule-based review."
            : "Severe threat to personal liberty or physical safety detected across case facts, preventing standard chronological delay.",
        action: "Listed for expedited preliminary review (24–72 hour window)",
        anavayaNote: "Prioritized for early bench listing based on severe harm, liberty, or vulnerability indicators.",
      };
    }

    if (tier === "Medium") {
      return {
        tier,
        statutory,
        tat,
        contributingFactors,
        tracePath,
        color: "var(--priority-medium)",
        badgeText: "Medium Priority · Tier 2",
        queueApproach: "Structured Supervisory Track",
        urgencyConsideration: "Balanced ahead of routine civil matters",
        legacyQueue: "~#11,350 in FIFO queue",
        legacyWait: "~4.2 Years (illustrative)",
        docketPosition: "Tier 2 Supervisory Queue",
        articleEngaged:
          imbalance === "Severe Asymmetry"
            ? "Article 14 (Equal Protection Against Procedural Asymmetry)"
            : "Articles 19(1)(g) & 265 (Commercial & Statutory Adjudication)",
        rationale:
          imbalance === "Severe Asymmetry"
            ? "Resource imbalance without acute physical peril elevates review onto the structured Tier 2 supervisory calendar."
            : "Substantive economic or non-violent statutory dispute scheduled reliably without displacing acute Tier 1 liberty matters.",
        action: "Scheduled on supervisory calendar (7–14 day window)",
        anavayaNote: "Routed to structured priority review without displacing urgent life-and-liberty cases.",
      };
    }

    // Low Priority
    return {
      tier,
      statutory,
      tat,
      contributingFactors,
      tracePath,
      color: "var(--priority-low)",
      badgeText: "Low Priority · Tier 3",
      queueApproach: "Standard Chronological Docket",
      urgencyConsideration: "No acute safety or liberty escalation triggered",
      legacyQueue: "~#22,600 in FIFO queue",
      legacyWait: "~8.5 Years (illustrative)",
      docketPosition: "Tier 3 Standard Civil Queue",
      articleEngaged: "Article 300A & CPC Order 39 (Routine Property Adjudication)",
      rationale:
        "Routine boundary or title adjudication with no bodily harm, vulnerable party status, or severe institutional asymmetry on record.",
      action: "Listed on standard civil calendar (30–60 day window)",
      anavayaNote: "Scheduled in normal chronological civil order; acute liberty and safety filings retain precedence.",
    };
  }, [category, severity, vulnerability, imbalance, selectedPresetId]);

  return (
    <section className="relative px-5 py-14 sm:px-8 lg:px-10 md:py-20">
      <div className="mx-auto w-full max-w-[1320px]">
        <Reveal>
          <div className="text-center">
            <span className="eyebrow">Interactive Simulator</span>
            <h2 className="heading-section mx-auto mt-3 max-w-3xl text-foreground">
              Try case triage
            </h2>
            <p className="body-1 mx-auto mt-3 max-w-2xl text-muted-foreground">
              Choose a sample case or adjust its facts.
            </p>
          </div>
        </Reveal>

        {/* Balanced Preset Selector: 2-column mobile, 3x2 desktop */}
        <div className="mt-8 grid grid-cols-2 gap-2.5 md:grid-cols-3">
          {PRESETS.map((p) => {
            const isSelected = selectedPresetId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectPreset(p)}
                className={`flex min-h-11 flex-col items-start justify-between gap-1 rounded-xl border px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:flex-row sm:items-center ${
                  isSelected
                    ? "border-primary bg-primary/[0.1] text-foreground"
                    : "border-border bg-card/70 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                }`}
              >
                <span className="text-xs sm:text-sm font-semibold text-foreground leading-snug">
                  {p.badge}
                </span>
                <span className="shrink-0 rounded bg-surface px-2 py-0.5 font-mono text-xs text-muted-foreground">
                  {p.statutoryTag}
                </span>
              </button>
            );
          })}
        </div>

        {/* Mobile Compact Sticky Priority Summary Banner */}
        <div className="sticky top-[4.75rem] z-20 mt-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-2.5 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: triageResult.color }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-foreground truncate">
                {triageResult.tier} Priority
              </p>
              <p className="text-xs text-muted-foreground truncate">
                Hearing: {triageResult.tat.hearingWindow}
              </p>
            </div>
          </div>
          <a
            href="#sim-result"
            className="shrink-0 rounded-lg border border-primary/40 bg-primary/[0.08] px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15"
          >
            View reasoning ↓
          </a>
        </div>

        {/* Sandbox Core Stage */}
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[0.46fr_0.54fr] lg:gap-8">
          {/* Left Column: Selected Narrative at TOP + Case Parameters */}
          <div className="glass-panel rounded-xl border border-border p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3.5">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-primary/30 bg-primary/[0.08] text-primary">
                  <Gavel className="h-4 w-4" aria-hidden="true" />
                </span>
                <h3 className="font-display text-base font-semibold text-foreground">
                  Case Facts &amp; Parameters
                </h3>
              </div>
              {!activePreset && (
                <button
                  type="button"
                  onClick={handleResetToPreset}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-surface/60 px-2.5 text-xs font-medium text-primary hover:border-primary/45 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset to sample</span>
                </button>
              )}
            </div>

            {/* 1. Selected Scenario Summary First (per spec §09.C) */}
            <div className="mt-4 rounded-xl border border-primary/25 bg-primary/[0.04] p-3.5 text-xs leading-relaxed">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-primary">
                  {activePreset ? activePreset.badge : "Custom Case Facts"}
                </span>
                <span className="rounded bg-surface px-2 py-0.5 font-mono text-xs text-muted-foreground">
                  {triageResult.statutory.primary.split(" · ")[0]}
                </span>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-foreground/85">
                {activePreset
                  ? activePreset.summary
                  : `Matter in ${category} with ${severity.toLowerCase()} harm, ${vulnerability.toLowerCase()} parties, and ${imbalance.toLowerCase()}.`}
              </p>
            </div>

            {/* 2. Matter Category */}
            <div className="mt-5">
              <p className="text-xs font-semibold text-muted-foreground">Matter Category</p>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  ["Criminal / Violent", "Constitutional / Writ", "Excise / Tax", "Property / Land"] as CategoryType[]
                ).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={category === cat}
                    onClick={() => {
                      setSelectedPresetId("");
                      setCategory(cat);
                    }}
                    className={`min-h-10 rounded-lg border px-2.5 py-2 text-center text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      category === cat
                        ? "border-primary bg-primary/[0.12] text-primary font-semibold"
                        : "border-border bg-surface/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {cat.split(" / ")[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Injury Severity */}
            <div className="mt-4">
              <p className="text-xs font-semibold text-muted-foreground">Injury Severity</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(["No Injury", "Minor", "Major / Fatal"] as SeverityType[]).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    aria-pressed={severity === sev}
                    onClick={() => {
                      setSelectedPresetId("");
                      setSeverity(sev);
                    }}
                    className={`min-h-10 rounded-lg border px-2 py-2 text-center text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      severity === sev
                        ? "border-primary bg-primary/[0.12] text-primary font-semibold"
                        : "border-border bg-surface/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            {/* 4. Party Vulnerability */}
            <div className="mt-4">
              <p className="text-xs font-semibold text-muted-foreground">Vulnerability</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(
                  ["Standard / Corporate", "Impoverished / Undertrial", "Child / Exploited"] as VulnerabilityType[]
                ).map((vuln) => (
                  <button
                    key={vuln}
                    type="button"
                    aria-pressed={vulnerability === vuln}
                    onClick={() => {
                      setSelectedPresetId("");
                      setVulnerability(vuln);
                    }}
                    className={`min-h-10 rounded-lg border px-2 py-2 text-center text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      vulnerability === vuln
                        ? "border-primary bg-primary/[0.12] text-primary font-semibold"
                        : "border-border bg-surface/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {vuln.split(" / ")[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* 5. Power Imbalance */}
            <div className="mt-4">
              <p className="text-xs font-semibold text-muted-foreground">Power Imbalance</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(["Equal Standing", "Severe Asymmetry"] as ImbalanceType[]).map((imb) => (
                  <button
                    key={imb}
                    type="button"
                    aria-pressed={imbalance === imb}
                    onClick={() => {
                      setSelectedPresetId("");
                      setImbalance(imb);
                    }}
                    className={`min-h-10 rounded-lg border px-2.5 py-2 text-center text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      imbalance === imb
                        ? "border-primary bg-primary/[0.12] text-primary font-semibold"
                        : "border-border bg-surface/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {imb}
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-5 border-t border-border/70 pt-3 text-xs text-muted-foreground">
              Interactive demo of 4 primary filing categories. The production CART classifier supports all 8 legal categories across the full workbench.
            </p>
          </div>

          {/* Right Column: Structured Priority Output (Levels 1-6) */}
          <div id="sim-result" className="flex flex-col gap-5 scroll-mt-24">
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="h-1 w-full" style={{ backgroundColor: triageResult.color }} aria-hidden="true" />
              <div className="p-5 sm:p-6">
                {/* LEVEL 1: Priority status & label */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs font-bold uppercase tracking-wider text-foreground">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: triageResult.color }} aria-hidden="true" />
                    <span>{triageResult.badgeText}</span>
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    Priority decision
                  </span>
                </div>

                {/* LEVEL 2: Concise explanation */}
                <div className="mt-4">
                  <h4 className="font-display text-2xl font-bold text-foreground">
                    {triageResult.tier} Priority
                  </h4>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {triageResult.rationale}
                  </p>
                </div>

                {/* LEVEL 3: Key contributing factors */}
                <div className="mt-4 border-t border-border pt-4">
                  <p className="text-xs font-semibold text-muted-foreground mb-2">
                    Key contributing factors
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {triageResult.contributingFactors.map((factor) => (
                      <span
                        key={factor}
                        className="rounded-md border border-border bg-surface/70 px-2.5 py-1 text-xs font-medium text-foreground"
                      >
                        {factor}
                      </span>
                    ))}
                  </div>
                </div>

                {/* LEVEL 4: Recommended hearing window & disposal target (clean 2-col row, zero duplicate text) */}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Recommended hearing window</p>
                    <p className="mt-0.5 font-display text-base font-bold text-foreground">
                      {triageResult.tat.hearingWindow}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Target disposal horizon</p>
                    <p className="mt-0.5 font-display text-base font-bold text-foreground">
                      {triageResult.tat.disposalTarget}
                    </p>
                  </div>
                </div>

                {/* LEVEL 5: Applicable statutory references */}
                <div className="mt-4 border-t border-border pt-4">
                  <p className="text-xs font-medium text-muted-foreground">Applicable statutory reference</p>
                  <p className="mt-0.5 text-sm font-semibold text-foreground">
                    {triageResult.statutory.primary}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {triageResult.statutory.statute} · {triageResult.statutory.secondary}
                  </p>
                </div>

                {/* LEVEL 6: Expandable constitutional context & decision path */}
                <div className="mt-4 border-t border-border pt-3">
                  <button
                    type="button"
                    aria-expanded={showContextPath}
                    onClick={() => setShowContextPath((v) => !v)}
                    className="flex w-full min-h-10 items-center justify-between text-left text-xs font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Constitutional context &amp; decision path</span>
                    </span>
                    <ChevronDown className={`h-4 w-4 transition-transform duration-150 ${showContextPath ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                  {showContextPath && (
                    <div className="mt-2.5 space-y-2 rounded-lg border border-border bg-surface/50 p-3.5 text-xs">
                      <p className="font-medium text-foreground">
                        Constitutional context: <span className="font-normal text-muted-foreground">{triageResult.articleEngaged}</span>
                      </p>
                      <ol className="space-y-1 text-muted-foreground list-disc pl-4">
                        {triageResult.tracePath.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Simplified Docket Placement Comparison (clearly labelled as Illustrative Simulation) */}
            <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
              <button
                type="button"
                aria-expanded={showComparison}
                onClick={() => setShowComparison((v) => !v)}
                className="flex w-full items-center justify-between gap-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <div>
                  <h4 className="font-display text-sm font-semibold text-foreground">
                    Docket Placement Comparison
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Illustrative simulation comparing queue models
                  </p>
                </div>
                <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-150 ${showComparison ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>

              {showComparison && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 border-t border-border pt-4 text-xs">
                  <div className="rounded-lg border border-border bg-surface/40 p-3.5 space-y-1.5">
                    <p className="font-semibold text-muted-foreground flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Traditional chronological queue</span>
                    </p>
                    <p className="text-sm font-semibold text-foreground">{triageResult.legacyQueue}</p>
                    <p className="text-muted-foreground">
                      Urgency check: None (strict filing order) · Est. wait: {triageResult.legacyWait}
                    </p>
                  </div>

                  <div className="rounded-lg border border-primary/35 bg-primary/[0.05] p-3.5 space-y-1.5">
                    <p className="font-semibold text-primary">
                      Anavaya priority-based review
                    </p>
                    <p className="text-sm font-semibold text-foreground">{triageResult.docketPosition}</p>
                    <p className="text-muted-foreground">{triageResult.anavayaNote}</p>
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setIsEvidenceLoaderOpen(true)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:text-primary cursor-pointer"
                >
                  <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Attach sample evidence</span>
                  {extraEvidenceCount > 0 && (
                    <span className="rounded-full bg-primary px-1.5 py-0.5 font-mono text-xs text-primary-foreground">
                      +{extraEvidenceCount}
                    </span>
                  )}
                </button>

                <a
                  href={APP_URL}
                  className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                >
                  <span>Open Live Dashboard</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Evidence Upload Loader Modal */}
      <EvidenceUploadLoader
        isOpen={isEvidenceLoaderOpen}
        onClose={() => setIsEvidenceLoaderOpen(false)}
        caseTitle={activePreset?.title || "Active Case Dossier"}
        onComplete={handleEvidenceComplete}
      />
    </section>
  );
}
