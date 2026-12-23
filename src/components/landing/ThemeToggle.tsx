import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type Theme = "light" | "dark";

const morning = 6;
const evening = 18;
export const THEME_STORAGE_KEY = "anavaya-theme";
export const THEME_PERIOD_KEY = "anavaya-theme-period";

export function getTimeOfDayTheme(now = new Date()): Theme {
  const hour = now.getHours();
  return hour < morning || hour >= evening ? "dark" : "light";
}

export function getThemePeriodKey(now = new Date()): string {
  const boundary = new Date(now);
  const hour = now.getHours();
  if (hour >= evening) boundary.setDate(boundary.getDate() + 1);
  boundary.setHours(hour < morning || hour >= evening ? morning : evening, 0, 0, 0);
  return `${boundary.getFullYear()}-${boundary.getMonth() + 1}-${boundary.getDate()}-${boundary.getHours()}`;
}

export function resolveActiveTheme(now = new Date()): Theme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    const savedPeriod = localStorage.getItem(THEME_PERIOD_KEY);
    if ((saved === "dark" || saved === "light") && savedPeriod === getThemePeriodKey(now)) {
      return saved;
    }
  } catch {
    // Ignore storage errors in private browsing.
  }
  return getTimeOfDayTheme(now);
}

export function applyThemeToDocument(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.dataset["theme"] = theme;
  root.style.colorScheme = theme;
}

export function persistManualTheme(theme: Theme, now = new Date()): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    localStorage.setItem(THEME_PERIOD_KEY, getThemePeriodKey(now));
  } catch {
    // Non-fatal in private browsing.
  }
  applyThemeToDocument(theme);
}

// Single boot script shared by Landing, Login, Privacy, and Terms:
// honors a manual choice made during the current morning/evening period,
// otherwise follows local time-of-day (06:00–18:00 light, 18:00–06:00 dark).
export const THEME_INIT_SCRIPT = `(function(){var m=${morning},e=${evening},d=new Date(),h=d.getHours(),t=(h<m||h>=e)?'dark':'light';try{var b=new Date(d);if(h>=e)b.setDate(b.getDate()+1);b.setHours(t==='dark'?m:e,0,0,0);var p=b.getFullYear()+'-'+(b.getMonth()+1)+'-'+b.getDate()+'-'+b.getHours();var s=localStorage.getItem('${THEME_STORAGE_KEY}');var sp=localStorage.getItem('${THEME_PERIOD_KEY}');if((s==='dark'||s==='light')&&sp===p)t=s;}catch(err){}var r=document.documentElement;r.classList.toggle('dark',t==='dark');r.dataset.theme=t;r.style.colorScheme=t;})();`;

export function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    let timer: number;
    function sync() {
      const now = new Date();
      const next = resolveActiveTheme(now);
      applyThemeToDocument(next);
      setTheme(next);

      const hour = now.getHours();
      const boundary = new Date(now);
      if (hour >= evening) boundary.setDate(boundary.getDate() + 1);
      boundary.setHours(hour < morning || hour >= evening ? morning : evening, 0, 0, 0);
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, Math.max(1000, boundary.getTime() - now.getTime()));
    }
    function onStorage(ev: StorageEvent) {
      if (ev.key === THEME_STORAGE_KEY || ev.key === THEME_PERIOD_KEY) {
        sync();
      }
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    persistManualTheme(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      aria-pressed={theme === "dark"}
      className={`group relative inline-flex h-10 w-10 flex-shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-border bg-card/75 text-primary transition-colors duration-200 hover:border-primary/50 hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${className}`}
    >
      {theme === "dark" ? (
        <Sun className="h-4.5 w-4.5 transition-transform duration-300 group-hover:rotate-45" strokeWidth={1.8} aria-hidden="true" />
      ) : (
        <Moon className="h-4.5 w-4.5 transition-transform duration-300 group-hover:-rotate-12" strokeWidth={1.8} aria-hidden="true" />
      )}
    </button>
  );
}
