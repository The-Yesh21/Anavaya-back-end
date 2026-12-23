import { useEffect, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { Link2, RotateCcw } from "lucide-react";
import { getLocalServer, storeLocalServer } from "../localConnection";
import type { SystemStatusInfo } from "../types";
import { connectLocalServer, fetchSystemStatus } from "../api";

interface GpuLinkFormProps {
  systemStatus: SystemStatusInfo;
  onStatusUpdated: (next: SystemStatusInfo) => void;
  focusMode?: "both" | "ollama" | "courtroom";
  compact?: boolean;
}

export function GpuLinkForm({
  systemStatus,
  onStatusUpdated,
  focusMode: _focusMode = "both",
  compact = false,
}: GpuLinkFormProps) {
  const activeOrigin = getLocalServer();
  const [serverDraft, setServerDraft] = useState(activeOrigin);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => { setServerDraft(getLocalServer()); }, [systemStatus.courtroomUrl]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    let cleaned = serverDraft.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
    if (!cleaned) {
      setFeedback({ tone: "error", text: "Enter your local Anavaya HTTPS ngrok origin (without a path)." });
      return;
    }
    // Auto-add https:// if the user pasted a bare domain without a scheme.
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(cleaned)) {
      const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:|$|\/)/i.test(cleaned);
      cleaned = `${isLocal ? "http" : "https"}://${cleaned}`;
    }
    // If the user pasted a sub-path (e.g. /landing/ or /dashboard), extract the origin cleanly
    // while keeping credential and HTTP checks enforced by localServerOrigin().
    try {
      const parsed = new URL(cleaned);
      if (
        !parsed.username &&
        !parsed.password &&
        (parsed.protocol === "https:" ||
          (parsed.protocol === "http:" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))) &&
        (parsed.pathname !== "/" || parsed.search || parsed.hash)
      ) {
        cleaned = parsed.origin;
        setServerDraft(cleaned);
      }
    } catch {
      // Let connectLocalServer report the validation error.
    }
    setIsSaving(true);
    try {
      const next = await connectLocalServer(cleaned);
      onStatusUpdated(next);
      setFeedback({
        tone: "success",
        text: next.ollamaRunning
          ? "Connection test passed. Local server and Ollama are reachable from this browser."
          : "Local server reachable. Start Ollama on your PC if you also want local AI summaries and transcript cleanup.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not connect to your local server.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleReset() {
    storeLocalServer("");
    setServerDraft("");
    onStatusUpdated(await fetchSystemStatus());
    setFeedback({ tone: "success", text: "Reset to default server connection for this browser." });
  }

  return (
    <form onSubmit={handleSave}>
      <VStack gap={compact ? 2 : 3}>
        <div className="anv-conn-summary">
          <div className="anv-conn-row">
            <span>Connection mode</span>
            <strong>{activeOrigin ? "Local PC (via ngrok)" : "Default deployment"}</strong>
          </div>
          <div className="anv-conn-row">
            <span>Active endpoint</span>
            <strong className="anv-conn-mono">
              {activeOrigin || (typeof window !== "undefined" ? window.location.origin : "Same origin")}
            </strong>
          </div>
          <div className="anv-conn-row">
            <span>API status</span>
            <Badge
              label={systemStatus.offlineMode ? "Offline" : activeOrigin ? "Configured" : "Default"}
              variant={systemStatus.offlineMode ? "error" : activeOrigin ? "success" : "neutral"}
            />
          </div>
        </div>

        <TextInput
          label="Local Anavaya server origin"
          placeholder="https://your-domain.ngrok-free.dev"
          value={serverDraft}
          onChange={setServerDraft}
          description="Only connect an HTTPS server you control. Changing this routes courtroom creation and local AI requests through your PC. Never paste tokens or credentials into this field."
        />

        {feedback ? (
          <div role="status" aria-live="polite" style={{ minWidth: 0, maxWidth: "100%" }}>
            <Badge
              label={feedback.tone === "success" ? "Verified" : "Connection check failed"}
              variant={feedback.tone === "success" ? "success" : "error"}
            />
            <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere", whiteSpace: "normal" }}>
              {feedback.text}
            </p>
          </div>
        ) : null}

        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button
            type="submit"
            label={isSaving ? "Testing connection…" : "Test & Connect"}
            variant="primary"
            size="sm"
            icon={<Icon icon={Link2} size="xsm" />}
            isLoading={isSaving}
          />
          <Button
            type="button"
            label="Reset to Default"
            variant="ghost"
            size="sm"
            icon={<Icon icon={RotateCcw} size="xsm" />}
            isDisabled={isSaving || !activeOrigin}
            onClick={() => void handleReset()}
          />
        </HStack>
      </VStack>
    </form>
  );
}
