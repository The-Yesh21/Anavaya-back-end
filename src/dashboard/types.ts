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

export interface WholeCaseAnalysis {
  has_analysis?: boolean;
  priority?: PriorityLevel | string;
  case_gist?: string;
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
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
