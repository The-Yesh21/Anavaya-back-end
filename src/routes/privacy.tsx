import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Scale } from "lucide-react";
import { ThemeToggle } from "../components/landing/ThemeToggle";

const CONTACT_EMAIL =
  import.meta.env["VITE_ACCESS_REQUEST_EMAIL"] || "yeshwanth9750@gmail.com";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy · Anavaya" },
      {
        name: "description",
        content:
          "How Anavaya handles Google OAuth sign-in, institutional email verification, case documents, and session data.",
      },
    ],
  }),
  component: PrivacyPolicyPage,
});

function PrivacyPolicyPage() {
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
          Legal &amp; Data Handling
        </p>
        <h1 className="mt-2 font-serif text-4xl tracking-tight text-foreground sm:text-5xl">
          Privacy Policy
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Last updated: December 19, 2026
        </p>

        <div className="mt-10 space-y-8 text-[15px] leading-relaxed text-foreground/90">
          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              1. Overview
            </h2>
            <p>
              Anavaya is an academic and institutional judicial case-priority and evidence
              management platform. This policy explains what information we collect when you
              visit the site or sign in to the Anavaya workspace using Google OAuth, email
              OTP, or institutional credentials.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              2. Google Account Information We Collect
            </h2>
            <p>
              When you choose <strong>Continue with Google</strong>, Anavaya requests only
              basic identity scopes (<code>openid</code>, <code>email</code>, and{" "}
              <code>profile</code>) through Supabase Auth:
            </p>
            <ul className="list-disc space-y-1.5 pl-6 text-foreground/85">
              <li>
                <strong>Email address:</strong> used exclusively to verify that you belong to
                the authorized institutional domain (<code>@drait.edu.in</code>) or the
                project&apos;s pre-approved staff list.
              </li>
              <li>
                <strong>Basic profile details:</strong> your display name and profile
                identifier provided by Google to manage your authenticated session.
              </li>
              <li>
                We do <strong>not</strong> access your Gmail messages, Google Drive files,
                contacts, calendar, or any other Google Workspace data.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              3. How Authentication &amp; Sessions Work
            </h2>
            <p>
              Authentication is processed by Supabase Auth over HTTPS. After your identity is
              verified, the Anavaya API verifies your session token against the server-side
              allowlist and sets expiring, <code>HttpOnly</code>, <code>SameSite=Strict</code>{" "}
              cookies scoped strictly to <code>/api</code> and <code>/ws</code>. Unauthorized
              accounts are rejected and immediately signed out.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              4. Case Documents &amp; Judicial Safeguards
            </h2>
            <ul className="list-disc space-y-1.5 pl-6 text-foreground/85">
              <li>
                Uploaded documents and case metadata are processed only within the configured
                Anavaya workspace environment to support document indexing, fact extraction,
                deterministic decision-tree triage, and report generation.
              </li>
              <li>
                We do not sell, rent, or use your Google account data or uploaded workspace
                documents for advertising.
              </li>
              <li>
                Anavaya&apos;s language model performs information extraction only. Priority
                tiers are assigned strictly by a deterministic Decision Tree, and final
                judicial authority always remains with a human officer.
              </li>
              <li>
                Any courtroom audio or facial-observation features are assistive only and are
                never used to determine guilt, credibility, bail eligibility, or case priority.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              5. Data Retention &amp; Deletion Requests
            </h2>
            <p>
              Account records remain in Supabase Auth while your workspace access is active.
              You may revoke Anavaya&apos;s access to your Google account at any time from
              your Google Account security settings. To request removal of your account record
              or uploaded workspace data, email us at{" "}
              <a className="underline hover:text-primary" href={`mailto:${CONTACT_EMAIL}`}>
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-foreground">
              6. Contact
            </h2>
            <p>
              For privacy questions, access requests, or data-removal inquiries, contact the
              Anavaya project administrator at{" "}
              <a className="underline hover:text-primary" href={`mailto:${CONTACT_EMAIL}`}>
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-4 border-t border-border pt-6 text-sm text-muted-foreground">
          <Link to="/terms" className="font-medium underline hover:text-foreground">
            Terms of Service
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
