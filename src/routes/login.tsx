import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Scale } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { establishWorkspaceSession, getAuthClient } from "../lib/auth";
import { DASHBOARD_URL } from "../components/landing/constants";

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
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Checking your sign-in session…");
  const [emailInput, setEmailInput] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [hasVerifiedSession, setHasVerifiedSession] = useState(false);
  const staffOtpLogin = staffOtpEmails.has(emailInput.trim().toLowerCase());
  const registering = mode === "Register";
  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const auth = getAuthClient().auth;
        const initialized = await waitForAuth(auth.initialize());
        if (initialized.error) throw initialized.error;
        const { data, error } = await waitForAuth(auth.getSession());
        if (!active) return;
        if (error) throw error;
        if (data.session) {
          setHasVerifiedSession(true);
          setMessage("Signed in. Opening your workspace…");
          await openWorkspace(data.session.access_token);
        } else {
          setMessage("");
          setReady(true);
        }
      } catch (error) {
        if (active) {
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email")).trim().toLowerCase();
    const password = String(fields.get("password"));
    setBusy(true);
    setMessage(registering ? "Creating your account…" : "Signing in…");
    try {
      const auth = getAuthClient().auth;
      const emailRedirectTo = window.location.origin + window.location.pathname;
      if (staffOtpLogin && !codeSent) {
        const { error } = await waitForAuth(
          auth.signInWithOtp({ email }),
        );
        if (error) throw error;
        setCodeSent(true);
        setMessage(
          "Enter the one-time code sent to your email inbox.",
        );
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
      if (error) setMessage(error.message);
      else if (data.session) {
        setHasVerifiedSession(true);
        setMessage("Signed in. Opening your workspace…");
        await openWorkspace(data.session.access_token);
      } else if (registering) {
        form.reset();
        setEmailInput(email);
        setMode("Login");
        setVisible(false);
        setMessage("Check your email for a confirmation link before logging in.");
      } else setMessage("Login could not be completed. Please try again.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not reach the account service.");
    } finally {
      setBusy(false);
    }
  }
  async function retryWorkspace() {
    setBusy(true);
    setMessage("Connecting to the workspace… The free backend may take about a minute to wake up.");
    try {
      const { data, error } = await waitForAuth(getAuthClient().auth.getSession());
      if (error) throw error;
      if (!data.session) {
        setHasVerifiedSession(false);
        setCodeSent(false);
        throw new Error("Your session has expired. Please sign in again.");
      }
      await openWorkspace(data.session.access_token);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The workspace is unavailable. Please retry.");
    } finally {
      setBusy(false);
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
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to home
        </Link>
        <div className="mx-auto my-auto w-full max-w-sm py-9 md:py-14">
          <div
            role="group"
            aria-label="Account options"
            className="mb-8 inline-flex rounded-lg border border-border bg-muted p-1"
          >
            {(["Login", "Register"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={mode === option}
                disabled={busy}
                onClick={() => {
                  setMessage("");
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
          <h1 className="font-serif text-5xl leading-tight tracking-tight">
            {registering ? "Create an account" : "Welcome back"}
          </h1>
          <p className="mt-2 mb-7 text-sm leading-relaxed text-muted-foreground">
            {registering
              ? "Register with your @drait.edu.in email and confirm the link Supabase sends you."
              : "Log in to your Anavaya case workspace."}
          </p>
          <p className="mb-5 text-sm">
            Using another email?{" "}
            <a
              className="underline"
              href={`mailto:${accessMailbox}?subject=Anavaya%20workspace%20access%20request&body=Please%20approve%20workspace%20access%20for%20this%20email%20address.%0AReason%20for%20access%3A%20`}
            >
              Email an access request
            </a>{" "}
            before registering.
          </p>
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
              placeholder="you@example.com"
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
                <label htmlFor="access-password" className="mt-5 mb-2 block text-sm font-semibold">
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
            <p role="status" className="mt-5 text-sm leading-relaxed text-muted-foreground">
              {message}
            </p>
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
          {hasVerifiedSession && (
            <button type="button" disabled={busy} onClick={() => void retryWorkspace()}
              className="mt-4 min-h-12 w-full rounded-md border border-border px-4 font-semibold disabled:opacity-50">
              Retry opening workspace
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
