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
  const response = await fetch("/api/auth/session", {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status !== 204) {
    throw new Error(response.status === 403
      ? "Workspace access requires a verified institutional email or administrator approval."
      : "Could not verify workspace access. Please try logging in again.");
  }
}
