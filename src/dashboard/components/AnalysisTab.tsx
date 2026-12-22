import { useMemo } from "react";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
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
  AlertTriangle,
  BookMarked,
  Bot,
  CheckCircle2,
  Clock,
  FileDown,
  FileText,
  GitBranch,
  GitMerge,
  History,
  Landmark,
  Link2,
  Scale,
  Sparkles,
  Users,
} from "lucide-react";
import { Skeleton } from "@astryxdesign/core/Skeleton";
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
  isLoadingCase?: boolean;
  onAnalyzeCase: () => Promise<void>;
  onOpenChat: () => void;
  onInspectDocument: (doc: CaseDocumentDetail) => void;
  onSelectPrecedent: (precedent: DelayPrecedent) => void;
  onOpenDecisionTree: () => void;
  onOpenBailIntelligence?: () => void;
}

interface ParsedParty {
  name: string;
  explicitRole?: string;
}

function parsePartiesList(
  raw?: string | null,
  partyRoles?: Array<{ name: string; role?: string }>
): ParsedParty[] {
  const seen = new Set<string>();
  const out: ParsedParty[] = [];

  if (Array.isArray(partyRoles) && partyRoles.length > 0) {
    for (const entry of partyRoles) {
      const name = (entry?.name || "").trim();
      if (!name || name.toLowerCase() === "unknown") continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const role = (entry?.role || "").trim();
      out.push(role ? { name, explicitRole: role } : { name });
    }
    if (out.length > 0) return out;
  }

  if (!raw) return [];
  const vsSegments = raw.split(/\s+(?:vs\.?|versus|v\.)\s+/i);
  const splitCandidates =
    vsSegments.length === 2
      ? vsSegments
      : raw.split(/\s*[;,]\s*/);

  for (const part of splitCandidates) {
    const trimmed = part.trim();
    if (!trimmed || trimmed.toLowerCase() === "unknown") continue;
    const match = trimmed.match(/^(.+?)\s*\(([^()]{2,60})\)\s*$/);
    const name = match?.[1] ? match[1].trim() : trimmed;
    const explicitRole = match?.[2] ? match[2].trim() : undefined;
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(explicitRole ? { name, explicitRole } : { name });
  }
  return out;
}

interface SummarySection {
  label?: string;
  text: string;
}

function splitSummarySections(raw: string): SummarySection[] {
  let cleaned = raw.trim();
  if (!cleaned) return [{ text: "Summary unavailable." }];

  // Strip duplicate party framing already shown in Parties on Record
  cleaned = cleaned
    .replace(/^\s*Parties:\s*[^.]+\.\s*/i, "")
    .replace(/\s*Names appearing across the documents:[^.]*\.?\s*$/i, "")
    .trim();

  if (!cleaned) return [{ text: "Summary unavailable." }];

  const markerRe =
    /\b(Background|Court's reasoning|From the document's concluding section|Further context|Current disposition recorded in the source|Order & Directions):\s*/gi;
  const matches = Array.from(cleaned.matchAll(markerRe));
  if (matches.length === 0) {
    const parts = splitNarrativeParagraphs(cleaned);
    const sections: SummarySection[] = [{ text: parts.lead }];
    if (parts.supporting.length > 0) {
      sections.push({ text: parts.supporting.join(" ") });
    }
    return sections;
  }

  const labelMap: Record<string, string> = {
    background: "Background",
    "court's reasoning": "Court's Reasoning",
    "from the document's concluding section": "Order & Directions",
    "further context": "Further Context",
    "current disposition recorded in the source": "Recorded Disposition",
    "order & directions": "Order & Directions",
  };

  const out: SummarySection[] = [];
  const firstIdx = matches[0]?.index ?? 0;
  if (firstIdx > 0) {
    const intro = cleaned.slice(0, firstIdx).trim();
    if (intro) out.push({ text: intro });
  }

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i]!;
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1]?.index ?? cleaned.length) : cleaned.length;
    const body = cleaned.slice(start, end).trim();
    if (!body) continue;
    const rawLabel = (m[1] || "").toLowerCase();
    out.push({ label: labelMap[rawLabel] || m[1] || "Summary", text: body });
  }
  return out.length > 0 ? out : [{ text: cleaned }];
}

function splitNarrativeParagraphs(raw: string): {
  lead: string;
  supporting: string[];
} {
  const cleaned = raw.trim();
  if (!cleaned) return { lead: "Summary unavailable.", supporting: [] };
  const sentences = cleaned.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(Boolean);
  if (sentences.length <= 2) {
    return { lead: cleaned, supporting: [] };
  }
  return {
    lead: sentences.slice(0, 2).join(" "),
    supporting: sentences.slice(2),
  };
}

function metricValueTone(label: string, value: string): "high" | "medium" | "low" | "default" {
  const l = label.toLowerCase();
  const v = value.toLowerCase();
  if (l === "severity") {
    if (v.includes("fatal") || v.includes("major")) return "high";
    if (v.includes("moderate")) return "medium";
    if (v.includes("minor") || v.includes("no injury")) return "low";
  }
  if (l === "vulnerability") {
    if (v === "high") return "high";
    if (v === "medium") return "medium";
    if (v === "low") return "low";
  }
  return "default";
}

function PriorityGauge({ priority }: { priority?: string | undefined }) {
  const norm = String(priority || "").toLowerCase();
  const active = norm === "high" || norm === "medium" || norm === "low" ? norm : null;
  // Equal 52-degree arcs separated by crisp 12-degree gaps across a 180-degree semi-circle (center 80,78 r=56)
  const indicator =
    active === "low"
      ? { cx: 31.3, cy: 50.6, color: "var(--color-success)" }
      : active === "medium"
        ? { cx: 80, cy: 22, color: "var(--color-warning)" }
        : active === "high"
          ? { cx: 128.7, cy: 50.6, color: "var(--color-error)" }
          : null;

  return (
    <div className="anv-gauge-box">
      <svg
        viewBox="0 0 160 92"
        width="156"
        height="90"
        role="img"
        aria-label={`${priority || "Pending"} priority indicator`}
      >
        <path
          d="M 24 78 A 56 56 0 0 1 46.8 32.9"
          fill="none"
          stroke="var(--color-success)"
          strokeWidth={active === "low" ? 10 : 7}
          strokeLinecap="round"
          opacity={active === "low" ? 1 : 0.22}
        />
        <path
          d="M 55.3 27.7 A 56 56 0 0 1 104.7 27.7"
          fill="none"
          stroke="var(--color-warning)"
          strokeWidth={active === "medium" ? 10 : 7}
          strokeLinecap="round"
          opacity={active === "medium" ? 1 : 0.22}
        />
        <path
          d="M 113.2 32.9 A 56 56 0 0 1 136 78"
          fill="none"
          stroke="var(--color-error)"
          strokeWidth={active === "high" ? 10 : 7}
          strokeLinecap="round"
          opacity={active === "high" ? 1 : 0.22}
        />
        {indicator ? (
          <circle
            cx={indicator.cx}
            cy={indicator.cy}
            r={6.5}
            fill="var(--color-background-card)"
            stroke={indicator.color}
            strokeWidth={3.5}
          />
        ) : null}
      </svg>
      <Text weight="semibold" style={{ textAlign: "center" }}>
        {priority ? `${priority} Priority` : "Unranked"}
      </Text>
      <Text type="supporting" color="secondary" style={{ textAlign: "center" }}>
        Deterministic CART Assessment
      </Text>
    </div>
  );
}

export function AnalysisTab({
  activeCase,
  caseAnalysis,
  insights,
  fallbackPrecedents,
  offlineMode,
  isBusy,
  isLoadingCase = false,
  onAnalyzeCase,
  onOpenChat,
  onInspectDocument,
  onSelectPrecedent,
  onOpenDecisionTree,
  onOpenBailIntelligence,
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

  if (isLoadingCase && !activeCase) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <VStack gap={5}>
              <Skeleton width="100%" height={260} radius={3} index={0} />
              <Skeleton width="100%" height={140} radius={3} index={1} />
              <Skeleton width="100%" height={220} radius={3} index={2} />
            </VStack>
          </LayoutContent>
        }
      />
    );
  }

  if (!activeCase) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <Card padding={6} maxWidth={640}>
              <VStack gap={2}>
                <Heading level={3} accessibilityLevel={2}>
                  No case selected
                </Heading>
                <Text color="secondary">
                  Pick a case file from the sidebar to review its priority assessment, constitutional grounding, and evidence provenance.
                </Text>
              </VStack>
            </Card>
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
            <Card padding={6} maxWidth={640}>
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
                  size="md"
                  icon={<Icon icon={Sparkles} size="sm" />}
                  isDisabled={offlineMode || isBusy || activeCase.documents.length === 0}
                  isLoading={isBusy}
                  onClick={() => void onAnalyzeCase()}
                />
              </VStack>
            </Card>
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

  const fullJustification =
    merged.priority_justification ||
    merged.rationale ||
    "Decision Tree evaluation completed across all docket files.";
  const justificationParts = splitNarrativeParagraphs(fullJustification);

  const gistText =
    merged.case_gist ||
    features.plain_summary ||
    merged.rationale ||
    "Summary unavailable.";
  const gistSections = splitSummarySections(gistText);
  const parsedParties = parsePartiesList(features.main_parties, merged.party_roles);
  const effectiveSummaryMode = merged.summary_mode || caseAnalysis?.summary_mode;

  const prioLower = String(merged.priority || "").toLowerCase();
  const PriorityIcon =
    prioLower === "high"
      ? AlertTriangle
      : prioLower === "low"
        ? CheckCircle2
        : Clock;
  const prioToneClass =
    prioLower === "high" ? "high" : prioLower === "low" ? "low" : "medium";

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={6}>
          <VStack key={activeCase.case_id} gap={6} className="ms-tab-stage">
            <SpotlightCard padding={5}>
              <VStack gap={5}>
                {/* 1. Assessment Heading & Evidence Count */}
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                  <Heading level={3} accessibilityLevel={2}>
                    Whole-Case Priority Assessment
                  </Heading>
                  <Badge
                    label={`${docCount} evidence file${docCount === 1 ? "" : "s"} merged`}
                    variant="neutral"
                  />
                </HStack>

                {/* 2-6. Primary Priority Result, Turnaround Target, Summary, Gauge & Actions */}
                <div className="anv-assessment-hero">
                  <VStack gap={4} style={{ flex: "1 1 380px", minWidth: 0 }}>
                    <div className="anv-priority-result" data-prio={prioToneClass}>
                      <div className="anv-priority-result-title">
                        <PriorityIcon size={20} aria-hidden="true" />
                        <span>
                          {merged.priority ? `${merged.priority} Priority` : "Unranked"}
                        </span>
                      </div>
                      <div className="anv-priority-result-tat">
                        Recommended turnaround target: <strong>{tatText}</strong>
                      </div>
                    </div>

                    <VStack gap={2}>
                      <Text as="p" color="primary" style={{ lineHeight: 1.65 }}>
                        {justificationParts.lead}
                      </Text>
                      {justificationParts.supporting.length > 0 ? (
                        <Collapsible
                          trigger={
                            <Text type="supporting" weight="medium" color="accent">
                              Detailed decision justification
                            </Text>
                          }
                          defaultIsOpen={false}
                        >
                          <div className="anv-justification-box">
                            <Text type="supporting" color="secondary" style={{ lineHeight: 1.65 }}>
                              {fullJustification}
                            </Text>
                          </div>
                        </Collapsible>
                      ) : null}
                    </VStack>

                    <HStack gap={3} wrap="wrap">
                      <Button
                        label="Inspect Tree Path"
                        variant="primary"
                        size="md"
                        icon={<Icon icon={GitBranch} size="sm" />}
                        onClick={onOpenDecisionTree}
                      />
                      <Button
                        label="Ask Case AI"
                        variant="secondary"
                        size="md"
                        icon={<Icon icon={Bot} size="sm" />}
                        onClick={onOpenChat}
                      />
                      {!offlineMode ? (
                        <Button
                          label="PDF Dossier"
                          variant="secondary"
                          size="md"
                          icon={<Icon icon={FileDown} size="sm" />}
                          href={`/api/cases/${encodeURIComponent(activeCase.case_id)}/case-report.pdf`}
                          target="_blank"
                        />
                      ) : null}
                      {onOpenBailIntelligence ? (
                        <Button
                          label="Bail Intelligence"
                          variant="secondary"
                          size="md"
                          icon={<Icon icon={Scale} size="sm" />}
                          onClick={onOpenBailIntelligence}
                        />
                      ) : null}
                    </HStack>
                  </VStack>

                  {/* 5. Refined Priority Gauge */}
                  <div className="anv-assessment-gauge-wrap">
                    <PriorityGauge priority={merged.priority} />
                  </div>
                </div>

                <Divider />

                {/* 7. Uniform 3x2 Structured Assessment Metrics */}
                <div className="anv-metrics-grid" role="list" aria-label="Assessment metrics">
                  {signalCards.map((item) => (
                    <div
                      key={item.label}
                      role="listitem"
                      className="anv-metric-tile"
                    >
                      <span className="anv-metric-label">{item.label}</span>
                      <span
                        className="anv-metric-value"
                        data-tone={metricValueTone(item.label, item.value)}
                      >
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              </VStack>
            </SpotlightCard>

            <Card padding={5}>
              <VStack gap={4}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Icon icon={FileText} size="sm" color="accent" />
                    <Heading level={4} accessibilityLevel={3}>
                      Case Gist &amp; Parties
                    </Heading>
                    {effectiveSummaryMode === "local_llm" ? (
                      <Badge label="LLM-curated" variant="success" />
                    ) : effectiveSummaryMode === "mixed" ? (
                      <Badge label="Mixed sources" variant="warning" />
                    ) : effectiveSummaryMode === "rule_based_cloud" ||
                      effectiveSummaryMode === "rule_based_fallback" ? (
                      <Badge label="Extractive fallback" variant="neutral" />
                    ) : null}
                  </HStack>
                  {parsedParties.length > 0 ? (
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {parsedParties.length} recorded {parsedParties.length === 1 ? "party" : "parties"}
                    </Text>
                  ) : null}
                </HStack>

                {parsedParties.length > 0 ? (
                  <VStack gap={2}>
                    <HStack gap={1.5} vAlign="center">
                      <Icon icon={Users} size="xsm" color="secondary" />
                      <Text type="supporting" weight="medium" color="secondary">
                        Parties on Record
                      </Text>
                    </HStack>
                    <div className="anv-party-grid" role="list" aria-label="Parties on record">
                      {parsedParties.map((party) => (
                        <div key={party.name} role="listitem" className="anv-party-card">
                          <span className="anv-party-name">{party.name}</span>
                          {party.explicitRole ? (
                            <span className="anv-party-role">{party.explicitRole}</span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </VStack>
                ) : null}

                <Divider />

                <VStack gap={3} maxWidth="78ch">
                  <Text type="supporting" weight="medium" color="secondary">
                    Incident Summary &amp; Extracted Context
                  </Text>
                  {gistSections.map((section, idx) => (
                    <VStack key={`${section.label || "lead"}-${idx}`} gap={1}>
                      {section.label ? (
                        <Text
                          type="supporting"
                          weight="semibold"
                          color="accent"
                          style={{
                            fontSize: 11.5,
                            letterSpacing: "0.04em",
                            textTransform: "uppercase",
                          }}
                        >
                          {section.label}
                        </Text>
                      ) : null}
                      <Text
                        as="p"
                        color={idx === 0 || section.label ? "primary" : "secondary"}
                        style={{ lineHeight: 1.65 }}
                      >
                        {section.text}
                      </Text>
                    </VStack>
                  ))}
                </VStack>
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
