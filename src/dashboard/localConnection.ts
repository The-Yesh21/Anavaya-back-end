import { getAuthClient } from "../lib/auth";

const STORAGE_KEY = "anavaya-local-server-v1";

export function localServerOrigin(raw: string): string {
  const url = new URL(raw.trim());
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use the HTTPS ngrok origin only, without a path or credentials. HTTP is allowed only on localhost.");
  }
  return url.origin;
}

export function getLocalServer(): string {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value ? localServerOrigin(value) : "";
  } catch { return ""; }
}

export function storeLocalServer(origin: string): void {
  if (origin) localStorage.setItem(STORAGE_KEY, localServerOrigin(origin));
  else localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event("anavaya:local-server-changed"));
}

async function accessToken(): Promise<string> {
  const { data, error } = await getAuthClient().auth.getSession();
  if (error || !data.session?.access_token) throw new Error("Sign in again before connecting your local server.");
  return data.session.access_token;
}

export async function localRequest(path: string, init: RequestInit = {}, origin = getLocalServer()): Promise<Response> {
  if (!origin) return fetch(path, init); // Dashboard served directly by the PC.
  const target = localServerOrigin(origin);
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${await accessToken()}`);
  headers.set("ngrok-skip-browser-warning", "1");
  try {
    return await fetch(target + path, { ...init, headers, credentials: "omit", redirect: "error",
      cache: "no-store", signal: init.signal ?? AbortSignal.timeout(90000) });
  } catch {
    throw new Error("Your local Anavaya server is unreachable. Check that your PC, nginx and ngrok are running, then reconnect the local server.");
  }
}

/** A top-level local tab receives a short-lived session through an exact-origin handshake.
 * Tokens never enter URLs, localStorage, room invitations or server logs. */
export function openLocalCourtroom(roomId: string): void {
  const origin = getLocalServer();
  const next = `/court/${encodeURIComponent(roomId)}`;
  if (!origin || origin === window.location.origin) {
    window.open(next, "_blank", "noopener,noreferrer");
    return;
  }
  const nonce = crypto.randomUUID();
  const query = new URLSearchParams({ parent_origin: window.location.origin, next, nonce });
  let popup: Window | null = null;
  const cleanup = () => { window.removeEventListener("message", receive); clearTimeout(timer); };
  const receive = (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== popup || event.data?.type !== "anavaya-local-ready" || event.data.nonce !== nonce) return;
    cleanup();
    void accessToken().then(token => {
      popup?.postMessage({ type: "anavaya-local-token", nonce, token }, origin);
    }).catch(() => { popup?.close(); window.alert("Sign in again before opening your local courtroom."); });
  };
  const timer = setTimeout(cleanup, 30000);
  window.addEventListener("message", receive);
  // Keep opener only for the validated handshake; the child clears it before entering court.
  popup = window.open(`${origin}/local-session?${query}`, "_blank");
  if (!popup) { cleanup(); window.alert("Allow a new tab to open the local courtroom."); }
}
