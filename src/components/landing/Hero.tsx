import { Scale } from "lucide-react";
import { Reveal } from "./Reveal";
import { TechText } from "@/components/ui/TechText";
import { SideRays } from "@/components/ui/SideRays";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { APP_URL } from "./constants";

import { CourtroomScene } from "./CourtroomScene";

export function Hero() {
  return (
    <section
      id="top"
      className="snap-section relative isolate justify-center overflow-hidden px-5 pt-24 pb-10 sm:px-8 lg:px-10 lg:pt-24 lg:pb-12"
    >
      {/* Seamless continuous atmospheric scrim keeping headline zone calm and high-contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 dark:bg-[radial-gradient(ellipse_62%_75%_at_24%_52%,rgba(8,8,8,0.78),transparent_72%)]"
      />

      {/* Restrained judicial volumetric spotlight angled smoothly toward the courtroom */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden opacity-60 dark:opacity-55"
        style={{
          maskImage:
            "radial-gradient(ellipse 88% 92% at 74% 32%, rgba(0,0,0,1) 0%, rgba(0,0,0,0.68) 48%, rgba(0,0,0,0) 86%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 88% 92% at 74% 32%, rgba(0,0,0,1) 0%, rgba(0,0,0,0.68) 48%, rgba(0,0,0,0) 86%)",
        }}
      >
        <SideRays
          rayColor1="#EADCC0"
          rayColor2="#A68B5B"
          origin="top-right"
          speed={1.2}
          intensity={1.1}
          spread={1.85}
          density={4.4}
          sharpness={0.42}
          glow={0.62}
          falloff={1.8}
          dust={0.2}
          opacity={0.76}
          followMouse={true}
          mouseInfluence={0.22}
        />
      </div>

      <div className="mx-auto grid w-full max-w-[1320px] items-center gap-8 lg:grid-cols-[minmax(0,0.48fr)_minmax(0,0.52fr)] lg:gap-12 xl:gap-14">
        <div className="relative z-10">
          <Reveal delay={60}>
            <span className="inline-flex items-center gap-2 rounded-full border border-accent/35 bg-card/75 px-3.5 py-1.5 text-xs font-semibold tracking-[0.14em] uppercase text-primary backdrop-blur-sm">
              <Scale className="h-3.5 w-3.5 text-accent" strokeWidth={1.9} aria-hidden="true" />
              <span>AI-Powered Justice</span>
            </span>
          </Reveal>

          <Reveal delay={120}>
            <h1 className="heading-hero mt-4 text-foreground">
              Every Case Matters.
              <span className="sr-only"> Anavaya sorts it.</span>
              <span
                aria-hidden="true"
                className="mt-2 block h-12 w-full max-w-[32rem] sm:h-14 md:h-[4rem] text-primary"
              >
                <TechText
                  text="Anavaya sorts it."
                  fontFamily='"Inter Tight", ui-sans-serif, system-ui, sans-serif'
                  fontWeight={700}
                  fontSize={58}
                  letterSpacing={-0.025}
                  align="left"
                  color="currentColor"
                  accentColor="#A68B5B"
                  reveal="area"
                  dashLength={3}
                  dashGap={3}
                  specks={4}
                  sweep={false}
                  intro="type"
                  introDuration={1.0}
                  clickKick={true}
                  draggable={true}
                  guides={false}
                />
              </span>
            </h1>
          </Reveal>

          <Reveal delay={200}>
            <p className="body-1 mt-4 max-w-lg text-muted-foreground">
              Anavaya helps court staff{" "}
              <HighlightedText from="left" delay={0.35} inView repeatInterval={10}>
                triage incoming filings
              </HighlightedText>{" "}
              and inspect the evidence and{" "}
              <HighlightedText from="bottom" delay={0.85} inView repeatInterval={10}>
                rule-based decision path
              </HighlightedText>{" "}
              behind every priority.
            </p>
          </Reveal>

          <Reveal delay={260}>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
              <a
                href="#triage-sandbox"
                className="group inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-xs transition-all duration-200 hover:bg-primary/90 hover:-translate-y-0.5 active:translate-y-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-auto"
              >
                <span>Try the Simulator</span>
                <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-1">
                  →
                </span>
              </a>
              <a
                href="#how-priority-is-given"
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-border bg-card/70 px-5 py-3 text-sm font-medium text-foreground transition-colors duration-200 hover:border-primary/45 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-auto"
              >
                <span>Explore Decision Logic</span>
                <span aria-hidden="true">↓</span>
              </a>
            </div>
          </Reveal>
        </div>

        <Reveal delay={210} className="w-full">
          <CourtroomScene />
        </Reveal>
      </div>
    </section>
  );
}
