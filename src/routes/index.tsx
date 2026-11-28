import { Suspense, lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Hero } from "@/components/landing/Hero";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { ProgressiveSection } from "@/components/landing/ProgressiveSection";
import { LoadBalancerHud } from "@/components/landing/LoadBalancerHud";
import { AmbientParticles } from "@/components/ui/AmbientParticles";
import { SITE_CONFIG, canonicalUrl } from "@/lib/site-config";

// Code-split below-the-fold sections so heavy dependencies (e.g. matter-js,
// 3D spirals, interactive sandboxes) load on demand instead of bloating the
// initial landing bundle.
const CaseFlow = lazy(() =>
  import("@/components/landing/CaseFlow").then((m) => ({ default: m.CaseFlow }))
);
const ProblemBand = lazy(() =>
  import("@/components/landing/ProblemStats").then((m) => ({ default: m.ProblemBand }))
);
const StatsBar = lazy(() =>
  import("@/components/landing/ProblemStats").then((m) => ({ default: m.StatsBar }))
);
const TriageSandbox = lazy(() =>
  import("@/components/landing/TriageSandbox").then((m) => ({ default: m.TriageSandbox }))
);
const PriorityRoadmap = lazy(() =>
  import("@/components/landing/PriorityRoadmap").then((m) => ({ default: m.PriorityRoadmap }))
);
const HowPriorityIsGiven = lazy(() =>
  import("@/components/landing/HowPriorityIsGiven").then((m) => ({ default: m.HowPriorityIsGiven }))
);
const ModelAccuracy = lazy(() =>
  import("@/components/landing/ModelAccuracy").then((m) => ({ default: m.ModelAccuracy }))
);
const WhyItMatters = lazy(() =>
  import("@/components/landing/WhyItMatters").then((m) => ({ default: m.WhyItMatters }))
);
const LawyerReviews = lazy(() =>
  import("@/components/landing/LawyerReviews").then((m) => ({ default: m.LawyerReviews }))
);
const Features = lazy(() =>
  import("@/components/landing/Features").then((m) => ({ default: m.Features }))
);
const TechStack = lazy(() =>
  import("@/components/landing/Features").then((m) => ({ default: m.TechStack }))
);
const TechWordmarkShowcase = lazy(() =>
  import("@/components/landing/TechWordmarkShowcase").then((m) => ({
    default: m.TechWordmarkShowcase,
  }))
);
const ClosingCTA = lazy(() =>
  import("@/components/landing/Closing").then((m) => ({ default: m.ClosingCTA }))
);
const SiteFooter = lazy(() =>
  import("@/components/landing/Closing").then((m) => ({ default: m.SiteFooter }))
);

const title = `${SITE_CONFIG.name} — ${SITE_CONFIG.tagline}`;
const description =
  "Behind every case file is a human life on hold. Anavaya ensures that urgent cries for liberty, protection, and justice are never buried in judicial backlogs — triaging cases in seconds, grounded in the Constitution of India.";
const pageUrl = canonicalUrl("/landing/");
const ogImage = canonicalUrl(`/${SITE_CONFIG.ogImagePath}`);

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": ["Organization", "ProfessionalService"],
      "@id": `${SITE_CONFIG.domain}/#organization`,
      name: SITE_CONFIG.organization.name,
      legalName: SITE_CONFIG.organization.legalName,
      url: SITE_CONFIG.domain,
      logo: canonicalUrl("/favicon.svg"),
      image: ogImage,
      email: SITE_CONFIG.organization.email,
      address: {
        "@type": "PostalAddress",
        addressLocality: SITE_CONFIG.organization.locality,
        addressRegion: SITE_CONFIG.organization.region,
        addressCountry: SITE_CONFIG.organization.country,
      },
      areaServed: "IN",
      description: SITE_CONFIG.description,
    },
    {
      "@type": "SoftwareApplication",
      name: title,
      url: pageUrl,
      applicationCategory: "LegalTech",
      operatingSystem: "Web, Linux, Windows",
      description,
      screenshot: ogImage,
      publisher: { "@id": `${SITE_CONFIG.domain}/#organization` },
      featureList: [
        "Deterministic Decision Tree Case Prioritization (High / Medium / Low)",
        "Rule-Based Constitutional Analysis (Articles 21 & 14)",
        "Whole-Case Multi-Document Corroboration & Contradiction Detection",
        "Chakshu AI Live Virtual Courtroom with 60 FPS 468-Point Facial Mesh",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_CONFIG.domain}/#website`,
      url: SITE_CONFIG.domain,
      name: SITE_CONFIG.name,
      publisher: { "@id": `${SITE_CONFIG.domain}/#organization` },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Dashboard", item: canonicalUrl("/") },
        { "@type": "ListItem", position: 2, name: "Anavaya Overview", item: pageUrl },
      ],
    },
  ],
};

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: pageUrl },
      { property: "og:image", content: ogImage },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: ogImage },
    ],
    links: [{ rel: "canonical", href: pageUrl }],
  }),
  component: Index,
});

function Index() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <AmbientParticles />
      <SiteHeader />
      <main id="main" className="relative z-10">
        <nav
          aria-label="Breadcrumb"
          className="mx-auto flex max-w-6xl items-center gap-2 px-6 pt-20 text-xs text-muted-foreground md:px-10"
        >
          <a href="/" className="transition-colors hover:text-foreground">
            Judicial Dashboard
          </a>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-foreground">Anavaya Overview</span>
          <span aria-hidden="true" className="mx-1">·</span>
          <a href="#triage-sandbox" className="transition-colors hover:text-foreground">
            Triage Sandbox
          </a>
          <span aria-hidden="true" className="mx-1">·</span>
          <a href="#how-priority-is-given" className="transition-colors hover:text-foreground">
            Decision Logic
          </a>
        </nav>

        {/* Above-the-fold Hero loads immediately */}
        <Hero />

        {/* Below-the-fold sections staged sequentially via Load Balancer + lazy chunks */}
        <ProgressiveSection id="case-flow" priority={1} minHeight={450} fallbackTitle="Case Flow Analysis">
          <Suspense fallback={null}>
            <CaseFlow />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="problem-band" priority={2} minHeight={400} fallbackTitle="The Judicial Backlog">
          <Suspense fallback={null}>
            <ProblemBand />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="triage-sandbox" priority={3} minHeight={600} fallbackTitle="Interactive Triage Sandbox">
          <Suspense fallback={null}>
            <TriageSandbox />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="stats-bar" priority={4} minHeight={200} fallbackTitle="Constitutional Metrics">
          <Suspense fallback={null}>
            <StatsBar />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="priority-roadmap" priority={5} minHeight={500} fallbackTitle="Triage Lifecycle">
          <Suspense fallback={null}>
            <PriorityRoadmap />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="how-priority-is-given" priority={7} minHeight={500} fallbackTitle="Priority Decision Logic">
          <Suspense fallback={null}>
            <HowPriorityIsGiven />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="model-accuracy" priority={8} minHeight={450} fallbackTitle="Extraction Accuracy">
          <Suspense fallback={null}>
            <ModelAccuracy />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="why-it-matters" priority={9} minHeight={450} fallbackTitle="Why It Matters">
          <Suspense fallback={null}>
            <WhyItMatters />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="lawyer-reviews" priority={10} minHeight={450} fallbackTitle="Bench & Bar Field Audits">
          <Suspense fallback={null}>
            <LawyerReviews />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="features" priority={11} minHeight={500} fallbackTitle="Platform Capabilities">
          <Suspense fallback={null}>
            <Features />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="tech-wordmark" priority={12} minHeight={350} fallbackTitle="Engine Anatomy">
          <Suspense fallback={null}>
            <TechWordmarkShowcase />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="tech-stack" priority={13} minHeight={300} fallbackTitle="Technology Stack">
          <Suspense fallback={null}>
            <TechStack />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="closing-cta" priority={14} minHeight={350} fallbackTitle="Case File Audit">
          <Suspense fallback={null}>
            <ClosingCTA />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection id="site-footer" priority={15} minHeight={200} fallbackTitle="Anavaya Court Systems">
          <Suspense fallback={null}>
            <SiteFooter />
          </Suspense>
        </ProgressiveSection>
      </main>

      {/* Discreet Load Balancer Diagnostics & Telemetry HUD */}
      <LoadBalancerHud />
    </>
  );
}
