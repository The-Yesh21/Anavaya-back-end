import { useMemo, useState } from "react";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Table } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useToast } from "@astryxdesign/core/Toast";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Gavel,
  Link2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { CourtroomSession, RegistryCase, SystemStatusInfo } from "../types";
import {
  buildInviteUrl,
  courtroomRoomHref,
  createCourtroomSession,
  deleteCourtroomSession,
} from "../api";
import { GpuLinkForm } from "./GpuLinkForm";

interface CourtroomTabProps {
  cases: RegistryCase[];
  sessions: CourtroomSession[];
  isLoading: boolean;
  onRefresh: () => Promise<void>;
  systemStatus?: SystemStatusInfo | undefined;
  onStatusUpdated?: ((next: SystemStatusInfo) => void) | undefined;
}

export function CourtroomTab({
  cases,
  sessions,
  isLoading,
  onRefresh,
  systemStatus,
  onStatusUpdated,
}: CourtroomTabProps) {
  const showToast = useToast();
  const isWide = useMediaQuery("(min-width: 960px)");
  const [linkedCaseId, setLinkedCaseId] = useState<string>("");
  const [trialTitle, setTrialTitle] = useState("");
  const [hostName, setHostName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [createdRoom, setCreatedRoom] = useState<CourtroomSession | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [roomToDelete, setRoomToDelete] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const caseOptions = useMemo(
    () => [
      { value: "", label: "No linked case — free-form trial" },
      ...cases.map((c) => ({
        value: c.case_id,
        label: `${c.case_id} — ${c.title || c.case_id}`,
      })),
    ],
    [cases]
  );

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!hostName.trim()) {
      showToast({
        body: "Enter the host or judge name to open a courtroom session.",
        type: "error",
        uniqueID: "courtroom-missing-host",
      });
      return;
    }
    setIsCreating(true);
    try {
      const room = await createCourtroomSession({
        case_title: trialTitle.trim(),
        created_by: hostName.trim(),
        case_id: linkedCaseId,
      });
      setCreatedRoom(room);
      setTrialTitle("");
      await onRefresh();
      showToast({
        body: `Courtroom ${room.room_id} opened.`,
        uniqueID: "courtroom-created",
      });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Failed to create courtroom",
        type: "error",
        uniqueID: "courtroom-create-error",
      });
    } finally {
      setIsCreating(false);
    }
  }

  async function handleCopyInvite(roomId: string) {
    const url = await buildInviteUrl(roomId, systemStatus?.courtroomUrl);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard blocked in non-HTTPS contexts; still surface the URL in toast.
    }
    setCopiedId(roomId);
    showToast({
      body: `Invite URL copied: ${url}`,
      uniqueID: `invite-${roomId}`,
    });
    setTimeout(() => setCopiedId((prev) => (prev === roomId ? null : prev)), 2500);
  }

  async function confirmDeleteRoom() {
    if (!roomToDelete) return;
    setIsDeleting(true);
    try {
      await deleteCourtroomSession(roomToDelete);
      await onRefresh();
      showToast({
        body: `Session ${roomToDelete} removed.`,
        uniqueID: `deleted-room-${roomToDelete}`,
      });
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : "Failed to delete room",
        type: "error",
        uniqueID: "delete-room-error",
      });
    } finally {
      setIsDeleting(false);
      setRoomToDelete(null);
    }
  }

  const columns: TableColumn<CourtroomSession>[] = [
    {
      key: "case_title",
      header: "Trial Session",
      renderCell: (r) => (
        <VStack gap={0.5}>
          <Text weight="medium" maxLines={1}>
            {r.case_title || r.room_id}
          </Text>
          <Text type="supporting" color="secondary" hasTabularNumbers>
            {r.case_id ? `${r.room_id} · ${r.case_id}` : r.room_id}
          </Text>
        </VStack>
      ),
    },
    {
      key: "phase",
      header: "Phase",
      renderCell: (r) => (
        <Badge
          label={r.phase || "Opening"}
          variant={r.phase === "Concluded" ? "neutral" : "warning"}
        />
      ),
    },
    {
      key: "participant_count",
      header: "Participants",
      renderCell: (r) => (
        <Text hasTabularNumbers>
          {r.participant_count} joined · {r.transcript_entries} lines
        </Text>
      ),
    },
    {
      key: "created_at",
      header: "Opened",
      renderCell: (r) => (
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {r.created_at ? new Date(r.created_at).toLocaleDateString() : "—"}
        </Text>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      renderCell: (r) => (
        <HStack gap={1} vAlign="center">
          <IconButton
            label="Open live trial room"
            tooltip="Open trial room"
            variant="secondary"
            size="sm"
            icon={<Icon icon={ExternalLink} size="xsm" />}
            href={courtroomRoomHref(r.room_id, systemStatus?.courtroomUrl)}
            target="_blank"
            rel="noopener noreferrer"
          />
          <IconButton
            label="Copy invite link"
            tooltip="Copy LAN invite link"
            variant="ghost"
            size="sm"
            icon={<Icon icon={copiedId === r.room_id ? Check : Copy} size="xsm" />}
            onClick={() => handleCopyInvite(r.room_id)}
          />
          <IconButton
            label="Download transcript"
            tooltip="Download session transcript"
            variant="ghost"
            size="sm"
            icon={<Icon icon={Download} size="xsm" />}
            href={`/api/court/rooms/${encodeURIComponent(r.room_id)}/transcript`}
            target="_blank"
          />
          <IconButton
            label="Delete trial session"
            tooltip="Delete session"
            variant="ghost"
            size="sm"
            icon={<Icon icon={Trash2} size="xsm" />}
            onClick={() => setRoomToDelete(r.room_id)}
          />
        </HStack>
      ),
    },
  ];

  const createRoomForm = (
    <form onSubmit={handleCreateRoom}>
      <VStack gap={4}>
        <Card padding={0}>
          <div className="relative flex h-28 w-full items-center justify-center overflow-hidden bg-muted">
            <svg
              viewBox="0 0 360 112"
              width="360"
              height="112"
              fill="none"
              aria-hidden="true"
              className="ms-mark-draw ms-media-settle h-full w-full"
            >
              {/* Judicial pediment & classical courthouse colonnade */}
              <path
                pathLength={100}
                d="M72 36 L180 14 L288 36 Z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeOpacity="0.45"
              />
              <path
                pathLength={100}
                d="M84 42 H276 M84 86 H276"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeOpacity="0.45"
              />
              <path
                pathLength={100}
                d="M104 42 V86 M136 42 V86 M180 42 V86 M224 42 V86 M256 42 V86"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeOpacity="0.32"
              />
              {/* Accent gavel & live hearing acoustic arc */}
              <path
                pathLength={100}
                d="M168 25 A12 12 0 0 1 192 25"
                stroke="var(--color-accent)"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                pathLength={100}
                d="M34 58 Q48 44 62 58 T90 58 M270 58 Q284 44 298 58 T326 58"
                stroke="var(--color-accent)"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeOpacity="0.6"
              />
            </svg>
          </div>
          <VStack gap={1} padding={4}>
            <HStack gap={2} vAlign="center">
              <Icon icon={Gavel} size="sm" color="accent" />
              <Heading level={4} accessibilityLevel={3}>
                Open a New Trial
              </Heading>
            </HStack>
            <Text type="supporting" color="secondary">
              Open a live session from the list, or create a room and share its invite link. Each participant chooses a role when they join.
            </Text>
          </VStack>
        </Card>

        <Selector
          label="Linked case file (optional)"
          options={caseOptions}
          value={linkedCaseId}
          onChange={(v) => setLinkedCaseId(v ?? "")}
        />

        <TextInput
          label="Trial title"
          placeholder="e.g. State vs. Accused — Evidentiary Hearing"
          value={trialTitle}
          onChange={setTrialTitle}
        />

        <TextInput
          label="Your name (Host / Judge)"
          placeholder="e.g. Justice Rao"
          value={hostName}
          onChange={setHostName}
          isRequired
        />

        <Button
          type="submit"
          label={isCreating ? "Creating courtroom…" : "Create Courtroom"}
          variant="primary"
          icon={<Icon icon={Gavel} size="sm" />}
          isLoading={isCreating}
        />

        {systemStatus && onStatusUpdated ? (
          <Card padding={4}>
            <Collapsible
              defaultIsOpen={false}
              trigger={
                <HStack gap={2} vAlign="center">
                  <Icon icon={Link2} size="sm" color="accent" />
                  <Text weight="semibold">GPU Courtroom Server Link</Text>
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
              </VStack>
            </Collapsible>
          </Card>
        ) : null}

        {createdRoom ? (
          <Banner
            status="success"
            title={`Room ${createdRoom.room_id} ready`}
            description={`Use Open Trial to enter ${createdRoom.case_title || "the courtroom"}. Use Copy Invite to bring someone else into this room.`}
            endContent={
              <HStack gap={2}>
                <Button
                  label="Open Trial"
                  size="sm"
                  variant="primary"
                  href={courtroomRoomHref(createdRoom.room_id, systemStatus?.courtroomUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                />
                <Button
                  label="Copy Invite"
                  size="sm"
                  variant="secondary"
                  onClick={() => handleCopyInvite(createdRoom.room_id)}
                />
              </HStack>
            }
          />
        ) : null}
      </VStack>
    </form>
  );

  return (
    <Layout
      height="fill"
      start={
        isWide ? (
          <LayoutPanel width={350} hasDivider padding={5} isScrollable label="Open Trial Form">
            {createRoomForm}
          </LayoutPanel>
        ) : undefined
      }
      content={
        <LayoutContent padding={isWide ? 6 : 4}>
          <VStack gap={5}>
            {!isWide ? (
              <Card padding={4}>{createRoomForm}</Card>
            ) : null}

            <Card padding={5}>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center">
                  <HStack gap={2} vAlign="center">
                    <Heading level={4} accessibilityLevel={3}>
                      Courtroom Sessions
                    </Heading>
                    <Badge label={`${sessions.length}`} variant="neutral" />
                  </HStack>
                  <IconButton
                    label="Refresh sessions"
                    tooltip="Refresh sessions"
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={RefreshCw} size="sm" />}
                    onClick={() => void onRefresh()}
                  />
                </HStack>

                {isLoading ? (
                  <VStack gap={2}>
                    <Skeleton width="100%" height={44} radius={2} index={0} />
                    <Skeleton width="100%" height={44} radius={2} index={1} />
                  </VStack>
                ) : sessions.length === 0 ? (
                  <div className="anv-empty-well">
                    <VStack gap={1}>
                      <Heading level={5} accessibilityLevel={4}>
                        No Active Trials
                      </Heading>
                      <Text type="supporting" color="secondary">
                        Create a courtroom session to generate a shareable trial room and invite link.
                      </Text>
                    </VStack>
                  </div>
                ) : (
                  <Table<CourtroomSession>
                    data={sessions}
                    columns={columns}
                    idKey="room_id"
                    density="compact"
                    dividers="rows"
                    hasHover
                  />
                )}
              </VStack>
            </Card>
          </VStack>

          <AlertDialog
            isOpen={roomToDelete !== null}
            onOpenChange={(open) => {
              if (!open) setRoomToDelete(null);
            }}
            title="Delete courtroom session?"
            description={`This permanently deletes room ${roomToDelete || ""} and its recorded audio transcripts.`}
            actionLabel="Delete session"
            onAction={confirmDeleteRoom}
            isActionLoading={isDeleting}
          />
        </LayoutContent>
      }
    />
  );
}
