import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, ChevronDown, Eye, EyeOff, Scale } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  ALLOWED_WORKSPACE_DOMAIN,
  consumeAuthCallbackError,
  establishWorkspaceSession,
  getAuthClient,
  signInWithGoogleWorkspace,
  WorkspaceAuthError,
} from "../lib/auth";
import { DASHBOARD_URL } from "../components/landing/constants";
import { ThemeToggle } from "../components/landing/ThemeToggle";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Workspace access · Anavaya" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: LoginPage,
});

const staffOtpEmails = new Set([
  "yeshwanth9750@gmail.com",
  "ssr16032006@gmail.com",
  "rohitphadnis679@gmail.com",
  "saugatk000@gmail.com",
]);

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

async function waitForAuth<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(new Error("The account service took too long to respond. Please try again.")),
          20000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const accessMailbox = import.meta.env["VITE_ACCESS_REQUEST_EMAIL"] || "yeshwanth9750@gmail.com";

async function openWorkspace(token: string) {
  const target = new URL(DASHBOARD_URL, window.location.origin);
  if (target.origin !== window.location.origin)
    throw new Error("Configure a same-origin dashboard URL.");
  await establishWorkspaceSession(token);
  window.location.replace(target.href);
}

function LoginPage() {
  const [mode, setMode] = useState<"Login" | "Register">("Login");
  const [showEmailFallback, setShowEmailFallback] = useState(false);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Checking your sign-in session…");
  const [errorBanner, setErrorBanner] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [hasVerifiedSession, setHasVerifiedSession] = useState(false);
  const staffOtpLogin = staffOtpEmails.has(emailInput.trim().toLowerCase());
  const registering = mode === "Register";

  async function finalizeSession(token: string, mounted = () => true): Promise<boolean> {
    setBusy(true);
    setHasVerifiedSession(true);
    setErrorBanner(false);
    setMessage("Signed in. Opening your workspace…");
    try {
      await openWorkspace(token);
      return true;
    } catch (error) {
      if (error instanceof WorkspaceAuthError && (error.status === 401 || error.status === 403)) {
        await getAuthClient().auth.signOut().catch(() => undefined);
        if (mounted()) {
          setHasVerifiedSession(false);
          setCodeSent(false);
        }
      }
      if (mounted()) {
        setBusy(false);
        setErrorBanner(true);
        setMessage(
          error instanceof Error ? error.message : "This account cannot open the workspace.",
        );
      }
      return false;
    }
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      const callbackError = consumeAuthCallbackError(window.location.search, window.location.hash);
      if (callbackError) {
        window.history.replaceState(null, "", window.location.pathname);
        if (active) {
          setErrorBanner(true);
          setMessage(callbackError);
          setReady(true);
        }
        return;
      }
      try {
        const auth = getAuthClient().auth;
        const initialized = await waitForAuth(auth.initialize());
        if (initialized.error) throw initialized.error;
        const { data, error } = await waitForAuth(auth.getSession());
        if (!active) return;
        if (error) throw error;
        if (data.session) {
          await finalizeSession(data.session.access_token, () => active);
          if (active) setReady(true);
        } else {
          setMessage("");
          setReady(true);
        }
      } catch (error) {
        if (active) {
          setErrorBanner(true);
          setMessage(error instanceof Error ? error.message : "Account access is unavailable.");
          setReady(true);
        }
      }
    }
    void initialize();
    return () => {
      active = false;
    };
  }, []);

  async function startGoogleSignIn() {
    if (!ready || busy) return;
    setBusy(true);
    setErrorBanner(false);
    setMessage(`Redirecting to Google for @${ALLOWED_WORKSPACE_DOMAIN} sign-in…`);
    try {
      const redirectTo = window.location.origin + window.location.pathname;
      await waitForAuth(signInWithGoogleWorkspace(redirectTo));
    } catch (error) {
      setErrorBanner(true);
      setMessage(
        error instanceof Error ? error.message : "Could not start Google sign-in. Please try again.",
      );
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email")).trim().toLowerCase();
    const password = String(fields.get("password"));
    setBusy(true);
    setErrorBanner(false);
    setMessage(registering ? "Creating your account…" : "Signing in…");
    let redirecting = false;
    try {
      const auth = getAuthClient().auth;
      const emailRedirectTo = window.location.origin + window.location.pathname;
      if (staffOtpLogin && !codeSent) {
        const { error } = await waitForAuth(auth.signInWithOtp({ email }));
        if (error) throw error;
        setCodeSent(true);
        setMessage("Enter the one-time code sent to your email inbox.");
        return;
      }
      const result = staffOtpLogin
        ? auth.verifyOtp({
            email,
            type: "email",
            token: String(fields.get("code")).trim(),
          })
        : registering
          ? auth.signUp({
              email,
              password,
              options: { emailRedirectTo },
            })
          : auth.signInWithPassword({ email, password });
      const { data, error } = await waitForAuth(result);
      if (error) {
        setErrorBanner(true);
        setMessage(error.message);
      } else if (data.session) {
        redirecting = await finalizeSession(data.session.access_token);
      } else if (registering) {
        form.reset();
        setEmailInput(email);
        setMode("Login");
        setVisible(false);
        setMessage("Check your email for a confirmation link before logging in.");
      } else {
        setErrorBanner(true);
        setMessage("Login could not be completed. Please try again.");
      }
    } catch (error) {
      setErrorBanner(true);
      setMessage(error instanceof Error ? error.message : "Could not reach the account service.");
    } finally {
      if (!redirecting) setBusy(false);
    }
  }

  async function retryWorkspace() {
    setBusy(true);
    setErrorBanner(false);
    setMessage("Connecting to the workspace… The free backend may take about a minute to wake up.");
    let redirecting = false;
    try {
      const { data, error } = await waitForAuth(getAuthClient().auth.getSession());
      if (error) throw error;
      if (!data.session) {
        setHasVerifiedSession(false);
        setCodeSent(false);
        throw new Error("Your session has expired. Please sign in again.");
      }
      redirecting = await finalizeSession(data.session.access_token);
    } catch (error) {
      setErrorBanner(true);
      setMessage(error instanceof Error ? error.message : "The workspace is unavailable. Please retry.");
    } finally {
      if (!redirecting) setBusy(false);
    }
  }

  const inputClass =
    "w-full h-12 rounded-md border border-input bg-background px-3.5 text-base focus:outline-2 focus:outline-primary";

  return (
    <main className="grid min-h-svh bg-background text-foreground md:grid-cols-[0.95fr_1.05fr]">
      <aside className="relative isolate flex min-h-48 flex-col justify-between overflow-hidden bg-[#17201e] p-6 text-white sm:p-9 md:min-h-svh md:p-12">
        <img
          className="absolute inset-0 -z-20 size-full object-cover object-[57%_47%]"
          src={`${import.meta.env.BASE_URL}dashboard/assets/case-deck-archive.webp`}
          alt=""
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-black/60 via-transparent to-black/85" />
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-3 text-2xl font-bold tracking-tight"
        >
          <Scale size={30} aria-hidden="true" /> Anavaya
        </Link>
        <div className="mt-8 border-t border-white/40 pt-4 md:pb-5 md:pt-7">
          <p className="mb-2 font-mono text-xs tracking-[0.19em] uppercase text-[#f4d9a1]">
            Judicial workspace
          </p>
          <p className="font-serif text-4xl leading-none tracking-tight md:text-7xl">
            Case dashboard
          </p>
        </div>
      </aside>
      <section className="flex flex-col px-6 py-6 sm:px-10 md:px-12 md:py-10">
        <div className="flex items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={16} aria-hidden="true" /> Back to home
          </Link>
          <ThemeToggle />
        </div>
        <div className="mx-auto my-auto w-full max-w-sm py-9 md:py-14">
          <p className="mb-2 inline-flex items-center rounded-full border border-border bg-muted/60 px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-muted-foreground">
            @{ALLOWED_WORKSPACE_DOMAIN} SSO
          </p>
          <h1 className="font-serif text-5xl leading-tight tracking-tight">
            {showEmailFallback
              ? registering
                ? "Create an account"
                : "Welcome back"
              : "Department sign-in"}
          </h1>
          <p className="mt-2 mb-6 text-sm leading-relaxed text-muted-foreground">
            Sign in or create your account in one step using your{" "}
            <strong className="font-semibold text-foreground">@{ALLOWED_WORKSPACE_DOMAIN}</strong>{" "}
            Google Workspace email. No password or OTP required.
          </p>

          <button
            type="button"
            disabled={!ready || busy}
            onClick={() => void startGoogleSignIn()}
            className="flex min-h-12 w-full items-center justify-center gap-3 rounded-md border border-border bg-background px-4 text-sm font-semibold text-foreground shadow-sm transition hover:bg-muted focus:outline-2 focus:outline-primary disabled:opacity-50"
          >
            <GoogleMark />
            <span>
              {busy ? "Please wait…" : `Continue with Google (@${ALLOWED_WORKSPACE_DOMAIN})`}
            </span>
          </button>

          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Restricted strictly to verified{" "}
            <span className="font-medium text-foreground">@{ALLOWED_WORKSPACE_DOMAIN}</span>{" "}
            accounts and pre-approved staff emails. Need external access?{" "}
            <a
              className="underline hover:text-foreground"
              href={`mailto:${accessMailbox}?subject=Anavaya%20workspace%20access%20request&body=Please%20approve%20workspace%20access%20for%20this%20email%20address.%0AReason%20for%20access%3A%20`}
            >
              Request approval
            </a>
            .
          </p>

          {message && (
            <p
              role={errorBanner ? "alert" : "status"}
              className={`mt-5 rounded-md border px-3.5 py-2.5 text-sm leading-relaxed ${
                errorBanner
                  ? "border-destructive/35 bg-destructive/10 text-destructive"
                  : "border-border bg-muted/50 text-muted-foreground"
              }`}
            >
              {message}
            </p>
          )}

          {hasVerifiedSession && errorBanner && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void retryWorkspace()}
              className="mt-4 min-h-12 w-full rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              Retry opening workspace
            </button>
          )}

          <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" aria-hidden="true" />
            <span>or</span>
            <span className="h-px flex-1 bg-border" aria-hidden="true" />
          </div>

          <button
            type="button"
            aria-expanded={showEmailFallback}
            onClick={() => {
              setShowEmailFallback((prev) => !prev);
              setErrorBanner(false);
            }}
            className="flex w-full items-center justify-between rounded-md border border-border px-3.5 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
          >
            <span>Use staff OTP or email password</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={`transition-transform ${showEmailFallback ? "rotate-180" : ""}`}
            />
          </button>

          {showEmailFallback && (
            <div className="mt-5 border-t border-border pt-5">
              <div
                role="group"
                aria-label="Account options"
                className="mb-5 inline-flex rounded-lg border border-border bg-muted p-1"
              >
                {(["Login", "Register"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={mode === option}
                    disabled={busy}
                    onClick={() => {
                      setMessage("");
                      setErrorBanner(false);
                      setMode(option);
                      setCodeSent(false);
                      setVisible(false);
                    }}
                    className="rounded-md px-5 py-2 text-sm font-semibold text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
                  >
                    {option}
                  </button>
                ))}
              </div>

              <form method="post" onSubmit={submit}>
                <label htmlFor="access-email" className="mb-2 block text-sm font-semibold">
                  Email address
                </label>
                <input
                  id="access-email"
                  name="email"
                  value={emailInput}
                  onChange={(event) => {
                    setEmailInput(event.target.value);
                    setCodeSent(false);
                  }}
                  disabled={!ready || busy}
                  type="email"
                  required
                  autoComplete="email"
                  placeholder={`name@${ALLOWED_WORKSPACE_DOMAIN}`}
                  className={inputClass}
                />
                {staffOtpLogin ? (
                  codeSent && (
                    <label className="mt-5 block text-sm font-semibold">
                      Email code
                      <input
                        className={inputClass}
                        name="code"
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        required
                        disabled={busy}
                      />
                    </label>
                  )
                ) : (
                  <>
                    <label
                      htmlFor="access-password"
                      className="mt-5 mb-2 block text-sm font-semibold"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        key={mode}
                        id="access-password"
                        name="password"
                        disabled={!ready || busy}
                        type={visible ? "text" : "password"}
                        required
                        autoComplete={registering ? "new-password" : "current-password"}
                        className={`${inputClass} pr-12`}
                      />
                      <button
                        type="button"
                        aria-label={visible ? "Hide password" : "Show password"}
                        onClick={() => setVisible(!visible)}
                        className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted-foreground hover:text-foreground"
                      >
                        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </>
                )}
                <button
                  className="mt-5 flex min-h-12 w-full items-center justify-center gap-3 rounded-md bg-primary px-4 font-semibold text-primary-foreground hover:opacity-90"
                  type="submit"
                  disabled={!ready || busy}
                >
                  {busy
                    ? "Please wait…"
                    : staffOtpLogin
                      ? codeSent
                        ? "Verify code"
                        : "Email me a code"
                      : registering
                        ? "Create account"
                        : "Log in"}{" "}
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              </form>
            </div>
          )}
          <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
            By continuing, you agree to our{" "}
            <Link to="/terms" className="underline hover:text-foreground">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link to="/privacy" className="underline hover:text-foreground">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </section>
    </main>
  );
}
