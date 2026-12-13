import { useMemo, useState } from "react";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { VStack, HStack } from "@astryxdesign/core/Stack";
import { Section } from "@astryxdesign/core/Section";
import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Selector } from "@astryxdesign/core/Selector";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Table } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import {
  FileDown,
  FileSearch,
  FolderOpen,
  FolderPlus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type { CaseDetail, CaseDocumentDetail } from "../types";
import { cleanFileTitle, priorityBadgeVariant } from "../api";
import { DocketHairlineFigure } from "./AnavayaMark";

const DOC_TYPE_OPTIONS = [
  { value: "FIR", label: "FIR" },
  { value: "Police Report", label: "Police Report" },
  { value: "Medical", label: "Medical Record" },
  { value: "Statement", label: "Witness / Party Statement" },
  { value: "Other", label: "Other Evidence" },
];

export interface CaseWorkspaceTabProps {
  activeCase: CaseDetail | null;
  isLoadingCase: boolean;
  offlineMode: boolean;
  isBusy: boolean;
  busyStage?: string | undefined;
  busyPercent?: number | undefined;
  onOpenNewCase: () => void;
  onQuickUploadSingle: (file: File) => Promise<void>;
  onUploadEvidence: (files: File[], docType: string) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onAnalyzeCase: () => Promise<void>;
  onDeleteCase: () => Promise<void>;
  onInspectDocument: (doc: CaseDocumentDetail) => void;
  onOpenAnalysisTab: () => void;
}

export function CaseWorkspaceTab(props: CaseWorkspaceTabProps) {
  const [docToDelete, setDocToDelete] = useState<CaseDocumentDetail | null>(null);
  const [confirmDeleteCase, setConfirmDeleteCase] = useState(false);

  return (
    <>
      <CaseWorkspaceInner
        {...props}
        onRequestDeleteDoc={setDocToDelete}
        onRequestDeleteCase={() => setConfirmDeleteCase(true)}
      />
      <AlertDialog
        isOpen={docToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setDocToDelete(null);
        }}
        title="Remove document from case?"
        description={`Removes ${docToDelete?.filename || "this document"} from ${props.activeCase?.case_id || "the case"}. Re-analyze afterward to refresh the whole-case verdict.`}
        actionLabel="Remove document"
        onAction={async () => {
          if (!docToDelete) return;
          const id = docToDelete.doc_id;
          setDocToDelete(null);
          await props.onDeleteDocument(id);
        }}
      />
      <AlertDialog
        isOpen={confirmDeleteCase}
        onOpenChange={setConfirmDeleteCase}
        title="Delete entire case?"
        description={`Deletes ${props.activeCase?.title || props.activeCase?.case_id || "this case"} and all uploaded evidence files permanently.`}
        actionLabel="Delete case"
        onAction={async () => {
          setConfirmDeleteCase(false);
          await props.onDeleteCase();
        }}
      />
    </>
  );
}

function CaseWorkspaceInner(
  props: CaseWorkspaceTabProps & {
    onRequestDeleteDoc: (doc: CaseDocumentDetail) => void;
    onRequestDeleteCase: () => void;
  }
) {
  const {
    activeCase,
    isLoadingCase,
    offlineMode,
    isBusy,
    busyStage,
    busyPercent = 0,
    onOpenNewCase,
    onQuickUploadSingle,
    onUploadEvidence,
    onAnalyzeCase,
    onInspectDocument,
    onOpenAnalysisTab,
    onRequestDeleteDoc,
    onRequestDeleteCase,
  } = props;

  const isWide = useMediaQuery("(min-width: 960px)");
  const isPhone = useMediaQuery("(max-width: 719px)");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [docType, setDocType] = useState<string>("Other");
  const [quickSingleFile, setQuickSingleFile] = useState<File | null>(null);

  const analysedCount = useMemo(
    () => (activeCase?.documents || []).filter((d) => Boolean(d.priority)).length,
    [activeCase]
  );

  const totalCount = activeCase?.documents?.length || 0;
  const effectivePriority =
    activeCase?.case_level?.priority || activeCase?.aggregate_priority || null;

  async function handleUploadSelected() {
    if (!pendingFiles.length) return;
    await onUploadEvidence(pendingFiles, docType);
    setPendingFiles([]);
  }

  function documentActions(doc: CaseDocumentDetail) {
    return (
        <HStack gap={1} vAlign="center">
          {doc.priority && !offlineMode ? (
            <IconButton
              label="Download document PDF report"
              tooltip="Download document PDF"
              variant="ghost"
              size={isPhone ? "md" : "sm"}
              icon={<Icon icon={FileDown} size="xsm" />}
              href={`/api/cases/${encodeURIComponent(doc.filename)}/report.pdf`}
              target="_blank"
            />
          ) : null}
          {!offlineMode ? (
            <IconButton
              label="Remove document"
              tooltip="Remove from case"
              variant="ghost"
              size={isPhone ? "md" : "sm"}
              icon={<Icon icon={Trash2} size="xsm" />}
              onClick={() => onRequestDeleteDoc(doc)}
            />
          ) : null}
        </HStack>
      );
  }

  const allColumns: TableColumn<CaseDocumentDetail>[] = [
    {
      key: "filename",
      header: "Document",
      renderCell: (doc) => {
        const displayName = cleanFileTitle(doc.filename) || doc.filename;
        return (
          <button
            type="button"
            title={doc.filename}
            className="anv-exhibit-btn anv-doc-link"
            onClick={() => onInspectDocument(doc)}
          >
            <FileSearch size={15} aria-hidden="true" style={{ flex: "none" }} />
            <span className="anv-doc-filename">{displayName}</span>
          </button>
        );
      },
    },
    {
      key: "doc_type",
      header: "Type",
      renderCell: (doc) => <Badge label={doc.doc_type || "Other"} variant="neutral" />,
    },
    {
      key: "uploaded_at",
      header: "Added",
      renderCell: (doc) => (
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleDateString() : "—"}
        </Text>
      ),
    },
    {
      key: "priority",
      header: "Doc Triage",
      renderCell: (doc) => (
        <Badge
          label={doc.priority || "Pending"}
          variant={priorityBadgeVariant(doc.priority)}
        />
      ),
    },
    {
      key: "actions",
      header: "Actions",
      renderCell: documentActions,
    },
  ];

  const columns = isWide
    ? allColumns
    : allColumns.filter((c) => c.key !== "doc_type" && c.key !== "uploaded_at");

  if (!activeCase && !isLoadingCase) {
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent padding={6}>
            <Section maxWidth={640} padding={6}>
              <VStack gap={5} hAlign="center">
                <DocketHairlineFigure />
                <VStack gap={2} hAlign="center">
                  <Heading level={2} accessibilityLevel={2} justify="center">
                    Select or open a judicial docket
                  </Heading>
                  <Text color="secondary" justify="center">
                    Select an existing case to explore its evidence and priority. Choose Create New Case to start your own, or open the Courtroom tab to join a trial.
                  </Text>
                </VStack>

                <Button
                  label="Create New Case"
                  variant="primary"
                  icon={<Icon icon={FolderPlus} size="sm" />}
                  onClick={onOpenNewCase}
                  isDisabled={offlineMode}
                />

                {!offlineMode ? (
                  <Card padding={4} width="100%">
                    <VStack gap={3}>
                      <Heading level={5} accessibilityLevel={3}>
                        Quick Single-Document Triage
                      </Heading>
                      <FileInput
                        label="Upload FIR, complaint, or order"
                        description="Extracts facts via local LLM/rules and runs the CART Decision Tree."
                        mode="dropzone"
                        accept=".pdf,.jpg,.jpeg,.png,.webp"
                        value={quickSingleFile}
                        onChange={(file) => {
                          const f = Array.isArray(file) ? file[0] || null : file;
                          setQuickSingleFile(f);
                        }}
                      />
                      <Button
                        label={isBusy ? "Running pipeline…" : "Upload & Triage"}
                        variant="secondary"
                        isDisabled={!quickSingleFile || isBusy}
                        isLoading={isBusy}
                        icon={<Icon icon={Upload} size="sm" />}
                        onClick={async () => {
                          if (!quickSingleFile) return;
                          const target = quickSingleFile;
                          setQuickSingleFile(null);
                          await onQuickUploadSingle(target);
                        }}
                      />
                      {isBusy && busyStage ? (
                        <ProgressBar label={busyStage} value={busyPercent} hasValueLabel />
                      ) : null}
                    </VStack>
                  </Card>
                ) : null}
              </VStack>
            </Section>
          </LayoutContent>
        }
      />
    );
  }

  const sidePanelBody = activeCase ? (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={4} accessibilityLevel={3}>
          Add Evidence
        </Heading>
        <Text type="supporting" color="secondary">
          Attach exhibits to include them in the merged whole-case Decision Tree evaluation.
        </Text>
      </VStack>

      <Selector
        label="Document type"
        options={DOC_TYPE_OPTIONS}
        value={docType}
        onChange={(v) => setDocType(v || "Other")}
        isDisabled={offlineMode || isBusy}
      />

      <FileInput
        label="Evidence files"
        description="PDF, JPG, PNG, or WEBP"
        mode="dropzone"
        accept=".pdf,.jpg,.jpeg,.png,.webp"
        isMultiple
        isDisabled={offlineMode || isBusy}
        value={pendingFiles}
        onChange={(files) => {
          if (!files) setPendingFiles([]);
          else setPendingFiles(Array.isArray(files) ? files : [files]);
        }}
      />

      <Button
        label={
          pendingFiles.length > 0
            ? `Upload ${pendingFiles.length} file${pendingFiles.length > 1 ? "s" : ""}`
            : "Select files to upload"
        }
        variant="secondary"
        icon={<Icon icon={Upload} size="sm" />}
        isDisabled={offlineMode || isBusy || pendingFiles.length === 0}
        isLoading={isBusy}
        onClick={() => void handleUploadSelected()}
      />

      <Divider />

      <VStack gap={2}>
        <Heading level={5} accessibilityLevel={4}>
          Deterministic Triage
        </Heading>
        <Text type="supporting" color="secondary">
          After adding evidence, run the analysis. Open the Analysis tab to see which facts contributed to the case priority.
        </Text>
        <Button
          label="Analyze All Documents"
          variant="primary"
          icon={<Icon icon={Sparkles} size="sm" />}
          isDisabled={offlineMode || isBusy || totalCount === 0}
          isLoading={isBusy}
          onClick={() => void onAnalyzeCase()}
        />
        {activeCase.case_level?.priority && !offlineMode ? (
          <Button
            label="Whole-Case PDF Dossier"
            variant="secondary"
            icon={<Icon icon={FileDown} size="sm" />}
            href={`/api/cases/${encodeURIComponent(activeCase.case_id)}/case-report.pdf`}
            target="_blank"
          />
        ) : null}
      </VStack>

      {!offlineMode ? (
        <>
          <Divider />
          <Button
            label="Delete Case"
            variant="destructive"
            icon={<Icon icon={Trash2} size="sm" />}
            isDisabled={isBusy}
            onClick={onRequestDeleteCase}
          />
        </>
      ) : null}
    </VStack>
  ) : null;

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={isWide ? 6 : 4}>
          <VStack key={activeCase?.case_id || "empty"} gap={5} className="ms-tab-stage">
            {isLoadingCase ? (
              <VStack gap={4}>
                <Skeleton width="100%" height={92} radius={3} index={0} />
                <Skeleton width="100%" height={260} radius={3} index={1} />
              </VStack>
            ) : activeCase ? (
              <>
                {isBusy && busyStage ? (
                  <Banner
                    status="info"
                    title="Triage pipeline active"
                    description={busyStage}
                  >
                    <ProgressBar
                      label="Pipeline progress"
                      value={busyPercent}
                      hasValueLabel
                    />
                  </Banner>
                ) : null}

                {activeCase.case_level?.priority_justification && isPhone ? (
                  <details className="anv-mobile-assessment">
                    <summary>Priority assessment: {effectivePriority || "Pending"}</summary>
                    <p>{activeCase.case_level.priority_justification}</p>
                    <Button label="Open Analysis" variant="secondary" size="md" onClick={onOpenAnalysisTab} />
                  </details>
                ) : activeCase.case_level?.priority_justification ? (
                  <Banner
                    status={
                      String(effectivePriority || "").toLowerCase() === "high"
                        ? "warning"
                        : "info"
                    }
                    title={`Priority assessment: ${effectivePriority || "Pending"} Priority`}
                    description={activeCase.case_level.priority_justification}
                    endContent={
                      <Button
                        label="Open Analysis"
                        variant="secondary"
                        size="sm"
                        onClick={onOpenAnalysisTab}
                      />
                    }
                  />
                ) : null}

                <Card padding={isPhone ? 3 : 5}>
                  <VStack gap={3}>
                    <VStack gap={1}>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Icon icon={FolderOpen} size="sm" color="accent" />
                        <Heading level={4} accessibilityLevel={3}>
                          Documents &amp; Evidence
                        </Heading>
                        <Badge
                          label={`${analysedCount}/${totalCount} analysed`}
                          variant={
                            analysedCount === totalCount && totalCount > 0 ? "success" : "neutral"
                          }
                        />
                      </HStack>
                      <Text type="supporting" color="secondary">
                        Select any document row to inspect its evidence-level rights and extracted signals.
                      </Text>
                    </VStack>

                    {totalCount === 0 ? (
                      <div className="anv-empty-well">
                        <VStack gap={1}>
                          <Heading level={5} accessibilityLevel={4}>
                            No evidence uploaded yet
                          </Heading>
                          <Text type="supporting" color="secondary">
                            Upload FIRs, police reports, medical certificates, or statements to analyse this case.
                          </Text>
                        </VStack>
                      </div>
                    ) : isPhone ? (
                      <ul className="anv-mobile-evidence" aria-label="Case evidence">
                        {activeCase.documents.map((doc) => (
                          <li key={doc.doc_id}>
                            <button type="button" className="anv-mobile-document" onClick={() => onInspectDocument(doc)}>
                              <FileSearch size={20} aria-hidden="true" />
                              <span>{cleanFileTitle(doc.filename) || doc.filename}</span>
                            </button>
                            <div className="anv-mobile-evidence-meta">
                              <span>{doc.doc_type || "Other evidence"}{doc.uploaded_at ? ` · ${new Date(doc.uploaded_at).toLocaleDateString()}` : ""}</span>
                              <Badge label={doc.priority || "Pending"} variant={priorityBadgeVariant(doc.priority)} />
                            </div>
                            <div className="anv-mobile-evidence-actions">{documentActions(doc)}</div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Table<CaseDocumentDetail>
                        data={activeCase.documents}
                        columns={columns}
                        idKey="doc_id"
                        density="compact"
                        dividers="rows"
                        hasHover
                      />
                    )}
                  </VStack>
                </Card>

                {!isWide && sidePanelBody ? (
                  <Card padding={isPhone ? 3 : 5}>{sidePanelBody}</Card>
                ) : null}
              </>
            ) : null}
          </VStack>
        </LayoutContent>
      }
      end={
        activeCase && isWide ? (
          <LayoutPanel width={330} hasDivider padding={5} isScrollable label="Evidence Upload & Actions">
            {sidePanelBody}
          </LayoutPanel>
        ) : undefined
      }
    />
  );
}
