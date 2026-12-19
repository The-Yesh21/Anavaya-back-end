import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const ALLOWED_WORKSPACE_DOMAIN = "drait.edu.in";

const DRAIT_EMAIL_PATTERN = /^[^@\s]+@drait\.edu\.in$/i;

export class WorkspaceAuthError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "WorkspaceAuthError";
    if (status !== undefined) this.status = status;
  }
}

export function isInstitutionalEmail(email: string | null | undefined): boolean {
  return DRAIT_EMAIL_PATTERN.test((email ?? "").trim());
}

export function formatWorkspaceAuthError(rawMessage: string): string {
  const normalized = rawMessage.replace(/\+/g, " ").trim();
  if (/request workspace access|before registering|drait\.edu\.in|domain|access denied/i.test(normalized)) {
    return `Only @${ALLOWED_WORKSPACE_DOMAIN} Google accounts (or pre-approved staff emails) can access this workspace.`;
  }
  return normalized || "Sign-in could not be completed. Please try again.";
}

export function consumeAuthCallbackError(search: string, hash: string): string | null {
  const sources = [
    new URLSearchParams(search.startsWith("?") ? search.slice(1) : search),
    new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash),
  ];
  for (const params of sources) {
    const desc = params.get("error_description");
    const err = params.get("error");
    if (desc || err) {
      return formatWorkspaceAuthError(desc || err || "");
    }
  }
  return null;
}

let client: SupabaseClient | undefined;

export function getAuthClient() {
  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Account access is not configured.");
  if (new URL(url).protocol !== "https:") {
    throw new Error("The authentication service requires HTTPS.");
  }
  client ??= createClient(url, key);
  return client;
}

export async function signInWithGoogleWorkspace(redirectTo: string) {
  const auth = getAuthClient().auth;
  const { data, error } = await auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      queryParams: {
        hd: ALLOWED_WORKSPACE_DOMAIN,
        prompt: "select_account",
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function establishWorkspaceSession(token: string) {
  let response: Response;
  try {
    response = await fetch("/api/auth/session", {
      method: "POST",
      mode: "same-origin",
      signal: AbortSignal.timeout(15000),
      redirect: "error",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new WorkspaceAuthError(
      "The workspace backend may be waking up. Wait about a minute, then retry sign-in. Use the same verified session; a new sign-in is not needed.",
    );
  }
  if (response.status !== 204) {
    const body = await response.json().catch(() => null);
    if (response.status === 403) {
      throw new WorkspaceAuthError(
        formatWorkspaceAuthError(
          typeof body?.detail === "string" ? body.detail : "Workspace access denied.",
        ),
        403,
      );
    }
    if (response.status === 401) {
      throw new WorkspaceAuthError("Your session has expired. Please sign in again.", 401);
    }
    if (typeof body?.detail === "string") {
      throw new WorkspaceAuthError(body.detail, response.status);
    }
    throw new WorkspaceAuthError(
      "The workspace API could not complete sign-in. Please check the server connection.",
      response.status,
    );
  }
}
