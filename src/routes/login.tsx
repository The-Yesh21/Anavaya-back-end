import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Scale } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { getAuthClient } from "../lib/auth";
import { DASHBOARD_URL } from "../components/landing/constants";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Workspace access · Anavaya" }] }),
  component: LoginPage,
});

function LoginPage() {
  const [mode, setMode] = useState<"Login" | "Register">("Login");
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const registering = mode === "Register";
  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const { data, error } = await getAuthClient().auth.getSession();
        if (!active) return;
        if (error) setMessage("Your session could not be restored. Please log in again.");
        if (data.session) window.location.replace(DASHBOARD_URL);
        else setReady(true);
      } catch {
        if (active) setMessage("Account access is unavailable. Please try again later.");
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
    const email = String(fields.get("email")).trim();
    const password = String(fields.get("password"));
    setBusy(true);
    setMessage("");
    try {
      const auth = getAuthClient().auth;
      const { data, error } = registering
        ? await auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: window.location.origin + window.location.pathname,
            },
          })
        : await auth.signInWithPassword({ email, password });
      if (error) setMessage(error.message);
      else if (data.session) window.location.replace(DASHBOARD_URL);
      else if (registering) {
        form.reset();
        setMode("Login");
        setVisible(false);
        setMessage("Check your email for a confirmation link before logging in.");
      } else setMessage("Login could not be completed. Please try again.");
    } catch {
      setMessage("Could not reach the account service. Please try again.");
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
              ? "Register for the Anavaya case workspace."
              : "Log in to your Anavaya case workspace."}
          </p>
          <form method="post" onSubmit={submit}>
            <label htmlFor="access-email" className="mb-2 block text-sm font-semibold">
              Email address
            </label>
            <input
              id="access-email"
              name="email"
              disabled={!ready || busy}
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              className={inputClass}
            />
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
            <p role="status" className="mt-5 text-sm leading-relaxed text-muted-foreground">
              {message}
            </p>
            <button
              className="mt-5 flex min-h-12 w-full items-center justify-center gap-3 rounded-md bg-primary px-4 font-semibold text-primary-foreground hover:opacity-90"
              type="submit"
              disabled={!ready || busy}
            >
              {busy ? "Please wait…" : registering ? "Create account" : "Log in"}{" "}
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
