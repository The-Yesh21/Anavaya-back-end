function workspaceBackendOrigin(): string {
  const configured = process.env["ANAVAYA_BACKEND_URL"];
  if (!configured) throw new Error("Workspace backend is not configured.");
  const url = new URL(configured);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Workspace backend must be an HTTPS origin.");
  }
  return url.origin;
}

export async function proxyWorkspaceApi(request: Request): Promise<Response> {
  const source = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("connection");
  headers.delete("content-length");
  headers.set("ngrok-skip-browser-warning", "1");
  try {
    const upstream = new Request(workspaceBackendOrigin() + source.pathname + source.search, request);
    const response = await fetch(upstream, { headers, redirect: "manual" });
    if (response.headers.get("content-type")?.includes("text/html")) {
      await response.body?.cancel();
      return Response.json(
        { detail: "The workspace backend is waking up. Wait about a minute, then retry." },
        { status: 503, headers: { "cache-control": "no-store", "retry-after": "60" } },
      );
    }
    const responseHeaders = new Headers(response.headers);
    // Fetch decodes compressed bodies before exposing them to the proxy.
    responseHeaders.delete("content-encoding");
    responseHeaders.delete("content-length");
    responseHeaders.set("cache-control", "private, no-store");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      { detail: "The workspace backend is waking up or unavailable. Wait about a minute, then retry sign-in." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
