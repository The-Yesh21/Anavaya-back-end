import { ChevronDown } from "lucide-react";
import { Reveal } from "./Reveal";

export interface JudicialFaqItem {
  question: string;
  answer: string;
}

export const JUDICIAL_FAQS: readonly JudicialFaqItem[] = [
  {
    question: "Does Anavaya use an AI language model to decide case priority or bail?",
    answer:
      "No. The local language model extracts structured case facts and summarizes documents only. Case priority (High, Medium, or Low) is assigned solely by an auditable CART Decision Tree, and Bail Intelligence (BERE) evaluates statutory remedies under BNSS 2023 and CrPC 1973 through a deterministic rule engine.",
  },
  {
    question: "How does Anavaya handle constitutional protections under Articles 21 and 14?",
    answer:
      "Anavaya runs rule-based checks across merged case dockets for Article 21 personal liberty triggers (detention, bail urgency, habeas corpus, medical jeopardy) and Article 14 equality safeguards, surfacing cited reasoning alongside every Decision Tree path and PDF dossier.",
  },
  {
    question: "How does multi-document corroboration prevent single-page bias?",
    answer:
      "Instead of ranking each PDF independently, Anavaya merges facts across FIRs, charge sheets, medical records, and witness transcripts—recording severity escalation, cross-document contradictions, and evidence provenance before running the Decision Tree once on the whole case.",
  },
  {
    question: "What does the BERE Bail Intelligence engine evaluate?",
    answer:
      "BERE maps extracted statutory sections, custody duration, remand dates, and special legislation restrictions (NDPS, UAPA, PMLA, POCSO, SC/ST Act, and JJ Act) across 8 independent Indian bail pathways—highlighting missing records for judicial verification without predicting guilt or outcomes.",
  },
  {
    question: "Does Chakshu AI courtroom telemetry influence case priority or bail scores?",
    answer:
      "Never. Chakshu live courtroom transcription and facial observation telemetry remain strictly decoupled from both the CART case prioritisation tree and the BERE statutory bail applicability engine.",
  },
] as const;

export function JudicialFAQ() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="px-6 py-16 md:px-10 md:py-24"
    >
      <div className="mx-auto max-w-[1320px]">
        <Reveal delay={60}>
          <div className="mx-auto max-w-2xl text-center">
            <p className="font-mono text-xs font-semibold tracking-[0.2em] uppercase text-primary">
              Judicial &amp; Architecture FAQ
            </p>
            <h2 id="faq-heading" className="heading-section mt-3 text-foreground">
              Deterministic triage, transparent rules
            </h2>
            <p className="body-1 mt-3 text-muted-foreground">
              How Anavaya separates language extraction from statutory priority and bail evaluation.
            </p>
          </div>
        </Reveal>

        <div className="mx-auto mt-10 max-w-4xl space-y-3">
          {JUDICIAL_FAQS.map((item, idx) => (
            <Reveal key={item.question} delay={60 + idx * 45}>
              <details className="group rounded-xl border border-border bg-card px-5 py-4 transition-colors open:border-primary/45">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded text-left text-base font-semibold text-foreground marker:content-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span>{item.question}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 group-open:text-primary"
                  />
                </summary>
                <p className="mt-3 border-t border-border/60 pt-3 text-sm leading-relaxed text-muted-foreground">
                  {item.answer}
                </p>
              </details>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
