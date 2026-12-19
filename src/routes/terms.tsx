import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Scale } from "lucide-react";
import { ThemeToggle } from "../components/landing/ThemeToggle";

const CONTACT_EMAIL =
  import.meta.env["VITE_ACCESS_REQUEST_EMAIL"] || "yeshwanth9750@gmail.com";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Service · Anavaya" },
      {
        name: "description",
        content:
          "Terms governing authorized institutional access and responsible use of the Anavaya case priority workspace.",
      },
    ],
  }),
  component: TermsOfServicePage,
});

function TermsOfServicePage() {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5 sm:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 text-base font-semibold tracking-tight text-foreground"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-primary/30 bg-primary/[0.08] text-primary">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>Anavaya</span>
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Home
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="font-mono text-xs font-semibold tracking-[0.16em] uppercase text-primary">
          Workspace Governance
        </p>
        <h1 className="mt-2 font-serif text-4xl tracking-tight text-foreground sm:text-5xl">
          Terms of Service
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Last updated: December 19, 2026
        </p>

        <div className="mt-10 space-y-8 text-[15px] leading-relaxed text-foreground/90">
          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              1. Acceptance of Terms
            </h2>
            <p>
              By signing in to or using the Anavaya platform, you agree to these Terms of
              Service and our{" "}
              <Link to="/privacy" className="underline hover:text-primary">
                Privacy Policy
              </Link>
              . If you do not agree, do not access the workspace.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              2. Eligibility &amp; Authorized Access
            </h2>
            <p>
              Workspace access is restricted to verified{" "}
              <strong>@drait.edu.in</strong> institutional accounts and pre-approved staff
              accounts explicitly authorized by the project administrator. You must not share
              session credentials, bypass access checks, or attempt to access the workspace
              with an unauthorized account.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              3. Informational &amp; Assistive Nature Only
            </h2>
            <p>
              Anavaya is an academic research and judicial decision-support prototype. Its
              outputs—including case priority classifications, extracted summaries, decision
              trees, and bail-applicability analyses—are <strong>not legal advice</strong>,
              do not determine guilt or innocence, and do not substitute for the independent
              judgment of a qualified court or legal professional.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              4. Responsible Use &amp; Confidentiality
            </h2>
            <ul className="list-disc space-y-1.5 pl-6 text-foreground/85">
              <li>
                Only upload case materials that you are legally authorized to store and
                process inside this workspace (prefer redacted or synthetic files for
                demonstrations and testing).
              </li>
              <li>
                Do not attempt to disrupt the API, inject malicious files, reverse-engineer
                authentication barriers, or abuse automated endpoints.
              </li>
              <li>
                Access to the shared workspace may be suspended or revoked at any time for
                security, institutional policy, or maintenance reasons.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              5. Availability &amp; Disclaimers
            </h2>
            <p>
              Anavaya is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo;
              basis without warranties of uninterrupted uptime, completeness, or fitness for
              formal judicial filing. Always verify statutory references, dates, and case
              details against official records before relying on any output.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              6. Contact
            </h2>
            <p>
              For questions about these terms or workspace authorization, contact{" "}
              <a className="underline hover:text-primary" href={`mailto:${CONTACT_EMAIL}`}>
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-4 border-t border-border pt-6 text-sm text-muted-foreground">
          <Link to="/privacy" className="font-medium underline hover:text-foreground">
            Privacy Policy
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/login" className="font-medium underline hover:text-foreground">
            Workspace Sign-In
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/" className="font-medium underline hover:text-foreground">
            Back to Home
          </Link>
        </div>
      </main>
    </div>
  );
}
