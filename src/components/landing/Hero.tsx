import { Scale } from "lucide-react";
import { Reveal } from "./Reveal";
import { TechText } from "@/components/ui/TechText";
import { SideRays } from "@/components/ui/SideRays";
import { APP_URL } from "./constants";

import { CourtroomScene } from "./CourtroomScene";

export function Hero() {
  return (
    <section
      id="top"
      className="snap-section relative isolate justify-center overflow-hidden px-5 pt-24 pb-12 sm:px-8 lg:px-12 lg:pt-24 lg:pb-14"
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

      <div className="mx-auto grid w-full max-w-[1360px] items-center gap-10 lg:grid-cols-[minmax(0,0.48fr)_minmax(0,0.52fr)] lg:gap-12 xl:gap-16">
        <div className="relative z-10">
          <Reveal delay={40}>
            <nav
              aria-label="Breadcrumb"
              className="mb-3.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground/80"
            >
              <a href="/" className="transition-colors hover:text-foreground">
                Judicial Dashboard
              </a>
              <span aria-hidden="true" className="text-muted-foreground/45">/</span>
              <span className="font-medium text-foreground/95">Anavaya Overview</span>
              <span aria-hidden="true" className="text-muted-foreground/45">·</span>
              <a href="#triage-sandbox" className="transition-colors hover:text-foreground">
                Triage Sandbox
              </a>
              <span aria-hidden="true" className="text-muted-foreground/45">·</span>
              <a href="#how-priority-is-given" className="transition-colors hover:text-foreground">
                Decision Logic
              </a>
            </nav>
          </Reveal>

          <Reveal delay={90}>
            <span className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-card/65 px-3 py-1 text-[11px] font-semibold tracking-[0.18em] uppercase text-primary backdrop-blur-sm">
              <Scale className="h-3.5 w-3.5 text-accent" strokeWidth={1.9} aria-hidden="true" />
              <span>AI-Powered Justice</span>
            </span>
          </Reveal>

          <Reveal delay={150}>
            <h1 className="heading-hero mt-4 text-foreground">
              Every Case Matters.
              <span className="sr-only"> Anavaya sorts it.</span>
              <span
                aria-hidden="true"
                className="mt-2 block h-14 w-full max-w-[34rem] sm:h-16 md:h-[4.5rem] text-primary"
              >
                <TechText
                  text="Anavaya sorts it."
                  fontFamily='"Inter Tight", ui-sans-serif, system-ui, sans-serif'
                  fontWeight={700}
                  fontSize={64}
                  letterSpacing={-0.03}
                  align="left"
                  color="currentColor"
                  accentColor="#A68B5B"
                  reveal="area"
                  dashLength={3}
                  dashGap={3}
                  specks={4}
                  sweep={false}
                  intro="type"
                  introDuration={1.15}
                  clickKick={true}
                  draggable={true}
                  guides={false}
                />
              </span>
            </h1>
          </Reveal>

          <Reveal delay={260}>
            <p className="body-1 mt-4 max-w-lg text-muted-foreground">
              Anavaya helps court staff triage filings and review the evidence and decision path behind each priority.
            </p>
          </Reveal>

          <Reveal delay={330}>
            <div className="mt-7 flex flex-wrap items-center gap-5">
              <a
                href={APP_URL}
                className="group inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-xs transition-all duration-200 hover:bg-primary/90 hover:-translate-y-0.5 active:translate-y-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:w-auto"
              >
                <span>Try Anavaya Now</span>
                <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-1">
                  →
                </span>
              </a>
              <a
                href="#how-priority-is-given"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors duration-200 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span>Inspect Decision Logic</span>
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
