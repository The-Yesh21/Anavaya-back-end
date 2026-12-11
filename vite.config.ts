import { defineConfig, loadEnv } from "vite";
import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";

// Serve the dev server over HTTPS whenever the app's self-signed certs exist
// (case_priority_system/certs/), so the landing page is a secure context too —
// microphone/video features on phones require https. Falls back to plain http
// on machines without the certs.
const certDir = path.resolve(process.cwd(), "case_priority_system/certs");
const certFile = path.join(certDir, "cert.pem");
const keyFile = path.join(certDir, "key.pem");
const httpsEnabled = fs.existsSync(certFile) && fs.existsSync(keyFile);

export default defineConfig(({ mode, command }) => {
  // Expose VITE_*-prefixed vars as import.meta.env.* at build time.
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // VITE_BASE also feeds the router basepath (src/router.tsx), so expose it
  // to import.meta.env even though vite's own `base` config reads the env var
  // directly above.
  const envWithBase = { ...env, VITE_BASE: process.env["VITE_BASE"] ?? "/" };
  const define = Object.fromEntries(
    Object.entries(envWithBase).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)]),
  );

  const backend = {
    target: httpsEnabled ? "https://127.0.0.1:8000" : "http://127.0.0.1:8000",
    secure: false, // The local FastAPI listener uses a self-signed certificate.
  };
  const courtroomPaths = [
    "/court", "/companion", "/tokens.css", "/node-status", "/tailwind-init.js",
    "/qrcode.min.js", "/invite.js", "/face-observations.js", "/phone-face-capture.js",
    "/trial-emotion-inference.js", "/trial_emotion_classifier.json", "/mediapipe/",
    "/vendor/", "/assets/talking.gif", "/assets/courtroom-countdown.json",
  ];
  return {
    define,
    // Serve the app under a sub-path when set (e.g. VITE_BASE=/landing/ for the
    // remote single-URL mode where the FastAPI dashboard owns the root and the
    // landing page lives at /landing/). Default "/" keeps local dev unchanged.
    base: process.env["VITE_BASE"] ?? "/",
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 600,
    },
    css: { transformer: "lightningcss" },
    server: {
      // Remote (/landing/) mode is viewed through a tunnel — the dev HMR socket
      // can't reach back, so it only spams console errors. Local dev (root)
      // keeps hot reload.
      ...(process.env["VITE_BASE"] ? { hmr: false } : {}),
      host: "127.0.0.1",
      fs: {
        allow: ["src", "public", "node_modules", "case_priority_system/static/assets"],
      },
      port: 8080,
      ...(httpsEnabled
        ? { https: { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) } }
        : {}),
      proxy: {
        ...Object.fromEntries(courtroomPaths.map((prefix) => [prefix, backend])),
        "/api": backend,
        "/ws": { ...backend, ws: true },
      },
    },
    resolve: {
      alias: { "@": `${process.cwd()}/src` },
      // A second copy of React or the query client silently breaks hooks and cache identity.
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
      ],
    },
    // Order matters: tailwind and path resolution must run before TanStack Start
    // generates the route tree and server entry, and React last.
    plugins: [
      {
        name: "serve-dashboard-index",
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            if (req.url === "/dashboard" || req.url === "/dashboard/") {
              req.url = "/dashboard/index.html";
            }
            next();
          });
        },
      },
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
        server: { entry: "server" },
        // Keep server-only modules out of the client bundle.
        importProtection: {
          behavior: "error",
          client: { files: ["**/server/**"], specifiers: ["server-only"] },
        },
      }),
      ...(command === "build" ? [nitro({ baseURL: process.env["VITE_BASE"] ?? "/" })] : []),
      viteReact(),
    ],
  };
});
