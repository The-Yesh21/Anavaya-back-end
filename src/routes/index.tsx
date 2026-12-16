import { Suspense, lazy, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Hero } from "@/components/landing/Hero";
import { CaseFlow } from "@/components/landing/CaseFlow";
import { ProblemBand, StatsBar } from "@/components/landing/ProblemStats";
import { WhyItMatters } from "@/components/landing/WhyItMatters";
import { LawyerReviews } from "@/components/landing/LawyerReviews";
import { Features, TechStack } from "@/components/landing/Features";
import { ClosingCTA, SiteFooter } from "@/components/landing/Closing";
import { JudicialFAQ, JUDICIAL_FAQS } from "@/components/landing/JudicialFAQ";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { ProgressiveSection } from "@/components/landing/ProgressiveSection";
import { LoadBalancerHud } from "@/components/landing/LoadBalancerHud";
import { AmbientParticles } from "@/components/ui/AmbientParticles";
import { SectionLoadBalancer } from "@/lib/sectionLoadBalancer";
import { SITE_CONFIG, canonicalUrl } from "@/lib/site-config";

// Code-split heavy canvas/physics/visualization sections so three/matter-js
// bundles load progressively on demand without hiding lightweight semantic SSR copy.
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
const TechWordmarkShowcase = lazy(() =>
  import("@/components/landing/TechWordmarkShowcase").then((m) => ({
    default: m.TechWordmarkShowcase,
  }))
);

const title = `${SITE_CONFIG.name} — ${SITE_CONFIG.tagline}`;
const description =
  "Behind every case file is a human life on hold. Anavaya ensures that urgent cries for liberty, protection, and justice are never buried in judicial backlogs — triaging cases in seconds, grounded in the Constitution of India.";
const pageUrl = canonicalUrl(import.meta.env["VITE_BASE"] ?? "/");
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
        "BERE Multi-Label Bail Intelligence & Detention Calculator (BNSS 2023 / CrPC 1973)",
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
        { "@type": "ListItem", position: 1, name: "Anavaya Home", item: canonicalUrl("/") },
        ...(pageUrl !== canonicalUrl("/")
          ? [{ "@type": "ListItem", position: 2, name: "Anavaya Overview", item: pageUrl }]
          : []),
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: JUDICIAL_FAQS.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer,
        },
      })),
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
      { property: "og:image:alt", content: "Anavaya AI-Powered Judicial Case Priority System" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: ogImage },
    ],
    links: [{ rel: "canonical", href: pageUrl }],
  }),
  component: Index,
});

function Index() {
  useEffect(() => {
    const scrollToHash = () => {
      const id = window.location.hash.replace(/^#/, "");
      if (!id) return;
      SectionLoadBalancer.prioritize(id);
      const tryAlign = (attempts = 0) => {
        const el = document.getElementById(id);
        if (!el) return;
        const loaded = el.getAttribute("data-loaded");
        if (loaded === "false" && attempts < 20) {
          window.setTimeout(() => tryAlign(attempts + 1), 80);
          return;
        }
        el.scrollIntoView({ behavior: "auto", block: "start" });
      };
      window.requestAnimationFrame(() => tryAlign(0));
    };

    scrollToHash();
    window.addEventListener("hashchange", scrollToHash);
    window.addEventListener("anvaya:preloader-done", scrollToHash);
    return () => {
      window.removeEventListener("hashchange", scrollToHash);
      window.removeEventListener("anvaya:preloader-done", scrollToHash);
    };
  }, []);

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
        {/* Above-the-fold Hero loads immediately with integrated subtle breadcrumb */}
        <Hero />

        {/* Semantic core sections rendered directly for SSR & crawler indexing */}
        <div id="case-flow">
          <CaseFlow />
        </div>

        <div id="problem-band">
          <ProblemBand />
        </div>

        {/* Heavy interactive/canvas sections staged progressively with accessible SSR copy */}
        <ProgressiveSection
          id="triage-sandbox"
          priority={1}
          minHeight={600}
          fallbackTitle="Interactive Triage Sandbox"
          fallbackDescription="Test how deterministic Decision Tree rules classify FIR severity, vulnerability, and influence into High, Medium, and Low priority."
        >
          <Suspense fallback={null}>
            <TriageSandbox />
          </Suspense>
        </ProgressiveSection>

        <div id="stats-bar">
          <StatsBar />
        </div>

        <ProgressiveSection
          id="priority-roadmap"
          priority={2}
          minHeight={500}
          fallbackTitle="Triage Lifecycle"
          fallbackDescription="Step-by-step flow from FIR and exhibit intake through LLM fact extraction, multi-document merge, and CART priority ranking."
        >
          <Suspense fallback={null}>
            <PriorityRoadmap />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection
          id="how-priority-is-given"
          priority={3}
          minHeight={500}
          fallbackTitle="Priority Decision Logic"
          fallbackDescription="Inspect the exact rule-based CART decision nodes and thresholds governing case urgency without black-box scoring."
        >
          <Suspense fallback={null}>
            <HowPriorityIsGiven />
          </Suspense>
        </ProgressiveSection>

        <ProgressiveSection
          id="model-accuracy"
          priority={4}
          minHeight={450}
          fallbackTitle="Extraction Accuracy"
          fallbackDescription="Evaluated precision and recall metrics across judicial case extraction and priority classification benchmarks."
        >
          <Suspense fallback={null}>
            <ModelAccuracy />
          </Suspense>
        </ProgressiveSection>

        <div id="why-it-matters">
          <WhyItMatters />
        </div>

        <div id="lawyer-reviews">
          <LawyerReviews />
        </div>

        <div id="features">
          <Features />
        </div>

        <ProgressiveSection
          id="tech-wordmark"
          priority={5}
          minHeight={350}
          fallbackTitle="Engine Anatomy"
          fallbackDescription="Architecture combining FastAPI, PyMuPDF, scikit-learn CART Decision Trees, BERE BNSS legal rules, and MediaPipe WebRTC telemetry."
        >
          <Suspense fallback={null}>
            <TechWordmarkShowcase />
          </Suspense>
        </ProgressiveSection>

        <div id="tech-stack">
          <TechStack />
        </div>

        <JudicialFAQ />

        <div id="closing-cta">
          <ClosingCTA />
        </div>

        <div id="site-footer">
          <SiteFooter />
        </div>
      </main>

      {/* Discreet Load Balancer Diagnostics & Telemetry HUD */}
      <LoadBalancerHud />
    </>
  );
}
