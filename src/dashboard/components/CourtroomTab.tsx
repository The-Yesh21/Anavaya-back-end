import { useEffect, useMemo, useRef, useState } from "react";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Popover } from "@astryxdesign/core/Popover";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useToast } from "@astryxdesign/core/Toast";
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderKanban,
  Gavel,
  Link2,
  MoreHorizontal,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  Video,
} from "lucide-react";
import type {
  CaseDetail,
  CourtroomSession,
  RegistryCase,
  SystemStatusInfo,
} from "../types";
import {
  buildInviteUrl,
  cleanFileTitle,
  createCourtroomSession,
  deleteCourtroomSession,
} from "../api";
import { getLocalServer, openLocalCourtroom } from "../localConnection";
import { GpuLinkForm } from "./GpuLinkForm";

type ServiceState = "idle" | "loading" | "ready" | "error";
type SessionFilter = "all" | "active" | "concluded";
type CreateStage = "idle" | "validating" | "creating" | "created" | "error";

interface CourtroomTabProps {
  cases: RegistryCase[];
  activeCase?: CaseDetail | null | undefined;
  defaultHostName?: string | undefined;
  sessions: CourtroomSession[];
  isLoading: boolean;
  isRefreshing?: boolean | undefined;
  serviceState?: ServiceState | undefined;
  serviceError?: string | null | undefined;
  onRefresh: () => Promise<void>;
  systemStatus?: SystemStatusInfo | undefined;
  onStatusUpdated?: ((next: SystemStatusInfo) => void) | undefined;
}

function isConcluded(session: CourtroomSession): boolean {
  return (
    session.phase?.toLowerCase() === "concluded" ||
    session.status?.toLowerCase() === "ended"
  );
}

function formatOpenedAt(iso?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function suggestHearingTitle(caseObj?: { case_id: string; title?: string } | null): string {
  if (!caseObj) return "";
  const cleaned = cleanFileTitle(caseObj.title || "").trim();
  return cleaned ? `${cleaned} — Hearing` : `${caseObj.case_id} Hearing`;
}

export function CourtroomTab({
  cases,
  activeCase,
  defaultHostName = "",
  sessions,
  isLoading,
  isRefreshing = false,
  serviceState = "ready",
  serviceError = null,
  onRefresh,
  systemStatus,
  onStatusUpdated,
}: CourtroomTabProps) {
  const showToast = useToast();

  // Form state with explicit user-touch guards so navigation never overwrites edits
  const userTouchedCaseRef = useRef(false);
  const userTouchedTitleRef = useRef(false);
  const userTouchedHostRef = useRef(false);

  const [linkedCaseId, setLinkedCaseId] = useState<string>(
    () => activeCase?.case_id || ""
  );
  const [trialTitle, setTrialTitle] = useState<string>(() =>
    suggestHearingTitle(activeCase)
  );
  const [hostName, setHostName] = useState<string>(() => defaultHostName);

  const [createStage, setCreateStage] = useState<CreateStage>("idle");
  const [createError, setCreateError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    title?: string | undefined;
    host?: string | undefined;
  }>({});

  const [createdRoom, setCreatedRoom] = useState<CourtroomSession | null>(null);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFailedId, setCopyFailedId] = useState<string | null>(null);

  const [roomToDelete, setRoomToDelete] = useState<CourtroomSession | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [sessionFilter, setSessionFilter] = useState<SessionFilter>("all");
  const [sessionSearch, setSessionSearch] = useState("");

  // Sync docket selection into linked case ONLY before the user manually edits
  useEffect(() => {
    if (userTouchedCaseRef.current) return;
    const nextCaseId = activeCase?.case_id || "";
    setLinkedCaseId(nextCaseId);
    if (!userTouchedTitleRef.current) {
      setTrialTitle(suggestHearingTitle(activeCase));
    }
  }, [activeCase]);

  // Populate host name strictly from real authenticated profile metadata if untouched
  useEffect(() => {
    if (!userTouchedHostRef.current && defaultHostName) {
      setHostName(defaultHostName);
    }
  }, [defaultHostName]);

  const caseOptions = useMemo(
    () => [
      { value: "", label: "No linked case — free-form hearing" },
      ...cases.map((c) => {
        const cleaned = cleanFileTitle(c.title || "") || c.case_id;
        return {
          value: c.case_id,
          label: `${c.case_id} — ${cleaned}`,
        };
      }),
    ],
    [cases]
  );

  const selectedCaseRecord = useMemo(() => {
    if (!linkedCaseId) return null;
    if (activeCase && activeCase.case_id === linkedCaseId) {
      return { case_id: activeCase.case_id, title: activeCase.title };
    }
    return cases.find((c) => c.case_id === linkedCaseId) || null;
  }, [linkedCaseId, activeCase, cases]);

  const isCreating = createStage === "validating" || createStage === "creating";
  const localOrigin = getLocalServer();

  function handleCaseSelectionChange(nextId: string | undefined) {
    userTouchedCaseRef.current = true;
    const value = nextId ?? "";
    setLinkedCaseId(value);
    setFieldErrors((prev) => ({ ...prev, title: undefined }));
    setCreateError(null);
    if (!userTouchedTitleRef.current) {
      const target =
        activeCase && activeCase.case_id === value
          ? { case_id: activeCase.case_id, title: activeCase.title }
          : cases.find((c) => c.case_id === value) || null;
      setTrialTitle(suggestHearingTitle(target));
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (isCreating) return;

    setCreateStage("validating");
    setCreateError(null);
    const nextErrors: { title?: string; host?: string } = {};

    const cleanHost = hostName.trim();
    const cleanTitle = trialTitle.trim();

    if (!cleanHost) {
      nextErrors.host = "Enter your name so participants can identify the session host.";
    }
    if (!linkedCaseId && !cleanTitle) {
      nextErrors.title = "Enter a hearing title or link a case from the docket.";
    }

    if (nextErrors.host || nextErrors.title) {
      setFieldErrors(nextErrors);
      setCreateStage("error");
      setCreateError("Please resolve the highlighted fields before creating the courtroom.");
      return;
    }

    setFieldErrors({});
    setCreateStage("creating");

    try {
      const room = await createCourtroomSession({
        case_title: cleanTitle,
        created_by: cleanHost,
        case_id: linkedCaseId,
      });
      const invite = await buildInviteUrl(room.room_id, systemStatus?.courtroomUrl);
      setCreatedRoom(room);
      setCreatedInviteUrl(invite);
      setCreateStage("created");
      // Keep linkedCaseId intact, clear title only so creating a follow-up session is clean
      userTouchedTitleRef.current = false;
      setTrialTitle(suggestHearingTitle(selectedCaseRecord));
      await onRefresh();
      showToast({
        body: `Courtroom ${room.room_id} is ready.`,
        uniqueID: `courtroom-created-${room.room_id}`,
      });
    } catch (err) {
      setCreateStage("error");
      const msg =
        err instanceof Error ? err.message : "Failed to create courtroom session.";
      setCreateError(msg);
      showToast({
        body: msg,
        type: "error",
        uniqueID: "courtroom-create-error",
      });
    }
  }

  async function handleCopyInvite(roomId: string, knownUrl?: string) {
    const url = knownUrl || (await buildInviteUrl(roomId, systemStatus?.courtroomUrl));
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailedId(null);
      setCopiedId(roomId);
      showToast({
        body: "Invitation link copied to clipboard.",
        uniqueID: `invite-${roomId}`,
      });
      window.setTimeout(
        () => setCopiedId((prev) => (prev === roomId ? null : prev)),
        2500
      );
    } catch {
      setCopyFailedId(roomId);
      showToast({
        body: `Could not access clipboard automatically. Share this link manually: ${url}`,
        type: "error",
        uniqueID: `invite-err-${roomId}`,
      });
    }
  }

  async function confirmDeleteRoom() {
    if (!roomToDelete) return;
    const targetId = roomToDelete.room_id;
    setIsDeleting(true);
    try {
      await deleteCourtroomSession(targetId);
      if (createdRoom?.room_id === targetId) {
        setCreatedRoom(null);
        setCreatedInviteUrl("");
      }
      await onRefresh();
      showToast({
        body: `Session ${targetId} deleted.`,
        uniqueID: `deleted-room-${targetId}`,
      });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Failed to delete courtroom session.",
        type: "error",
        uniqueID: "delete-room-error",
      });
    } finally {
      setIsDeleting(false);
      setRoomToDelete(null);
    }
  }

  const sessionMetrics = useMemo(() => {
    let activeCount = 0;
    let concludedCount = 0;
    let recordedParticipants = 0;
    let transcriptLines = 0;
    for (const s of sessions) {
      if (isConcluded(s)) concludedCount += 1;
      else activeCount += 1;
      recordedParticipants += Number(s.participant_count) || 0;
      transcriptLines += Number(s.transcript_entries) || 0;
    }
    return { activeCount, concludedCount, recordedParticipants, transcriptLines };
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    return sessions.filter((s) => {
      const concluded = isConcluded(s);
      if (sessionFilter === "active" && concluded) return false;
      if (sessionFilter === "concluded" && !concluded) return false;
      if (!q) return true;
      return [s.case_title, s.room_id, s.case_id, s.created_by, s.phase]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [sessions, sessionFilter, sessionSearch]);

  const serviceBadge = useMemo(() => {
    if (serviceState === "loading") {
      return { tone: "checking", label: "Checking courtroom service…" };
    }
    if (serviceState === "error") {
      return { tone: "unavailable", label: "Service unavailable" };
    }
    if (serviceState === "ready") {
      return { tone: "available", label: "Courtroom service available" };
    }
    return { tone: "checking", label: "Connecting…" };
  }, [serviceState]);

  const transcriptBaseUrl = (localOrigin || "").replace(/\/+$/, "");

  return (
    <section className="anv-court-page" aria-label="Virtual Courtroom management">
      {/* 1. Page Header & Dedicated Courtroom Service Status */}
      <header className="anv-court-header">
        <div className="anv-court-header-copy">
          <div className="anv-court-title-row">
            <h2>Virtual Courtroom</h2>
            <span
              className="anv-court-service-pill"
              data-tone={serviceBadge.tone}
              role="status"
              aria-live="polite"
            >
              <span className="anv-court-service-dot" aria-hidden="true" />
              <span>{serviceBadge.label}</span>
            </span>
          </div>
          <p>
            Open a linked or free-form hearing room, share invitations, and review recorded proceedings.
          </p>
        </div>

        <div className="anv-court-header-meta">
          <span className="anv-court-mode-chip" title="Target API used for courtroom creation and room lists">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{localOrigin ? "Local PC (ngrok)" : "Default server"}</span>
          </span>
        </div>
      </header>

      {/* 2. Balanced Two-Column Workspace (~40% Create / ~60% Sessions) */}
      <div className="anv-court-grid">
        {/* Left Column: Unified Creation Card + Post-Creation Invite + Advanced Settings */}
        <div className="anv-court-col-create">
          <Card padding={0} className="anv-court-create-card">
            {/* Compact restrained architectural pediment illustration */}
            <div className="anv-court-motif" aria-hidden="true">
              <svg
                viewBox="0 0 360 56"
                width="360"
                height="56"
                fill="none"
                className="ms-mark-draw"
              >
                <path
                  pathLength={100}
                  d="M96 22 L180 6 L264 22 Z"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeOpacity="0.45"
                />
                <path
                  pathLength={100}
                  d="M104 26 H256 M92 50 H268"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeOpacity="0.4"
                />
                <path
                  pathLength={100}
                  d="M120 26 V50 M150 26 V50 M180 26 V50 M210 26 V50 M240 26 V50"
                  stroke="currentColor"
                  strokeWidth="1.15"
                  strokeOpacity="0.3"
                />
                <path
                  pathLength={100}
                  d="M168 15 A12 12 0 0 1 192 15"
                  stroke="var(--color-accent)"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            <form onSubmit={handleCreateRoom} className="anv-court-form" noValidate>
              <VStack gap={4}>
                <div className="anv-court-card-head">
                  <HStack gap={2} vAlign="center">
                    <Icon icon={Gavel} size="sm" color="accent" />
                    <Heading level={4} accessibilityLevel={3}>
                      Create a courtroom
                    </Heading>
                  </HStack>
                  <Text type="supporting" color="secondary">
                    Participants select an available role when joining. Only one Presiding Judge slot is allowed per room.
                  </Text>
                </div>

                {/* Linked Case */}
                <div className="anv-court-field">
                  <Selector
                    label="Linked case"
                    options={caseOptions}
                    value={linkedCaseId}
                    isDisabled={isCreating}
                    onChange={handleCaseSelectionChange}
                  />
                  {selectedCaseRecord ? (
                    <div className="anv-court-link-note" data-linked="true">
                      <FolderKanban size={13} aria-hidden="true" />
                      <span title={cleanFileTitle(selectedCaseRecord.title || "") || selectedCaseRecord.case_id}>
                        Linked to <strong>{selectedCaseRecord.case_id}</strong> ·{" "}
                        {cleanFileTitle(selectedCaseRecord.title || "") || "Case record attached"}
                      </span>
                    </div>
                  ) : (
                    <div className="anv-court-link-note" data-linked="false">
                      <span>Free-form session — no docket record will be attached.</span>
                    </div>
                  )}
                </div>

                {/* Hearing / Session Title */}
                <div className="anv-court-field">
                  <TextInput
                    label={linkedCaseId ? "Hearing or session title (optional)" : "Hearing or session title"}
                    placeholder={
                      selectedCaseRecord
                        ? suggestHearingTitle(selectedCaseRecord)
                        : "e.g. Preliminary Evidentiary Hearing"
                    }
                    value={trialTitle}
                    isRequired={!linkedCaseId}
                    isDisabled={isCreating}
                    onChange={(val) => {
                      userTouchedTitleRef.current = true;
                      setTrialTitle(val);
                      if (fieldErrors.title) {
                        setFieldErrors((prev) => ({ ...prev, title: undefined }));
                      }
                    }}
                  />
                  {fieldErrors.title ? (
                    <p className="anv-court-field-error" role="alert">
                      {fieldErrors.title}
                    </p>
                  ) : selectedCaseRecord && userTouchedTitleRef.current ? (
                    <button
                      type="button"
                      className="anv-court-inline-link"
                      onClick={() => {
                        userTouchedTitleRef.current = false;
                        setTrialTitle(suggestHearingTitle(selectedCaseRecord));
                      }}
                    >
                      Reset to suggested case title
                    </button>
                  ) : null}
                </div>

                {/* Host / Presiding Participant Name */}
                <div className="anv-court-field">
                  <TextInput
                    label="Host or presiding participant name"
                    placeholder="Enter your display name"
                    value={hostName}
                    isRequired
                    isDisabled={isCreating}
                    description="Identifies who opened the room. Role assignment and permissions are enforced when joining the hearing."
                    onChange={(val) => {
                      userTouchedHostRef.current = true;
                      setHostName(val);
                      if (fieldErrors.host) {
                        setFieldErrors((prev) => ({ ...prev, host: undefined }));
                      }
                    }}
                  />
                  {fieldErrors.host ? (
                    <p className="anv-court-field-error" role="alert">
                      {fieldErrors.host}
                    </p>
                  ) : null}
                </div>

                {/* Creation Error Alert */}
                {createStage === "error" && createError ? (
                  <div className="anv-court-error-box" role="alert">
                    <AlertCircle size={15} aria-hidden="true" />
                    <span>{createError}</span>
                  </div>
                ) : null}

                {/* Primary Create Action */}
                <Button
                  type="submit"
                  label={
                    createStage === "validating"
                      ? "Validating details…"
                      : createStage === "creating"
                        ? "Creating courtroom…"
                        : "Create Courtroom"
                  }
                  variant="primary"
                  width="100%"
                  icon={<Icon icon={Gavel} size="sm" />}
                  isLoading={isCreating}
                  isDisabled={isCreating}
                />
              </VStack>
            </form>
          </Card>

          {/* Post-Creation Invitation Panel */}
          {createdRoom ? (
            <div className="anv-court-invite-card" role="status" aria-live="polite">
              <div className="anv-court-invite-head">
                <div className="anv-court-invite-title">
                  <Check size={16} aria-hidden="true" />
                  <strong>Courtroom {createdRoom.room_id} created</strong>
                </div>
                <Badge
                  label={createdRoom.case_id ? createdRoom.case_id : "Free-form"}
                  variant="neutral"
                />
              </div>
              <p className="anv-court-invite-hearing">
                {createdRoom.case_title || "Untitled hearing"}
              </p>

              <div className="anv-court-invite-url-row">
                <input
                  type="text"
                  readOnly
                  value={createdInviteUrl}
                  aria-label="Courtroom invitation link"
                  className="anv-court-invite-input"
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>

              <div className="anv-court-invite-actions">
                <Button
                  label="Open Courtroom"
                  size="sm"
                  variant="primary"
                  icon={<Icon icon={ExternalLink} size="xsm" />}
                  onClick={() => openLocalCourtroom(createdRoom.room_id)}
                />
                <Button
                  label={copiedId === createdRoom.room_id ? "Copied" : "Copy Invite"}
                  size="sm"
                  variant="secondary"
                  icon={
                    <Icon
                      icon={copiedId === createdRoom.room_id ? Check : Copy}
                      size="xsm"
                    />
                  }
                  onClick={() => void handleCopyInvite(createdRoom.room_id, createdInviteUrl)}
                />
              </div>

              <p className="anv-court-invite-note">
                Anyone with this invitation link can open the join screen and pick an available role. No account token is included in the link.
              </p>
            </div>
          ) : null}

          {/* Collapsible Advanced Connection Settings */}
          {systemStatus && onStatusUpdated ? (
            <Card padding={4} className="anv-court-settings-card">
              <Collapsible
                defaultIsOpen={false}
                trigger={
                  <HStack gap={2} vAlign="center" hAlign="between" style={{ width: "100%" }}>
                    <HStack gap={2} vAlign="center">
                      <Icon icon={Link2} size="sm" color="accent" />
                      <Text weight="semibold">Advanced connection settings</Text>
                    </HStack>
                    <Badge
                      label={localOrigin ? "Local PC" : "Default"}
                      variant={localOrigin ? "success" : "neutral"}
                    />
                  </HStack>
                }
              >
                <VStack gap={3} style={{ marginTop: "12px" }}>
                  <GpuLinkForm
                    systemStatus={systemStatus}
                    onStatusUpdated={onStatusUpdated}
                    focusMode="courtroom"
                    compact
                  />
                  <p className="anv-court-settings-note">
                    Room creation and list status check the Courtroom API only. WebRTC signalling, microphone, camera, and participant presence are verified inside each live courtroom room.
                  </p>
                </VStack>
              </Collapsible>
            </Card>
          ) : null}
        </div>

        {/* Right Column: Session Overview + Filters + Session Cards */}
        <div className="anv-court-col-sessions">
          {/* Real Session Overview Metrics (omitted when no sessions exist) */}
          {sessions.length > 0 ? (
            <div className="anv-court-stats" aria-label="Courtroom session overview">
              <div className="anv-court-stat-tile">
                <span>Active sessions</span>
                <strong>{sessionMetrics.activeCount}</strong>
              </div>
              <div className="anv-court-stat-tile">
                <span>Concluded</span>
                <strong>{sessionMetrics.concludedCount}</strong>
              </div>
              <div className="anv-court-stat-tile" title="Persisted participant entries across rooms (not live WebRTC presence)">
                <span>Recorded roster</span>
                <strong>{sessionMetrics.recordedParticipants}</strong>
              </div>
              <div className="anv-court-stat-tile">
                <span>Transcript lines</span>
                <strong>{sessionMetrics.transcriptLines}</strong>
              </div>
            </div>
          ) : null}

          <Card padding={5} className="anv-court-sessions-card">
            <VStack gap={4}>
              <div className="anv-court-sessions-head">
                <HStack gap={2} vAlign="center">
                  <Heading level={4} accessibilityLevel={3}>
                    Courtroom sessions
                  </Heading>
                  <Badge label={`${sessions.length}`} variant="neutral" />
                </HStack>
                <HStack gap={2} vAlign="center">
                  <IconButton
                    label="Refresh courtroom sessions"
                    tooltip="Refresh sessions"
                    variant="secondary"
                    size="sm"
                    isDisabled={isRefreshing}
                    icon={
                      <Icon
                        icon={RefreshCw}
                        size="xsm"
                        className={isRefreshing ? "anv-case-loading-spin" : undefined}
                      />
                    }
                    onClick={() => void onRefresh()}
                  />
                </HStack>
              </div>

              {/* Inline refresh failure banner when previous valid sessions are preserved */}
              {serviceState === "error" && sessions.length > 0 ? (
                <div className="anv-court-error-box" role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>
                    Could not refresh sessions ({serviceError || "service unreachable"}). Showing previously loaded records.
                  </span>
                </div>
              ) : null}

              {/* Filter & Search Bar (only shown when list justifies filtering) */}
              {sessions.length >= 2 ? (
                <div className="anv-court-filters">
                  <div className="anv-court-filter-pills" role="group" aria-label="Filter sessions by status">
                    {(
                      [
                        { id: "all", label: `All (${sessions.length})` },
                        { id: "active", label: `Active (${sessionMetrics.activeCount})` },
                        { id: "concluded", label: `Concluded (${sessionMetrics.concludedCount})` },
                      ] as Array<{ id: SessionFilter; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="anv-court-filter-pill"
                        aria-pressed={sessionFilter === opt.id}
                        onClick={() => setSessionFilter(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="anv-court-search-wrap">
                    <TextInput
                      label="Search courtroom sessions"
                      isLabelHidden
                      size="sm"
                      type="search"
                      startIcon={Search}
                      hasClear
                      placeholder="Filter by title, room ID, or case…"
                      value={sessionSearch}
                      onChange={setSessionSearch}
                    />
                  </div>
                </div>
              ) : null}

              {/* Distinct State Rendering: Loading / Error / Empty / No Match / Cards */}
              {isLoading ? (
                <VStack gap={3}>
                  <Skeleton width="100%" height={96} radius={3} index={0} />
                  <Skeleton width="100%" height={96} radius={3} index={1} />
                </VStack>
              ) : serviceState === "error" && sessions.length === 0 ? (
                <div className="anv-court-state-well" data-tone="error" role="alert">
                  <AlertCircle size={24} aria-hidden="true" />
                  <h3>Courtroom service unavailable</h3>
                  <p>
                    {serviceError ||
                      "Could not reach the courtroom sessions API. Check that the backend or local PC connection is running, then try again."}
                  </p>
                  <Button
                    label="Retry connection"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={RefreshCw} size="xsm" />}
                    onClick={() => void onRefresh()}
                  />
                </div>
              ) : sessions.length === 0 ? (
                <div className="anv-court-state-well">
                  <Video size={26} aria-hidden="true" />
                  <h3>No active courtroom sessions</h3>
                  <p>
                    Create a courtroom to begin a hearing and generate a shareable invitation link.
                  </p>
                </div>
              ) : filteredSessions.length === 0 ? (
                <div className="anv-court-state-well">
                  <Search size={22} aria-hidden="true" />
                  <h3>No matching sessions</h3>
                  <p>Try clearing your search text or switching the status filter.</p>
                  <Button
                    label="Clear filters"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSessionFilter("all");
                      setSessionSearch("");
                    }}
                  />
                </div>
              ) : (
                <div className="anv-court-list" role="list" aria-label="Courtroom sessions">
                  {filteredSessions.map((r) => {
                    const concluded = isConcluded(r);
                    const phaseLabel = r.phase || (concluded ? "Concluded" : "Opening");
                    const displayTitle = r.case_title || `Courtroom ${r.room_id}`;
                    const copyOk = copiedId === r.room_id;
                    const copyFail = copyFailedId === r.room_id;

                    return (
                      <article
                        key={r.room_id}
                        role="listitem"
                        className="anv-court-session-card"
                        data-concluded={concluded ? "true" : "false"}
                      >
                        <div className="anv-court-session-main">
                          <div className="anv-court-session-top">
                            <h4 className="anv-court-session-title" title={displayTitle}>
                              {displayTitle}
                            </h4>
                            <Badge
                              label={phaseLabel}
                              variant={concluded ? "neutral" : "warning"}
                            />
                          </div>

                          <div className="anv-court-session-tags">
                            <span className="anv-court-id-pill">Room {r.room_id}</span>
                            {r.case_id ? (
                              <span className="anv-court-case-pill">
                                <FolderKanban size={12} aria-hidden="true" />
                                {r.case_id}
                              </span>
                            ) : (
                              <span className="anv-court-case-pill" data-freeform="true">
                                Free-form
                              </span>
                            )}
                          </div>

                          <div className="anv-court-session-meta">
                            {r.created_by ? (
                              <span>
                                <UserCheck size={12} aria-hidden="true" />
                                {r.created_by}
                              </span>
                            ) : null}
                            <span>
                              <Clock size={12} aria-hidden="true" />
                              {formatOpenedAt(r.created_at)}
                            </span>
                            <span>
                              <Users size={12} aria-hidden="true" />
                              {r.participant_count} recorded
                            </span>
                            <span>
                              <FileText size={12} aria-hidden="true" />
                              {r.transcript_entries} lines
                            </span>
                          </div>
                        </div>

                        <div className="anv-court-session-actions">
                          <Button
                            label={concluded ? "View Record" : "Open Courtroom"}
                            size="sm"
                            variant={concluded ? "secondary" : "primary"}
                            icon={<Icon icon={ExternalLink} size="xsm" />}
                            onClick={() => openLocalCourtroom(r.room_id)}
                          />
                          <Button
                            label={copyOk ? "Copied" : copyFail ? "Copy failed" : "Copy Invite"}
                            size="sm"
                            variant="secondary"
                            icon={<Icon icon={copyOk ? Check : Copy} size="xsm" />}
                            onClick={() => void handleCopyInvite(r.room_id)}
                          />

                          <Popover
                            label={`More actions for room ${r.room_id}`}
                            placement="below"
                            alignment="end"
                            width={220}
                            padding={2}
                            content={
                              <div className="anv-court-menu">
                                <a
                                  href={`${transcriptBaseUrl}/api/court/rooms/${encodeURIComponent(r.room_id)}/transcript`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="anv-court-menu-item"
                                >
                                  <Download size={14} aria-hidden="true" />
                                  <span>Download Transcript (.md)</span>
                                </a>
                                <a
                                  href={`${transcriptBaseUrl}/api/court/rooms/${encodeURIComponent(r.room_id)}/transcript.pdf`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="anv-court-menu-item"
                                >
                                  <FileText size={14} aria-hidden="true" />
                                  <span>Download Transcript (PDF)</span>
                                </a>
                                <button
                                  type="button"
                                  className="anv-court-menu-item"
                                  data-destructive="true"
                                  onClick={() => setRoomToDelete(r)}
                                >
                                  <Trash2 size={14} aria-hidden="true" />
                                  <span>Delete session</span>
                                </button>
                              </div>
                            }
                          >
                            <IconButton
                              label={`More actions for room ${r.room_id}`}
                              tooltip="More actions"
                              variant="ghost"
                              size="sm"
                              icon={<Icon icon={MoreHorizontal} size="sm" />}
                            />
                          </Popover>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </VStack>
          </Card>
        </div>
      </div>

      <AlertDialog
        isOpen={roomToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setRoomToDelete(null);
        }}
        title="Delete courtroom session?"
        description={
          roomToDelete
            ? `This permanently deletes room ${roomToDelete.room_id} (${roomToDelete.case_title || "Untitled"}) and its recorded audio transcripts. This action cannot be undone.`
            : ""
        }
        actionLabel="Delete session"
        onAction={confirmDeleteRoom}
        isActionLoading={isDeleting}
      />
    </section>
  );
}
