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
  /** Optional interval in seconds to replay the highlight animation. */
  repeatInterval?: number;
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
 * Slides a high-contrast black (light theme) or white (dark theme) highlight behind inline phrases.
 */
export function HighlightedText({
  children,
  from = "bottom",
  delay = 0,
  inView = false,
  repeatInterval = 0,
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
    let rafId2 = 0;
    let fallbackId = 0;
    let replayTimerId = 0;
    let intervalId = 0;
    let cancelled = false;

    const cancelRafs = () => {
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(rafId2);
    };

    const playOnce = () => {
      if (cancelled) return;
      cancelRafs();
      // Double rAF guarantees the browser paints scale(0) before transitioning to scale(1).
      rafId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        rafId2 = window.requestAnimationFrame(() => {
          if (!cancelled) setActive(true);
        });
      });
    };

    const startCycle = () => {
      if (cancelled) return;
      playOnce();

      if (repeatInterval > 0) {
        intervalId = window.setInterval(() => {
          if (cancelled || document.hidden) return;
          // Retract cleanly, then sweep back in on the next beat.
          setActive(false);
          replayTimerId = window.setTimeout(() => {
            playOnce();
          }, 420);
        }, repeatInterval * 1000);
      }
    };

    if (isPreloaderActive()) {
      const onDone = () => {
        window.clearTimeout(fallbackId);
        startCycle();
      };
      window.addEventListener("anvaya:preloader-done", onDone, { once: true });
      fallbackId = window.setTimeout(onDone, 4800);
      return () => {
        cancelled = true;
        window.removeEventListener("anvaya:preloader-done", onDone);
        window.clearTimeout(fallbackId);
        window.clearTimeout(replayTimerId);
        window.clearInterval(intervalId);
        cancelRafs();
      };
    }

    startCycle();
    return () => {
      cancelled = true;
      window.clearTimeout(replayTimerId);
      window.clearInterval(intervalId);
      cancelRafs();
    };
  }, [triggered, reducedMotion, repeatInterval]);

  const highlightStyle: CSSProperties = {
    transform: getTransform(from, active),
    transition: reducedMotion
      ? "none"
      : active
        ? `transform 650ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}s`
        : "transform 320ms cubic-bezier(0.4, 0, 1, 1) 0s",
  };

  const textStyle: CSSProperties = {
    transition: reducedMotion
      ? "none"
      : active
        ? `color 260ms ease-out ${delay + 0.14}s`
        : "color 180ms ease-in 0s",
  };

  return (
    <span
      ref={ref}
      data-highlighted={active ? "true" : "false"}
      className={cn(
        "relative inline-block rounded-[3px] px-1.5 -mx-0.5 align-baseline font-medium",
        className,
      )}
    >
      <span
        aria-hidden="true"
        style={highlightStyle}
        className={cn(
          "pointer-events-none absolute inset-x-0 inset-y-[0.04em] rounded-[3px] bg-black dark:bg-white will-change-transform",
          ORIGIN_CLASS[from],
        )}
      />
      <span
        style={textStyle}
        className={cn(
          "relative z-10",
          active ? "text-white dark:text-black" : "text-foreground",
        )}
      >
        {children}
      </span>
    </span>
  );
}
