import { useEffect, useState } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Drawer } from "@astryxdesign/core/Drawer";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Section } from "@astryxdesign/core/Section";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FileInput } from "@astryxdesign/core/FileInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Divider } from "@astryxdesign/core/Divider";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Icon } from "@astryxdesign/core/Icon";
import { FileDown, FolderPlus, Scale } from "lucide-react";
import type {
  CaseDocumentDetail,
  ConstitutionalDoctrine,
  ConstitutionalRight,
  DelayPrecedent,
  ExtractionMode,
  SystemStatusInfo,
} from "../types";
import { cleanFileTitle, parseStructuredList, priorityBadgeVariant } from "../api";
import { getLocalServer } from "../localConnection";
import { GpuLinkForm } from "./GpuLinkForm";

interface CreateCaseDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  isSubmitting: boolean;
  systemStatus: SystemStatusInfo;
  onStatusUpdated: (next: SystemStatusInfo) => void;
  onCreate: (title: string, firFile: File | null, extractionMode: ExtractionMode) => Promise<void>;
}

export function CreateCaseDialog({
  isOpen,
  onOpenChange,
  isSubmitting,
  systemStatus,
  onStatusUpdated,
  onCreate,
}: CreateCaseDialogProps) {
  const [title, setTitle] = useState("");
  const [firFile, setFirFile] = useState<File | null>(null);
  const localConnected = Boolean(getLocalServer()) || systemStatus.ollamaRunning;
  const [extractionMode, setExtractionMode] = useState<ExtractionMode>(() =>
    localConnected ? "local_llm" : "cloud_fast"
  );
  useEffect(() => {
    if (isOpen && (systemStatus.ollamaRunning || Boolean(getLocalServer()))) {
      setExtractionMode("local_llm");
    }
  }, [isOpen, systemStatus.ollamaRunning]);
  const needsLocalLink =
    extractionMode === "local_llm" && !getLocalServer() && !systemStatus.ollamaRunning;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onCreate(title, firFile, extractionMode);
    setTitle("");
    setFirFile(null);
  }

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={560}
      padding={5}
      purpose="form"
    >
      <form
        onSubmit={handleSubmit}
        style={{
          display: "flex",
          flexDirection: "column",
          maxHeight: "min(84svh, 760px)",
          minHeight: 0,
        }}
      >
        <div style={{ flexShrink: 0, paddingBottom: 14 }}>
          <DialogHeader
            title="Create New Case"
            subtitle="Provide a case title, an initial FIR report, or leave blank to auto-assign a docket ID."
            onOpenChange={onOpenChange}
          />
        </div>

        <div
          style={{
            flex: "1 1 auto",
            minHeight: 0,
            overflowY: "auto",
            overscrollBehavior: "contain",
            paddingRight: 6,
            paddingBottom: 6,
          }}
        >
          <VStack gap={4}>
            <TextInput
              label="Case title"
              isOptional
              placeholder="e.g. State vs. Accused — Petition"
              value={title}
              onChange={setTitle}
              isDisabled={isSubmitting}
            />

          <FileInput
            label="Initial FIR / primary filing"
            isOptional
            description="PDF or scanned image. Evidence can also be added inside the docket afterward."
            mode="dropzone"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            value={firFile}
            isDisabled={isSubmitting}
            onChange={(file) => setFirFile(Array.isArray(file) ? file[0] || null : file)}
          />

          <VStack gap={2}>
            <Text type="label" weight="semibold">
              Extraction &amp; Summary Engine
            </Text>
            <div role="radiogroup" aria-label="Extraction and summary engine" style={{ display: "grid", gap: 8 }}>
              <button
                type="button"
                role="radio"
                aria-checked={extractionMode === "local_llm"}
                disabled={isSubmitting}
                onClick={() => setExtractionMode("local_llm")}
                style={{
                  textAlign: "left",
                  padding: "11px 13px",
                  borderRadius: 10,
                  border:
                    extractionMode === "local_llm"
                      ? "1.5px solid var(--color-accent)"
                      : "1px solid var(--color-border)",
                  background:
                    extractionMode === "local_llm"
                      ? "var(--color-accent-muted)"
                      : "var(--color-background-card)",
                  color: "var(--color-text-primary)",
                  cursor: isSubmitting ? "not-allowed" : "pointer",
                }}
              >
                <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                  <Text as="span" weight="semibold">
                    Local GPU / Ngrok Link
                  </Text>
                  <Badge
                    label={
                      systemStatus.ollamaRunning
                        ? `Ready · ${systemStatus.modelName}`
                        : getLocalServer()
                          ? "Server linked · Ollama offline"
                          : "Link required"
                    }
                    variant={systemStatus.ollamaRunning ? "success" : "warning"}
                  />
                </HStack>
                <p style={{ margin: "4px 0 0", fontSize: 12.5, lineHeight: 1.45, color: "var(--color-text-secondary)" }}>
                  Uses your PC&apos;s Ollama LLM for accurate keyword extraction and curated factual summaries. The Decision Tree still assigns priority deterministically.
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={extractionMode === "cloud_fast"}
                disabled={isSubmitting}
                onClick={() => setExtractionMode("cloud_fast")}
                style={{
                  textAlign: "left",
                  padding: "11px 13px",
                  borderRadius: 10,
                  border:
                    extractionMode === "cloud_fast"
                      ? "1.5px solid var(--color-accent)"
                      : "1px solid var(--color-border)",
                  background:
                    extractionMode === "cloud_fast"
                      ? "var(--color-accent-muted)"
                      : "var(--color-background-card)",
                  color: "var(--color-text-primary)",
                  cursor: isSubmitting ? "not-allowed" : "pointer",
                }}
              >
                <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                  <Text as="span" weight="semibold">
                    Cloud Fast Mode (No Local Link)
                  </Text>
                  <Badge label="~2s Rule-based" variant="neutral" />
                </HStack>
                <p style={{ margin: "4px 0 0", fontSize: 12.5, lineHeight: 1.45, color: "var(--color-text-secondary)" }}>
                  Computes Decision Tree priority immediately on the server without needing an ngrok link. Summaries are basic extractive text and are not LLM-curated.
                </p>
              </button>
            </div>

            {needsLocalLink && firFile ? (
              <div
                style={{
                  marginTop: 6,
                  padding: 12,
                  borderRadius: 10,
                  border: "1px solid var(--color-border)",
                  background: "var(--color-background-secondary)",
                }}
              >
                <GpuLinkForm
                  systemStatus={systemStatus}
                  onStatusUpdated={(next) => {
                    onStatusUpdated(next);
                    if (next.ollamaRunning) setExtractionMode("local_llm");
                  }}
                  compact
                />
              </div>
            ) : null}
          </VStack>

            {isSubmitting ? (
              <ProgressBar
                label={
                  firFile
                    ? extractionMode === "local_llm"
                      ? "Extracting curated summary via Local GPU and running Decision Tree…"
                      : "Ingesting FIR and computing deterministic priority…"
                    : "Creating case record…"
                }
                isIndeterminate
              />
            ) : null}
          </VStack>
        </div>

        <div
          style={{
            flexShrink: 0,
            paddingTop: 14,
            marginTop: 8,
            borderTop: "1px solid var(--color-border)",
          }}
        >
          <HStack hAlign="end" gap={2}>
            <Button
              label="Cancel"
              variant="ghost"
              isDisabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            />
            <Button
              type="submit"
              label={
                isSubmitting
                  ? "Creating…"
                  : firFile && extractionMode === "cloud_fast"
                    ? "Create (Fast Mode)"
                    : "Create & Open Case"
              }
              variant="primary"
              isLoading={isSubmitting}
              icon={<Icon icon={FolderPlus} size="sm" />}
            />
          </HStack>
        </div>
      </form>
    </Dialog>
  );
}

interface PrecedentDialogProps {
  precedent: DelayPrecedent | null;
  onClose: () => void;
}

export function PrecedentDialog({ precedent, onClose }: PrecedentDialogProps) {
  return (
    <Dialog
      isOpen={precedent !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      width={620}
      padding={5}
      purpose="info"
    >
      {precedent ? (
        <VStack gap={4}>
          <DialogHeader
            title={precedent.case_name || "Historical Judicial Precedent"}
            subtitle={precedent.citation || ""}
            onOpenChange={(open) => {
              if (!open) onClose();
            }}
          />

          <HStack gap={2} wrap="wrap">
            {precedent.court ? <Badge label={precedent.court} variant="neutral" /> : null}
            {precedent.delay_years ? (
              <Badge label={`Delay: ${precedent.delay_years} yrs`} variant="warning" />
            ) : null}
            {precedent.priority_tier ? (
              <Badge
                label={precedent.priority_tier}
                variant={priorityBadgeVariant(precedent.priority_tier)}
              />
            ) : null}
          </HStack>

          {precedent.overview ? (
            <VStack gap={1}>
              <Text type="label" weight="semibold">
                Case Background
              </Text>
              <Text as="p" color="secondary">
                {precedent.overview}
              </Text>
            </VStack>
          ) : null}

          {precedent.systemic_effect ? (
            <VStack gap={1}>
              <Text type="label" weight="semibold">
                Systemic Delay Impact
              </Text>
              <Text as="p" color="secondary">
                {precedent.systemic_effect}
              </Text>
            </VStack>
          ) : null}

          {precedent.reform_lesson ? (
            <VStack gap={1}>
              <Text type="label" weight="semibold">
                Triage Principle
              </Text>
              <Text as="p" color="secondary">
                {precedent.reform_lesson}
              </Text>
            </VStack>
          ) : null}

          {precedent.judicial_quote ? (
            <Section variant="muted" padding={3}>
              <Text type="supporting" color="primary">
                “{precedent.judicial_quote}”
              </Text>
            </Section>
          ) : null}
        </VStack>
      ) : null}
    </Dialog>
  );
}

interface DocumentDetailDrawerProps {
  document: CaseDocumentDetail | null;
  offlineMode: boolean;
  onClose: () => void;
}

export function DocumentDetailDrawer({
  document,
  offlineMode,
  onClose,
}: DocumentDetailDrawerProps) {
  const analysis = document?.analysis;
  const con = analysis?._constitutional;
  const rights = parseStructuredList<ConstitutionalRight>(
    con?.constitutional_rights_engaged
  );
  const doctrines = parseStructuredList<ConstitutionalDoctrine>(
    con?.applicable_doctrines
  );
  const prioLower = String(document?.priority || "medium").toLowerCase();
  const recommendedTat =
    prioLower === "high"
      ? "Within 24–72 Hours"
      : prioLower === "low"
        ? "Within 30–60 Days"
        : "Within 7–14 Days";

  return (
    <Drawer
      isOpen={document !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      side="end"
      width={520}
      padding={5}
      label="Evidence Document Detail"
    >
      {document ? (
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="start" wrap="wrap" gap={2}>
            <VStack gap={1}>
              <HStack gap={2} wrap="wrap">
                <Badge
                  label={document.priority ? `${document.priority} Priority` : "Pending"}
                  variant={priorityBadgeVariant(document.priority)}
                />
                <Badge label={document.doc_type || "Other"} variant="neutral" />
                {analysis?.case_category ? (
                  <Badge label={analysis.case_category} variant="info" />
                ) : null}
              </HStack>
              <Heading level={3} accessibilityLevel={2}>
                {cleanFileTitle(document.filename)}
              </Heading>
              {analysis?.main_parties ? (
                <Text type="supporting" color="secondary">
                  Parties: {analysis.main_parties}
                </Text>
              ) : null}
            </VStack>

            {document.priority && !offlineMode ? (
              <Button
                label="Document PDF"
                variant="secondary"
                size="sm"
                icon={<Icon icon={FileDown} size="sm" />}
                href={`/api/cases/${encodeURIComponent(document.filename)}/report.pdf`}
                target="_blank"
              />
            ) : null}
          </HStack>

          <Divider />

          {!analysis ? (
            <Section variant="muted" padding={4}>
              <Text color="secondary">
                This exhibit has not been analysed yet. Click “Analyze All Documents” in the Case tab to compute its extracted signals and priority.
              </Text>
            </Section>
          ) : (
            <VStack gap={4}>
              <VStack gap={1}>
                <Text type="label" weight="semibold">
                  Plain-Language Summary
                </Text>
                <Text as="p">{analysis.plain_summary || "No summary extracted."}</Text>
              </VStack>

              <Grid columns={{ minWidth: 140, max: 2, repeat: "fit" }} gap={3}>
                <Card padding={3}>
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">
                      Severity
                    </Text>
                    <Text weight="semibold">{analysis.severity || "N/A"}</Text>
                  </VStack>
                </Card>
                <Card padding={3}>
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">
                      Vulnerability
                    </Text>
                    <Text weight="semibold">{analysis.vulnerability || "N/A"}</Text>
                  </VStack>
                </Card>
                <Card padding={3}>
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">
                      Influence
                    </Text>
                    <Text weight="semibold">{analysis.influence || "N/A"}</Text>
                  </VStack>
                </Card>
                <Card padding={3}>
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">
                      Recommended TAT
                    </Text>
                    <Text weight="semibold" color="accent" hasTabularNumbers>
                      {recommendedTat}
                    </Text>
                  </VStack>
                </Card>
              </Grid>

              {rights.length > 0 ? (
                <VStack gap={2}>
                  <HStack gap={2} vAlign="center">
                    <Icon icon={Scale} size="sm" color="accent" />
                    <Heading level={5} accessibilityLevel={3}>
                      Constitutional Rights Engaged
                    </Heading>
                  </HStack>
                  {rights.map((r, i) => (
                    <Card key={i} padding={3}>
                      <VStack gap={1}>
                        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={1}>
                          <Text weight="semibold">
                            {r.article} — {r.title}
                          </Text>
                          <Badge
                            label={r.primary ? "Primary" : "Secondary"}
                            variant={r.primary ? "warning" : "neutral"}
                          />
                        </HStack>
                        {r.why_applies ? (
                          <Text type="supporting" color="secondary">
                            {r.why_applies}
                          </Text>
                        ) : null}
                      </VStack>
                    </Card>
                  ))}
                </VStack>
              ) : null}

              {doctrines.length > 0 ? (
                <Collapsible
                  trigger={
                    <Text weight="semibold">
                      Applicable Doctrines ({doctrines.length})
                    </Text>
                  }
                  defaultIsOpen={false}
                >
                  <VStack gap={2}>
                    {doctrines.map((d, i) => (
                      <Section key={i} variant="muted" padding={3}>
                        <VStack gap={1}>
                          <Text weight="semibold">{d.name}</Text>
                          <Text type="supporting" color="secondary">
                            {d.application || d.description}
                          </Text>
                        </VStack>
                      </Section>
                    ))}
                  </VStack>
                </Collapsible>
              ) : null}

              {con?.priority_rules_detailed ? (
                <Collapsible
                  trigger={<Text weight="semibold">Constitutional Rules Applied</Text>}
                  defaultIsOpen={false}
                >
                  <Section variant="muted" padding={3}>
                    <Text type="supporting" as="p">
                      {con.priority_rules_detailed}
                    </Text>
                  </Section>
                </Collapsible>
              ) : null}

              {con?.state_perspective_opinion ? (
                <Collapsible
                  trigger={<Text weight="semibold">Full Constitutional Opinion</Text>}
                  defaultIsOpen={false}
                >
                  <Section variant="muted" padding={3}>
                    <Text type="supporting" as="p">
                      {con.state_perspective_opinion}
                    </Text>
                  </Section>
                </Collapsible>
              ) : null}
            </VStack>
          )}
        </VStack>
      ) : null}
    </Drawer>
  );
}
