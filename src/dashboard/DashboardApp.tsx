import { CaseModuleSelector } from "./components/CaseModuleSelector";
import { getAuthClient } from "../lib/auth";
import { getLocalServer } from "./localConnection";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@astryxdesign/core/AppShell";
import { TopNav, TopNavHeading } from "@astryxdesign/core/TopNav";
import { SideNav, SideNavHeading } from "@astryxdesign/core/SideNav";
import { Layout, LayoutHeader } from "@astryxdesign/core/Layout";
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Popover } from "@astryxdesign/core/Popover";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { VStack, HStack, StackItem } from "@astryxdesign/core/Stack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Divider } from "@astryxdesign/core/Divider";
import { Kbd } from "@astryxdesign/core/Kbd";
import { CommandPalette } from "@astryxdesign/core/CommandPalette";
import { createStaticSource } from "@astryxdesign/core/Typeahead";
import { useHotkeys, useMediaQuery } from "@astryxdesign/core/hooks";
import { useToast } from "@astryxdesign/core/Toast";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import {
  Bot,
  FileText,
  FolderKanban,
  FolderPlus,
  Gavel,
  GitBranch,
  Home,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Scale,
  Search,
  Sun,
} from "lucide-react";
import type {
  BailCorrectionUpdate,
  BailIntelligenceReport,
  CaseDetail,
  CaseDocumentDetail,
  CaseInsights,
  CourtroomSession,
  DelayPrecedent,
  ExcelCaseRow,
  ExtractionMode,
  RegistryCase,
  SystemStatusInfo,
  TreeNode,
  WholeCaseAnalysis,
} from "./types";
import {
  analyzeCase,
  cleanFileTitle,
  createCase,
  deleteCase,
  deleteCaseDocument,
  extractDocumentOnLocalServer,
  fetchBailIntelligence,
  fetchCaseAnalysis,
  fetchCaseDetail,
  fetchCaseInsights,
  fetchCaseRegistry,
  fetchCourtrooms,
  fetchDecisionTree,
  fetchDelayPrecedents,
  fetchExcelCases,
  fetchSystemStatus,
  priorityBadgeVariant,
  recomputeBailIntelligence,
  submitBailCorrections,
  uploadCaseDocument,
  uploadSingleCaseDocument,
  warmupOllama,
} from "./api";
import { AnavayaMark } from "./components/AnavayaMark";
import { DocketPreloader } from "./components/DocketPreloader";
import { CaseWorkspaceTab } from "./components/CaseWorkspaceTab";
import { CaseLoadingPanel } from "./components/CaseLoadingPanel";
import { DeletionProgress, type PendingDeletion } from "./components/DeletionProgress";
import { AnalysisTab } from "./components/AnalysisTab";
import { BailIntelligenceTab } from "./components/BailIntelligenceTab";
import { DecisionTreeTab } from "./components/DecisionTreeTab";
import { CourtroomTab } from "./components/CourtroomTab";
import { CaseChatDrawer } from "./components/CaseChatDrawer";
import { GpuLinkForm } from "./components/GpuLinkForm";
import { DocketBreakdownCard, type BreakdownSegment } from "./components/MagicWidgets";
import {
  CreateCaseDialog,
  DocumentDetailDrawer,
  PrecedentDialog,
} from "./components/Dialogs";

interface DashboardAppProps {
  themeMode: "light" | "dark";
  onToggleTheme: () => void;
}

export function DashboardApp({ themeMode, onToggleTheme }: DashboardAppProps) {
  const showToast = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const isTabletUp = useMediaQuery("(min-width: 720px)");
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

  const [registryCases, setRegistryCases] = useState<RegistryCase[]>([]);
  const [excelRows, setExcelRows] = useState<ExcelCaseRow[]>([]);
  const [registryState, setRegistryState] = useState<"loading" | "ready" | "error">("loading");
  const [registryOffline, setRegistryOffline] = useState(false);
  const registryRequest = useRef(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [activeCase, setActiveCase] = useState<CaseDetail | null>(null);
  const [caseAnalysis, setCaseAnalysis] = useState<WholeCaseAnalysis | null>(null);
  const [caseInsights, setCaseInsights] = useState<CaseInsights | null>(null);
  const bundleRequest = useRef(0);
  const [isLoadingCase, setIsLoadingCase] = useState(false);
  const [caseLoadError, setCaseLoadError] = useState<{ caseId: string; message: string } | null>(null);
  const [isLoadingAssessment, setIsLoadingAssessment] = useState(false);

  useEffect(() => {
    const phase = registryState === "loading" || isLoadingCase
      ? "loading" : registryState === "error" ? "error" : "ready";
    window.dispatchEvent(new CustomEvent("anavaya:dashboard-state", { detail: { phase } }));
  }, [registryState, isLoadingCase]);

  const [activeTab, setActiveTab] = useState<string>("case-tab");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isTreeImmersive, setIsTreeImmersive] = useState(false);

  useEffect(() => {
    if (activeTab !== "tree-tab" && isTreeImmersive) {
      setIsTreeImmersive(false);
    }
  }, [activeTab, isTreeImmersive]);

  useEffect(() => {
    if (!isTreeImmersive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        setIsTreeImmersive(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTreeImmersive]);

  const [treeData, setTreeData] = useState<TreeNode | null>(null);
  const [isLoadingTree, setIsLoadingTree] = useState(false);

  const [bailReport, setBailReport] = useState<BailIntelligenceReport | null>(null);
  const bailRequest = useRef(0);
  const [isLoadingBail, setIsLoadingBail] = useState(false);
  const [isSavingBailCorrection, setIsSavingBailCorrection] = useState(false);
  const [bailError, setBailError] = useState<string | null>(null);

  const [courtrooms, setCourtrooms] = useState<CourtroomSession[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [courtroomState, setCourtroomState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [courtroomError, setCourtroomError] = useState<string | null>(null);
  const [authDisplayName, setAuthDisplayName] = useState<string>("");
  const refreshingRoomsRef = useRef(false);

  useEffect(() => {
    try {
      void getAuthClient().auth.getSession().then(({ data }) => {
        const meta = data.session?.user?.user_metadata;
        const name =
          typeof meta?.["full_name"] === "string"
            ? meta["full_name"].trim()
            : typeof meta?.["name"] === "string"
              ? meta["name"].trim()
              : "";
        if (name) setAuthDisplayName(name);
      });
    } catch {
      // Non-fatal if auth client is unavailable.
    }
  }, []);

  const [fallbackPrecedents, setFallbackPrecedents] = useState<DelayPrecedent[]>([]);
  const [systemStatus, setSystemStatus] = useState<SystemStatusInfo>({
    gpuAvailable: false,
    ollamaRunning: false,
    llmEnabled: false,
    modelName: "qwen2.5:3b",
    offlineMode: false,
  });

  const offlineMode = registryOffline || systemStatus.offlineMode;

  const [showPreloader, setShowPreloader] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [busyStage, setBusyStage] = useState<string | undefined>(undefined);
  const [busyPercent, setBusyPercent] = useState<number>(0);
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletion | null>(null);
  const deletionLock = useRef(false);

  const [isNewCaseOpen, setIsNewCaseOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [inspectedDoc, setInspectedDoc] = useState<CaseDocumentDetail | null>(null);
  const [selectedPrecedent, setSelectedPrecedent] = useState<DelayPrecedent | null>(null);

  useHotkeys([
    {
      keys: "mod+k",
      onPress: () => setIsPaletteOpen((open) => !open),
    },
  ]);

  const refreshRegistryAndExcel = useCallback(async () => {
    const request = ++registryRequest.current;
    setRegistryState(current => current === "ready" ? current : "loading");
    void fetchExcelCases().then(rows => {
      if (request === registryRequest.current) setExcelRows(rows);
    });
    try {
      const { cases, offline } = await fetchCaseRegistry();
      if (request === registryRequest.current) {
        setRegistryCases(cases);
        setRegistryOffline(offline);
        setRegistryState("ready");
        setActiveCaseId(current => current ?? cases[0]?.case_id ?? null);
      }
      return cases;
    } catch (error) {
      if (request === registryRequest.current) {
        setRegistryState(current => current === "ready" ? current : "error");
      }
      throw error;
    }
  }, []);

  const refreshDocket = useCallback(() => {
    void refreshRegistryAndExcel().catch(() => showToastRef.current({
      body: "Could not load the case docket. Try refreshing it.",
      type: "error",
      uniqueID: "init-error",
    }));
  }, [refreshRegistryAndExcel]);

  useEffect(() => {
    refreshDocket();
    void fetchSystemStatus().then(setSystemStatus);
    void fetchDelayPrecedents().then(setFallbackPrecedents);
    void fetchDecisionTree()
      .then((data) => setTreeData((prev) => prev || data))
      .catch(() => {});
  }, [refreshDocket]);

  const loadCaseBundle = useCallback(async (caseId: string) => {
    setIsLoadingCase(true);
    setIsLoadingAssessment(true);
    setCaseLoadError(null);
    setActiveCase(null);
    setCaseAnalysis(null);
    setCaseInsights(null);
    setInspectedDoc(null);
    setIsChatOpen(false);
    const request = ++bundleRequest.current;
    bailRequest.current += 1;
    setIsLoadingBail(false);
    setBailReport(null);
    setBailError(null);
    try {
      const detailPromise = fetchCaseDetail(caseId);
      const analysisPromise = fetchCaseAnalysis(caseId);
      const insightsPromise = fetchCaseInsights(caseId);

      const detail = await detailPromise;
      if (request !== bundleRequest.current) return;

      setActiveCase(detail);
      setCaseAnalysis(detail.case_level || null);
      setBailReport(detail.case_level?.bail_intelligence || null);
      setBailError(null);
      setCaseInsights(null);
      setIsLoadingCase(false);

      const [analysis, insights] = await Promise.all([analysisPromise, insightsPromise]);
      if (request !== bundleRequest.current) return;
      setCaseAnalysis(analysis || detail.case_level || null);
      setCaseInsights(insights);
      const loadedBail = insights?.bail_intelligence || analysis?.bail_intelligence || detail.case_level?.bail_intelligence || null;
      if (loadedBail) setBailReport(loadedBail);

    } catch (err) {
      if (request !== bundleRequest.current) return;
      const message = err instanceof Error ? err.message : `Failed to load case ${caseId}`;
      setCaseLoadError({ caseId, message });
      showToast({
        body: message,
        type: "error",
        uniqueID: `load-${caseId}`,
      });
    } finally {
      if (request === bundleRequest.current) {
        setIsLoadingCase(false);
        setIsLoadingAssessment(false);
      }
    }
  }, [showToast]);

  useEffect(() => {
    if (activeCaseId) {
      void loadCaseBundle(activeCaseId);
    } else {
      setActiveCase(null);
      setCaseAnalysis(null);
      setCaseInsights(null);
      setBailReport(null);
      setBailError(null);
      setCaseLoadError(null);
      setIsLoadingCase(false);
      setIsLoadingAssessment(false);
    }
    return () => { bundleRequest.current += 1; bailRequest.current += 1; };
  }, [activeCaseId, loadCaseBundle]);

  const loadBailIntelligence = useCallback(async (caseId: string, force = false) => {
    const req = ++bailRequest.current;
    setIsLoadingBail(true);
    setBailError(null);
    try {
      const report = force
        ? await recomputeBailIntelligence(caseId)
        : await fetchBailIntelligence(caseId);
      if (req !== bailRequest.current) return;
      setBailReport(report);
    } catch (err) {
      if (req !== bailRequest.current) return;
      setBailError(err instanceof Error ? err.message : "Failed to load bail intelligence.");
    } finally {
      if (req === bailRequest.current) {
        setIsLoadingBail(false);
      }
    }
  }, []);

  const handleSubmitBailCorrections = useCallback(
    async (updates: BailCorrectionUpdate[], editor?: string) => {
      if (!activeCaseId) return;
      setIsSavingBailCorrection(true);
      try {
        const updated = await submitBailCorrections(activeCaseId, updates, editor);
        setBailReport(updated);
        showToast({
          body: "Verified parameter saved and bail pathways re-evaluated.",
          type: "info",
          uniqueID: "bail-correction-saved",
        });
      } finally {
        setIsSavingBailCorrection(false);
      }
    },
    [activeCaseId, showToast]
  );

  const loadTree = useCallback(async () => {
    if (treeData || isLoadingTree) return;
    setIsLoadingTree(true);
    try {
      const data = await fetchDecisionTree();
      setTreeData(data);
    } catch {
      showToast({
        body: "Could not load Decision Tree structure.",
        type: "error",
        uniqueID: "tree-error",
      });
    } finally {
      setIsLoadingTree(false);
    }
  }, [treeData, isLoadingTree, showToast]);

  const refreshCourtrooms = useCallback(async () => {
    if (refreshingRoomsRef.current) return;
    refreshingRoomsRef.current = true;
    setIsLoadingRooms(true);
    setCourtroomState((prev) => (prev === "ready" ? prev : "loading"));
    try {
      const rooms = await fetchCourtrooms();
      setCourtrooms(rooms);
      setCourtroomError(null);
      setCourtroomState("ready");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Courtroom service is currently unreachable.";
      setCourtroomError(msg);
      setCourtroomState("error");
    } finally {
      refreshingRoomsRef.current = false;
      setIsLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "tree-tab") {
      void loadTree();
    } else if (activeTab === "courtroom-tab") {
      void refreshCourtrooms();
    } else if (activeTab === "bail-tab" && activeCaseId && activeCase?.case_id === activeCaseId && !isLoadingCase && !isLoadingAssessment && !bailReport && !isLoadingBail && !bailError && !offlineMode) {
      void loadBailIntelligence(activeCaseId, false);
    }
  }, [activeTab, activeCaseId, activeCase, isLoadingCase, isLoadingAssessment, bailReport, isLoadingBail, bailError, offlineMode, loadTree, refreshCourtrooms, loadBailIntelligence]);

  useEffect(() => {
    const reconnect = () => { void refreshCourtrooms(); };
    window.addEventListener("anavaya:local-server-changed", reconnect);
    return () => window.removeEventListener("anavaya:local-server-changed", reconnect);
  }, [refreshCourtrooms]);

  const rowsByCase = useMemo(() => {
    const map = new Map<string, ExcelCaseRow[]>();
    for (const r of excelRows) {
      if (!r.Case_ID) continue;
      const list = map.get(r.Case_ID) || [];
      list.push(r);
      map.set(r.Case_ID, list);
    }
    return map;
  }, [excelRows]);

  const categoryOptions = useMemo(() => {
    const cats = new Set<string>();
    for (const r of excelRows) {
      if (r.Category) cats.add(r.Category);
    }
    return [
      { value: "all", label: "All categories" },
      ...Array.from(cats)
        .sort()
        .map((c) => ({ value: c, label: c })),
    ];
  }, [excelRows]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return registryCases.filter((c) => {
      const rows = rowsByCase.get(c.case_id) || [];
      const summaryRow =
        rows.find((r) => r.Document_Type?.toLowerCase() === "whole case") || rows[0];
      const casePriority = c.case_level_priority || c.aggregate_priority || "";

      if (priorityFilter !== "all" && casePriority !== priorityFilter) {
        return false;
      }
      if (categoryFilter !== "all" && summaryRow?.Category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const haystacks = [
        c.case_id,
        c.title,
        ...(c.documents || []).map((d) => d.filename),
        ...rows.map((r) => r.Main_Parties || ""),
      ];
      return haystacks.some((val) => String(val).toLowerCase().includes(q));
    });
  }, [registryCases, rowsByCase, searchQuery, priorityFilter, categoryFilter]);

  const selectedDocket = registryCases.find(c => c.case_id === activeCaseId);
  const selectedCaseTitle = cleanFileTitle(selectedDocket?.title || "") || activeCaseId || "Judicial Triage Workbench";
  const selectedCaseError = caseLoadError?.caseId === activeCaseId ? caseLoadError.message : null;
  const isOpeningCase = Boolean(activeCaseId && !selectedCaseError &&
    (isLoadingCase || activeCase?.case_id !== activeCaseId));
  const hasSelectedCase = Boolean(activeCase && activeCase.case_id === activeCaseId && !isOpeningCase && !selectedCaseError);

  const activePriority = !hasSelectedCase ? null :
    caseAnalysis?.priority ||
    activeCase?.case_level?.priority ||
    activeCase?.aggregate_priority ||
    null;

  const caseDecision = caseAnalysis || activeCase?.case_level;
  const activePathSteps = caseInsights?.path?.path_steps?.length
    ? caseInsights.path.path_steps
    : caseDecision?.path_steps || [];
  const activeCaseCategory = useMemo(() => {
    if (!activeCaseId) return null;
    if (caseAnalysis?.features?.case_category) return caseAnalysis.features.case_category;
    const rows = rowsByCase.get(activeCaseId) || [];
    const summaryRow =
      rows.find((r) => r.Document_Type?.toLowerCase() === "whole case") || rows[0];
    return summaryRow?.Category || null;
  }, [activeCaseId, caseAnalysis?.features?.case_category, rowsByCase]);

  async function handleCreateCase(
    title: string,
    firFile: File | null,
    extractionMode: ExtractionMode
  ) {
    setIsBusy(true);
    const useRemoteLocalGpu =
      Boolean(firFile) && extractionMode === "local_llm" && Boolean(getLocalServer());
    setBusyStage(
      firFile
        ? useRemoteLocalGpu
          ? "Extracting curated summary via your local GPU server…"
          : "Extracting FIR entities and running Decision Tree…"
        : "Creating case record…"
    );
    setBusyPercent(useRemoteLocalGpu ? 25 : 40);
    try {
      let precomputedFeatures: Record<string, unknown> | undefined;
      let precomputedMeta: Record<string, unknown> | undefined;
      let localWarning: string | undefined;

      if (firFile && useRemoteLocalGpu) {
        try {
          const extracted = await extractDocumentOnLocalServer(firFile);
          precomputedFeatures = extracted.features;
          precomputedMeta = {
            extraction_mode: extracted.extraction_mode,
            model: extracted.model,
            used_llm: extracted.used_llm,
          };
          if (!extracted.used_llm && extracted.warning) {
            localWarning = extracted.warning;
          }
          setBusyStage("Saving case and computing Decision Tree priority…");
          setBusyPercent(72);
        } catch (localErr) {
          localWarning =
            localErr instanceof Error
              ? `${localErr.message} Falling back to cloud rule-based extraction.`
              : "Local GPU extraction failed; falling back to cloud rule-based extraction.";
        }
      }

      const created = await createCase(title, firFile, {
        extractionMode: localWarning ? "cloud_fast" : extractionMode,
        ...(precomputedFeatures ? { precomputedFeatures } : {}),
        ...(precomputedMeta ? { precomputedMeta } : {}),
      });
      if (
        !localWarning &&
        precomputedMeta?.["used_llm"] === true &&
        created.case_level?.summary_mode !== "local_llm"
      ) {
        localWarning =
          "The deployed API backend ignored your local GPU summary (redeploy the Render API to enable precomputed LLM summaries).";
      }
      setIsNewCaseOpen(false);
      await refreshRegistryAndExcel();
      setActiveCaseId(created.case_id);
      setActiveTab(firFile ? "analysis-tab" : "case-tab");
      showToast({
        body: localWarning
          ? `Case ${created.case_id} opened (extractive fallback: ${localWarning})`
          : `Case ${created.case_id} opened.`,
        type: "info",
        ...(localWarning ? { isAutoHide: false } : {}),
        uniqueID: `created-${created.case_id}`,
      });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Failed to create case.",
        type: "error",
        uniqueID: "create-case-error",
      });
    } finally {
      setIsBusy(false);
      setBusyStage(undefined);
      setBusyPercent(0);
    }
  }

  async function handleQuickUploadSingle(file: File) {
    setIsBusy(true);
    setBusyStage(`Ingesting ${file.name}…`);
    setBusyPercent(35);
    try {
      await uploadSingleCaseDocument(file);
      setBusyPercent(90);
      const refreshed = await refreshRegistryAndExcel();
      const topCase = refreshed[0];
      if (topCase) {
        setActiveCaseId(topCase.case_id);
        setActiveTab("analysis-tab");
      }
      showToast({
        body: `${file.name} analysed by Decision Tree.`,
        uniqueID: "quick-upload-done",
      });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Upload failed.",
        type: "error",
        uniqueID: "quick-upload-error",
      });
    } finally {
      setIsBusy(false);
      setBusyStage(undefined);
      setBusyPercent(0);
    }
  }

  async function handleUploadEvidence(files: File[], docType: string) {
    if (!activeCaseId || !files.length) return;
    setIsBusy(true);
    setBusyPercent(15);
    try {
      const localExtractions: Record<
        string,
        { features: Record<string, unknown>; meta?: Record<string, unknown> }
      > = {};
      const useLocalExtract = Boolean(getLocalServer()) && Boolean(systemStatus.ollamaRunning);
      let usedFallbackCount = 0;

      for (let i = 0; i < files.length; i += 1) {
        const currentFile = files[i];
        if (!currentFile) continue;
        if (useLocalExtract) {
          setBusyStage(`Extracting (${i + 1}/${files.length}) on local GPU: ${currentFile.name}`);
          setBusyPercent(Math.round(((i + 0.3) / files.length) * 55));
          try {
            const extracted = await extractDocumentOnLocalServer(currentFile);
            localExtractions[currentFile.name] = {
              features: extracted.features,
              meta: {
                extraction_mode: extracted.extraction_mode,
                model: extracted.model,
                used_llm: extracted.used_llm,
              },
            };
            if (!extracted.used_llm) usedFallbackCount += 1;
          } catch {
            usedFallbackCount += 1;
          }
        }
        setBusyStage(`Uploading (${i + 1}/${files.length}): ${currentFile.name}`);
        setBusyPercent(Math.round(((i + 0.7) / files.length) * 65));
        await uploadCaseDocument(activeCaseId, currentFile, docType);
      }
      setBusyStage("Merging signals & running Decision Tree…");
      setBusyPercent(80);
      await analyzeCase(
        activeCaseId,
        Object.keys(localExtractions).length
          ? { extractionMode: "local_llm", localExtractions }
          : undefined
      );
      setBusyPercent(100);
      await Promise.all([refreshRegistryAndExcel(), loadCaseBundle(activeCaseId)]);
      showToast({
        body:
          usedFallbackCount > 0
            ? `Added ${files.length} document${files.length > 1 ? "s" : ""}. ${usedFallbackCount} used extractive fallback.`
            : `Added ${files.length} document${files.length > 1 ? "s" : ""} and updated case triage.`,
        type: "info",
        ...(usedFallbackCount > 0 ? { isAutoHide: false } : {}),
        uniqueID: `uploaded-${activeCaseId}`,
      });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Evidence upload failed.",
        type: "error",
        uniqueID: "upload-evidence-error",
      });
    } finally {
      setIsBusy(false);
      setBusyStage(undefined);
      setBusyPercent(0);
    }
  }

  async function handleAnalyzeActiveCase() {
    if (!activeCaseId) return;
    setIsBusy(true);
    setBusyStage("Extracting signals & executing CART Decision Tree…");
    setBusyPercent(30);
    try {
      const localExtractions: Record<
        string,
        { features: Record<string, unknown>; meta?: Record<string, unknown> }
      > = {};
      const useLocalExtract = Boolean(getLocalServer()) && Boolean(systemStatus.ollamaRunning);
      const docsToUpgrade = (activeCase?.documents || []).filter(
        (d) =>
          useLocalExtract &&
          d.analysis?._extraction_mode !== "local_llm"
      );
      let usedFallbackCount = 0;

      if (docsToUpgrade.length > 0) {
        for (let i = 0; i < docsToUpgrade.length; i += 1) {
          const doc = docsToUpgrade[i];
          if (!doc) continue;
          setBusyStage(`Re-summarizing (${i + 1}/${docsToUpgrade.length}) on local GPU: ${doc.filename}`);
          setBusyPercent(Math.round(25 + ((i + 0.4) / docsToUpgrade.length) * 45));
          try {
            const downloadRes = await fetch(
              `/api/cases/${encodeURIComponent(activeCaseId)}/documents/${encodeURIComponent(doc.doc_id)}/download`
            );
            if (!downloadRes.ok) {
              usedFallbackCount += 1;
              continue;
            }
            const blob = await downloadRes.blob();
            const fileObj = new File([blob], doc.filename, {
              type: blob.type || "application/pdf",
            });
            const extracted = await extractDocumentOnLocalServer(fileObj);
            if (extracted.used_llm) {
              localExtractions[doc.doc_id] = {
                features: extracted.features,
                meta: {
                  extraction_mode: extracted.extraction_mode,
                  model: extracted.model,
                  used_llm: extracted.used_llm,
                },
              };
            } else {
              usedFallbackCount += 1;
            }
          } catch {
            usedFallbackCount += 1;
          }
        }
      }

      setBusyStage("Merging signals & running Decision Tree…");
      setBusyPercent(82);
      await analyzeCase(
        activeCaseId,
        Object.keys(localExtractions).length > 0
          ? { extractionMode: "local_llm", localExtractions }
          : undefined
      );
      setBusyPercent(100);
      await Promise.all([refreshRegistryAndExcel(), loadCaseBundle(activeCaseId)]);
      setActiveTab("analysis-tab");
      showToast({
        body:
          usedFallbackCount > 0
            ? `Analysis completed (${usedFallbackCount} document${usedFallbackCount === 1 ? "" : "s"} used extractive fallback).`
            : Object.keys(localExtractions).length > 0
              ? "Whole-case analysis upgraded with curated local GPU summaries."
              : "Whole-case analysis completed.",
        type: "info",
        ...(usedFallbackCount > 0 ? { isAutoHide: false } : {}),
        uniqueID: `analyzed-${activeCaseId}`,
      });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Analysis failed.",
        type: "error",
        uniqueID: "analyze-error",
      });
    } finally {
      setIsBusy(false);
      setBusyStage(undefined);
      setBusyPercent(0);
    }
  }

  async function handleDeleteDocument(docId: string) {
    if (!activeCaseId || isBusy || deletionLock.current) return;
    const caseId = activeCaseId;
    deletionLock.current = true;
    setPendingDeletion({ kind: "document", caseId, label: activeCase?.documents.find(doc => doc.doc_id === docId)?.filename || docId, stage: "deleting" });
    let deleted = false;
    try {
      await deleteCaseDocument(caseId, docId);
      deleted = true;
      setPendingDeletion(current => current && { ...current, stage: "refreshing" });
      await Promise.all([refreshRegistryAndExcel(), loadCaseBundle(caseId)]);
      showToast({ body: "Document removed from case.", uniqueID: `rm-doc-${docId}` });
    } catch (err) {
      showToast({
        body: deleted ? "Document removed, but the case could not refresh. Refresh the docket to load the latest evidence." : err instanceof Error ? err.message : "Could not delete document.",
        type: "error",
        uniqueID: "delete-doc-error",
      });
    } finally {
      deletionLock.current = false;
      setPendingDeletion(null);
    }
  }

  async function handleDeleteActiveCase() {
    if (!activeCaseId || isBusy || deletionLock.current) return;
    const deletedId = activeCaseId;
    deletionLock.current = true;
    setPendingDeletion({ kind: "case", caseId: deletedId, label: cleanFileTitle(activeCase?.title || "") || deletedId, stage: "deleting" });
    let deleted = false;
    try {
      await deleteCase(deletedId);
      deleted = true;
      setPendingDeletion(current => current && { ...current, stage: "refreshing" });
      // Do not leave a deleted case selected if the following refresh fails.
      bundleRequest.current += 1;
      bailRequest.current += 1;
      setActiveCase(null);
      setCaseAnalysis(null);
      setCaseInsights(null);
      setInspectedDoc(null);
      setIsChatOpen(false);
      setRegistryCases(cases => cases.filter(item => item.case_id !== deletedId));
      setActiveCaseId(current => current === deletedId ? null : current);
      await refreshRegistryAndExcel();
      showToast({ body: `Case ${deletedId} deleted.`, uniqueID: `del-${deletedId}` });
    } catch (err) {
      showToast({
        body: deleted ? "Case deleted, but the docket could not refresh. Refresh the docket to load the remaining cases." : err instanceof Error ? err.message : "Could not delete case.",
        type: "error",
        uniqueID: "delete-case-error",
      });
    } finally {
      deletionLock.current = false;
      setPendingDeletion(null);
    }
  }

  const paletteItems = useMemo(() => {
    const actions = [
      { id: "action:new-case", label: "Action: Create New Case" },
      { id: "action:landing", label: "Go to Anavaya Landing Page" },
      { id: "tab:case-tab", label: "Go to Case & Evidence Tab" },
      { id: "tab:details-tab", label: "Go to Whole-Case Analysis Tab" },
      { id: "tab:tree-tab", label: "Go to Interactive Decision Tree Tab" },
      { id: "tab:courtroom-tab", label: "Go to Live Courtroom Tab" },
      { id: "action:toggle-theme", label: `Switch to ${themeMode === "dark" ? "Light" : "Dark"} Theme` },
      { id: "action:replay-intro", label: "Open Docket Preloader Intro" },
    ];
    const caseEntries = registryCases.map((c) => ({
      id: `case:${c.case_id}`,
      label: `${c.case_id} — ${c.title || "Untitled"} (${c.case_level_priority || c.aggregate_priority || "Unranked"})`,
    }));
    return [...actions, ...caseEntries];
  }, [registryCases, themeMode]);

  const searchSource = useMemo(() => createStaticSource(paletteItems), [paletteItems]);

  const statusLabel = systemStatus.offlineMode
    ? "Snapshot · Offline"
    : systemStatus.ollamaRunning || systemStatus.gpuAvailable
      ? "Local AI · Online"
      : "Rules Engine · Ready";

  const statusTone = systemStatus.offlineMode
    ? "neutral"
    : systemStatus.ollamaRunning || systemStatus.gpuAvailable
      ? "online"
      : "standby";

  const hardwareDetail = systemStatus.gpuAvailable
    ? "GPU Accelerated"
    : systemStatus.ollamaRunning
      ? "Local CPU Runtime"
      : "Rule-Based Standby";

  const landingHref =
    typeof window !== "undefined" && window.location.pathname.includes("/dashboard")
      ? "/"
      : "/landing/";

  const priorityBreakdown = useMemo<BreakdownSegment[]>(() => {
    let high = 0;
    let medium = 0;
    let low = 0;
    for (const c of registryCases) {
      const p = String(c.case_level_priority || c.aggregate_priority || "").toLowerCase();
      if (p === "high") high += 1;
      else if (p === "medium") medium += 1;
      else if (p === "low") low += 1;
    }
    return [
      { id: "High", label: "High", value: high, tone: "error" },
      { id: "Medium", label: "Medium", value: medium, tone: "warning" },
      { id: "Low", label: "Low", value: low, tone: "success" },
    ];
  }, [registryCases]);

  const highPriorityCount = priorityBreakdown.find((s) => s.id === "High")?.value ?? 0;

  return (
    <>
      {pendingDeletion ? <DeletionProgress operation={pendingDeletion} /> : null}
      {showPreloader ? (
        <DocketPreloader
          themeMode={themeMode}
          status={registryState}
          caseCount={registryCases.length}
          highCount={highPriorityCount}
          activeCaseTitle={activeCase ? cleanFileTitle(activeCase.title) || activeCase.case_id : undefined}
          onEnter={() => setShowPreloader(false)}
          onRetry={refreshDocket}
        />
      ) : null}
      <div inert={showPreloader || Boolean(pendingDeletion) || undefined} aria-busy={Boolean(pendingDeletion)} style={{ height: "100%" }}>
      <AppShell
        height="fill"
        variant="elevated"
        mobileNav={{ isOpen: isMobileNavOpen, onOpenChange: setIsMobileNavOpen }}
        topNav={
          <TopNav
            label="Anavaya primary navigation"
            heading={
              <TopNavHeading
                logo={<AnavayaMark />}
                heading="Anavaya"
                subheading="Judicial Workbench"
                headingHref={landingHref}
              />
            }
            startContent={
              isTabletUp ? (
                <HStack gap={2} vAlign="center">
                  {!isTreeImmersive ? (
                    <IconButton
                      label={isSidebarCollapsed ? "Expand case docket sidebar" : "Collapse case docket sidebar"}
                      tooltip={isSidebarCollapsed ? "Show docket sidebar" : "Hide docket sidebar"}
                      variant="ghost"
                      size="sm"
                      icon={<Icon icon={isSidebarCollapsed ? PanelLeftOpen : PanelLeftClose} size="sm" />}
                      onClick={() => setIsSidebarCollapsed((v) => !v)}
                    />
                  ) : null}
                  <Breadcrumbs variant="supporting" label="Workspace navigation">
                    <BreadcrumbItem href={landingHref} startIcon={<Home size={13} />}>
                      Overview
                    </BreadcrumbItem>
                    <BreadcrumbItem isCurrent>Case Docket</BreadcrumbItem>
                  </Breadcrumbs>
                </HStack>
              ) : (
                <IconButton
                  label="Return to Anavaya Overview"
                  tooltip="Back to Overview"
                  variant="ghost"
                  size="sm"
                  icon={<Icon icon={Home} size="sm" />}
                  href={landingHref}
                />
              )
            }
            centerContent={
              <button
                type="button"
                className="anv-cmd-trigger"
                onClick={() => setIsPaletteOpen(true)}
                aria-label="Search dockets and commands (Ctrl+K)"
              >
                <span className="anv-cmd-trigger-left">
                  <Search size={15} aria-hidden="true" />
                  <span>Search dockets &amp; commands</span>
                </span>
                <Kbd keys="Ctrl K" />
              </button>
            }
            endContent={
              <HStack gap={2} vAlign="center">
                {isTabletUp ? <button type="button" onClick={async () => {
                  const { error } = await getAuthClient().auth.signOut({ scope: "local" });
                  if (error) window.alert("Sign out failed. Please try again.");
                }}>Sign out</button> : null}
                {isTabletUp ? (
                  <Popover
                    label="Local AI Engine Status"
                    placement="below"
                    alignment="end"
                    width={360}
                    padding={4}
                    content={
                      <VStack gap={3}>
                        <HStack hAlign="between" vAlign="center">
                          <Text weight="semibold">Inference &amp; Compute</Text>
                          <Badge
                            label={systemStatus.offlineMode ? "Offline" : "Connected"}
                            variant={systemStatus.offlineMode ? "neutral" : "success"}
                          />
                        </HStack>
                        <Divider />
                        <VStack gap={2}>
                          <HStack hAlign="between" vAlign="center">
                            <Text type="supporting" color="secondary">Model</Text>
                            <Text type="supporting" weight="medium">{systemStatus.modelName}</Text>
                          </HStack>
                          <HStack hAlign="between" vAlign="center">
                            <Text type="supporting" color="secondary">Runtime</Text>
                            <Text type="supporting" weight="medium">{hardwareDetail}</Text>
                          </HStack>
                          <HStack hAlign="between" vAlign="center">
                            <Text type="supporting" color="secondary">Priority Authority</Text>
                            <Text type="supporting" weight="medium">CART Rules Only</Text>
                          </HStack>
                        </VStack>
                        <Divider />
                        <GpuLinkForm
                          systemStatus={systemStatus}
                          onStatusUpdated={setSystemStatus}
                          focusMode="both"
                          compact
                        />
                      </VStack>
                    }
                  >
                    <Tooltip
                      content={`Model: ${systemStatus.modelName} (${hardwareDetail}) — click for system details`}
                      placement="below"
                    >
                      <button
                        type="button"
                        className="anv-status-pill"
                        data-tone={statusTone}
                        aria-label={`${statusLabel}. Model ${systemStatus.modelName}, ${hardwareDetail}. Click for details.`}
                      >
                        <span className="anv-status-dot" aria-hidden="true" />
                        <span>{statusLabel}</span>
                      </button>
                    </Tooltip>
                  </Popover>
                ) : null}
                <IconButton
                  label={`Switch to ${themeMode === "dark" ? "light" : "dark"} theme`}
                  tooltip={`Switch to ${themeMode === "dark" ? "light" : "dark"} mode`}
                  variant="ghost"
                  size="md"
                  icon={<Icon icon={themeMode === "dark" ? Sun : Moon} size="sm" />}
                  onClick={onToggleTheme}
                />
                {isTabletUp ? <Button
                  label="New Case"
                  variant="primary"
                  size="md"
                  icon={<Icon icon={FolderPlus} size="sm" />}
                  isDisabled={offlineMode}
                  onClick={() => setIsNewCaseOpen(true)}
                /> : <IconButton
                  label="Create new case"
                  variant="primary"
                  size="md"
                  icon={<Icon icon={FolderPlus} size="sm" />}
                  isDisabled={offlineMode}
                  onClick={() => setIsNewCaseOpen(true)}
                />}
              </HStack>
            }
          />
        }
        sideNav={
          !isTabletUp || (!isSidebarCollapsed && !isTreeImmersive) ? (
          <SideNav
            resizable={{ defaultWidth: 312, minWidth: 260, maxWidth: 420 }}
            header={
              <SideNavHeading
                heading="Case Docket"
                subheading={
                  registryState === "loading"
                    ? "Loading cases…"
                    : registryState === "error"
                      ? "Docket unavailable"
                      : `${filteredCases.length} case${filteredCases.length === 1 ? "" : "s"} in docket`
                }
                headerEndContent={
                  <IconButton
                    label="Refresh docket"
                    tooltip="Refresh case docket"
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={RefreshCw} size="xsm" />}
                    onClick={refreshDocket}
                  />
                }
              />
            }
            topContent={
              <VStack gap={3} paddingBlockEnd={2}>
                {!isTabletUp ? <Button label="Sign out" variant="secondary" onClick={async () => {
                  const { error } = await getAuthClient().auth.signOut({ scope: "local" });
                  if (error) window.alert("Sign out failed. Please try again.");
                }} /> : null}
                <TextInput
                  label="Filter cases"
                  isLabelHidden
                  size="md"
                  type="search"
                  startIcon={Search}
                  hasClear
                  placeholder="Filter by ID, party, or file…"
                  value={searchQuery}
                  onChange={setSearchQuery}
                />
                <HStack gap={2}>
                  <StackItem size="fill">
                    <Selector
                      label="Filter priority"
                      isLabelHidden
                      size="sm"
                      value={priorityFilter}
                      onChange={(v) => setPriorityFilter(v || "all")}
                      options={[
                        { value: "all", label: "All priorities" },
                        { value: "High", label: "High" },
                        { value: "Medium", label: "Medium" },
                        { value: "Low", label: "Low" },
                      ]}
                    />
                  </StackItem>
                  <StackItem size="fill">
                    <Selector
                      label="Filter category"
                      isLabelHidden
                      size="sm"
                      value={categoryFilter}
                      onChange={(v) => setCategoryFilter(v || "all")}
                      options={categoryOptions}
                    />
                  </StackItem>
                </HStack>
                {registryState === "ready" ? (
                  <DocketBreakdownCard
                    totalCount={registryCases.length}
                    segments={priorityBreakdown}
                    activeSegmentId={priorityFilter}
                    onSelectSegment={(segId) => setPriorityFilter(segId)}
                  />
                ) : registryState === "loading" ? (
                  <Skeleton width="100%" height={84} radius={3} />
                ) : null}
              </VStack>
            }
            footer={undefined}
          >
            {registryState === "loading" ? (
              <VStack padding={2} gap={2}>
                <Skeleton width="100%" height={54} radius={2} index={0} />
                <Skeleton width="100%" height={54} radius={2} index={1} />
                <Skeleton width="100%" height={54} radius={2} index={2} />
                <Skeleton width="100%" height={54} radius={2} index={3} />
              </VStack>
            ) : filteredCases.length === 0 ? (
              <VStack padding={3} gap={1}>
                <Text type="supporting" color="secondary">
                  {registryState === "error"
                    ? "Refresh the docket to try again."
                    : registryCases.length
                      ? "No matching dockets."
                      : "No cases recorded yet."}
                </Text>
              </VStack>
            ) : (
              <div className="anv-docket-list" role="list" aria-label="Registered case dockets">
                {filteredCases.map((c) => {
                  const prio = c.case_level_priority || c.aggregate_priority;
                  const prioLower = String(prio || "").toLowerCase();
                  const docCount = c.document_count ?? c.documents?.length ?? 0;
                  const displayTitle = cleanFileTitle(c.title) || c.case_id;
                  const rows = rowsByCase.get(c.case_id) || [];
                  const summaryRow =
                    rows.find((r) => r.Document_Type?.toLowerCase() === "whole case") || rows[0];
                  const categoryLabel = summaryRow?.Category;
                  const isSelected = c.case_id === activeCaseId;
                  return (
                    <Tooltip
                      key={c.case_id}
                      content={`${displayTitle} (${c.case_id})`}
                      placement="end"
                    >
                      <button
                        type="button"
                        role="listitem"
                        className="anv-docket-row"
                        data-selected={isSelected ? "true" : "false"}
                        aria-current={isSelected ? "true" : undefined}
                        aria-busy={isSelected && isOpeningCase ? true : undefined}
                        onClick={() => { setActiveCaseId(c.case_id); setIsMobileNavOpen(false); }}
                      >
                        <div className="anv-docket-row-top">
                          <span className="anv-docket-title">{displayTitle}</span>
                          {isSelected && isOpeningCase ? <RefreshCw size={14} className="anv-case-loading-spin" aria-label="Opening case" /> : null}
                          {prio ? (
                            <span
                              className="anv-prio-chip"
                              data-prio={prioLower}
                            >
                              <span className="anv-prio-chip-dot" aria-hidden="true" />
                              <span>{prio}</span>
                            </span>
                          ) : null}
                        </div>
                        <div className="anv-docket-row-meta">
                          <span>{c.case_id}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {docCount} {docCount === 1 ? "file" : "files"}
                          </span>
                          {categoryLabel ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="anv-docket-cat">{categoryLabel}</span>
                            </>
                          ) : null}
                        </div>
                      </button>
                    </Tooltip>
                  );
                })}
              </div>
            )}
          </SideNav>
          ) : undefined
        }
      >
        <VisuallyHidden as="h1">Anavaya Judicial Case Priority Workbench</VisuallyHidden>
        <Layout
          height="fill"
          header={
            <LayoutHeader hasDivider padding={isTabletUp ? (isTreeImmersive && activeTab === "tree-tab" ? 2 : 4) : 3} className="anv-case-header" label="Case header and module navigation">
              <VStack gap={isTreeImmersive && activeTab === "tree-tab" ? 2 : 3}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                  <VStack gap={1} style={{ flex: "1 1 320px", minWidth: 0 }}>
                    <HStack gap={3} vAlign="center" wrap="wrap">
                      <Heading level={2} accessibilityLevel={2}>
                        <span className="anv-case-heading-serif">
                          {hasSelectedCase && activeCase
                            ? cleanFileTitle(activeCase.title) || activeCase.case_id
                            : selectedCaseTitle}
                        </span>
                      </Heading>
                      {hasSelectedCase ? (
                        <Badge
                          label={activePriority ? `${activePriority} Priority` : "Not Analysed"}
                          variant={priorityBadgeVariant(activePriority)}
                        />
                      ) : null}
                    </HStack>
                    {hasSelectedCase && activeCase ? (
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          Docket ID: {activeCase.case_id}
                        </Text>
                        {activeCaseCategory ? (
                          <>
                            <Text type="supporting" color="secondary" aria-hidden="true">
                              ·
                            </Text>
                            <Text type="supporting" color="secondary">
                              {activeCaseCategory}
                            </Text>
                          </>
                        ) : null}
                        <Text type="supporting" color="secondary" aria-hidden="true">
                          ·
                        </Text>
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {activeCase.documents?.length || 0}{" "}
                          {(activeCase.documents?.length || 0) === 1 ? "evidence file" : "evidence files"}
                        </Text>
                      </HStack>
                    ) : activeCaseId ? <Text type="supporting" color="secondary">Docket ID: {activeCaseId}</Text> : null}
                    {hasSelectedCase && isLoadingAssessment ? (
                      <p className="anv-case-assessment-loading" role="status"><RefreshCw size={14} className="anv-case-loading-spin" aria-hidden="true" /> Loading saved assessment…</p>
                    ) : null}
                  </VStack>

                  {hasSelectedCase ? (
                    <Button
                      label="Ask Case AI"
                      variant="secondary"
                      size="md"
                      icon={<Icon icon={Bot} size="sm" />}
                      onClick={() => setIsChatOpen(true)}
                    />
                  ) : null}
                </HStack>

                {!isTabletUp ? (
                  <CaseModuleSelector value={activeTab} onChange={setActiveTab} />
                ) : <TabList value={activeTab} onChange={setActiveTab} role="tablist" size="md">
                  <Tab
                    value="case-tab"
                    label="Case & Evidence"
                    icon={<Icon icon={FolderKanban} size="sm" />}
                  />
                  <Tab
                    value="details-tab"
                    label="Analysis"
                    icon={<Icon icon={FileText} size="sm" />}
                  />
                  <Tab
                    value="bail-tab"
                    label="Bail Intelligence"
                    icon={<Icon icon={Scale} size="sm" />}
                  />
                  <Tab
                    value="tree-tab"
                    label="Decision Tree"
                    icon={<Icon icon={GitBranch} size="sm" />}
                  />
                  <Tab
                    value="courtroom-tab"
                    label="Courtroom"
                    icon={<Icon icon={Gavel} size="sm" />}
                  />
                </TabList>}
              </VStack>
            </LayoutHeader>
          }
          content={
            isOpeningCase && activeTab !== "courtroom-tab" ? (
              <CaseLoadingPanel caseId={activeCaseId!} title={selectedCaseTitle} />
            ) : selectedCaseError && activeCaseId && activeTab !== "courtroom-tab" ? (
              <section className="anv-case-load-error" role="alert">
                <Heading level={3}>Could not open this case</Heading>
                <Text>{selectedCaseError}</Text>
                <Button label="Retry opening case" variant="primary" onClick={() => void loadCaseBundle(activeCaseId)} />
              </section>
            ) : activeTab === "case-tab" ? (
              <CaseWorkspaceTab
                activeCase={activeCase}
                isLoadingCase={isLoadingCase || registryState === "loading"}
                offlineMode={offlineMode}
                isBusy={isBusy}
                busyStage={busyStage}
                busyPercent={busyPercent}
                onOpenNewCase={() => setIsNewCaseOpen(true)}
                onQuickUploadSingle={handleQuickUploadSingle}
                onUploadEvidence={handleUploadEvidence}
                onDeleteDocument={handleDeleteDocument}
                onAnalyzeCase={handleAnalyzeActiveCase}
                onDeleteCase={handleDeleteActiveCase}
                onInspectDocument={setInspectedDoc}
                onOpenAnalysisTab={() => setActiveTab("details-tab")}
              />
            ) : activeTab === "details-tab" ? (
              <AnalysisTab
                activeCase={activeCase}
                caseAnalysis={caseAnalysis}
                insights={caseInsights}
                fallbackPrecedents={fallbackPrecedents}
                offlineMode={offlineMode}
                isBusy={isBusy}
                isLoadingCase={isLoadingCase || registryState === "loading"}
                onAnalyzeCase={handleAnalyzeActiveCase}
                onOpenChat={() => setIsChatOpen(true)}
                onInspectDocument={setInspectedDoc}
                onSelectPrecedent={setSelectedPrecedent}
                onOpenDecisionTree={() => setActiveTab("tree-tab")}
                onOpenBailIntelligence={() => setActiveTab("bail-tab")}
              />
            ) : activeTab === "bail-tab" ? (
              <BailIntelligenceTab
                activeCase={activeCase}
                bailReport={bailReport}
                isLoading={isLoadingBail}
                isSavingCorrection={isSavingBailCorrection}
                offlineMode={offlineMode}
                errorMessage={bailError}
                onRecompute={async () => {
                  if (activeCaseId) await loadBailIntelligence(activeCaseId, true);
                }}
                onSubmitCorrections={handleSubmitBailCorrections}
              />
            ) : activeTab === "tree-tab" ? (
              <DecisionTreeTab
                treeData={treeData}
                isLoading={isLoadingTree}
                caseTitle={activeCase ? cleanFileTitle(activeCase.title) || activeCase.case_id : undefined}
                activePriority={activePriority || undefined}
                key={activeCase?.case_id}
                decision={caseDecision}
                activePathSteps={activePathSteps}
                isImmersive={isTreeImmersive}
                onToggleImmersive={() => setIsTreeImmersive((v) => !v)}
              />
            ) : (
              <CourtroomTab
                cases={registryCases}
                activeCase={hasSelectedCase ? activeCase : null}
                defaultHostName={authDisplayName}
                sessions={courtrooms}
                isLoading={isLoadingRooms && courtroomState === "loading"}
                isRefreshing={isLoadingRooms}
                serviceState={courtroomState}
                serviceError={courtroomError}
                onRefresh={refreshCourtrooms}
                systemStatus={systemStatus}
                onStatusUpdated={setSystemStatus}
              />
            )
          }
        />
      </AppShell>
      </div>

      <CreateCaseDialog
        isOpen={isNewCaseOpen}
        onOpenChange={setIsNewCaseOpen}
        isSubmitting={isBusy}
        systemStatus={systemStatus}
        onStatusUpdated={setSystemStatus}
        onCreate={handleCreateCase}
      />

      <PrecedentDialog
        precedent={selectedPrecedent}
        onClose={() => setSelectedPrecedent(null)}
      />

      <DocumentDetailDrawer
        document={inspectedDoc}
        offlineMode={offlineMode}
        onClose={() => setInspectedDoc(null)}
      />

      <CaseChatDrawer
        isOpen={isChatOpen && hasSelectedCase}
        onOpenChange={setIsChatOpen}
        caseId={activeCaseId}
        caseTitle={activeCase ? cleanFileTitle(activeCase.title) || activeCase.case_id : undefined}
        casePriority={activePriority}
        modelName={systemStatus.modelName}
        offlineMode={offlineMode}
        systemStatus={systemStatus}
        onStatusUpdated={setSystemStatus}
      />

      <CommandPalette
        isOpen={isPaletteOpen}
        onOpenChange={setIsPaletteOpen}
        searchSource={searchSource}
        label="Search dockets and dashboard commands"
        onValueChange={(value) => {
          setIsPaletteOpen(false);
          if (value === "action:new-case") {
            if (!offlineMode) setIsNewCaseOpen(true);
          } else if (value === "action:landing") {
            window.location.href = landingHref;
          } else if (value === "action:toggle-theme") {
            onToggleTheme();
          } else if (value === "action:replay-intro") {
            setShowPreloader(true);
          } else if (value.startsWith("tab:")) {
            setActiveTab(value.slice(4));
          } else if (value.startsWith("case:")) {
            setActiveCaseId(value.slice(5));
            setActiveTab("case-tab");
          }
        }}
      />
    </>
  );
}
