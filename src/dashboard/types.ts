export type PriorityLevel = "High" | "Medium" | "Low";

export interface StatutorySection extends Record<string, unknown> {
  section?: string;
  statute?: string;
  title?: string;
  category?: string;
  classification?: string;
  severity_weight?: string;
  statutory_mandate?: string;
  inference_ground?: string;
}

export interface ConstitutionalRight {
  article?: string;
  title?: string;
  primary?: boolean;
  why_applies?: string;
  precedents?: string[];
}

export interface ConstitutionalDoctrine {
  name?: string;
  description?: string;
  application?: string;
}

export interface ConstitutionalBlock {
  state_perspective_opinion?: string;
  priority_rules_detailed?: string;
  state_duty_analysis?: string;
  balancing_analysis?: string;
  constitutional_rights_engaged?: ConstitutionalRight[] | string;
  applicable_doctrines?: ConstitutionalDoctrine[] | string;
  statutory_sections?: StatutorySection[];
}

export interface DelayPrecedent {
  id?: string;
  case_name?: string;
  citation?: string;
  court?: string;
  delay_years?: string | number;
  priority_tier?: string;
  overview?: string;
  systemic_effect?: string;
  reform_lesson?: string;
  judicial_quote?: string;
  category?: string;
}

export interface TurnaroundInfo {
  window?: string;
  reason?: string;
  mitigation_note?: string;
  sla_hours?: number;
}

export interface CaseDocumentSummary {
  doc_id: string;
  filename: string;
  doc_type: string;
  uploaded_at: string;
  priority?: PriorityLevel | string | null;
  decision_report?: string | null;
}

export interface DocumentAnalysis {
  main_parties?: string;
  case_category?: string;
  crime_type?: string;
  severity?: string;
  vulnerability?: string;
  influence?: string;
  plain_summary?: string;
  _extraction_mode?: string;
  _extraction_model?: string;
  _party_roles?: Array<{ name: string; role?: string }>;
  _constitutional?: ConstitutionalBlock;
  report_pdf?: string;
  statutory_sections?: StatutorySection[];
  delay_precedents?: DelayPrecedent[];
  turnaround_time?: TurnaroundInfo | string;
}

export interface CaseDocumentDetail extends CaseDocumentSummary, Record<string, unknown> {
  analysis?: DocumentAnalysis;
}

export interface RegistryCase {
  case_id: string;
  title: string;
  created_at: string;
  created_by?: string;
  source?: string;
  aggregate_priority?: PriorityLevel | string | null;
  case_level_priority?: PriorityLevel | string | null;
  document_count?: number;
  session_count?: number;
  documents: CaseDocumentSummary[];
}

export interface PathStep {
  direction?: string;
  type?: string;
  result?: string;
  title?: string;
  case_value?: string;
  node_id: number;
  feature?: string;
  feature_clean?: string;
  condition?: string;
  branch?: string;
  impact?: "raised" | "lowered" | "neutral" | string;
  effect?: string;
  branch_priorities?: Record<string, string>;
  counterfactual_note?: string;
  counterfactual?: string;
  samples?: number;
  value_display?: string;
}

export interface PathInfo {
  path_node_ids?: number[];
  path_steps?: PathStep[];
  leaf_id?: number;
  predicted_class?: string;
}

export interface MergeFieldInfo {
  value: string;
  rule: string;
  sources?: string[];
}

export interface CorroborationPair {
  a: string;
  b: string;
  shared: string[];
  shared_dates?: string[];
  shared_places?: string[];
  shared_parties?: string[];
}

export type ExtractionMode = "local_llm" | "cloud_fast";

export interface LocalDocumentExtraction {
  ok: boolean;
  used_llm: boolean;
  extraction_mode: "local_llm" | "rule_based_fallback";
  model: string;
  features: Record<string, unknown>;
  text_excerpt: string;
  warning?: string | null;
}

export interface WholeCaseAnalysis {
  has_analysis?: boolean;
  priority?: PriorityLevel | string;
  summary_mode?: "local_llm" | "mixed" | "rule_based_cloud" | "rule_based_fallback" | string;
  case_gist?: string;
  party_roles?: Array<{ name: string; role?: string }>;
  priority_justification?: string;
  rationale?: string;
  features?: {
    main_parties?: string;
    case_category?: string;
    crime_type?: string;
    severity?: string;
    vulnerability?: string;
    influence?: string;
    plain_summary?: string;
  };
  merge_info?: Record<string, MergeFieldInfo> & { document_count?: number };
  corroboration?: {
    pairs?: CorroborationPair[];
    standalone?: Array<{ filename: string }>;
  };
  corroboration_text?: string;
  report_pdf?: string;
  constitutional?: ConstitutionalBlock;
  turnaround_time?: TurnaroundInfo | string;
  statutory_sections?: StatutorySection[];
  delay_precedents?: DelayPrecedent[];
  per_document?: Array<{
    filename: string;
    priority?: string;
    weight?: number;
  }>;
  path_steps?: PathStep[];
  path_node_ids?: number[];
  bail_intelligence?: BailIntelligenceReport | null;
}

export type BailApplicabilityStatus =
  | "Potential Statutory Entitlement"
  | "Available for Judicial Consideration"
  | "Conditionally Applicable"
  | "Not Applicable"
  | "Insufficient Information"
  | "Legal Verification Required";

export interface BailParameterEnvelope {
  label: string;
  value: unknown;
  status: "extracted" | "unknown" | "conflicting" | string;
  source_document?: string | null;
  supporting_text?: string | null;
  extracted_by?: string | null;
  values_by_document?: Array<{
    document: string;
    value: unknown;
    supporting_text: string;
  }>;
}

export interface DetentionTimelineEvent {
  event_type: string;
  label: string;
  date: string | null;
  status: "verified" | "statutory_deadline" | "estimated_deadline" | "unresolved" | string;
  detail: string;
}

export interface DetentionAnalysis {
  evaluation_date: string;
  procedural_framework: {
    applicable_code: string;
    savings_rule: string;
    transitional_conflict?: boolean;
    anchor_date?: string | null;
    anchor_source?: string;
    bnss_479_retrospective_note?: string;
  };
  custody_status: string;
  custody_days: number | null;
  custody_basis: string;
  arrest_date?: string | null;
  first_remand_date?: string | null;
  fir_date?: string | null;
  charge_sheet_status?: string;
  charge_sheet_date?: string | null;
  bail_application_date?: string | null;
  base_investigation_deadline_days?: number | null;
  effective_investigation_deadline_days?: number | null;
  statutory_deadline_date?: string | null;
  deadline_date_status?: string;
  deadline_statute?: string;
  default_bail_trigger?: string;
  default_bail_explanation: string;
  undertrial_status?: string;
  undertrial_fraction?: number | null;
  undertrial_threshold_days?: number | null;
  undertrial_max_cap_days?: number | null;
  undertrial_threshold_date?: string | null;
  undertrial_explanation: string;
  timeline_events: DetentionTimelineEvent[];
  methodology: string[];
  unresolved_requirements: string[];
}

export interface BailCitation {
  title: string;
  court: string;
  principle: string;
  source_url: string;
}

export interface BailPathwayEvaluation {
  rule_id: string;
  pathway_key: string;
  bail_type: string;
  status: BailApplicabilityStatus | string;
  governing_statute: string;
  governing_section: string;
  legacy_crpc_equivalent: string;
  nature: string;
  reason: string;
  competent_authority: string;
  eligibility_conditions: {
    satisfied: string[];
    unsatisfied: string[];
    unknown: string[];
  };
  statutory_restrictions: string[];
  required_supporting_documents: string[];
  relevant_parameters: Array<{
    parameter: string;
    label: string;
    value: unknown;
    status: string;
    source_document?: string | null;
    supporting_text?: string | null;
  }>;
  verified_citations: BailCitation[];
  legal_review_status: string;
  detailed_reasoning: {
    statutory_framework: string;
    exceptions_applicable: string[];
    special_act_impact: string[];
  };
}

export interface BailIntelligenceReport {
  engine_version: string;
  kb_version: string;
  evaluated_at: string;
  overview: {
    total_pathways_evaluated: number;
    applicable_count: number;
    statutory_entitlements_count: number;
    statutory_entitlements: string[];
    discretionary_available_count: number;
    discretionary_available: string[];
    verification_required_count: number;
    verification_required: string[];
    insufficient_info_count: number;
    insufficient_info_pathways: string[];
    missing_or_conflicting_count: number;
    procedural_code: string;
    juvenile_override_active: boolean;
    special_statutes_active: string[];
  };
  extracted_parameters: Record<string, BailParameterEnvelope>;
  detention_analysis: DetentionAnalysis;
  pathways: BailPathwayEvaluation[];
  retrieved_references: Array<{
    rule_id: string;
    bail_type: string;
    statute: string;
    section: string;
    relevance_score: number;
    legal_review_status: string;
    source_url: string;
  }>;
  missing_information: Array<{
    parameter: string;
    label: string;
    status: string;
    current_value?: unknown;
    supporting_text?: string | null;
  }>;
  limitations_and_verification: string[];
  ethical_safeguards: string[];
  audit_trail?: Record<string, unknown>;
}

export interface BailCorrectionUpdate {
  parameter: string;
  value: unknown;
  supporting_document: string;
  supporting_text: string;
}

export interface CaseDetail {
  case_id: string;
  title: string;
  created_at: string;
  created_by?: string;
  source?: string;
  aggregate_priority?: string;
  documents: CaseDocumentDetail[];
  sessions?: unknown[];
  case_level?: WholeCaseAnalysis;
}

export interface EvidenceInsight extends Record<string, unknown> {
  doc_id?: string | undefined;
  filename: string;
  doc_type?: string | undefined;
  priority?: string | undefined;
  weight?: number | undefined;
  reasons?: string[] | undefined;
  summary?: string | undefined;
  drivers?: string[] | undefined;
}

export interface CaseInsights {
  evidence?: EvidenceInsight[];
  path?: PathInfo | null;
  delay_precedents?: DelayPrecedent[];
  bail_intelligence?: BailIntelligenceReport | null;
}

export interface ExcelCaseRow {
  Case_ID?: string;
  Case_File: string;
  Main_Parties?: string;
  Document_Type?: string;
  Category?: string;
  Broad_Model_Category?: string;
  Severity?: string;
  Vulnerability?: string;
  Influence?: string;
  Predicted_Priority?: PriorityLevel | string;
  Plain_Language_Summary?: string;
  Justification?: string;
  Constitutional_Opinion?: string;
  _constitutional?: ConstitutionalBlock;
  statutory_sections?: StatutorySection[];
  _evidence_rows?: ExcelCaseRow[];
}

export interface TreeNode {
  id: number;
  type: "decision" | "leaf";
  name: string;
  feature?: string;
  feature_clean?: string;
  threshold?: number;
  operator?: string;
  split_kind?: "ohe" | "encoder" | "tfidf" | string;
  left_label?: string;
  right_label?: string;
  readable_condition?: string;
  left_values?: string[];
  predicted_class?: PriorityLevel | string;
  samples: number;
  class_counts: Record<string, number>;
  children?: TreeNode[];
}

export interface CourtroomSession extends Record<string, unknown> {
  room_id: string;
  case_title: string;
  created_at: string;
  created_by?: string;
  case_id?: string;
  phase?: string;
  status?: string;
  active?: boolean;
  participant_count: number;
  transcript_entries: number;
}

export interface SystemStatusInfo {
  gpuAvailable: boolean;
  gpuName?: string | undefined;
  ollamaRunning: boolean;
  llmEnabled: boolean;
  modelName: string;
  offlineMode: boolean;
  ollamaUrl?: string | undefined;
  courtroomUrl?: string | undefined;
  supportsDocumentExtract?: boolean | undefined;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
