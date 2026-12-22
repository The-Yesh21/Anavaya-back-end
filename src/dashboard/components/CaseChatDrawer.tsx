import { useEffect, useRef, useState } from "react";
import { Drawer } from "@astryxdesign/core/Drawer";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Divider } from "@astryxdesign/core/Divider";
import { Bot, Check, Copy, Link2, RotateCcw, Send, ShieldCheck } from "lucide-react";
import type { ChatTurn, SystemStatusInfo } from "../types";
import { priorityBadgeVariant, sendCaseChatMessage } from "../api";
import { ShimmerStatusText } from "./MagicWidgets";
import { GpuLinkForm } from "./GpuLinkForm";
import { ChatMessageBody } from "./ChatMessageBody";

const QUICK_CHIPS = [
  { label: "Summarize", query: "Can you summarize this case and the core facts?" },
  { label: "Key Parties", query: "Who are all the key parties, victims, witnesses, and suspects?" },
  { label: "Evidence", query: "Break down the evidence documents and what each proves." },
  { label: "Why Priority?", query: "Explain why this case was assigned its current priority by the Decision Tree." },
  { label: "Timeline", query: "What is the chronological timeline of events in this case?" },
];

interface CaseChatDrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string | null;
  caseTitle?: string | undefined;
  casePriority?: string | null | undefined;
  modelName?: string | undefined;
  offlineMode?: boolean | undefined;
  systemStatus?: SystemStatusInfo | undefined;
  onStatusUpdated?: ((next: SystemStatusInfo) => void) | undefined;
}

export function CaseChatDrawer({
  isOpen,
  onOpenChange,
  caseId,
  caseTitle,
  casePriority,
  modelName = "qwen2.5:3b",
  offlineMode = false,
  systemStatus,
  onStatusUpdated,
}: CaseChatDrawerProps) {
  const [histories, setHistories] = useState<Record<string, ChatTurn[]>>({});
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [showGpuLink, setShowGpuLink] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const bottomRef = useRef<HTMLElement | null>(null);

  function copyReply(content: string, idx: number) {
    void navigator.clipboard?.writeText(content).then(() => {
      setCopiedIdx(idx);
      window.setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 1800);
    });
  }

  const turns = caseId ? histories[caseId] || [] : [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns.length, isOpen]);

  async function submitPrompt(rawText: string) {
    if (!caseId || !rawText.trim() || isSending) return;
    const text = rawText.trim();
    const currentHistory = histories[caseId] || [];
    const nextHistory: ChatTurn[] = [...currentHistory, { role: "user", content: text }];

    setHistories((prev) => ({ ...prev, [caseId]: nextHistory }));
    setDraft("");
    setIsSending(true);

    try {
      const reply = await sendCaseChatMessage(caseId, text, currentHistory.slice(-6));
      setHistories((prev) => ({
        ...prev,
        [caseId]: [...(prev[caseId] || nextHistory), { role: "assistant", content: reply }],
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reach Case AI.";
      setHistories((prev) => ({
        ...prev,
        [caseId]: [
          ...(prev[caseId] || nextHistory),
          { role: "assistant", content: `Unable to query local model: ${msg}` },
        ],
      }));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      side="end"
      width={440}
      padding={5}
      label="Case Intelligence Assistant"
    >
      <VStack gap={4} height="100%">
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <HStack gap={2} vAlign="center">
            <Icon icon={Bot} size="md" color="accent" />
            <VStack gap={0.5}>
              <Heading level={4} accessibilityLevel={2}>
                Case AI Copilot
              </Heading>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Text type="supporting" color="secondary" maxLines={1}>
                  {caseTitle || caseId || "No case open"}
                </Text>
                {casePriority ? (
                  <Badge label={casePriority} variant={priorityBadgeVariant(casePriority)} />
                ) : null}
                <Badge label={modelName} variant="neutral" />
              </HStack>
            </VStack>
          </HStack>

          <HStack gap={1} vAlign="center">
            {systemStatus && onStatusUpdated ? (
              <IconButton
                label="Connect local Anavaya server"
                tooltip="Connect your PC through ngrok"
                variant={showGpuLink ? "secondary" : "ghost"}
                size="sm"
                icon={<Icon icon={Link2} size="sm" />}
                onClick={() => setShowGpuLink((v) => !v)}
              />
            ) : null}
            <IconButton
              label="Clear chat history"
              tooltip="Clear history"
              variant="ghost"
              size="sm"
              isDisabled={!turns.length}
              icon={<Icon icon={RotateCcw} size="sm" />}
              onClick={() => {
                if (!caseId) return;
                setHistories((prev) => ({ ...prev, [caseId]: [] }));
              }}
            />
          </HStack>
        </HStack>

        {showGpuLink && systemStatus && onStatusUpdated ? (
          <div style={{ padding: "12px", borderRadius: "10px", border: "1px solid var(--border-subtle, rgba(128,128,128,0.22))" }}>
            <GpuLinkForm
              systemStatus={systemStatus}
              onStatusUpdated={onStatusUpdated}
              focusMode="ollama"
              compact
            />
          </div>
        ) : null}

        <Divider />

        <HStack gap={1.5} wrap="wrap">
          {QUICK_CHIPS.map((chip) => (
            <Button
              key={chip.label}
              label={chip.label}
              size="sm"
              variant="secondary"
              isDisabled={!caseId || isSending || offlineMode}
              onClick={() => void submitPrompt(chip.query)}
            />
          ))}
        </HStack>

        <VStack gap={3} height="100%" isScrollable>
          {!caseId ? (
            <div className="anv-empty-well">
              <Text type="supporting" color="secondary">
                Select a case docket first to ask questions grounded on its exhibits and Decision Tree output.
              </Text>
            </div>
          ) : turns.length === 0 ? (
            <div className="anv-empty-well">
              <VStack gap={1.5}>
                <Heading level={5} accessibilityLevel={3}>
                  Grounded on Case Exhibits
                </Heading>
                <Text type="supporting" color="secondary" style={{ lineHeight: 1.6 }}>
                  Ask about parties, timeline, contradictions, or why the Decision Tree assigned {casePriority || "its"} priority. Case AI summarizes exhibits only and never overrides triage priority.
                </Text>
              </VStack>
            </div>
          ) : (
            turns.map((turn, idx) => (
              <div
                key={idx}
                className="anv-chat-bubble"
                data-role={turn.role}
              >
                <div className="anv-chat-head">
                  <div className="anv-chat-role">
                    {turn.role === "user" ? "Counsel Query" : "Case Assistant"}
                  </div>
                  {turn.role === "assistant" ? (
                    <button
                      type="button"
                      className="anv-chat-copy-btn"
                      onClick={() => copyReply(turn.content, idx)}
                      aria-label="Copy response"
                      title={copiedIdx === idx ? "Copied" : "Copy response"}
                    >
                      {copiedIdx === idx ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedIdx === idx ? "Copied" : "Copy"}</span>
                    </button>
                  ) : null}
                </div>
                <div className="anv-chat-content">
                  {turn.role === "assistant" ? (
                    <ChatMessageBody content={turn.content} />
                  ) : (
                    turn.content
                  )}
                </div>
              </div>
            ))
          )}
          {isSending ? (
            <div className="anv-empty-well">
              <ShimmerStatusText text={`Reviewing exhibits with ${modelName}…`} />
            </div>
          ) : null}
          <VStack ref={bottomRef} gap={0} />
        </VStack>

        <Divider />

        <VStack gap={2}>
          <TextArea
            label="Ask about this case"
            isLabelHidden
            placeholder={
              offlineMode
                ? "Connect your local Anavaya server through ngrok for Case AI chat."
                : "Ask about exhibits, timeline, or parties… (Enter to send)"
            }
            value={draft}
            onChange={setDraft}
            rows={2}
            isDisabled={!caseId || isSending || offlineMode}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submitPrompt(draft);
              }
            }}
          />
          <HStack hAlign="between" vAlign="center">
            <HStack gap={1.5} vAlign="center">
              <Icon icon={ShieldCheck} size="xsm" color="secondary" />
              <Text type="supporting" color="secondary">
                Grounded on verified docket files
              </Text>
            </HStack>
            <Button
              label="Send"
              variant="primary"
              size="sm"
              icon={<Icon icon={Send} size="xsm" />}
              isLoading={isSending}
              isDisabled={!caseId || !draft.trim() || isSending || offlineMode}
              onClick={() => void submitPrompt(draft)}
            />
          </HStack>
        </VStack>
      </VStack>
    </Drawer>
  );
}
