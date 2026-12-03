import "./dashboard.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import { ToastViewport } from "@astryxdesign/core/Toast";
import { defaultThemeSlug, themes } from "../astryx-themes";
import { DashboardApp } from "./DashboardApp";

function readInitialTheme(): "light" | "dark" {
  try {
    const attr = document.documentElement.dataset["theme"];
    if (attr === "dark" || attr === "light") return attr;
    const saved = localStorage.getItem("anavaya-theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Default to light.
  }
  return "light";
}

function Root() {
  const [mode, setMode] = useState<"light" | "dark">(readInitialTheme);

  useEffect(() => {
    document.documentElement.dataset["theme"] = mode;
    document.documentElement.style.colorScheme = mode;
    try {
      localStorage.setItem("anavaya-theme", mode);
    } catch {
      // Non-fatal in private browsing.
    }
  }, [mode]);

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={mode}>
      <DashboardApp
        themeMode={mode}
        onToggleTheme={() => setMode((m) => (m === "dark" ? "light" : "dark"))}
      />
      <ToastViewport />
    </Theme>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <Root />
    </StrictMode>
  );
}
