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
  const [serverDraft, setServerDraft] = useState(getLocalServer());
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => { setServerDraft(getLocalServer()); }, [systemStatus.courtroomUrl]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!serverDraft.trim()) { setFeedback({ tone: "error", text: "Enter your local Anavaya ngrok address." }); return; }
    setIsSaving(true);
    try {
      const next = await connectLocalServer(serverDraft);
      onStatusUpdated(next);
      setFeedback({ tone: "success", text: next.ollamaRunning
        ? "Local server connected. Case AI and courtroom processing run on your PC."
        : "Local server connected. Start Ollama on your PC to use Case AI." });
    } catch (error) {
      setFeedback({ tone: "error", text: error instanceof Error ? error.message : "Could not connect to your local server." });
    } finally { setIsSaving(false); }
  }

  async function handleReset() {
    storeLocalServer("");
    setServerDraft("");
    onStatusUpdated(await fetchSystemStatus());
    setFeedback({ tone: "success", text: "Local connection removed from this browser." });
  }

  return (
    <form onSubmit={handleSave}>
      <VStack gap={compact ? 2 : 3}>
        <TextInput
          label="Local Anavaya server (ngrok)"
          placeholder="https://your-domain.ngrok-free.dev"
          value={serverDraft}
          onChange={setServerDraft}
          description="Connect only a server you control. Your signed-in session authorises local requests; selected case context is sent to this PC. Keep the PC, nginx and ngrok running."
        />

        {feedback ? (
          <div role="status" style={{ minWidth: 0, maxWidth: "100%" }}>
            <Badge
              label={feedback.tone === "success" ? "Updated" : "Check URL"}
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
            label={isSaving ? "Connecting..." : "Connect Local Server"}
            variant="primary"
            size="sm"
            icon={<Icon icon={Link2} size="xsm" />}
            isLoading={isSaving}
          />
          <Button
            type="button"
            label="Disconnect"
            variant="ghost"
            size="sm"
            icon={<Icon icon={RotateCcw} size="xsm" />}
            isDisabled={isSaving}
            onClick={() => void handleReset()}
          />
        </HStack>
      </VStack>
    </form>
  );
}
