const backendOrigin = "https://overreach-headrest-gosling.ngrok-free.dev";

export async function proxyWorkspaceApi(request: Request): Promise<Response> {
  const source = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("connection");
  headers.delete("content-length");
  headers.set("ngrok-skip-browser-warning", "1");
  try {
    const upstream = new Request(backendOrigin + source.pathname + source.search, request);
    const response = await fetch(upstream, { headers, redirect: "manual" });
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
      { detail: "The workspace backend could not be reached. Please try again shortly." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
