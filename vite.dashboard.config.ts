import { defineConfig } from "vite";
import path from "node:path";
import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import tsConfigPaths from "vite-tsconfig-paths";

const repoRoot = process.cwd();
const dashboardRoot = path.resolve(repoRoot, "src/dashboard");
const outDir = path.resolve(repoRoot, "case_priority_system/static");

export default defineConfig({
  root: dashboardRoot,
  envDir: repoRoot,
  base: "./",
  build: {
    outDir,
    emptyOutDir: false,
    assetsDir: "dashboard-assets",
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: path.resolve(dashboardRoot, "index.html"),
    },
  },
  css: {
    transformer: "lightningcss",
  },
  resolve: {
    alias: {
      "@": path.resolve(repoRoot, "src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  },
  plugins: [
    {
      name: "dashboard-connection-guard",
      transformIndexHtml() {
        return [{
          tag: "script",
          children: readFileSync(path.resolve(repoRoot, "src/lib/dashboard-connection-guard.js"), "utf8"),
          injectTo: "head-prepend" as const,
        }];
      },
    },
    tailwindcss(),
    tsConfigPaths({ projects: [path.resolve(repoRoot, "tsconfig.json")] }),
    viteReact(),
  ],
});
