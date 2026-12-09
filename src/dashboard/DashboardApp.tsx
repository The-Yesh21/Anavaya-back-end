import { getAuthClient } from "../lib/auth";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@astryxdesign/core/AppShell";
import { TopNav, TopNavHeading } from "@astryxdesign/core/TopNav";
import { SideNav, SideNavHeading, SideNavItem } from "@astryxdesign/core/SideNav";
import { Layout, LayoutHeader } from "@astryxdesign/core/Layout";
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
  ArrowLeft,
  Bot,
  FileText,
  FolderKanban,
  FolderPlus,
  Gavel,
  GitBranch,
  Moon,
  RefreshCw,
  Scale,
  Search,
  Sun,
} from "lucide-react";
import type {
  CaseDetail,
  CaseDocumentDetail,
  CaseInsights,
  CourtroomSession,
  DelayPrecedent,
  ExcelCaseRow,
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
  uploadCaseDocument,
  uploadSingleCaseDocument,
  warmupOllama,
} from "./api";
import { AnavayaMark } from "./components/AnavayaMark";
import { DocketPreloader } from "./components/DocketPreloader";
import { CaseWorkspaceTab } from "./components/CaseWorkspaceTab";
import { AnalysisTab } from "./components/AnalysisTab";
import { DecisionTreeTab } from "./components/DecisionTreeTab";
import { CourtroomTab } from "./components/CourtroomTab";
import { CaseChatDrawer } from "./components/CaseChatDrawer";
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
  const isTabletUp = useMediaQuery("(min-width: 720px)");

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

  const [activeTab, setActiveTab] = useState<string>("case-tab");

  const [treeData, setTreeData] = useState<TreeNode | null>(null);
  const [isLoadingTree, setIsLoadingTree] = useState(false);

  const [courtrooms, setCourtrooms] = useState<CourtroomSession[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);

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

  const refreshDocket = () => {
    void refreshRegistryAndExcel().catch(() => showToast({
      body: "Could not load the case docket. Try refreshing it.",
      type: "error",
      uniqueID: "init-error",
    }));
  };

  useEffect(() => {
    refreshDocket();
    void fetchSystemStatus().then(setSystemStatus);
    void fetchDelayPrecedents().then(setFallbackPrecedents);
    void fetchDecisionTree()
      .then((data) => setTreeData((prev) => prev || data))
      .catch(() => {});
  }, []);

  const loadCaseBundle = useCallback(async (caseId: string) => {
    setIsLoadingCase(true);
    const request = ++bundleRequest.current;
    try {
      const detailPromise = fetchCaseDetail(caseId);
      const analysisPromise = fetchCaseAnalysis(caseId);
      const insightsPromise = fetchCaseInsights(caseId);

      const detail = await detailPromise;
      if (request !== bundleRequest.current) return;

      setActiveCase(detail);
      setCaseAnalysis(detail.case_level || null);
      setCaseInsights(null);
      setIsLoadingCase(false);

      const [analysis, insights] = await Promise.all([analysisPromise, insightsPromise]);
      if (request !== bundleRequest.current) return;
      setCaseAnalysis(analysis || detail.case_level || null);
      setCaseInsights(insights);

    } catch (err) {
      if (request !== bundleRequest.current) return;
      showToast({
        body: err instanceof Error ? err.message : `Failed to load case ${caseId}`,
        type: "error",
        uniqueID: `load-${caseId}`,
      });
    } finally {
      if (request === bundleRequest.current) setIsLoadingCase(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (activeCaseId) {
      void loadCaseBundle(activeCaseId);
    } else {
      setActiveCase(null);
      setCaseAnalysis(null);
      setCaseInsights(null);
    }
  }, [activeCaseId, loadCaseBundle]);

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
    setIsLoadingRooms(true);
    try {
      const rooms = await fetchCourtrooms();
      setCourtrooms(rooms);
    } finally {
      setIsLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "tree-tab") {
      void loadTree();
    } else if (activeTab === "courtroom-tab") {
      void refreshCourtrooms();
    }
  }, [activeTab, loadTree, refreshCourtrooms]);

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

  const activePriority =
    caseAnalysis?.priority ||
    activeCase?.case_level?.priority ||
    activeCase?.aggregate_priority ||
    null;

  const caseDecision = caseAnalysis || activeCase?.case_level;
  const activePathSteps = caseInsights?.path?.path_steps?.length
    ? caseInsights.path.path_steps
    : caseDecision?.path_steps || [];

  async function handleCreateCase(title: string, firFile: File | null) {
    setIsBusy(true);
    setBusyStage(firFile ? "Extracting FIR entities and running Decision Tree…" : "Creating case record…");
    setBusyPercent(40);
    try {
      const created = await createCase(title, firFile);
      setIsNewCaseOpen(false);
      await refreshRegistryAndExcel();
      setActiveCaseId(created.case_id);
      setActiveTab(firFile ? "analysis-tab" : "case-tab");
      showToast({
        body: `Case ${created.case_id} opened.`,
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
      for (let i = 0; i < files.length; i += 1) {
        const currentFile = files[i];
        if (!currentFile) continue;
        setBusyStage(`Uploading (${i + 1}/${files.length}): ${currentFile.name}`);
        setBusyPercent(Math.round(((i + 0.5) / files.length) * 60));
        await uploadCaseDocument(activeCaseId, currentFile, docType);
      }
      setBusyStage("Merging signals & running Decision Tree…");
      setBusyPercent(80);
      await analyzeCase(activeCaseId);
      setBusyPercent(100);
      await Promise.all([refreshRegistryAndExcel(), loadCaseBundle(activeCaseId)]);
      showToast({
        body: `Added ${files.length} document${files.length > 1 ? "s" : ""} and updated case triage.`,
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
    setBusyPercent(60);
    try {
      await analyzeCase(activeCaseId);
      setBusyPercent(100);
      await Promise.all([refreshRegistryAndExcel(), loadCaseBundle(activeCaseId)]);
      setActiveTab("analysis-tab");
      showToast({
        body: "Whole-case analysis completed.",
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
    if (!activeCaseId) return;
    try {
      await deleteCaseDocument(activeCaseId, docId);
      await Promise.all([refreshRegistryAndExcel(), loadCaseBundle(activeCaseId)]);
      showToast({ body: "Document removed from case.", uniqueID: `rm-doc-${docId}` });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Could not delete document.",
        type: "error",
        uniqueID: "delete-doc-error",
      });
    }
  }

  async function handleDeleteActiveCase() {
    if (!activeCaseId) return;
    const deletedId = activeCaseId;
    try {
      await deleteCase(deletedId);
      const cases = await refreshRegistryAndExcel();
      setActiveCaseId(cases[0]?.case_id || null);
      showToast({ body: `Case ${deletedId} deleted.`, uniqueID: `del-${deletedId}` });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Could not delete case.",
        type: "error",
        uniqueID: "delete-case-error",
      });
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

  const statusBadgeText = systemStatus.offlineMode
    ? "Static Snapshot"
    : systemStatus.gpuAvailable
      ? `${systemStatus.modelName} · GPU`
      : systemStatus.ollamaRunning
        ? `${systemStatus.modelName} · CPU`
        : "Deterministic Rules";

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
      <div inert={showPreloader || undefined} style={{ height: "100%" }}>
      <AppShell
        height="fill"
        variant="elevated"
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
              <Button
                label="Landing Page"
                variant="secondary"
                size="sm"
                icon={<Icon icon={ArrowLeft} size="sm" />}
                href={landingHref}
              />
            }
            centerContent={
              <Button
                label="Search dockets & commands"
                variant="secondary"
                size="sm"
                icon={<Icon icon={Search} size="sm" />}
                endContent={<Kbd keys="Ctrl K" />}
                onClick={() => setIsPaletteOpen(true)}
              />
            }
            endContent={
              <HStack gap={2} vAlign="center">
                <button type="button" onClick={async () => {
                  const { error } = await getAuthClient().auth.signOut({ scope: "local" });
                  if (error) window.alert("Sign out failed. Please try again.");
                }}>Sign out</button>
                {isTabletUp ? (
                  <Badge
                    label={statusBadgeText}
                    variant={systemStatus.offlineMode ? "neutral" : "success"}
                  />
                ) : null}
                <IconButton
                  label={`Switch to ${themeMode === "dark" ? "light" : "dark"} theme`}
                  tooltip={`Switch to ${themeMode === "dark" ? "light" : "dark"} mode`}
                  variant="ghost"
                  size="sm"
                  icon={<Icon icon={themeMode === "dark" ? Sun : Moon} size="sm" />}
                  onClick={onToggleTheme}
                />
                <Button
                  label="New Case"
                  variant="primary"
                  size="sm"
                  icon={<Icon icon={FolderPlus} size="sm" />}
                  isDisabled={offlineMode}
                  onClick={() => setIsNewCaseOpen(true)}
                />
              </HStack>
            }
          />
        }
        sideNav={
          <SideNav
            resizable={{ defaultWidth: 296, minWidth: 230, maxWidth: 420 }}
            header={
              <SideNavHeading
                heading="Case Docket"
                subheading={registryState === "loading" ? "Loading cases…" : registryState === "error" ? "Docket unavailable" : `${filteredCases.length} case${filteredCases.length === 1 ? "" : "s"}`}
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
              <VStack gap={2} paddingBlockEnd={2}>
                <TextInput
                  label="Filter cases"
                  isLabelHidden
                  size="sm"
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
                {registryState === "ready" && <DocketBreakdownCard
                  totalCount={registryCases.length}
                  segments={priorityBreakdown}
                  activeSegmentId={priorityFilter}
                  onSelectSegment={(segId) => setPriorityFilter(segId)}
                />}
              </VStack>
            }
            footer={
              <VStack gap={2}>
                <Button
                  label="Ask Case AI"
                  variant="secondary"
                  size="sm"
                  width="100%"
                  icon={<Icon icon={Bot} size="sm" />}
                  isDisabled={!activeCaseId}
                  onClick={() => setIsChatOpen(true)}
                />
              </VStack>
            }
          >
            {filteredCases.length === 0 ? (
              <VStack padding={3} gap={1}>
                <Text type="supporting" color="secondary">
                  {registryState === "loading" ? "Loading the case docket…" : registryState === "error" ? "Refresh the docket to try again." : registryCases.length ? "No matching dockets." : "No cases recorded yet."}
                </Text>
              </VStack>
            ) : (
              filteredCases.map((c) => {
                const prio = c.case_level_priority || c.aggregate_priority;
                const docCount = c.document_count ?? c.documents?.length ?? 0;
                return (
                  <SideNavItem
                    key={c.case_id}
                    label={cleanFileTitle(c.title) || c.case_id}
                    icon={<Icon icon={Scale} size="sm" />}
                    isSelected={c.case_id === activeCaseId}
                    onClick={() => setActiveCaseId(c.case_id)}
                    endContent={
                      <HStack gap={1} vAlign="center">
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {docCount}
                        </Text>
                        {prio ? (
                          <Badge label={prio} variant={priorityBadgeVariant(prio)} />
                        ) : null}
                      </HStack>
                    }
                  />
                );
              })
            )}
          </SideNav>
        }
      >
        <VisuallyHidden as="h1">Anavaya Judicial Case Priority Workbench</VisuallyHidden>
        <Layout
          height="fill"
          header={
            <LayoutHeader hasDivider padding={4}>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Heading level={3} accessibilityLevel={2}>
                      {activeCase
                        ? cleanFileTitle(activeCase.title) || activeCase.case_id
                        : "Judicial Triage Workbench"}
                    </Heading>
                    {activeCase ? (
                      <>
                        <Text type="label" color="secondary" hasTabularNumbers>
                          {activeCase.case_id}
                        </Text>
                        <Badge
                          label={activePriority ? `${activePriority} Priority` : "Not Analysed"}
                          variant={priorityBadgeVariant(activePriority)}
                        />
                      </>
                    ) : null}
                  </HStack>

                  {activeCase ? (
                    <Button
                      label="Ask Case AI"
                      variant="secondary"
                      size="sm"
                      icon={<Icon icon={Bot} size="sm" />}
                      onClick={() => setIsChatOpen(true)}
                    />
                  ) : null}
                </HStack>

                <TabList value={activeTab} onChange={setActiveTab} role="tablist" size="md">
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
                    value="tree-tab"
                    label="Decision Tree"
                    icon={<Icon icon={GitBranch} size="sm" />}
                  />
                  <Tab
                    value="courtroom-tab"
                    label="Courtroom"
                    icon={<Icon icon={Gavel} size="sm" />}
                  />
                </TabList>
              </VStack>
            </LayoutHeader>
          }
          content={
            activeTab === "case-tab" ? (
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
                onAnalyzeCase={handleAnalyzeActiveCase}
                onOpenChat={() => setIsChatOpen(true)}
                onInspectDocument={setInspectedDoc}
                onSelectPrecedent={setSelectedPrecedent}
                onOpenDecisionTree={() => setActiveTab("tree-tab")}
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
              />
            ) : (
              <CourtroomTab
                cases={registryCases}
                sessions={courtrooms}
                isLoading={isLoadingRooms}
                onRefresh={refreshCourtrooms}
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
        isOpen={isChatOpen}
        onOpenChange={setIsChatOpen}
        caseId={activeCaseId}
        caseTitle={activeCase ? cleanFileTitle(activeCase.title) || activeCase.case_id : undefined}
        casePriority={activePriority}
        modelName={systemStatus.modelName}
        offlineMode={offlineMode}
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
