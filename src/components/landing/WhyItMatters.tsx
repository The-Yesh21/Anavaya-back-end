import { Eye, ShieldCheck, UserCheck } from "lucide-react";
import { Reveal } from "./Reveal";
import { DepthCarousel } from "./DepthCarousel";

const safeguards = [
  {
    icon: UserCheck,
    title: "Judicial discretion preserved",
    text: "Anavaya supports intake sorting only. The presiding judge retains full discretion over scheduling, bail, and adjudication.",
  },
  {
    icon: Eye,
    title: "Reviewable decision path",
    text: "Every priority output lists the exact rule splits, statutory references, and human-review requirements behind it.",
  },
  {
    icon: ShieldCheck,
    title: "Local evidence handling",
    text: "Documents, transcripts, and extractions stay on the court host infrastructure without external cloud uploads.",
  },
];

export function WhyItMatters() {
  return (
    <section id="why" className="px-5 py-14 sm:px-8 lg:px-10 md:py-20">
      <div className="mx-auto max-w-[1320px]">
        <Reveal>
          <span className="eyebrow">Safeguards &amp; Boundaries</span>
          <h2 className="heading-section mt-2 text-foreground">Judicial oversight and privacy</h2>
          <p className="body-1 mt-3 max-w-2xl text-muted-foreground">
            Court staff and presiding officers can inspect every document excerpt, extracted fact, and deterministic tree rule before acting on a priority tier.
          </p>
        </Reveal>
        <DepthCarousel items={safeguards} label="Judicial oversight and privacy" />

        <Reveal delay={120}>
          <div className="mt-6 grid gap-4 rounded-xl border border-border bg-card p-5 sm:p-6 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Strict separation from scoring</h3>
              <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">
                Language models extract and summarize raw filings only. Neither LLM generation nor live courtroom video/audio cues influence CART case priority or BERE bail eligibility calculations.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground">Chakshu AI observation scope</h3>
              <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">
                Live courtroom facial landmarks provide optional observational visual notes for remote hearing coordination—never scientific proof of deception, witness credibility, guilt, or innocence.
              </p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
