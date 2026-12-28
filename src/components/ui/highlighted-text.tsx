import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type HighlightDirection = "left" | "right" | "top" | "bottom";

export interface HighlightedTextProps {
  /** The text content to highlight. */
  children: ReactNode;
  /** Direction from which the background highlight slides in. */
  from?: HighlightDirection;
  /** Animation delay in seconds. */
  delay?: number;
  /** Whether to trigger animation only when the element enters the viewport. */
  inView?: boolean;
  /** Additional CSS classes applied to the wrapper element. */
  className?: string;
}

const ORIGIN_CLASS: Record<HighlightDirection, string> = {
  left: "origin-left",
  right: "origin-right",
  top: "origin-top",
  bottom: "origin-bottom",
};

function getTransform(from: HighlightDirection, active: boolean): string {
  if (from === "left" || from === "right") {
    return active ? "scaleX(1)" : "scaleX(0)";
  }
  return active ? "scaleY(1)" : "scaleY(0)";
}

function isPreloaderActive(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.getElementById("anavaya-preloader-curtain") ||
      document.querySelector('[aria-label="Loading Anavaya"]'),
  );
}

/**
 * Slides a subtle champagne-gold highlight behind important inline phrases.
 */
export function HighlightedText({
  children,
  from = "bottom",
  delay = 0,
  inView = false,
  className,
}: HighlightedTextProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [triggered, setTriggered] = useState(!inView);
  const [active, setActive] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    if (!inView) {
      setTriggered(true);
      return;
    }
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setTriggered(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView]);

  useEffect(() => {
    if (!triggered) return;
    if (reducedMotion) {
      setActive(true);
      return;
    }

    let rafId = 0;
    let fallbackId = 0;
    let cancelled = false;

    const start = () => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(() => {
        if (!cancelled) setActive(true);
      });
    };

    if (isPreloaderActive()) {
      const onDone = () => {
        window.clearTimeout(fallbackId);
        start();
      };
      window.addEventListener("anvaya:preloader-done", onDone, { once: true });
      fallbackId = window.setTimeout(onDone, 4500);
      return () => {
        cancelled = true;
        window.removeEventListener("anvaya:preloader-done", onDone);
        window.clearTimeout(fallbackId);
        window.cancelAnimationFrame(rafId);
      };
    }

    start();
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [triggered, reducedMotion]);

  const highlightStyle: CSSProperties = {
    transform: getTransform(from, active),
    transition: reducedMotion
      ? "none"
      : `transform 650ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}s`,
  };

  return (
    <span
      ref={ref}
      data-highlighted={active ? "true" : "false"}
      className={cn(
        "relative inline-block rounded-[3px] px-1 -mx-0.5 align-baseline font-medium text-foreground",
        className,
      )}
    >
      <span
        aria-hidden="true"
        style={highlightStyle}
        className={cn(
          "pointer-events-none absolute inset-x-0 inset-y-[0.06em] rounded-[3px] bg-accent/25 dark:bg-accent/30 will-change-transform",
          ORIGIN_CLASS[from],
        )}
      />
      <span className="relative z-10">{children}</span>
    </span>
  );
}
