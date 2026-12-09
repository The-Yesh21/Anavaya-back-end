import { useMemo } from "react";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Section } from "@astryxdesign/core/Section";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Table } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { List, ListItem } from "@astryxdesign/core/List";
import {
  BookMarked,
  Bot,
  FileDown,
  FileText,
  GitBranch,
  GitMerge,
  History,
  Landmark,
  Link2,
  Scale,
  Sparkles,
} from "lucide-react";
import type {
  CaseDetail,
  CaseDocumentDetail,
  CaseInsights,
  ConstitutionalRight,
  DelayPrecedent,
  EvidenceInsight,
  PathStep,
  StatutorySection,
  WholeCaseAnalysis,
} from "../types";
import { cleanFileTitle, parseStructuredList, priorityBadgeVariant } from "../api";
import { SpotlightCard } from "./MagicWidgets";

interface AnalysisTabProps {
  activeCase: CaseDetail | null;
  caseAnalysis: WholeCaseAnalysis | null;
  insights: CaseInsights | null;
  fallbackPrecedents: DelayPrecedent[];
  offlineMode: boolean;
  isBusy: boolean;
  onAnalyzeCase: () => Promise<void>;
  onOpenChat: () => void;
  onInspectDocument: (doc: CaseDocumentDetail) => void;
  onSelectPrecedent: (precedent: DelayPrecedent) => void;
  onOpenDecisionTree: () => void;
}

function PriorityGauge({ priority }: { priority?: string | undefined }) {
  const norm = String(priority || "").toLowerCase();
  const active = norm === "high" || norm === "medium" || norm === "low" ? norm : null;
  const needle =
    active === "low"
      ? { cx: 18.4, cy: 36, cls: "fill-success" }
      : active === "medium"
        ? { cx: 60, cy: 12, cls: "fill-warning" }
        : active === "high"
          ? { cx: 101.6, cy: 36, cls: "fill-error" }
          : null;

  return (
    <VStack gap={1} hAlign="center">
      <svg viewBox="0 0 120 68" width="120" height="68" role="img" aria-label={`${priority || "Pending"} priority gauge`}>
        <path
          d="M12 60 A48 48 0 0 1 36 18.43"
          pathLength={100}
          fill="none"
          strokeWidth={active === "low" ? 8 : 5}
          strokeLinecap="round"
          opacity={active === "low" ? 1 : 0.25}
          className={`stroke-success ${active === "low" ? "ms-gauge-arc" : ""}`}
        />
        <path
          d="M36 18.43 A48 48 0 0 1 84 18.43"
          pathLength={100}
          fill="none"
          strokeWidth={active === "medium" ? 8 : 5}
          strokeLinecap="round"
          opacity={active === "medium" ? 1 : 0.25}
          className={`stroke-warning ${active === "medium" ? "ms-gauge-arc" : ""}`}
        />
        <path
          d="M84 18.43 A48 48 0 0 1 108 60"
          pathLength={100}
          fill="none"
          strokeWidth={active === "high" ? 8 : 5}
          strokeLinecap="round"
          opacity={active === "high" ? 1 : 0.25}
          className={`stroke-error ${active === "high" ? "ms-gauge-arc" : ""}`}
        />
        {needle ? (
          <circle cx={needle.cx} cy={needle.cy} r={6} className={`${needle.cls} ms-gauge-needle`} />
        ) : null}
      </svg>
      <Text weight="semibold">{priority ? `${priority} Priority` : "Unranked"}</Text>
      <Text type="supporting" color="secondary">
        Whole-case CART verdict
      </Text>
    </VStack>
  );
}

export function AnalysisTab({
  activeCase,
  caseAnalysis,
  insights,
  fallbackPrecedents,
  offlineMode,
  isBusy,
  onAnalyzeCase,
  onOpenChat,
  onInspectDocument,
  onSelectPrecedent,
  onOpenDecisionTree,
}: AnalysisTabProps) {
  const merged = useMemo<WholeCaseAnalysis | null>(() => {
    if (caseAnalysis && (caseAnalysis.priority || caseAnalysis.has_analysis)) {
      return caseAnalysis;
    }
    if (activeCase?.case_level && activeCase.case_level.priority) {
      return activeCase.case_level;
    }
    return null;
  }, [caseAnalysis, activeCase]);

  const evidenceRows = useMemo<EvidenceInsight[]>(() => {
    if (insights?.evidence?.length) return insights.evidence;
    return (activeCase?.documents || []).map((d) => ({
      doc_id: d.doc_id,
      filename: d.filename,
      doc_type: d.doc_type,
      priority: d.priority || undefined,
      weight: d.priority ? 50 : 0,
      summary: d.analysis?.plain_summary,
    }));
  }, [insights, activeCase]);

  const pathSteps = useMemo<PathStep[]>(() => {
    if (insights?.path?.path_steps?.length) return insights.path.path_steps;
    return merged?.path_steps || [];
  }, [insights, merged]);

  const precedents = useMemo<DelayPrecedent[]>(() => {
    if (insights?.delay_precedents?.length) return insights.delay_precedents;
    if (merged?.delay_precedents?.length) return merged.delay_precedents;
    return fallbackPrecedents.slice(0, 4);
  }, [insights, merged, fallbackPrecedents]);

  const rights = useMemo(
    () =>
      parseStructuredList<ConstitutionalRight>(
        merged?.constitutional?.constitutional_rights_engaged
      ),
    [merged]
  );

  const statutorySections = merged?.statutory_sections || [];
  const docCount =
    merged?.merge_info?.document_count ||
    merged?.per_document?.length ||
    activeCase?.documents?.length ||
    0;

  if (!activeCase) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <Section maxWidth={640} padding={6}>
              <VStack gap={2}>
                <Heading level={3} accessibilityLevel={2}>
                  No case selected
                </Heading>
                <Text color="secondary">
                  Pick a case file from the sidebar to review its merged whole-case verdict, constitutional grounding, and evidence provenance.
                </Text>
              </VStack>
            </Section>
          </LayoutContent>
        }
      />
    );
  }

  if (!merged) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <Section maxWidth={640} padding={6}>
              <VStack gap={4}>
                <Heading level={3} accessibilityLevel={2}>
                  Case not yet analysed
                </Heading>
                <Text color="secondary">
                  Run the deterministic pipeline to merge extracted facts across all {activeCase.documents.length} document(s) and execute the Decision Tree once on the combined record.
                </Text>
                <Button
                  label="Analyze All Documents"
                  variant="primary"
                  icon={<Icon icon={Sparkles} size="sm" />}
                  isDisabled={offlineMode || isBusy || activeCase.documents.length === 0}
                  isLoading={isBusy}
                  onClick={() => void onAnalyzeCase()}
                />
              </VStack>
            </Section>
          </LayoutContent>
        }
      />
    );
  }

  const features = merged.features || {};
  const tatText =
    typeof merged.turnaround_time === "string"
      ? merged.turnaround_time
      : merged.turnaround_time?.window ||
        (String(merged.priority || "").toLowerCase() === "high"
          ? "Within 24–72 Hours"
          : String(merged.priority || "").toLowerCase() === "low"
            ? "Within 30–60 Days"
            : "Within 7–14 Days");

  const mergeRows = (["case_category", "crime_type", "severity", "vulnerability", "influence"] as const)
    .map((key) => ({ key, info: merged.merge_info?.[key] }))
    .filter((item) => Boolean(item.info));

  const evidenceColumns: TableColumn<EvidenceInsight>[] = [
    {
      key: "filename",
      header: "Exhibit",
      renderCell: (row) => {
        const matched = activeCase.documents.find((d) => d.filename === row.filename);
        return matched ? (
          <button
            type="button"
            className="anv-exhibit-btn"
            onClick={() => onInspectDocument(matched)}
          >
            {cleanFileTitle(row.filename) || row.filename}
          </button>
        ) : (
          <Text weight="medium">{cleanFileTitle(row.filename)}</Text>
        );
      },
    },
    {
      key: "priority",
      header: "Exhibit Triage",
      renderCell: (row) => (
        <Badge
          label={row.priority || "Pending"}
          variant={priorityBadgeVariant(row.priority)}
        />
      ),
    },
    {
      key: "weight",
      header: "Merge Contribution",
      renderCell: (row) => (
        <VStack gap={0.5} width={160}>
          <ProgressBar
            label={`${row.filename} contribution`}
            isLabelHidden
            value={Math.min(100, Math.max(0, row.weight ?? 0))}
            hasValueLabel
          />
        </VStack>
      ),
    },
    {
      key: "reasons",
      header: "Provenance Note",
      renderCell: (row) => (
        <Text type="supporting" color="secondary" maxLines={2} style={{ textAlign: "justify" }}>
          {row.reasons?.join(" · ") || row.drivers?.join(" · ") || row.summary || "Contributing evidence"}
        </Text>
      ),
    },
  ];

  const statutoryColumns: TableColumn<StatutorySection>[] = [
    {
      key: "section",
      header: "Section / Provision",
      renderCell: (s) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{s.section || "Statute"}</Text>
          <Text type="supporting" color="secondary">
            {s.title || s.statute || ""}
          </Text>
        </VStack>
      ),
    },
    {
      key: "classification",
      header: "Classification",
      renderCell: (s) => (
        <Text type="supporting" color="secondary">
          {s.classification || s.category || "—"}
        </Text>
      ),
    },
    {
      key: "statutory_mandate",
      header: "Statutory Mandate",
      renderCell: (s) => (
        <Text type="supporting" color="secondary" style={{ textAlign: "justify" }}>
          {s.statutory_mandate || "—"}
        </Text>
      ),
    },
  ];

  const signalCards = [
    { label: "Category", value: features.case_category || "—" },
    { label: "Case Type", value: features.crime_type || "—" },
    { label: "Severity", value: features.severity || "—" },
    { label: "Vulnerability", value: features.vulnerability || "—" },
    { label: "Influence", value: features.influence || "—" },
    { label: "Turnaround Target", value: tatText },
  ];

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={6}>
          <VStack key={activeCase.case_id} gap={5} className="ms-tab-stage">
            <SpotlightCard padding={5}>
              <VStack gap={5}>
                <HStack hAlign="between" vAlign="center" gap={6} wrap="wrap">
                  <VStack gap={3} style={{ flex: "1 1 380px", minWidth: 0 }}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Badge
                        label={`${merged.priority || "Unranked"} Priority`}
                        variant={priorityBadgeVariant(merged.priority)}
                      />
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {docCount} evidence file{docCount === 1 ? "" : "s"} merged
                      </Text>
                    </HStack>

                    <Heading level={3} accessibilityLevel={2}>
                      Whole-Case Judicial Verdict
                    </Heading>

                    <Text as="p" color="secondary" style={{ textAlign: "justify", lineHeight: 1.6 }}>
                      {merged.priority_justification || merged.rationale || "Tree evaluation completed across all docket files."}
                    </Text>

                    <HStack gap={2} wrap="wrap">
                      <Button
                        label="Inspect Tree Path"
                        variant="primary"
                        size="sm"
                        icon={<Icon icon={GitBranch} size="sm" />}
                        onClick={onOpenDecisionTree}
                      />
                      <Button
                        label="Ask Case AI"
                        variant="secondary"
                        size="sm"
                        icon={<Icon icon={Bot} size="sm" />}
                        onClick={onOpenChat}
                      />
                      {!offlineMode ? (
                        <Button
                          label="PDF Dossier"
                          variant="secondary"
                          size="sm"
                          icon={<Icon icon={FileDown} size="sm" />}
                          href={`/api/cases/${encodeURIComponent(activeCase.case_id)}/case-report.pdf`}
                          target="_blank"
                        />
                      ) : null}
                    </HStack>
                  </VStack>

                  <VStack hAlign="center" vAlign="center" padding={2} style={{ flex: "0 0 auto" }}>
                    <PriorityGauge priority={merged.priority} />
                  </VStack>
                </HStack>

                <Divider />

                <Grid columns={{ minWidth: 160, max: 3, repeat: "fit" }} gap={3} className="magic-stagger">
                  {signalCards.map((item) => (
                    <Section key={item.label} variant="muted" padding={3}>
                      <VStack gap={0.5}>
                        <Text type="supporting" color="secondary">
                          {item.label}
                        </Text>
                        <Text weight="semibold" hasTabularNumbers>
                          {item.value}
                        </Text>
                      </VStack>
                    </Section>
                  ))}
                </Grid>
              </VStack>
            </SpotlightCard>

            <Card padding={5}>
              <VStack gap={2.5}>
                <HStack gap={2} vAlign="center">
                  <Icon icon={FileText} size="sm" color="accent" />
                  <Heading level={4} accessibilityLevel={3}>
                    Case Gist &amp; Parties
                  </Heading>
                </HStack>
                {features.main_parties ? (
                  <Text type="supporting" color="secondary" style={{ textAlign: "justify" }}>
                    <strong style={{ color: "var(--color-text-primary)" }}>Parties on record:</strong>{" "}
                    {features.main_parties}
                  </Text>
                ) : null}
                <Text as="p" style={{ textAlign: "justify", lineHeight: 1.65 }}>
                  {merged.case_gist || features.plain_summary || merged.rationale || "Summary unavailable."}
                </Text>
              </VStack>
            </Card>

            <Card padding={5}>
              <VStack gap={3}>
                <HStack gap={2} vAlign="center">
                  <Icon icon={Scale} size="sm" color="accent" />
                  <Heading level={4} accessibilityLevel={3}>
                    Evidence Provenance &amp; Contribution
                  </Heading>
                </HStack>
                <Table<EvidenceInsight>
                  data={evidenceRows}
                  columns={evidenceColumns}
                  idKey="filename"
                  density="compact"
                  dividers="rows"
                  hasHover
                />
              </VStack>
            </Card>

            {pathSteps.length > 0 ? (
              <Card padding={5}>
                <Collapsible
                  trigger={
                    <HStack gap={2} vAlign="center">
                      <Icon icon={GitBranch} size="sm" color="accent" />
                      <Heading level={4} accessibilityLevel={3}>
                        Decision Tree Path ({pathSteps.length} nodes)
                      </Heading>
                    </HStack>
                  }
                  defaultIsOpen
                >
                  <List hasDividers density="compact">
                    {pathSteps.map((step, i) => (
                      <ListItem
                        key={`${step.node_id}-${i}`}
                        label={
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            <Text weight="medium">
                              #{step.node_id} · {step.feature_clean || step.feature || "Rule"}
                            </Text>
                            {step.impact ? (
                              <Badge
                                label={step.impact}
                                variant={
                                  step.impact === "raised"
                                    ? "error"
                                    : step.impact === "lowered"
                                      ? "success"
                                      : "neutral"
                                }
                              />
                            ) : null}
                          </HStack>
                        }
                        description={
                          <Text type="supporting" color="secondary" style={{ textAlign: "justify" }}>
                            {step.condition || step.branch || ""}
                            {step.counterfactual ? ` — ${step.counterfactual}` : ""}
                          </Text>
                        }
                      />
                    ))}
                  </List>
                </Collapsible>
              </Card>
            ) : null}

            {rights.length > 0 ? (
              <Card padding={5}>
                <Collapsible
                  trigger={
                    <HStack gap={2} vAlign="center">
                      <Icon icon={Landmark} size="sm" color="accent" />
                      <Heading level={4} accessibilityLevel={3}>
                        Constitutional Articles &amp; Fundamental Rights ({rights.length})
                      </Heading>
                    </HStack>
                  }
                  defaultIsOpen
                >
                  <Grid columns={{ minWidth: 280, max: 2, repeat: "fit" }} gap={3}>
                    {rights.map((r, i) => (
                      <Card key={i} padding={4}>
                        <VStack gap={1.5}>
                          <HStack hAlign="between" vAlign="center" gap={2}>
                            <Heading level={5} accessibilityLevel={4}>
                              {r.article}
                            </Heading>
                            <Badge
                              label={r.primary ? "Primary" : "Secondary"}
                              variant={r.primary ? "warning" : "neutral"}
                            />
                          </HStack>
                          <Text weight="medium">{r.title}</Text>
                          {r.why_applies ? (
                            <Text type="supporting" color="secondary" style={{ textAlign: "justify" }}>
                              {r.why_applies}
                            </Text>
                          ) : null}
                        </VStack>
                      </Card>
                    ))}
                  </Grid>
                </Collapsible>
              </Card>
            ) : null}

            {statutorySections.length > 0 ? (
              <Card padding={5}>
                <Collapsible
                  trigger={
                    <HStack gap={2} vAlign="center">
                      <Icon icon={BookMarked} size="sm" color="accent" />
                      <Heading level={4} accessibilityLevel={3}>
                        IPC / BNS &amp; Statutory Provisions ({statutorySections.length})
                      </Heading>
                    </HStack>
                  }
                  defaultIsOpen
                >
                  <Table<StatutorySection>
                    data={statutorySections}
                    columns={statutoryColumns}
                    idKey="section"
                    density="compact"
                    dividers="rows"
                  />
                </Collapsible>
              </Card>
            ) : null}

            {precedents.length > 0 ? (
              <Card padding={5}>
                <Collapsible
                  trigger={
                    <HStack gap={2} vAlign="center">
                      <Icon icon={History} size="sm" color="accent" />
                      <Heading level={4} accessibilityLevel={3}>
                        Historical Precedents &amp; Effects of Delay ({precedents.length})
                      </Heading>
                    </HStack>
                  }
                  defaultIsOpen={false}
                >
                  <List hasDividers density="compact">
                    {precedents.map((p, idx) => (
                      <ListItem
                        key={p.id || p.case_name || idx}
                        label={p.case_name || "Judicial Precedent"}
                        description={`${p.citation || ""} · ${p.court || ""}`}
                        endContent={
                          p.delay_years ? (
                            <Badge label={`${p.delay_years} yrs delay`} variant="warning" />
                          ) : undefined
                        }
                        onClick={() => onSelectPrecedent(p)}
                      />
                    ))}
                  </List>
                </Collapsible>
              </Card>
            ) : null}

            <Grid columns={{ minWidth: 280, max: 2, repeat: "fit" }} gap={4}>
              <Card padding={5}>
                <Collapsible
                  trigger={
                    <HStack gap={2} vAlign="center">
                      <Icon icon={Link2} size="sm" color="accent" />
                      <Heading level={4} accessibilityLevel={3}>
                        Cross-Document Corroboration
                      </Heading>
                    </HStack>
                  }
                  defaultIsOpen={false}
                >
                  <List hasDividers density="compact">
                    {(merged.corroboration?.pairs || []).map((p, idx) => (
                      <ListItem
                        key={idx}
                        label={`${cleanFileTitle(p.a)} ↔ ${cleanFileTitle(p.b)}`}
                        description={`Shared: ${p.shared.join(", ")}`}
                      />
                    ))}
                    {(merged.corroboration?.standalone || []).map((s, idx) => (
                      <ListItem
                        key={`solo-${idx}`}
                        label={cleanFileTitle(s.filename)}
                        description="Stands alone — no shared dates, places, or parties across exhibits."
                      />
                    ))}
                    {!(merged.corroboration?.pairs?.length || merged.corroboration?.standalone?.length) ? (
                      <ListItem
                        label="No cross-document links recorded"
                        description="Upload and analyse multiple exhibits to detect shared timeline or party overlap."
                      />
                    ) : null}
                  </List>
                </Collapsible>
              </Card>

              <Card padding={5}>
                <Collapsible
                  trigger={
                    <HStack gap={2} vAlign="center">
                      <Icon icon={GitMerge} size="sm" color="accent" />
                      <Heading level={4} accessibilityLevel={3}>
                        Feature Merge Provenance
                      </Heading>
                    </HStack>
                  }
                  defaultIsOpen={false}
                >
                  <List hasDividers density="compact">
                    {mergeRows.length > 0 ? (
                      mergeRows.map(({ key, info }) => (
                        <ListItem
                          key={key}
                          label={`${key.replace(/_/g, " ")}: ${info?.value}`}
                          description={`${info?.rule || ""} · driven by ${info?.sources?.join(", ") || "—"}`}
                        />
                      ))
                    ) : (
                      <ListItem
                        label="Merge details unavailable"
                        description="Re-analyze the case to regenerate merge provenance."
                      />
                    )}
                  </List>
                </Collapsible>
              </Card>
            </Grid>

            {merged.constitutional?.state_perspective_opinion ? (
              <Card padding={5}>
                <Collapsible
                  trigger={
                    <Heading level={4} accessibilityLevel={3}>
                      Full Rule-Based Constitutional Opinion
                    </Heading>
                  }
                  defaultIsOpen={false}
                >
                  <Banner
                    status="info"
                    title="Neutral Judicial Perspective (Rule-Based)"
                    description="Generated deterministically from statutory & constitutional rules."
                  >
                    <Text as="p" style={{ textAlign: "justify", lineHeight: 1.65 }}>
                      {merged.constitutional.state_perspective_opinion}
                    </Text>
                  </Banner>
                </Collapsible>
              </Card>
            ) : null}
          </VStack>
        </LayoutContent>
      }
    />
  );
}
