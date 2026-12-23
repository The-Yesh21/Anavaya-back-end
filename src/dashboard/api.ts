import { getLocalServer, localRequest, storeLocalServer } from "./localConnection";
import type {
  BailCorrectionUpdate,
  BailIntelligenceReport,
  CaseDetail,
  CaseInsights,
  ChatTurn,
  CourtroomSession,
  DelayPrecedent,
  ExcelCaseRow,
  ExtractionMode,
  LocalDocumentExtraction,
  PathInfo,
  RegistryCase,
  SystemStatusInfo,
  TreeNode,
  WholeCaseAnalysis,
} from "./types";

async function fetchJsonWithFallback<T>(
  primaryUrl: string,
  fallbackUrl?: string
): Promise<{ data: T; fromFallback: boolean }> {
  try {
    const res = await fetch(primaryUrl, { cache: "no-store" });
    if (res.ok) {
      return { data: (await res.json()) as T, fromFallback: false };
    }
  } catch {
    // Backend unavailable; try static snapshot if provided.
  }

  if (fallbackUrl) {
    const res = await fetch(fallbackUrl, { cache: "no-store" });
    if (res.ok) {
      return { data: (await res.json()) as T, fromFallback: true };
    }
  }
  throw new Error(`Request failed for ${primaryUrl}`);
}

export async function fetchCaseRegistry(): Promise<{
  cases: RegistryCase[];
  offline: boolean;
}> {
  const { data, fromFallback } = await fetchJsonWithFallback<RegistryCase[]>(
    "/api/case-registry"
  );
  return { cases: data, offline: fromFallback };
}

export async function fetchExcelCases(): Promise<ExcelCaseRow[]> {
  try {
    const { data } = await fetchJsonWithFallback<ExcelCaseRow[]>(
      "/api/cases?summary=true"
    );
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// Older saved decisions and the live API wrap the ordered steps in a trace object.
function unpackTrace(raw: unknown): PathInfo {
  if (!raw || typeof raw !== "object") return {};
  const trace = raw as PathInfo & { steps?: NonNullable<PathInfo["path_steps"]> };
  const steps = Array.isArray(raw) ? raw : trace.steps || trace.path_steps;
  if (!Array.isArray(steps)) return {};
  return {
    path_node_ids: trace.path_node_ids || steps.map(step => step.node_id),
    path_steps: steps.map(step => ({
      ...step, branch: step.branch ?? step.result, impact: step.impact ?? step.effect,
      value_display: step.value_display ?? step.case_value,
    })),
  };
}

function unpackAnalysis(data: WholeCaseAnalysis): WholeCaseAnalysis {
  return { ...data, ...unpackTrace(data.path_steps) };
}

export async function fetchCaseDetail(caseId: string): Promise<CaseDetail> {
  const encoded = encodeURIComponent(caseId);
  const { data } = await fetchJsonWithFallback<CaseDetail>(
    `/api/cases/${encoded}`
  );
  return data.case_level ? { ...data, case_level: unpackAnalysis(data.case_level) } : data;
}

export async function fetchCaseAnalysis(
  caseId: string
): Promise<WholeCaseAnalysis | null> {
  try {
    const res = await fetch(`/api/cases/${encodeURIComponent(caseId)}/case-analysis`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as WholeCaseAnalysis;
    return data.has_analysis ? unpackAnalysis(data) : null;
  } catch {
    return null;
  }
}

export async function fetchCaseInsights(caseId: string): Promise<CaseInsights | null> {
  try {
    const res = await fetch(`/api/cases/${encodeURIComponent(caseId)}/case-insights`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as CaseInsights;
    return data.path ? { ...data, path: { ...data.path, ...unpackTrace(data.path) } } : data;
  } catch {
    return null;
  }
}

export async function fetchDelayPrecedents(): Promise<DelayPrecedent[]> {
  try {
    const { data } = await fetchJsonWithFallback<DelayPrecedent[]>(
      "/api/delay-precedents",
      "./api/delay-precedents.json"
    );
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function fetchDecisionTree(): Promise<TreeNode> {
  const { data } = await fetchJsonWithFallback<TreeNode>(
    "/api/tree",
    "./api/tree.json"
  );
  return data;
}

export async function fetchDocumentDecisionPath(
  caseFile: string
): Promise<PathInfo | null> {
  try {
    const res = await fetch(`/api/cases/${encodeURIComponent(caseFile)}/decision-path`);
    if (!res.ok) return null;
    return (await res.json()) as PathInfo;
  } catch {
    return null;
  }
}

export async function extractDocumentOnLocalServer(
  file: File
): Promise<LocalDocumentExtraction> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await localRequest("/api/local/extract-document", {
    method: "POST",
    body: fd,
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Local GPU extraction failed" }));
    throw new Error(err.detail || `Local GPU extraction failed (HTTP ${res.status}).`);
  }
  return (await res.json()) as LocalDocumentExtraction;
}

export async function createCase(
  title?: string,
  firFile?: File | null,
  options?: {
    extractionMode?: ExtractionMode;
    precomputedFeatures?: Record<string, unknown>;
    precomputedMeta?: Record<string, unknown>;
  }
): Promise<CaseDetail> {
  const fd = new FormData();
  if (title?.trim()) fd.append("case_title", title.trim());
  if (firFile) fd.append("fir_file", firFile);
  if (options?.extractionMode) {
    fd.append(
      "extraction_mode",
      options.extractionMode === "cloud_fast" ? "rule_based" : "local_llm"
    );
  }
  if (options?.precomputedFeatures) {
    fd.append("precomputed_features", JSON.stringify(options.precomputedFeatures));
  }
  if (options?.precomputedMeta) {
    fd.append("precomputed_meta", JSON.stringify(options.precomputedMeta));
  }

  const res = await fetch("/api/cases", { method: "POST", body: fd });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Case creation failed" }));
    throw new Error(err.detail || "Case creation failed");
  }
  return (await res.json()) as CaseDetail;
}

export async function uploadSingleCaseDocument(file: File): Promise<unknown> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body: fd });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Upload failed" }));
    throw new Error(err.detail || "Upload failed");
  }
  return res.json();
}

export async function uploadCaseDocument(
  caseId: string,
  file: File,
  docType: string
): Promise<unknown> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("doc_type", docType);
  const res = await fetch(`/api/cases/${encodeURIComponent(caseId)}/documents`, {
    method: "POST",
    body: fd,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Document upload failed" }));
    throw new Error(err.detail || "Document upload failed");
  }
  return res.json();
}

export async function deleteCaseDocument(caseId: string, docId: string): Promise<void> {
  const res = await fetch(
    `/api/cases/${encodeURIComponent(caseId)}/documents/${encodeURIComponent(docId)}`,
    { method: "DELETE" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Delete failed" }));
    throw new Error(err.detail || "Could not remove document");
  }
}

export async function analyzeCase(
  caseId: string,
  options?: {
    extractionMode?: ExtractionMode;
    localExtractions?: Record<string, { features: Record<string, unknown>; meta?: Record<string, unknown> }>;
  }
): Promise<unknown> {
  const init: RequestInit = { method: "POST" };
  if (options?.extractionMode || options?.localExtractions) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify({
      extraction_mode:
        options.extractionMode === "cloud_fast"
          ? "rule_based"
          : options.extractionMode === "local_llm"
            ? "local_llm"
            : "auto",
      local_extractions: options.localExtractions || {},
    });
  }
  const res = await fetch(`/api/cases/${encodeURIComponent(caseId)}/analyze`, init);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Analysis failed" }));
    throw new Error(err.detail || "Analysis failed");
  }
  return res.json();
}

export async function deleteCase(caseId: string): Promise<void> {
  const res = await fetch(`/api/cases/${encodeURIComponent(caseId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Delete failed" }));
    throw new Error(err.detail || "Could not delete case");
  }
}

export async function sendCaseChatMessage(
  caseId: string,
  message: string,
  history: ChatTurn[]
): Promise<string> {
  const remote = getLocalServer();
  const snapshot = remote ? await fetchCloudDossier(caseId) : null;
  const res = await localRequest(remote ? "/api/local/case-chat" : `/api/cases/${encodeURIComponent(caseId)}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history: history.slice(-6).map(turn => ({ ...turn, content: turn.content.slice(0, 4000) })),
      ...(snapshot ? { case_id: caseId, case_title: snapshot.title, recorded_priority: snapshot.priority, dossier: snapshot.dossier } : {}) }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Case chat request failed" }));
    throw new Error(res.status === 403 && !remote ? "Connect your PC using Local Anavaya server in the connection panel, then try again." : err.detail || `Server responded with ${res.status}`);
  }
  const data = (await res.json()) as { reply?: string };
  return data.reply || "No response received from case assistant.";
}

export async function fetchCourtrooms(): Promise<CourtroomSession[]> {
  const res = await localRequest("/api/court/rooms", { cache: "no-store" });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "" }));
    throw new Error(
      (err as { detail?: string }).detail ||
        `Courtroom service returned HTTP ${res.status}.`
    );
  }
  const data = (await res.json()) as { rooms?: CourtroomSession[] } | CourtroomSession[];
  if (Array.isArray(data)) return data;
  return Array.isArray(data.rooms) ? data.rooms : [];
}

export async function createCourtroomSession(payload: {
  case_title: string;
  created_by: string;
  case_id: string;
}): Promise<CourtroomSession> {
  const remote = getLocalServer();
  const snapshot = remote && payload.case_id ? await fetchCloudDossier(payload.case_id) : null;
  const res = await localRequest(remote ? "/api/local/court/rooms" : "/api/court/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, case_title: payload.case_title || snapshot?.title || "Untitled Trial",
      ...(snapshot ? { dossier: snapshot.dossier } : {}) }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to create room" }));
    throw new Error(err.detail || "Failed to create room");
  }
  return (await res.json()) as CourtroomSession;
}

export async function deleteCourtroomSession(roomId: string): Promise<void> {
  const res = await localRequest(`/api/court/rooms/${encodeURIComponent(roomId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to delete room" }));
    throw new Error(err.detail || "Failed to delete room");
  }
}

// A host is stored only after an authenticated capability check, not after a failed save.
export const getStoredCourtroomOrigin = getLocalServer;
export const setStoredCourtroomOrigin = storeLocalServer;

async function fetchCloudDossier(caseId: string): Promise<{ title: string; priority: string; dossier: string }> {
  const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/dossier`, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not read the selected cloud case dossier. Refresh the docket and try again.");
  const dossier = await response.text();
  if (dossier.length > 60000) throw new Error("This dossier exceeds the local connection limit (60,000 characters).");
  const title = (dossier.match(/^#\s+(.+)$/m)?.[1] || caseId).slice(0, 500);
  const priority = dossier.match(/Case priority \(whole-case verdict\):\*\*\s*(High|Medium|Low)/i)?.[1] || "Pending";
  return { title, priority, dossier };
}

export async function connectLocalServer(raw: string): Promise<SystemStatusInfo> {
  const response = await localRequest("/api/local/capabilities", { method: "POST", signal: AbortSignal.timeout(15000) }, raw);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || `Local server check failed (HTTP ${response.status}). Use the ngrok address for Anavaya, not the Ollama port.`);
  }
  const data = await response.json();
  if (data.service !== "anavaya-local" || data.version !== 1) throw new Error("This address is not a compatible local Anavaya server.");
  storeLocalServer(raw);
  const features = Array.isArray(data.features) ? (data.features as string[]) : [];
  return {
    ...mapGpuResponse(data.gpu),
    courtroomUrl: getLocalServer(),
    supportsDocumentExtract: features.includes("document-extract"),
  };
}

export function courtroomRoomHref(roomId: string, overrideOrigin?: string): string {
  const origin = (overrideOrigin ?? getStoredCourtroomOrigin()).trim().replace(/\/+$/, "");
  const path = `/court/${encodeURIComponent(roomId)}`;
  return origin ? `${origin}${path}` : path;
}

export async function buildInviteUrl(roomId: string, overrideOrigin?: string): Promise<string> {
  const origin = (overrideOrigin ?? getStoredCourtroomOrigin()).trim().replace(/\/+$/, "");
  const roomUrl = `/court/${encodeURIComponent(roomId)}`;
  return (origin || window.location.origin) + roomUrl;
}

export async function warmupOllama(): Promise<void> {
  try {
    await localRequest("/api/ollama/warmup", { method: "POST" });
  } catch {
    // Non-fatal in offline preview mode.
  }
}

function mapGpuResponse(gpu: {
  gpu_available?: boolean;
  gpu_name?: string | null;
  gpu?: string | null;
  daemon_running?: boolean;
  ollama_reachable?: boolean;
  llm_enabled?: boolean;
  llm_mode?: string;
  model?: string;
  ollama_url?: string;
  courtroom_url?: string;
}): SystemStatusInfo {
  const remoteCourtroom = (getStoredCourtroomOrigin() || "").trim().replace(/\/+$/, "");
  return {
    gpuAvailable: Boolean(gpu.gpu_available ?? gpu.gpu),
    gpuName: gpu.gpu_name ?? gpu.gpu ?? undefined,
    ollamaRunning: Boolean(gpu.daemon_running ?? gpu.ollama_reachable),
    llmEnabled: Boolean(gpu.llm_enabled ?? gpu.llm_mode === "enabled"),
    modelName: gpu.model || "qwen2.5:3b",
    offlineMode: false,
    ollamaUrl: gpu.ollama_url || "http://localhost:11434",
    courtroomUrl: remoteCourtroom || undefined,
  };
}

export async function fetchSystemStatus(): Promise<SystemStatusInfo> {
  const fallback: SystemStatusInfo = {
    gpuAvailable: false,
    ollamaRunning: false,
    llmEnabled: false,
    modelName: "qwen2.5:3b",
    offlineMode: true,
    ollamaUrl: "http://localhost:11434",
    courtroomUrl: getStoredCourtroomOrigin() || undefined,
  };
  try {
    if (getLocalServer()) {
      const response = await localRequest("/api/local/capabilities", { method: "POST", signal: AbortSignal.timeout(12000) });
      if (!response.ok) return { ...fallback, offlineMode: false };
      const capabilities = await response.json();
      if (capabilities.service !== "anavaya-local") return { ...fallback, offlineMode: false };
      const features = Array.isArray(capabilities.features)
        ? (capabilities.features as string[])
        : [];
      return {
        ...mapGpuResponse(capabilities.gpu),
        courtroomUrl: getLocalServer(),
        supportsDocumentExtract: features.includes("document-extract"),
      };
    }
    const gpuRes = await fetch("/api/gpu-status", { cache: "no-store" });
    if (!gpuRes.ok) {
      return fallback;
    }
    const gpu = (await gpuRes.json()) as Parameters<typeof mapGpuResponse>[0];
    return mapGpuResponse(gpu);
  } catch {
    return getLocalServer() ? { ...fallback, offlineMode: false } : fallback;
  }
}


export function parseStructuredList<T>(value: T[] | string | undefined | null): T[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  const trimmed = value.trim();
  if (!trimmed.startsWith("[")) return [];
  try {
    return JSON.parse(trimmed) as T[];
  } catch {
    try {
      const normalized = trimmed
        .replace(/:\s*True\b/g, ": true")
        .replace(/:\s*False\b/g, ": false")
        .replace(/:\s*None\b/g, ": null")
        .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, inner: string) =>
          JSON.stringify(inner.replace(/\\'/g, "'"))
        );
      return JSON.parse(normalized) as T[];
    } catch {
      return [];
    }
  }
}

export function priorityBadgeVariant(
  priority: string | null | undefined
): "error" | "warning" | "success" | "neutral" {
  const normalized = String(priority || "").toLowerCase();
  if (normalized === "high") return "error";
  if (normalized === "medium") return "warning";
  if (normalized === "low") return "success";
  return "neutral";
}

export function cleanFileTitle(name: string | undefined): string {
  return String(name || "")
    .replace(/\[WHOLE CASE\]\s*/i, "")
    .replace(/_/g, " ")
    .replace(/\.[a-z0-9]+$/i, "");
}

export async function fetchBailIntelligence(
  caseId: string,
  recompute = false
): Promise<BailIntelligenceReport> {
  const qs = recompute ? "?recompute=true" : "";
  const res = await fetch(
    `/api/cases/${encodeURIComponent(caseId)}/bail-intelligence${qs}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { detail?: string }).detail || `HTTP ${res.status}`);
  }
  return (await res.json()) as BailIntelligenceReport;
}

export async function recomputeBailIntelligence(
  caseId: string
): Promise<BailIntelligenceReport> {
  const res = await fetch(
    `/api/cases/${encodeURIComponent(caseId)}/bail-intelligence/recompute`,
    { method: "POST" }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { detail?: string }).detail || `HTTP ${res.status}`);
  }
  return (await res.json()) as BailIntelligenceReport;
}

export async function submitBailCorrections(
  caseId: string,
  updates: BailCorrectionUpdate[],
  editor = "Judicial Officer"
): Promise<BailIntelligenceReport> {
  const res = await fetch(
    `/api/cases/${encodeURIComponent(caseId)}/bail-intelligence/corrections`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updates, editor }),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { detail?: string }).detail || `HTTP ${res.status}`);
  }
  return (await res.json()) as BailIntelligenceReport;
}

export function bailReportPdfUrl(caseId: string): string {
  return `/api/cases/${encodeURIComponent(caseId)}/bail-report.pdf`;
}
