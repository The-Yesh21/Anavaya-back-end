import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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
    throw new Error("The workspace backend may be waking up. Wait about a minute, then retry sign-in. Use the same verified session; a new email code is not needed.");
  }
  if (response.status !== 204) {
    const body = await response.json().catch(() => null);
    if (typeof body?.detail === "string") throw new Error(body.detail);
    if (response.status === 401) throw new Error("Your session has expired. Please sign in again.");
    if (response.status === 403) throw new Error("This account does not have workspace access.");
    throw new Error(
      "The workspace API could not complete sign-in. Please check the server connection.",
    );
  }
}
