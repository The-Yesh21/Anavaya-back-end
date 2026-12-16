import { useEffect, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { Link2, RotateCcw } from "lucide-react";
import type { SystemStatusInfo } from "../types";
import { setStoredCourtroomOrigin, updateGpuConfig } from "../api";

interface GpuLinkFormProps {
  systemStatus: SystemStatusInfo;
  onStatusUpdated: (next: SystemStatusInfo) => void;
  focusMode?: "both" | "ollama" | "courtroom";
  compact?: boolean;
}

function validateOptionalOrigin(raw: string): string | null {
  const cleaned = raw.trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/**
 * Shared runtime GPU endpoint panel for Case AI (Ollama) and Live Courtroom host URLs.
 */
export function GpuLinkForm({
  systemStatus,
  onStatusUpdated,
  focusMode = "both",
  compact = false,
}: GpuLinkFormProps) {
  const [ollamaDraft, setOllamaDraft] = useState(systemStatus.ollamaUrl || "http://localhost:11434");
  const [courtroomDraft, setCourtroomDraft] = useState(systemStatus.courtroomUrl || "");
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    setOllamaDraft(systemStatus.ollamaUrl || "http://localhost:11434");
    setCourtroomDraft(systemStatus.courtroomUrl || "");
  }, [systemStatus.ollamaUrl, systemStatus.courtroomUrl]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const validOllama =
      focusMode === "courtroom"
        ? validateOptionalOrigin(systemStatus.ollamaUrl || "http://localhost:11434")
        : validateOptionalOrigin(ollamaDraft);
    const validCourtroom =
      focusMode === "ollama"
        ? validateOptionalOrigin(systemStatus.courtroomUrl || "")
        : validateOptionalOrigin(courtroomDraft);

    if (validOllama === null || validCourtroom === null) {
      setFeedback({
        tone: "error",
        text: "Enter valid http:// or https:// base URLs without credentials.",
      });
      return;
    }

    setIsSaving(true);
    try {
      const next = await updateGpuConfig({
        ollamaUrl: validOllama || "http://localhost:11434",
        courtroomUrl: validCourtroom,
      });
      onStatusUpdated(next);
      setFeedback({
        tone: "success",
        text: next.ollamaRunning
          ? `Connected to ${next.ollamaUrl}`
          : "Links saved (waiting for Ollama GPU response).",
      });
    } catch (err) {
      // Even if the local FastAPI backend is offline, persist the browser's courtroom host override cleanly.
      if (focusMode !== "ollama" && validCourtroom !== null) {
        setStoredCourtroomOrigin(validCourtroom);
        onStatusUpdated({ ...systemStatus, courtroomUrl: validCourtroom || undefined });
      }
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not reach backend to save GPU link.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleReset() {
    setFeedback(null);
    setIsSaving(true);
    try {
      const next = await updateGpuConfig({
        ollamaUrl: "http://localhost:11434",
        courtroomUrl: "",
      });
      setOllamaDraft(next.ollamaUrl || "http://localhost:11434");
      setCourtroomDraft("");
      onStatusUpdated(next);
      setFeedback({ tone: "success", text: "Reset to default local GPU endpoints." });
    } catch (err) {
      setStoredCourtroomOrigin("");
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to reset GPU link.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave}>
      <VStack gap={compact ? 2 : 3}>
        {focusMode !== "courtroom" && (
          <TextInput
            label="Case AI GPU URL (Ollama)"
            placeholder="https://xxxx.ngrok-free.app or http://localhost:11434"
            value={ollamaDraft}
            onChange={setOllamaDraft}
            {...(!compact
              ? { description: "Used by Ask Case AI and exhibit extraction without restarting the backend." }
              : {})}
          />
        )}

        {focusMode !== "ollama" && (
          <TextInput
            label="Courtroom GPU Host URL (optional)"
            placeholder="https://xxxx.ngrok-free.app (blank = same server)"
            value={courtroomDraft}
            onChange={setCourtroomDraft}
            {...(!compact
              ? { description: "Opens live trial rooms on this remote GPU server for Whisper transcription." }
              : {})}
          />
        )}

        {feedback ? (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge
              label={feedback.tone === "success" ? "Updated" : "Check URL"}
              variant={feedback.tone === "success" ? "success" : "error"}
            />
            <Text type="supporting" color="secondary">
              {feedback.text}
            </Text>
          </HStack>
        ) : null}

        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button
            type="submit"
            label={isSaving ? "Saving…" : "Save GPU Link"}
            variant="primary"
            size="sm"
            icon={<Icon icon={Link2} size="xsm" />}
            isLoading={isSaving}
          />
          <Button
            type="button"
            label="Reset Local"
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
