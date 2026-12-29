import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import PAGE_LOAD_GUARD from "../lib/page-load-guard.js?raw";
import appCss from "../styles.css?url";
import { THEME_INIT_SCRIPT } from "../components/landing/ThemeToggle";
import { Preloader } from "../components/preloader/Preloader";
import { SITE_CONFIG, canonicalUrl } from "../lib/site-config";
import { APP_URL } from "../components/landing/constants";

// First-paint preloader guard. Preloader.tsx can only mount AFTER hydration, so
// on a first visit the landing used to paint first and the curtain arrived a beat
// later — badly visible over a tunnel, where the JS takes a moment.
//
// This runs inline, before the body paints, and on a first visit injects a small
// stylesheet: a paper curtain on <html>::before/::after with #page-root hidden.
// A stylesheet — not an attribute or class on <html>/<body> — because those nodes
// are React-managed: marking them here makes hydration see a DOM that does not
// match the server HTML, and React reports a hydration mismatch on every first
// visit. The Preloader removes the <style> once its own curtain is painted (same
// paper colour, so the handover is invisible), and a timeout removes it too, so a
// failed bundle can never leave a blank page — the guard fails open.
const PRELOADER_BOOT = `(function(){var ua=navigator.userAgent||'';if(navigator.webdriver||/bot|crawl|spider|slurp|googlebot|bingbot|duckduckbot|baiduspider|yandex|facebot|twitterbot|gptbot|claudebot|perplexitybot|lighthouse/i.test(ua))return;if(location.hash&&location.hash.length>1)return;if(location.pathname==='/login'||location.pathname==='/privacy'||location.pathname==='/terms'||location.pathname.indexOf('/dashboard')===0)return;var K='anvaya-preloader-seen';var first=true;try{first=sessionStorage.getItem(K)!=='1';}catch(e){first=true;}if(!first)return;var css="html{background:var(--background)}#page-root{visibility:hidden}html::before,html::after{content:'';position:fixed;top:0;bottom:0;width:50%;background:var(--background);z-index:2147483000;pointer-events:none}html::before{left:0;border-right:1px solid var(--border)}html::after{right:0}";var s=document.createElement('style');s.id='anavaya-preloader-curtain';s.textContent=css;document.head.appendChild(s);window.__anavayaPreloaderBoot=true;window.clearTimeout(window.__anavayaPreloaderTimer);window.__anavayaPreloaderTimer=window.setTimeout(function(){if(window.__anavayaPreloaderBoot){var e=document.getElementById('anavaya-preloader-curtain');if(e)e.remove();}},3600);})();`;

const ROOT_TITLE = `${SITE_CONFIG.name} — ${SITE_CONFIG.tagline}`;
const LANDING_BASE = import.meta.env["VITE_BASE"] ?? "/";
const ROOT_DESCRIPTION = SITE_CONFIG.description;
const OG_IMAGE = canonicalUrl(`/${SITE_CONFIG.ogImagePath}`);

function NotFoundComponent() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6 py-16">
      <div className="max-w-lg rounded-2xl border border-border/70 bg-card/80 p-8 text-center shadow-xl backdrop-blur-sm">
        <nav aria-label="Breadcrumb" className="mb-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Link to="/" className="hover:text-foreground transition-colors">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-foreground">404 Not Found</span>
        </nav>
        <p className="font-mono text-xs font-semibold tracking-widest uppercase text-primary">
          Error 404 · Docket Missing
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          This page isn&apos;t on the docket
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          The requested route could not be found or has been moved. Return to Anavaya&apos;s main judicial triage overview or open the live dashboard.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Back to Anavaya Home
          </Link>
          <a
            href={APP_URL}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Open Case Dashboard
          </a>
        </div>
      </div>
    </main>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: ROOT_TITLE },
      { name: "description", content: ROOT_DESCRIPTION },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" },
      { name: "author", content: "Anavaya" },
      { name: "theme-color", content: "#192E42" },
      { property: "og:title", content: ROOT_TITLE },
      { property: "og:description", content: ROOT_DESCRIPTION },
      { property: "og:site_name", content: SITE_CONFIG.name },
      { property: "og:locale", content: "en_IN" },
      { property: "og:type", content: "website" },
      { property: "og:image", content: OG_IMAGE },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: OG_IMAGE },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@1,6..96,400..700&family=Cinzel:wght@600;700;800&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=Inter+Tight:wght@700;800;900&family=Geist+Mono:wght@400;500;600&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      // Base-relative: under VITE_BASE=/landing/ the absolute /favicon.svg
      // would 404 at the origin root — prefix the base the dev/prod server runs under.
      { rel: "icon", href: `${LANDING_BASE}favicon.svg`, type: "image/svg+xml" },
      { rel: "icon", href: `${LANDING_BASE}favicon.ico`, sizes: "32x32" },
      { rel: "apple-touch-icon", href: `${LANDING_BASE}apple-touch-icon.png` },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PAGE_LOAD_GUARD }} />
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: PRELOADER_BOOT }} />

      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  useEffect(() => {
    window.dispatchEvent(new Event("anavaya:hydrated"));
  }, []);
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <Preloader />
      {/* The preloader timeline scales this wrapper as the curtain splits.
          transformOrigin is matched inside usePreloaderTimeline. */}
      <div id="page-root" style={{ transformOrigin: "50% 50%" }}>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
      </div>
    </QueryClientProvider>
  );
}
