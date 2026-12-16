import type {
  BailCorrectionUpdate,
  BailIntelligenceReport,
  CaseDetail,
  CaseInsights,
  ChatTurn,
  CourtroomSession,
  DelayPrecedent,
  ExcelCaseRow,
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

export async function createCase(title?: string, firFile?: File | null): Promise<CaseDetail> {
  const fd = new FormData();
  if (title?.trim()) fd.append("case_title", title.trim());
  if (firFile) fd.append("fir_file", firFile);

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

export async function analyzeCase(caseId: string): Promise<unknown> {
  const res = await fetch(`/api/cases/${encodeURIComponent(caseId)}/analyze`, {
    method: "POST",
  });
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
  const res = await fetch(`/api/cases/${encodeURIComponent(caseId)}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Case chat request failed" }));
    throw new Error(err.detail || `Server responded with ${res.status}`);
  }
  const data = (await res.json()) as { reply?: string };
  return data.reply || "No response received from case assistant.";
}

export async function fetchCourtrooms(): Promise<CourtroomSession[]> {
  try {
    const res = await fetch("/api/court/rooms", { cache: "no-store" });
    if (!res.ok) return [];
    const data = (await res.json()) as { rooms?: CourtroomSession[] } | CourtroomSession[];
    if (Array.isArray(data)) return data;
    return Array.isArray(data.rooms) ? data.rooms : [];
  } catch {
    return [];
  }
}

export async function createCourtroomSession(payload: {
  case_title: string;
  created_by: string;
  case_id: string;
}): Promise<CourtroomSession> {
  const res = await fetch("/api/court/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to create room" }));
    throw new Error(err.detail || "Failed to create room");
  }
  return (await res.json()) as CourtroomSession;
}

export async function deleteCourtroomSession(roomId: string): Promise<void> {
  const res = await fetch(`/api/court/rooms/${encodeURIComponent(roomId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to delete room" }));
    throw new Error(err.detail || "Failed to delete room");
  }
}

const COURTROOM_ORIGIN_STORAGE_KEY = "anavaya-courtroom-gpu-origin";

export function getStoredCourtroomOrigin(): string {
  try {
    return (localStorage.getItem(COURTROOM_ORIGIN_STORAGE_KEY) || "").trim().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function setStoredCourtroomOrigin(origin: string): void {
  try {
    const cleaned = (origin || "").trim().replace(/\/+$/, "");
    if (cleaned) localStorage.setItem(COURTROOM_ORIGIN_STORAGE_KEY, cleaned);
    else localStorage.removeItem(COURTROOM_ORIGIN_STORAGE_KEY);
  } catch {
    // Ignore storage quota / private mode issues.
  }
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
    await fetch("/api/ollama/warmup", { method: "POST" });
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
  const remoteCourtroom = (gpu.courtroom_url || getStoredCourtroomOrigin() || "").trim().replace(/\/+$/, "");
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
    const gpuRes = await fetch("/api/gpu-status", { cache: "no-store" });
    if (!gpuRes.ok) {
      return fallback;
    }
    const gpu = (await gpuRes.json()) as Parameters<typeof mapGpuResponse>[0];
    return mapGpuResponse(gpu);
  } catch {
    return fallback;
  }
}

export async function updateGpuConfig(payload: {
  ollamaUrl?: string;
  courtroomUrl?: string;
}): Promise<SystemStatusInfo> {
  const res = await fetch("/api/gpu-config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ollama_url: payload.ollamaUrl,
      courtroom_url: payload.courtroomUrl,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error((err as { detail?: string }).detail || `Failed to save GPU link (HTTP ${res.status})`);
  }
  const gpu = (await res.json()) as Parameters<typeof mapGpuResponse>[0];
  setStoredCourtroomOrigin(payload.courtroomUrl ?? gpu.courtroom_url ?? "");
  return mapGpuResponse(gpu);
}

/**
 * Safely parses arrays that FastAPI/Excel sometimes serialize as Python-style
 * stringified lists (`"[{'article': 'Article 21'}]"`) instead of pure JSON.
 */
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
