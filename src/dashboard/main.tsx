import "./dashboard.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Theme } from "@astryxdesign/core/theme";
import { ToastViewport } from "@astryxdesign/core/Toast";
import { Card } from "@astryxdesign/core/Card";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { ArrowLeft, LogIn, RefreshCw, ShieldAlert } from "lucide-react";
import { defaultThemeSlug, themes } from "../astryx-themes";
import { DashboardApp } from "./DashboardApp";
import { AnavayaMark } from "./components/AnavayaMark";

import { establishWorkspaceSession, getAuthClient } from "../lib/auth";
import {
  applyThemeToDocument,
  persistManualTheme,
  resolveActiveTheme,
} from "../components/landing/ThemeToggle";

const loginUrl = import.meta.env["VITE_LOGIN_PATH"] || "/login";
const homeUrl =
  typeof window !== "undefined" && window.location.pathname.includes("/dashboard")
    ? "/"
    : "/landing/";

function readInitialTheme(): "light" | "dark" {
  return resolveActiveTheme();
}

function Root() {
  const [mode, setMode] = useState<"light" | "dark">(readInitialTheme);

  useEffect(() => {
    applyThemeToDocument(mode);
  }, [mode]);

  useEffect(() => {
    function onSync() {
      setMode(resolveActiveTheme());
    }
    window.addEventListener("storage", onSync);
    window.addEventListener("focus", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("focus", onSync);
    };
  }, []);

  function handleToggleTheme() {
    setMode((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      persistManualTheme(next);
      return next;
    });
  }

  const [access, setAccess] = useState("Verifying workspace access...");
  useEffect(() => {
    let current = 0;
    try {
      const { data } = getAuthClient().auth.onAuthStateChange((_event, session) => {
        const version = ++current;
        if (!session) {
          window.location.replace(loginUrl);
          return;
        }
        void establishWorkspaceSession(session.access_token).then(
          () => { if (version === current) setAccess(""); },
          (error: Error) => { if (version === current) setAccess(error.message); },
        );
      });
      return () => { current++; data.subscription.unsubscribe(); };
    } catch {
      setAccess("Workspace authentication is not configured.");
      return undefined;
    }
  }, []);
  const isVerifying = access === "Verifying workspace access...";
  useEffect(() => {
    if (access) {
      window.dispatchEvent(new CustomEvent("anavaya:dashboard-state", {
        detail: { phase: isVerifying ? "verifying" : "error" },
      }));
    }
  }, [access, isVerifying]);

  async function handleGoToLogin() {
    try {
      await getAuthClient().auth.signOut();
    } catch {
      // Proceed to login even if auth client is unavailable.
    }
    window.location.href = loginUrl;
  }

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={mode}>
      {access ? (
        <main className="anv-auth-gate" role="status" aria-live="polite">
          <div className="anv-auth-card-wrap">
            <Card padding={6} width="100%" elevation="none">
              <VStack gap={4}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                  <HStack gap={2} vAlign="center">
                    <AnavayaMark />
                    <VStack gap={0}>
                      <Text weight="semibold">Anavaya</Text>
                      <Text type="supporting" color="secondary">
                        Judicial Workbench
                      </Text>
                    </VStack>
                  </HStack>
                  <Badge
                    label={isVerifying ? "Verifying" : "Access Restricted"}
                    variant={isVerifying ? "neutral" : "warning"}
                  />
                </HStack>

                <Divider />

                <VStack gap={2}>
                  <HStack gap={2} vAlign="center">
                    <Icon icon={ShieldAlert} size="sm" color="accent" />
                    <Heading level={3} accessibilityLevel={1}>
                      {isVerifying
                        ? "Verifying Workspace Session"
                        : "Institutional Sign-In Required"}
                    </Heading>
                  </HStack>
                  <Text as="p" color="primary" style={{ lineHeight: 1.65 }}>
                    {access}
                  </Text>
                  {!isVerifying ? (
                    <Text type="supporting" color="secondary" style={{ lineHeight: 1.6 }}>
                      Sign in with an approved institutional email to enter the Judicial Workbench, or return to the Anavaya home page.
                    </Text>
                  ) : null}
                </VStack>

                {!isVerifying ? (
                  <>
                    <Divider />
                    <HStack gap={3} wrap="wrap">
                      <Button
                        label="Go to Sign In"
                        variant="primary"
                        size="md"
                        icon={<Icon icon={LogIn} size="sm" />}
                        onClick={() => void handleGoToLogin()}
                      />
                      <Button
                        label="Back to Home"
                        variant="secondary"
                        size="md"
                        icon={<Icon icon={ArrowLeft} size="sm" />}
                        href={homeUrl}
                      />
                      <Button
                        label="Retry Check"
                        variant="ghost"
                        size="md"
                        icon={<Icon icon={RefreshCw} size="sm" />}
                        onClick={() => window.location.reload()}
                      />
                    </HStack>
                  </>
                ) : null}
              </VStack>
            </Card>
          </div>
        </main>
      ) : (
        <>
          <DashboardApp
            themeMode={mode}
            onToggleTheme={handleToggleTheme}
          />
          <ToastViewport />
        </>
      )}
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
