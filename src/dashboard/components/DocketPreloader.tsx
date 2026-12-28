import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, RefreshCw, Scale } from "lucide-react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Kbd } from "@astryxdesign/core/Kbd";
import { Riffle } from "../../components/ui/hairline";

interface DocketPreloaderProps {
  themeMode: "light" | "dark";
  status: "loading" | "ready" | "error";
  caseCount: number;
  highCount: number;
  activeCaseTitle?: string | undefined;
  onEnter: () => void;
  onRetry?: () => void;
}

export function DocketPreloader({
  themeMode,
  status,
  caseCount,
  highCount,
  activeCaseTitle,
  onEnter,
  onRetry,
}: DocketPreloaderProps) {
  const [progress, setProgress] = useState(0);
  const [isOpening, setIsOpening] = useState(false);
  const [hairlineReadout, setHairlineReadout] = useState("rest");
  const touchYRef = useRef<number | undefined>(undefined);
  const enterBtnRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const triggerEnter = useCallback(() => {
    if (isOpening) return;
    setIsOpening(true);
    setProgress(1);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      onEnter();
      return;
    }
    timerRef.current = window.setTimeout(() => {
      onEnter();
    }, 460);
  }, [isOpening, onEnter]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isOpening) return;
      if (e.key === "ArrowDown" || e.key === "PageDown") {
        e.preventDefault();
        triggerEnter();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpening, triggerEnter]);

  function advance(delta: number) {
    if (isOpening) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced && delta > 0) {
      triggerEnter();
      return;
    }
    setProgress((prev) => {
      const next = Math.max(0, Math.min(1, prev + delta));
      if (next >= 1) {
        window.requestAnimationFrame(() => triggerEnter());
      }
      return next;
    });
  }

  const readinessPercent = status === "loading" ? 42 : status === "ready" ? 100 : 100;
  const readinessLabel =
    status === "loading"
      ? "Indexing case dockets & CART model…"
      : status === "error"
        ? "Case docket unavailable — retry loading"
        : `${caseCount} docket${caseCount === 1 ? "" : "s"} indexed · ${highCount} High priority`;

  const folioCaption =
    hairlineReadout === "rest"
      ? "Interactive judicial folio tray — sweep pointer across sheets"
      : `Inspecting ledger folio ${hairlineReadout}`;

  const scale = isOpening ? 1.06 : 1 + progress * 0.04;
  const opacity = isOpening ? 0 : Math.max(0.15, 1 - progress * 0.35);

  return (
    <section
      id="global-preloader"
      role="dialog"
      aria-modal="true"
      aria-labelledby="docket-intro-name"
      aria-busy={status === "loading"}
      onWheel={(e) => {
        if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        const pixels =
          e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
        if (pixels > 0) advance(pixels / 280);
        else advance(pixels / 360);
      }}
      onTouchStart={(e) => {
        touchYRef.current = e.touches.length === 1 ? e.touches[0]?.clientY : undefined;
      }}
      onTouchMove={(e) => {
        if (touchYRef.current === undefined || e.touches.length !== 1) return;
        const y = e.touches[0]?.clientY;
        if (typeof y === "number") {
          advance((touchYRef.current - y) / 140);
          touchYRef.current = y;
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "grid",
        placeItems: "center",
        padding: "24px",
        backgroundColor: "var(--color-background-body)",
        opacity,
        transform: `scale(${scale})`,
        transition: isOpening
          ? "opacity 440ms var(--ease-out-expo), transform 440ms var(--ease-out-expo)"
          : "transform 140ms ease-out",
        pointerEvents: isOpening ? "none" : "auto",
      }}
    >
      <Card padding={6} width="100%" maxWidth={540}>
        <VStack gap={4} hAlign="center">
          <HStack gap={2} vAlign="center" hAlign="between" width="100%">
            <HStack gap={2} vAlign="center">
              <Icon icon={Scale} size="sm" color="accent" />
              <Text type="label" weight="semibold" color="secondary">
                ANAVAYA DOCKET PRELOADER
              </Text>
            </HStack>
            <Badge
              label={
                status === "loading"
                  ? "Hydrating…"
                  : status === "error"
                    ? "Retry Needed"
                    : "Workbench Ready"
              }
              variant={
                status === "loading"
                  ? "info"
                  : status === "error"
                    ? "warning"
                    : "success"
              }
            />
          </HStack>

          <VStack gap={2} hAlign="center" width="100%">
            <Riffle
              play
              intensity={0.72}
              theme={themeMode}
              onRead={setHairlineReadout}
              style={{
                width: "100%",
                maxWidth: 320,
              }}
            />
            <Text type="supporting" color="secondary" justify="center" hasTabularNumbers>
              {folioCaption}
            </Text>
          </VStack>

          <VStack gap={1} hAlign="center">
            <Heading id="docket-intro-name" level={2} accessibilityLevel={1} justify="center">
              <span className="anv-case-heading-serif">Anavaya Judicial Workbench</span>
            </Heading>
            <Text color="secondary" justify="center">
              {activeCaseTitle
                ? `Active lead file ready: ${activeCaseTitle}`
                : "Deterministic CART triage & constitutional analysis"}
            </Text>
          </VStack>

          <VStack gap={1} width="100%">
            <HStack hAlign="between" vAlign="center">
              <Text type="supporting" color="secondary">
                {readinessLabel}
              </Text>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {status === "loading" ? "Loading" : `${readinessPercent}%`}
              </Text>
            </HStack>
            <ProgressBar
              label="Docket hydration progress"
              value={readinessPercent}
              variant={status === "error" ? "warning" : "accent"}
            />
          </VStack>

          <HStack gap={2} hAlign="center" wrap="wrap">
            <Button
              ref={enterBtnRef}
              id="docket-intro-enter"
              label={status === "loading" ? "Open Dashboard Now" : "Enter Dashboard"}
              variant="primary"
              icon={<Icon icon={ArrowRight} size="sm" />}
              onClick={triggerEnter}
            />
            {status === "error" && onRetry ? (
              <Button
                label="Retry Sync"
                variant="secondary"
                icon={<Icon icon={RefreshCw} size="sm" />}
                onClick={onRetry}
              />
            ) : null}
          </HStack>

          <HStack gap={2} vAlign="center" hAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              Scroll down, swipe up, or press
            </Text>
            <Kbd keys="↓" />
            <Text type="supporting" color="secondary">
              to enter
            </Text>
          </HStack>
        </VStack>
      </Card>
    </section>
  );
}
