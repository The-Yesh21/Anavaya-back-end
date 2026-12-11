import { useMemo, useState } from "react";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { VStack, HStack, StackItem } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Table } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FileDown,
  FileSearch,
  RefreshCw,
  Scale,
  ShieldCheck,
} from "lucide-react";
import type {
  BailCorrectionUpdate,
  BailIntelligenceReport,
  BailParameterEnvelope,
  BailPathwayEvaluation,
  CaseDetail,
} from "../types";
import { bailReportPdfUrl } from "../api";

interface BailIntelligenceTabProps {
  activeCase: CaseDetail | null;
  bailReport: BailIntelligenceReport | null;
  isLoading: boolean;
  isSavingCorrection: boolean;
  offlineMode: boolean;
  errorMessage?: string | null;
  onRecompute: () => Promise<void>;
  onSubmitCorrections: (updates: BailCorrectionUpdate[], editor?: string) => Promise<void>;
}

function statusBadgeVariant(
  status: string
): "success" | "info" | "warning" | "error" | "neutral" {
  switch (status) {
    case "Potential Statutory Entitlement":
      return "success";
    case "Available for Judicial Consideration":
      return "info";
    case "Conditionally Applicable":
      return "warning";
    case "Legal Verification Required":
      return "error";
    case "Not Applicable":
    case "Insufficient Information":
    default:
      return "neutral";
  }
}

function timelineStatusVariant(
  status: string
): "success" | "info" | "warning" | "error" | "neutral" {
  if (status === "verified") return "success";
  if (status === "statutory_deadline") return "info";
  if (status === "estimated_deadline") return "warning";
  return "error";
}

function timelineStatusLabel(status: string): string {
  if (status === "verified") return "Verified Record";
  if (status === "statutory_deadline") return "Statutory Deadline";
  if (status === "estimated_deadline") return "Estimated (Arrest Anchor)";
  return "Unresolved Requirement";
}

function formatParamValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "Unknown";
  if (Array.isArray(val)) return val.length ? val.join(", ") : "None";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  return String(val);
}

interface ParameterTableRow extends Record<string, unknown> {
  key: string;
  label: string;
  valueText: string;
  status: string;
  sourceDoc: string;
  supportingText: string;
}

export function BailIntelligenceTab({
  activeCase,
  bailReport,
  isLoading,
  isSavingCorrection,
  offlineMode,
  errorMessage,
  onRecompute,
  onSubmitCorrections,
}: BailIntelligenceTabProps) {
  const [selectedParam, setSelectedParam] = useState<string>("first_remand_date");
  const [correctionValue, setCorrectionValue] = useState<string>("");
  const [supportingDoc, setSupportingDoc] = useState<string>("");
  const [supportingText, setSupportingText] = useState<string>("");
  const [editorName, setEditorName] = useState<string>("Presiding Judicial Officer");
  const [formError, setFormError] = useState<string | null>(null);
  const [paramFilter, setParamFilter] = useState<string>("all");

  const missingOrAllOptions = useMemo(() => {
    const params = bailReport?.extracted_parameters || {};
    const priorityOrder = [
      "first_remand_date",
      "arrest_date",
      "fir_date",
      "bailable_classification",
      "custody_status",
      "charge_sheet_status",
      "charge_sheet_date",
      "bail_application_date",
      "max_punishment_years",
      "min_punishment_years",
      "previous_convictions",
      "pending_criminal_cases",
      "accused_age",
      "medical_conditions",
      "fir_jurisdiction",
      "accused_location_jurisdiction",
      "ndps_quantity_category",
    ];
    const seen = new Set<string>();
    const opts: Array<{ value: string; label: string }> = [];
    for (const k of priorityOrder) {
      if (params[k]) {
        seen.add(k);
        const st = params[k].status;
        const tag = st === "extracted" ? "Verified" : st.toUpperCase();
        opts.push({ value: k, label: `${params[k].label} [${tag}]` });
      }
    }
    for (const [k, v] of Object.entries(params)) {
      if (!seen.has(k)) {
        opts.push({ value: k, label: `${v.label} [${v.status.toUpperCase()}]` });
      }
    }
    return opts;
  }, [bailReport]);

  const parameterRows = useMemo<ParameterTableRow[]>(() => {
    const params = bailReport?.extracted_parameters || {};
    return Object.entries(params)
      .filter(([, p]) => {
        if (paramFilter === "missing") return p.status === "unknown" || p.status === "conflicting";
        if (paramFilter === "extracted") return p.status === "extracted";
        return true;
      })
      .map(([key, p]: [string, BailParameterEnvelope]) => ({
        key,
        label: p.label || key,
        valueText: formatParamValue(p.value),
        status: p.status || "unknown",
        sourceDoc: p.source_document || "Not available",
        supportingText: p.supporting_text || "No verbatim excerpt found in uploaded documents.",
      }));
  }, [bailReport, paramFilter]);

  const paramColumns: TableColumn<ParameterTableRow>[] = [
    {
      key: "label",
      header: "Extracted Parameter",
      renderCell: (row) => (
        <Text weight="medium" type="supporting">
          {row.label}
        </Text>
      ),
    },
    {
      key: "valueText",
      header: "Value",
      renderCell: (row) => (
        <Text
          weight={row.status === "extracted" ? "semibold" : "medium"}
          color={row.status === "extracted" ? "primary" : "secondary"}
          type="supporting"
        >
          {row.valueText}
        </Text>
      ),
    },
    {
      key: "status",
      header: "Status",
      renderCell: (row) => (
        <Badge
          label={row.status === "extracted" ? "Extracted" : row.status === "conflicting" ? "Conflicting" : "Unknown"}
          variant={
            row.status === "extracted"
              ? "success"
              : row.status === "conflicting"
                ? "error"
                : "neutral"
          }
        />
      ),
    },
    {
      key: "sourceDoc",
      header: "Source Document & Supporting Text",
      renderCell: (row) => (
        <VStack gap={1}>
          <Text type="supporting" weight="medium">
            {row.sourceDoc}
          </Text>
          <Text type="supporting" color="secondary" style={{ lineHeight: 1.5 }}>
            {row.supportingText}
          </Text>
        </VStack>
      ),
    },
  ];

  async function handleCorrectionSubmit() {
    setFormError(null);
    if (!correctionValue.trim()) {
      setFormError("Please enter a verified parameter value before submitting.");
      return;
    }
    if (!supportingDoc.trim() && !supportingText.trim()) {
      setFormError("Provide a supporting document reference or court-record note for audit traceability.");
      return;
    }

    let normalizedVal: unknown = correctionValue.trim();
    if (["previous_convictions", "pending_criminal_cases", "custody_duration_days", "accused_age", "statutory_extension_days"].includes(selectedParam)) {
      const n = Number(normalizedVal);
      if (!Number.isNaN(n)) normalizedVal = Math.trunc(n);
    } else if (["min_punishment_years", "max_punishment_years"].includes(selectedParam)) {
      const f = Number(normalizedVal);
      if (!Number.isNaN(f)) normalizedVal = f;
    } else if (["life_or_death", "apprehension_of_arrest", "statutory_extension_verified"].includes(selectedParam)) {
      const low = String(normalizedVal).toLowerCase();
      if (["true", "yes", "1"].includes(low)) normalizedVal = true;
      else if (["false", "no", "0"].includes(low)) normalizedVal = false;
    } else if (selectedParam === "special_statutes" || selectedParam === "applicable_sections") {
      normalizedVal = String(normalizedVal)
        .split(/\s*,\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
    }

    try {
      await onSubmitCorrections(
        [
          {
            parameter: selectedParam,
            value: normalizedVal,
            supporting_document: supportingDoc.trim() || "Judicial Verification Entry",
            supporting_text: supportingText.trim() || `Verified on record for ${selectedParam}`,
          },
        ],
        editorName.trim() || "Judicial Officer"
      );
      setCorrectionValue("");
      setSupportingDoc("");
      setSupportingText("");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save correction.");
    }
  }

  if (!activeCase) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <Card padding={5}>
              <VStack gap={3}>
                <Heading level={3} accessibilityLevel={3}>
                  Bail Intelligence Engine (BERE)
                </Heading>
                <Text color="secondary">
                  Select a case from the docket sidebar to inspect multi-label statutory and discretionary bail applicability, custody timelines, and legal traceability.
                </Text>
              </VStack>
            </Card>
          </LayoutContent>
        }
      />
    );
  }

  if (isLoading && !bailReport) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <VStack gap={4}>
              <Skeleton height="120px" />
              <Grid columns={{ minWidth: 320, max: 2, repeat: "fit" }} gap={4}>
                <Skeleton height="220px" />
                <Skeleton height="220px" />
                <Skeleton height="220px" />
                <Skeleton height="220px" />
              </Grid>
            </VStack>
          </LayoutContent>
        }
      />
    );
  }

  if (errorMessage && !bailReport) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <Banner
              status="error"
              title="Could not evaluate Bail Intelligence"
              description={errorMessage}
              endContent={<Button label="Retry Evaluation" variant="secondary" size="sm" onClick={() => void onRecompute()} />}
            />
          </LayoutContent>
        }
      />
    );
  }

  if (!bailReport) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <Card padding={5}>
              <VStack gap={4}>
                <Heading level={3} accessibilityLevel={3}>
                  Bail Intelligence Not Yet Evaluated
                </Heading>
                <Text color="secondary">
                  Upload or review case records and compute deterministic applicability across all 8 Indian bail remedies under BNSS 2023 / CrPC 1973 and Special Acts.
                </Text>
                <Button
                  label="Compute Bail Intelligence"
                  variant="primary"
                  size="md"
                  icon={<Icon icon={Scale} size="sm" />}
                  isDisabled={offlineMode}
                  onClick={() => void onRecompute()}
                />
              </VStack>
            </Card>
          </LayoutContent>
        }
      />
    );
  }

  const ov = bailReport.overview;
  const det = bailReport.detention_analysis;

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={6}>
          <VStack gap={6}>
          {/* A. Bail Applicability Overview */}
          <Card padding={5}>
            <VStack gap={5}>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                <VStack gap={1}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Icon icon={Scale} size="md" color="accent" />
                    <Heading level={2} accessibilityLevel={2}>
                      Bail Intelligence &amp; Legal Applicability (BERE)
                    </Heading>
                    <Badge label={ov.procedural_code} variant="info" />
                    {ov.juvenile_override_active ? (
                      <Badge label="JJ Act s.12 Mandatory Override" variant="warning" />
                    ) : null}
                  </HStack>
                  <Text type="supporting" color="secondary">
                    Deterministic multi-label statutory assessment ({bailReport.engine_version}) · Decoupled from CART priority &amp; CHAKSHU
                  </Text>
                </VStack>

                <HStack gap={2} wrap="wrap">
                  <Button
                    label={isLoading ? "Evaluating..." : "Recompute Assessment"}
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={RefreshCw} size="sm" />}
                    isDisabled={offlineMode || isLoading}
                    onClick={() => void onRecompute()}
                  />
                  <Button
                    label="Bail Applicability PDF"
                    variant="primary"
                    size="sm"
                    icon={<Icon icon={FileDown} size="sm" />}
                    isDisabled={offlineMode}
                    onClick={() => {
                      window.open(bailReportPdfUrl(activeCase.case_id), "_blank", "noopener,noreferrer");
                    }}
                  />
                </HStack>
              </HStack>

              <Grid columns={{ minWidth: 165, max: 5, repeat: "fit" }} gap={3}>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Applicable Pathways
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {ov.applicable_count} / {ov.total_pathways_evaluated}
                  </Heading>
                </div>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Statutory Entitlements
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {ov.statutory_entitlements_count}
                  </Heading>
                </div>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Discretionary Remedies
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {ov.discretionary_available_count}
                  </Heading>
                </div>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Verification Required
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {ov.verification_required_count}
                  </Heading>
                </div>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Missing / Conflicting Fields
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {ov.missing_or_conflicting_count}
                  </Heading>
                </div>
              </Grid>

              <Banner
                status={ov.special_statutes_active.length > 0 ? "warning" : "info"}
                title={`Governing Procedural Framework: ${det.procedural_framework.applicable_code}`}
                description={det.procedural_framework.savings_rule}
              />
            </VStack>
          </Card>

          {/* B. Individual Bail Analysis Cards (Multi-Label 8 Pathways) */}
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <Heading level={3} accessibilityLevel={3}>
                Multi-Label Bail Pathway Assessment (8 Statutory &amp; Precedent Pathways)
              </Heading>
              <Text type="supporting" color="secondary">
                Evaluated independently; multiple remedies may apply concurrently.
              </Text>
            </HStack>

            <Grid columns={{ minWidth: 340, max: 2, repeat: "fit" }} gap={4}>
              {bailReport.pathways.map((pw: BailPathwayEvaluation) => (
                <Card key={pw.rule_id} padding={5}>
                  <VStack gap={3}>
                    <HStack hAlign="between" vAlign="start" wrap="wrap" gap={2}>
                      <VStack gap={1} style={{ flex: "1 1 220px" }}>
                        <Text weight="semibold">{pw.bail_type}</Text>
                        <Text type="supporting" color="secondary">
                          {pw.governing_statute} · {pw.governing_section} ({pw.legacy_crpc_equivalent})
                        </Text>
                      </VStack>
                      <Badge label={pw.status} variant={statusBadgeVariant(pw.status)} />
                    </HStack>

                    <Text type="supporting" style={{ lineHeight: 1.65 }}>
                      {pw.reason}
                    </Text>

                    <HStack gap={2} wrap="wrap" vAlign="center">
                      <Badge label={pw.nature} variant="neutral" />
                      <Text type="supporting" color="secondary">
                        <strong>Competent Authority:</strong> {pw.competent_authority}
                      </Text>
                    </HStack>

                    <Divider />

                    <Collapsible
                      trigger={
                        <Text type="supporting" weight="medium" color="accent">
                          Conditions, Statutory Restrictions, Citations &amp; Traceability ({pw.rule_id})
                        </Text>
                      }
                      defaultIsOpen={false}
                    >
                      <VStack gap={3} style={{ paddingTop: "8px" }}>
                        {pw.eligibility_conditions.satisfied.length > 0 ? (
                          <VStack gap={1}>
                            <Text type="supporting" weight="semibold">
                              Satisfied Conditions
                            </Text>
                            {pw.eligibility_conditions.satisfied.map((c, idx) => (
                              <Text key={idx} type="supporting" color="secondary">
                                • {c}
                              </Text>
                            ))}
                          </VStack>
                        ) : null}

                        {pw.eligibility_conditions.unsatisfied.length > 0 ? (
                          <VStack gap={1}>
                            <Text type="supporting" weight="semibold">
                              Unsatisfied Requirements
                            </Text>
                            {pw.eligibility_conditions.unsatisfied.map((c, idx) => (
                              <Text key={idx} type="supporting" color="secondary">
                                • {c}
                              </Text>
                            ))}
                          </VStack>
                        ) : null}

                        {pw.eligibility_conditions.unknown.length > 0 ? (
                          <VStack gap={1}>
                            <Text type="supporting" weight="semibold">
                              Missing / Unverified Inputs
                            </Text>
                            {pw.eligibility_conditions.unknown.map((c, idx) => (
                              <Text key={idx} type="supporting" color="secondary">
                                • {c}
                              </Text>
                            ))}
                          </VStack>
                        ) : null}

                        {pw.statutory_restrictions.length > 0 ? (
                          <VStack gap={1}>
                            <Text type="supporting" weight="semibold">
                              Statutory Restrictions &amp; Exceptions
                            </Text>
                            {pw.statutory_restrictions.map((r, idx) => (
                              <Text key={idx} type="supporting" color="secondary">
                                • {r}
                              </Text>
                            ))}
                          </VStack>
                        ) : null}

                        {pw.required_supporting_documents.length > 0 ? (
                          <VStack gap={1}>
                            <Text type="supporting" weight="semibold">
                              Required Supporting Documents
                            </Text>
                            <Text type="supporting" color="secondary">
                              {pw.required_supporting_documents.join(" · ")}
                            </Text>
                          </VStack>
                        ) : null}

                        <VStack gap={1}>
                          <Text type="supporting" weight="semibold">
                            Verified Legal Citations
                          </Text>
                          {pw.verified_citations.map((cite, idx) => (
                            <HStack key={idx} gap={2} vAlign="center" wrap="wrap">
                              <Text type="supporting" color="secondary">
                                <strong>{cite.title}</strong> ({cite.court}) — {cite.principle}
                              </Text>
                              {cite.source_url ? (
                                <a
                                  href={cite.source_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "12px", color: "var(--color-accent)" }}
                                >
                                  Source <Icon icon={ExternalLink} size="sm" />
                                </a>
                              ) : null}
                            </HStack>
                          ))}
                        </VStack>
                      </VStack>
                    </Collapsible>
                  </VStack>
                </Card>
              ))}
            </Grid>
          </VStack>

          {/* C. Custody & Detention Timeline */}
          <Card padding={5}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <HStack gap={2} vAlign="center">
                  <Icon icon={CalendarClock} size="md" color="accent" />
                  <Heading level={3} accessibilityLevel={3}>
                    Custody Duration, Investigation Deadlines &amp; Undertrial Chronology
                  </Heading>
                </HStack>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  Evaluation Anchor: {det.evaluation_date}
                </Text>
              </HStack>

              <Grid columns={{ minWidth: 210, max: 3, repeat: "fit" }} gap={3}>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Computed Custody Days
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {det.custody_days !== null ? `${det.custody_days} days` : "Unknown"}
                  </Heading>
                  <Text type="supporting" color="secondary">
                    Basis: {det.custody_basis.replace(/_/g, " ")}
                  </Text>
                </div>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Statutory Investigation Limit
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {det.effective_investigation_deadline_days !== null &&
                    det.effective_investigation_deadline_days !== undefined
                      ? `${det.effective_investigation_deadline_days} days`
                      : "Unknown"}
                  </Heading>
                  <Text type="supporting" color="secondary">
                    {det.deadline_statute || "BNSS s.187(3) / CrPC s.167(2)"}
                  </Text>
                </div>
                <div className="anv-metric-cell">
                  <Text type="supporting" color="secondary">
                    Undertrial Detention Cap (BNSS s.479)
                  </Text>
                  <Heading level={3} accessibilityLevel={4}>
                    {det.undertrial_threshold_days !== null &&
                    det.undertrial_threshold_days !== undefined
                      ? `${det.undertrial_threshold_days} days`
                      : "N/A or Unknown"}
                  </Heading>
                  <Text type="supporting" color="secondary">
                    {det.undertrial_fraction === 0.5
                      ? "1/2 Max Sentence (Standard)"
                      : det.undertrial_fraction
                        ? "1/3 Max Sentence (First-Time Offender)"
                        : (det.undertrial_status || "").replace(/_/g, " ")}
                  </Text>
                </div>
              </Grid>

              <VStack gap={2}>
                <Text type="supporting" weight="semibold">
                  Chronological Custody &amp; Statutory Deadlines
                </Text>
                {det.timeline_events.length === 0 ? (
                  <Text type="supporting" color="secondary">
                    No verified FIR, arrest, first remand, or charge-sheet dates extracted yet. Use the Correction Panel below to supply remand record dates.
                  </Text>
                ) : (
                  <VStack gap={2}>
                    {det.timeline_events.map((ev, idx) => (
                      <div key={idx} className="anv-timeline-item">
                        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            <Text weight="semibold" type="supporting">
                              {ev.label}
                            </Text>
                            <Badge
                              label={timelineStatusLabel(ev.status)}
                              variant={timelineStatusVariant(ev.status)}
                            />
                          </HStack>
                          <Text type="supporting" weight="semibold" hasTabularNumbers>
                            {ev.date || "Date Unresolved"}
                          </Text>
                        </HStack>
                        <Text type="supporting" color="secondary" style={{ marginTop: "4px" }}>
                          {ev.detail}
                        </Text>
                      </div>
                    ))}
                  </VStack>
                )}
              </VStack>

              <Text type="supporting" style={{ lineHeight: 1.6 }}>
                <strong>Default Bail Analysis:</strong> {det.default_bail_explanation}
                <br />
                <strong>Undertrial Analysis:</strong> {det.undertrial_explanation}
              </Text>

              {det.unresolved_requirements.length > 0 ? (
                <Banner
                  status="warning"
                  title="Unresolved Procedural Requirements"
                  description={det.unresolved_requirements.join(" • ")}
                />
              ) : null}

              <Collapsible
                trigger={
                  <Text type="supporting" weight="medium" color="accent">
                    Detention Calculation Methodology &amp; BNSS s.531(2)(a) Rules
                  </Text>
                }
                defaultIsOpen={false}
              >
                <VStack gap={1} style={{ paddingTop: "8px" }}>
                  {det.methodology.map((step, i) => (
                    <Text key={i} type="supporting" color="secondary">
                      {i + 1}. {step}
                    </Text>
                  ))}
                  {det.procedural_framework.bnss_479_retrospective_note ? (
                    <Text type="supporting" color="secondary">
                      • {det.procedural_framework.bnss_479_retrospective_note}
                    </Text>
                  ) : null}
                </VStack>
              </Collapsible>
            </VStack>
          </Card>

          {/* D. Legal Evidence Traceability */}
          <Card padding={5}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                <HStack gap={2} vAlign="center">
                  <Icon icon={FileSearch} size="md" color="accent" />
                  <Heading level={3} accessibilityLevel={3}>
                    Legal &amp; Evidentiary Traceability Matrix
                  </Heading>
                </HStack>

                <HStack gap={2}>
                  <Button
                    label="All Parameters"
                    variant={paramFilter === "all" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setParamFilter("all")}
                  />
                  <Button
                    label="Extracted Only"
                    variant={paramFilter === "extracted" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setParamFilter("extracted")}
                  />
                  <Button
                    label="Missing / Conflicting"
                    variant={paramFilter === "missing" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setParamFilter("missing")}
                  />
                </HStack>
              </HStack>

              <Table
                columns={paramColumns}
                data={parameterRows}
                idKey="key"
                emptyState={
                  <Text type="supporting" color="secondary">
                    No parameters match the current filter.
                  </Text>
                }
              />

              <Divider />

              <VStack gap={2}>
                <HStack gap={2} vAlign="center">
                  <Icon icon={BookOpen} size="sm" color="accent" />
                  <Text weight="semibold" type="supporting">
                    Retrieved Legal Knowledge Base Provisions (KB v{bailReport.kb_version})
                  </Text>
                </HStack>
                <Grid columns={{ minWidth: 280, max: 2, repeat: "fit" }} gap={2}>
                  {bailReport.retrieved_references.map((ref) => (
                    <div key={ref.rule_id} className="anv-metric-cell">
                      <HStack hAlign="between" vAlign="center" gap={2}>
                        <Text weight="semibold" type="supporting">
                          {ref.rule_id}
                        </Text>
                        <Badge
                          label={ref.legal_review_status === "verified_primary" ? "Verified Primary" : "Requires Legal Review"}
                          variant={ref.legal_review_status === "verified_primary" ? "success" : "warning"}
                        />
                      </HStack>
                      <Text type="supporting" color="secondary">
                        {ref.bail_type} · {ref.statute} ({ref.section})
                      </Text>
                    </div>
                  ))}
                </Grid>
              </VStack>
            </VStack>
          </Card>

          {/* E. Missing / Conflicting Information & Authorized Judicial Correction Panel */}
          <Card padding={5}>
            <VStack gap={4}>
              <HStack gap={2} vAlign="center">
                <Icon icon={AlertTriangle} size="md" color="accent" />
                <Heading level={3} accessibilityLevel={3}>
                  Missing &amp; Conflicting Information Verification
                </Heading>
              </HStack>

              {bailReport.missing_information.length > 0 ? (
                <Text type="supporting" color="secondary" style={{ lineHeight: 1.6 }}>
                  {bailReport.missing_information.length} case parameter(s) are currently{" "}
                  <strong>Unknown</strong> or <strong>Conflicting</strong>:{" "}
                  {bailReport.missing_information
                    .slice(0, 10)
                    .map((m) => `${m.label} (${m.status})`)
                    .join(", ")}
                  {bailReport.missing_information.length > 10 ? "…" : "."}
                </Text>
              ) : (
                <HStack gap={2} vAlign="center">
                  <Icon icon={CheckCircle2} size="sm" color="success" />
                  <Text type="supporting" color="secondary">
                    All core bail parameters have been extracted or verified on record.
                  </Text>
                </HStack>
              )}

              <Grid columns={{ minWidth: 280, max: 2, repeat: "fit" }} gap={3}>
                <Selector
                  label="Parameter to Verify / Correct"
                  size="md"
                  value={selectedParam}
                  onChange={(val) => setSelectedParam(val || "first_remand_date")}
                  options={missingOrAllOptions}
                />
                <TextInput
                  label="Verified Value (e.g. 2025-08-10, bailable, non_bailable, in_custody, filed)"
                  size="md"
                  value={correctionValue}
                  onChange={setCorrectionValue}
                  placeholder="Enter verified value"
                />
                <TextInput
                  label="Supporting Document Reference (Required)"
                  size="md"
                  value={supportingDoc}
                  onChange={setSupportingDoc}
                  placeholder="e.g., Certified First Remand Order dated 10.08.2025"
                />
                <TextInput
                  label="Verified Judicial / Record Excerpt"
                  size="md"
                  value={supportingText}
                  onChange={setSupportingText}
                  placeholder="Verbatim quote or court-sheet confirmation"
                />
              </Grid>

              <HStack gap={3} vAlign="end" wrap="wrap">
                <StackItem size="fill">
                  <TextInput
                    label="Verifying Officer / Judicial Authority Name"
                    size="sm"
                    value={editorName}
                    onChange={setEditorName}
                  />
                </StackItem>
                <Button
                  label={isSavingCorrection ? "Saving & Re-evaluating..." : "Apply Correction & Re-Evaluate"}
                  variant="primary"
                  size="md"
                  icon={<Icon icon={ShieldCheck} size="sm" />}
                  isDisabled={offlineMode || isSavingCorrection}
                  onClick={() => void handleCorrectionSubmit()}
                />
              </HStack>

              {formError ? (
                <Banner status="error" title="Validation Error" description={formError} />
              ) : null}

              <Divider />

              {/* Ethical Safeguards & Limitations Footer */}
              <VStack gap={2}>
                <Text type="supporting" weight="semibold">
                  Limitations, Judicial Verification Requirements &amp; Ethical Safeguards
                </Text>
                {bailReport.limitations_and_verification.map((item, idx) => (
                  <Text key={`lim-${idx}`} type="supporting" color="secondary">
                    • {item}
                  </Text>
                ))}
                {bailReport.ethical_safeguards.map((item, idx) => (
                  <Text key={`eth-${idx}`} type="supporting" color="secondary">
                    • {item}
                  </Text>
                ))}
              </VStack>
            </VStack>
          </Card>
          </VStack>
        </LayoutContent>
      }
    />
  );
}
