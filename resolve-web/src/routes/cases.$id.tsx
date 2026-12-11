import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import {
  DangerButton,
  Field,
  GhostButton,
  Modal,
  PrimaryButton,
  Select,
  Tag,
  TextArea,
  TextInput,
} from "@/components/bits";
import {
  formatBytes,
  statusLabel,
  timeAgo,
  useResolve,
  type ApprovalRequest,
  type CaseRecord,
  type TaskRecord,
  type WorkflowNode,
} from "@/lib/resolve-store";
import { FileUpload } from "@/components/files/FileUpload";
import { FileAttachmentList } from "@/components/files/FileAttachmentList";
import { FilePreview } from "@/components/files/FilePreview";
import { useFileAttachments } from "@/hooks/useFileAttachments";
import { toStoredFileMetadata, type StoredFileMetadata } from "@/types/file.types";
import { useAuthorization } from "@/auth/context/AuthContext";
import { newIdempotencyKey } from "@/services/backendApi";
import { getCaseAuditTimeline } from "@/services/auditApi";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/cases/$id")({
  head: () => ({
    meta: [
      { title: "Case detail — Resolve" },
      { name: "description", content: "View and progress an operational case." },
    ],
  }),
  component: CaseDetail,
});

// ---------------------------------------------------------------------------
// Tone helpers
// ---------------------------------------------------------------------------

const toneForStatus = (s: CaseRecord["status"]) => {
  switch (s) {
    case "open":
      return "primary";
    case "in_review":
      return "warn";
    case "blocked":
      return "danger";
    case "resolved":
      return "success";
    default:
      return "muted";
  }
};

const toneForPriority = (p: CaseRecord["priority"]) => {
  switch (p) {
    case "high":
      return "danger";
    case "medium":
      return "warn";
    case "low":
      return "muted";
    default:
      return "muted";
  }
};

function CaseTasksPanel({
  tasks,
  currentUserId,
  canCompleteTasks,
  onComplete,
}: {
  tasks: TaskRecord[];
  currentUserId?: string;
  canCompleteTasks: boolean;
  onComplete: (taskId: string) => void;
}) {
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface px-4 py-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Case tasks</h3>
        <span className="font-mono text-[10px] text-muted">{tasks.length}</span>
      </div>
      {tasks.length === 0 ? (
        <p className="text-sm text-muted">No tasks have been added to this case.</p>
      ) : (
        <ul className="space-y-2">
          {tasks.map((task) => (
            <li key={task.id} className="rounded-lg border border-border px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {task.assigneeUserId === currentUserId &&
                  canCompleteTasks &&
                  task.status !== "completed" && (
                    <input
                      type="checkbox"
                      aria-label={`Mark ${task.title} complete`}
                      checked={false}
                      onChange={() => onComplete(task.id)}
                      className="h-4 w-4 cursor-pointer accent-primary"
                    />
                  )}
                <span className="text-sm font-medium">{task.title}</span>
                <Tag
                  tone={
                    task.status === "completed"
                      ? "success"
                      : task.status === "in_progress"
                        ? "primary"
                        : task.status === "cancelled"
                          ? "danger"
                          : "muted"
                  }
                >
                  {task.status.replace("_", " ")}
                </Tag>
                {task.requiredForStage && <Tag tone="warn">Required for stage completion</Tag>}
              </div>
              {task.description && <p className="mt-1 text-xs text-muted">{task.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

// ---------------------------------------------------------------------------
// Checklist tree (existing component, unchanged)
// ---------------------------------------------------------------------------

function ChecklistTree({
  nodes,
  parentId,
  depth,
  caseRecord,
  toggleableNodeIds,
  onToggle,
}: {
  nodes: WorkflowNode[];
  parentId: string | null;
  depth: number;
  caseRecord: CaseRecord;
  toggleableNodeIds: Set<string>;
  onToggle: (nodeId: string) => void;
}) {
  const children = nodes.filter((n) => n.parentId === parentId);
  if (children.length === 0) return null;
  return (
    <div
      className={`space-y-1 py-1 ${depth > 0 ? "ml-4 pl-4 border-l border-dashed border-border" : "ml-4 pl-4 border-l border-border"}`}
    >
      {children.map((n) => {
        const isDone = caseRecord.completed.includes(n.id);
        const canToggle = n.kind === "task" && toggleableNodeIds.has(n.id) && !isDone;
        return (
          <div key={n.id}>
            <button
              type="button"
              disabled={!canToggle}
              title={
                n.kind === "approval"
                  ? "Approval gates are managed from the Approvals section."
                  : !toggleableNodeIds.has(n.id)
                    ? "No active runtime task is linked to this workflow node."
                    : undefined
              }
              className={`group flex w-full items-center gap-2.5 p-1.5 -ml-1.5 rounded text-left transition-colors disabled:cursor-default disabled:opacity-100 ${canToggle ? "cursor-pointer hover:bg-foreground/5" : "cursor-default"}`}
              onClick={() => onToggle(n.id)}
            >
              {n.kind === "approval" ? (
                <span
                  className={`size-4 rounded grid place-items-center text-[9px] font-bold ring-1 shrink-0 ${isDone ? "bg-success/15 text-success ring-success/30" : "bg-warn/15 text-warn ring-warn/30"}`}
                >
                  {isDone ? "✓" : "A"}
                </span>
              ) : (
                <span
                  className={`size-4 rounded border flex items-center justify-center text-[10px] shrink-0 ${isDone ? "bg-primary border-primary text-primary-foreground" : "border-border bg-surface-solid"}`}
                >
                  {isDone ? "✓" : ""}
                </span>
              )}
              <span
                className={`text-sm select-none ${n.kind === "approval" ? "font-medium" : ""} ${isDone ? "text-muted line-through opacity-70" : ""}`}
              >
                {n.title}
              </span>
              <span className="text-[11px] font-mono text-muted select-none shrink-0">
                {n.kind === "approval" ? "gate" : "task"}
              </span>
            </button>
            <ChecklistTree
              nodes={nodes}
              parentId={n.id}
              depth={depth + 1}
              caseRecord={caseRecord}
              toggleableNodeIds={toggleableNodeIds}
              onToggle={onToggle}
            />
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab definitions
// ---------------------------------------------------------------------------

type TabKey = "overview" | "comments" | "audit" | "documents" | "approvals";

const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "comments", label: "Comments" },
  { key: "audit", label: "Audit" },
  { key: "documents", label: "Documents" },
  { key: "approvals", label: "Approvals" },
];

// ---------------------------------------------------------------------------
// Comments tab
// ---------------------------------------------------------------------------

function CommentsTab({ caseId }: { caseId: string }) {
  const { comments, addComment } = useResolve();
  const [body, setBody] = useState("");

  const caseComments = useMemo(
    () =>
      comments
        .filter((c) => c.caseId === caseId)
        .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)),
    [comments, caseId],
  );

  const submit = async () => {
    const text = body.trim();
    if (!text) return;
    try {
      await addComment(caseId, "", text);
      setBody("");
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to add comment.");
    }
  };

  const renderThread = (parentId: string | null, depth: number) => {
    const items = caseComments.filter((c) => c.parentId === parentId);
    if (items.length === 0) return null;
    return items.map((c) => (
      <div key={c.id} className={depth > 0 ? "ml-9 pl-3 border-l border-border" : ""}>
        <div className="flex gap-2.5 py-2">
          <span className="size-6 rounded-full bg-primary/10 text-primary grid place-items-center text-[10px] font-bold shrink-0">
            {initials(c.author)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{c.author}</span>
              <span className="text-[10px] font-mono text-muted">{timeAgo(c.createdAt)}</span>
              {c.isEdited && <span className="text-[10px] font-mono text-muted">(edited)</span>}
            </div>
            <p className="text-sm text-foreground/80 mt-0.5 whitespace-pre-wrap break-words">
              {c.body}
            </p>
          </div>
        </div>
        {renderThread(c.id, depth + 1)}
      </div>
    ));
  };

  return (
    <div
      className="rise rounded-xl bg-surface backdrop-blur-xl border border-border overflow-hidden"
      style={{ animationDelay: "120ms" }}
    >
      <div className="px-4 py-3 border-b border-border">
        <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">Discussion</p>
      </div>
      <div className="px-4 py-2 max-h-[460px] overflow-y-auto">
        {caseComments.length === 0 ? (
          <p className="text-sm text-muted text-center py-10">
            No comments yet. Start the conversation below.
          </p>
        ) : (
          renderThread(null, 0)
        )}
      </div>
      <div className="px-4 py-3 border-t border-border space-y-2">
        <TextArea
          value={body}
          placeholder="Add a comment…  (⌘/Ctrl + Enter to post)"
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex justify-end">
          <PrimaryButton onClick={submit} disabled={!body.trim()}>
            Comment
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Audit tab
// ---------------------------------------------------------------------------

function AuditTab({ caseId }: { caseId: string }) {
  const { users } = useResolve();
  const { accessToken } = useAuth();
  const [events, setEvents] = useState<ReturnType<typeof mapAuditRecord>[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!accessToken) {
      setLoadError("Your session has expired. Sign in again.");
      return;
    }
    const controller = new AbortController();
    if (page === 0) setEvents([]);
    setLoading(true);
    setLoadError(null);
    void getCaseAuditTimeline(
      caseId,
      { page, size: 50, sort: "timestamp,asc" },
      accessToken,
      controller.signal,
    )
      .then((response) => {
        const pageEvents = response.content.map((record) => mapAuditRecord(record, users));
        setEvents((current) => (page === 0 ? pageEvents : [...current, ...pageEvents]));
        setTotalPages(response.totalPages);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : "Unable to load case activity.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, caseId, page, reloadTick, users]);

  return (
    <div
      className="rise rounded-xl bg-surface backdrop-blur-xl border border-border overflow-hidden"
      style={{ animationDelay: "120ms" }}
    >
      <div className="px-4 py-3 border-b border-border">
        <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
          Audit Timeline
        </p>
      </div>
      <div className="px-4 py-4">
        {loading && page === 0 ? (
          <p className="text-sm text-muted text-center py-10">Loading case activity...</p>
        ) : loadError ? (
          <div className="text-center py-8">
            <p className="text-sm text-danger">{loadError}</p>
            <PrimaryButton className="mt-3" onClick={() => setReloadTick((value) => value + 1)}>
              Retry
            </PrimaryButton>
          </div>
        ) : events.length === 0 ? (
          <p className="text-sm text-muted text-center py-10">No activity recorded yet.</p>
        ) : (
          <div className="relative">
            <div className="absolute left-[11px] top-2 bottom-2 w-px bg-border" />
            <div className="space-y-4">
              {events.map((e) => (
                <div key={e.id} className="relative flex gap-3">
                  <span className="size-6 rounded-full bg-surface-solid border border-border text-muted grid place-items-center text-[10px] font-bold shrink-0 z-10">
                    {initials(e.actor)}
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{e.actor}</span>
                      <span className="text-sm text-foreground/80">{e.action}</span>
                    </div>
                    <p className="text-[11px] text-muted mt-0.5">{e.details}</p>
                    <p className="text-[10px] font-mono text-muted mt-0.5">
                      {timeAgo(e.timestamp)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {events.length > 0 && page + 1 < totalPages && (
          <div className="mt-5 flex justify-center">
            <PrimaryButton disabled={loading} onClick={() => setPage((current) => current + 1)}>
              {loading ? "Loading..." : "Load more activity"}
            </PrimaryButton>
          </div>
        )}
      </div>
    </div>
  );
}

function mapAuditRecord(
  record: {
    id: string;
    actorId: string | null;
    action: string;
    resourceType: string;
    resourceId: string;
    caseId: string | null;
    details: unknown;
    timestamp: string;
  },
  users: ReturnType<typeof useResolve>["users"],
) {
  return {
    id: record.id,
    caseId: record.caseId ?? "",
    actor: users.find((user) => user.id === record.actorId)?.name || record.actorId || "System",
    action: record.action,
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    details:
      typeof record.details === "string" ? record.details : JSON.stringify(record.details ?? ""),
    timestamp: record.timestamp,
  };
}

// ---------------------------------------------------------------------------
// Documents tab
// ---------------------------------------------------------------------------

function DocumentsTab({ caseId }: { caseId: string }) {
  const { documents, tasks, cases, workflows, attachmentRelationships, removeAttachment } =
    useResolve();
  const { canAccessCase, canPerformAction } = useAuthorization();
  const { upload } = useFileAttachments();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [processing, setProcessing] = useState(false);
  const [previewFile, setPreviewFile] = useState<StoredFileMetadata | null>(null);
  const [metadata, setMetadata] = useState<Record<string, StoredFileMetadata>>({});

  useEffect(() => {
    setMetadata(
      Object.fromEntries(
        documents.map((document) => [document.id, toStoredFileMetadata(document)]),
      ),
    );
  }, [documents]);

  const caseTaskIds = new Set(
    tasks.filter((task) => task.caseId === caseId).map((task) => task.id),
  );
  const documentIds = new Set(
    documents.filter((document) => document.caseId === caseId).map((document) => document.id),
  );
  const directRelationships = attachmentRelationships.filter(
    (relationship) => relationship.entityType === "case" && relationship.entityId === caseId,
  );
  const taskRelationships = attachmentRelationships.filter(
    (relationship) =>
      (relationship.entityType === "case_task" || relationship.entityType === "workflow_task") &&
      caseTaskIds.has(relationship.entityId),
  );
  const documentRelationships = attachmentRelationships.filter(
    (relationship) =>
      relationship.entityType === "document" && documentIds.has(relationship.entityId),
  );
  const caseRecord = useMemo(() => cases.find((item) => item.id === caseId), [cases, caseId]);
  const relatedWorkflow = caseRecord
    ? workflows.find((workflow) => workflow.id === caseRecord.workflowId)
    : undefined;
  const workflowNodeIds = new Set(
    relatedWorkflow?.stages.flatMap((stage) => stage.nodes.map((node) => node.id)) ?? [],
  );
  const workflowRelationshipMap = new Map<string, (typeof attachmentRelationships)[number]>();
  for (const relationship of attachmentRelationships) {
    if (relationship.entityType === "workflow" && relationship.entityId === relatedWorkflow?.id) {
      if (!workflowRelationshipMap.has(relationship.fileId)) {
        const description = relatedWorkflow
          ? `${relatedWorkflow.name} · Workflow document`
          : undefined;
        workflowRelationshipMap.set(relationship.fileId, {
          ...relationship,
          ...(description ? { description } : {}),
        });
      }
    }
    if (relationship.entityType === "workflow_task" && workflowNodeIds.has(relationship.entityId)) {
      if (!workflowRelationshipMap.has(relationship.fileId)) {
        const task = relatedWorkflow?.stages
          .flatMap((stage) => stage.nodes)
          .find((node) => node.id === relationship.entityId);
        const description = relatedWorkflow
          ? `${relatedWorkflow.name}${task ? ` · ${task.title}` : ""}`
          : undefined;
        workflowRelationshipMap.set(relationship.fileId, {
          ...relationship,
          ...(description ? { description } : {}),
        });
      }
    }
  }
  const workflowRelationships = [...workflowRelationshipMap.values()];

  const submitUpload = async () => {
    setProcessing(true);
    try {
      for (const file of selectedFiles) {
        await upload(file, "case", caseId);
      }
      setSelectedFiles([]);
      setUploadOpen(false);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setProcessing(false);
    }
  };

  return (
    <>
      <div className="rise rounded-xl bg-surface backdrop-blur-xl border border-border overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
            Supporting documents & attachments
          </p>
          {canAccessCase(caseId) && canPerformAction("documents.upload") && (
            <GhostButton onClick={() => setUploadOpen(true)} className="text-xs">
              + Upload
            </GhostButton>
          )}
        </div>
        <div className="space-y-4 p-4">
          <section>
            <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Uploaded directly to this case
            </p>
            <div className="overflow-hidden rounded-lg border border-border">
              <FileAttachmentList
                relationships={directRelationships}
                metadata={metadata}
                onRemove={(relationship) => {
                  if (!window.confirm("Remove this attachment from the case?")) return;
                  void removeAttachment(relationship.id).catch((error: unknown) =>
                    window.alert(
                      error instanceof Error ? error.message : "Unable to unlink document.",
                    ),
                  );
                }}
                onView={(fileId) => {
                  setPreviewFile(metadata[fileId] ?? null);
                }}
                emptyText="No files uploaded directly to this case."
              />
            </div>
          </section>
          <section>
            <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Files from case tasks
            </p>
            <div className="overflow-hidden rounded-lg border border-border">
              <FileAttachmentList
                relationships={taskRelationships}
                metadata={metadata}
                onRemove={(relationship) => {
                  if (!window.confirm("Remove this attachment from the task?")) return;
                  void removeAttachment(relationship.id).catch((error: unknown) =>
                    window.alert(
                      error instanceof Error ? error.message : "Unable to unlink document.",
                    ),
                  );
                }}
                onView={(fileId) => {
                  setPreviewFile(metadata[fileId] ?? null);
                }}
                emptyText="No task files associated with this case."
              />
            </div>
          </section>
          <section>
            <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Related Workflow Documents
            </p>
            <div className="overflow-hidden rounded-lg border border-border">
              <FileAttachmentList
                relationships={workflowRelationships}
                metadata={metadata}
                onView={(fileId) => {
                  setPreviewFile(metadata[fileId] ?? null);
                }}
                emptyText="No workflow documents associated with this case."
              />
            </div>
          </section>
          <section>
            <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Document records
            </p>
            <div className="overflow-hidden rounded-lg border border-border">
              <FileAttachmentList
                relationships={documentRelationships}
                metadata={metadata}
                onRemove={(relationship) => {
                  if (!window.confirm("Remove this document attachment?")) return;
                  void removeAttachment(relationship.id).catch((error: unknown) =>
                    window.alert(
                      error instanceof Error ? error.message : "Unable to unlink document.",
                    ),
                  );
                }}
                onView={(fileId) => {
                  setPreviewFile(metadata[fileId] ?? null);
                }}
                emptyText="No document records for this case."
              />
            </div>
          </section>
        </div>
      </div>

      <Modal
        open={uploadOpen}
        title="Add supporting documents"
        onClose={() => setUploadOpen(false)}
      >
        <Field label="Supporting files">
          <FileUpload files={selectedFiles} onChange={setSelectedFiles} disabled={processing} />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton onClick={() => setUploadOpen(false)} disabled={processing}>
            Cancel
          </GhostButton>
          <PrimaryButton
            onClick={() => void submitUpload()}
            disabled={selectedFiles.length === 0 || processing}
          >
            {processing ? "Uploading..." : "Upload"}
          </PrimaryButton>
        </div>
      </Modal>
      <Modal open={!!previewFile} title="File preview" onClose={() => setPreviewFile(null)}>
        <FilePreview file={previewFile} />
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Approvals tab
// ---------------------------------------------------------------------------

function ApprovalsTab({ caseId }: { caseId: string }) {
  const { approvals, documents, approveRequest, requestApprovalChanges, attachmentRelationships } =
    useResolve();
  const { canDecideApproval, canPerformAction } = useAuthorization();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [metadata, setMetadata] = useState<Record<string, StoredFileMetadata>>({});
  const [previewFile, setPreviewFile] = useState<StoredFileMetadata | null>(null);

  useEffect(() => {
    setMetadata(
      Object.fromEntries(
        documents.map((document) => [document.id, toStoredFileMetadata(document)]),
      ),
    );
  }, [documents]);

  const caseApprovals = useMemo(
    () =>
      approvals
        .filter((a) => a.caseId === caseId)
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)),
    [approvals, caseId],
  );

  const decide = async (a: ApprovalRequest, decision: "approved" | "changes_requested") => {
    if (
      !canDecideApproval(a.id) ||
      !canPerformAction(decision === "approved" ? "approvals.approve" : "approvals.reject")
    ) {
      window.alert("You are not assigned or authorized to decide this approval.");
      return;
    }
    const note = (notes[a.id] ?? "").trim();
    if (decision === "changes_requested" && !note) {
      window.alert("Add feedback describing the requested changes.");
      return;
    }
    try {
      if (decision === "approved") await approveRequest(a.id, note);
      else await requestApprovalChanges(a.id, note);
      setNotes((n) => ({ ...n, [a.id]: "" }));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to decide approval.");
    }
  };

  return (
    <>
      <div
        className="rise rounded-xl bg-surface backdrop-blur-xl border border-border overflow-hidden"
        style={{ animationDelay: "120ms" }}
      >
        <div className="px-4 py-3 border-b border-border">
          <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
            Approval Requests
          </p>
        </div>
        <div className="px-4 py-3 space-y-3">
          {caseApprovals.length === 0 ? (
            <p className="text-sm text-muted text-center py-10">
              No approval requests for this case.
            </p>
          ) : (
            caseApprovals.map((a) => {
              const tone =
                a.status === "approved" ? "success" : a.status === "rejected" ? "danger" : "warn";
              return (
                <div key={a.id} className="rounded-lg border border-border p-3 bg-surface-solid">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{a.reason}</span>
                    <Tag tone={tone}>{a.status}</Tag>
                  </div>
                  <div className="flex items-center gap-2 mt-1.5 text-[11px] font-mono text-muted flex-wrap">
                    <span>Requester: {a.requestedBy}</span>
                    <span className="text-muted/50">·</span>
                    <span>Approver: {a.approver}</span>
                    <span className="text-muted/50">·</span>
                    <span>{timeAgo(a.createdAt)}</span>
                  </div>
                  <section className="mt-3">
                    <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
                      Supporting Documents
                    </p>
                    <div className="overflow-hidden rounded-lg border border-border">
                      <FileAttachmentList
                        relationships={attachmentRelationships.filter(
                          (relationship) =>
                            relationship.entityType === "approval" &&
                            relationship.entityId === a.id,
                        )}
                        metadata={metadata}
                        onView={(fileId) => {
                          setPreviewFile(metadata[fileId] ?? null);
                        }}
                        emptyText="No supporting documents attached to this approval."
                      />
                    </div>
                  </section>
                  {(a.feedback?.length ?? 0) > 0 && (
                    <section className="mt-3">
                      <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
                        Requested changes
                      </p>
                      <div className="space-y-2">
                        {a.feedback?.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-sm"
                          >
                            <p>{item.feedbackText}</p>
                            <p className="mt-1 text-[11px] text-muted">{timeAgo(item.createdAt)}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {a.status === "pending" &&
                  canDecideApproval(a.id) &&
                  (canPerformAction("approvals.approve") ||
                    canPerformAction("approvals.reject")) ? (
                    <div className="mt-3 space-y-2">
                      <TextArea
                        value={notes[a.id] ?? ""}
                        placeholder="Decision notes, or feedback describing requested changes…"
                        onChange={(e) => setNotes((n) => ({ ...n, [a.id]: e.target.value }))}
                      />
                      <div className="flex gap-2">
                        {canDecideApproval(a.id) && canPerformAction("approvals.approve") && (
                          <PrimaryButton onClick={() => decide(a, "approved")}>
                            Approve
                          </PrimaryButton>
                        )}
                        {canDecideApproval(a.id) && canPerformAction("approvals.reject") && (
                          <GhostButton
                            className="text-primary"
                            disabled={!notes[a.id]?.trim()}
                            onClick={() => decide(a, "changes_requested")}
                          >
                            Request changes
                          </GhostButton>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 rounded-md bg-foreground/5 px-3 py-2">
                      <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
                        Decision notes
                      </p>
                      <p className="text-sm mt-1">{a.decisionNotes || "No notes provided."}</p>
                      {a.decidedAt && (
                        <p className="text-[10px] font-mono text-muted mt-1">
                          Decided {timeAgo(a.decidedAt)}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
      <Modal open={!!previewFile} title="File preview" onClose={() => setPreviewFile(null)}>
        <FilePreview file={previewFile} />
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Case detail
// ---------------------------------------------------------------------------

function CaseDetail() {
  const { id } = Route.useParams();
  const {
    workflows,
    cases,
    tasks,
    comments,
    documents,
    approvals,
    updateCase,
    createTask,
    completeTask,
    deleteCase,
    toggleNode,
    ready,
  } = useResolve();
  const { currentUser, canEditRecord, canPerformAction } = useAuthorization();
  const navigate = useNavigate();
  const caseRecord = cases.find((c) => c.id === id);
  const workflow = workflows.find((w) => w.id === caseRecord?.workflowId);

  const [editModal, setEditModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [stageAdvance, setStageAdvance] = useState<{ targetIndex: number } | null>(null);
  const [stageConviction, setStageConviction] = useState("");
  const [stageIdempotencyKey, setStageIdempotencyKey] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskPriority, setTaskPriority] = useState<"low" | "medium" | "high">("medium");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskRequiredForStage, setTaskRequiredForStage] = useState(false);
  const [creatingTask, setCreatingTask] = useState(false);

  const [form, setForm] = useState({
    title: "",
    summary: "",
    priority: "medium",
    owner: "",
  });

  if (!ready) return null;

  if (!caseRecord) {
    return (
      <Shell breadcrumb={<Crumb parts={["Cases", "Unknown"]} />}>
        <div className="px-6 py-10">
          <p className="text-sm font-medium">This case no longer exists.</p>
          <Link to="/cases" className="text-sm text-primary mt-2 inline-block">
            Back to cases
          </Link>
        </div>
      </Shell>
    );
  }

  const caseTasks = tasks.filter((task) => task.caseId === caseRecord.id);
  const currentStage = workflow?.stages[caseRecord.stageIndex];
  const canRequireStageCompletion = Boolean(caseRecord.workflowInstanceId && currentStage?.id);

  const openEdit = () => {
    setForm({
      title: caseRecord.title,
      summary: caseRecord.summary,
      priority: caseRecord.priority,
      owner: caseRecord.owner,
    });
    setEditModal(true);
  };

  const saveEdit = async () => {
    if (!form.title.trim()) return;
    if (!canEditRecord(caseRecord)) {
      window.alert("You do not have permission to edit this case.");
      return;
    }
    try {
      await updateCase(caseRecord.id, {
        title: form.title,
        summary: form.summary,
        priority: form.priority as CaseRecord["priority"],
        owner: form.owner,
      });
      setEditModal(false);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to update case.");
    }
  };

  const advanceStage = (dir: 1 | -1) => {
    if (!workflow) return;
    const newIdx = caseRecord.stageIndex + dir;
    if (newIdx < 0 || newIdx >= workflow.stages.length) return;

    if (dir !== 1) return;
    setStageConviction("");
    setStageIdempotencyKey(newIdempotencyKey());
    setStageAdvance({ targetIndex: newIdx });
  };

  const confirmStageAdvance = async () => {
    if (!workflow || !stageAdvance || !stageConviction.trim()) return;
    try {
      await updateCase(caseRecord.id, {
        stageIndex: stageAdvance.targetIndex,
        stageConviction: stageConviction.trim(),
        stageIdempotencyKey,
      });
      setStageAdvance(null);
      setStageConviction("");
      setStageIdempotencyKey("");
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to advance workflow.");
    }
  };

  const canCreateCaseTask = Boolean(
    currentUser &&
    caseRecord.createdBy?.toLowerCase() === currentUser.id.toLowerCase() &&
    canEditRecord(caseRecord) &&
    canPerformAction("case_tasks.create", caseRecord.organizationId),
  );
  const submitCaseTask = async () => {
    if (!canCreateCaseTask || !taskTitle.trim()) return;
    setCreatingTask(true);
    try {
      await createTask({
        caseId: caseRecord.id,
        title: taskTitle.trim(),
        description: taskDescription.trim(),
        status: "pending",
        priority: taskPriority,
        assignee: "",
        assigneeTeamId: null,
        dueDate: taskDueDate ? new Date(`${taskDueDate}T12:00:00`).toISOString() : null,
        requiredForStage: taskRequiredForStage,
        dependsOnTaskIds: [],
      });
      setAddTaskOpen(false);
      setTaskTitle("");
      setTaskDescription("");
      setTaskPriority("medium");
      setTaskDueDate("");
      setTaskRequiredForStage(false);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to add task to this case.");
    } finally {
      setCreatingTask(false);
    }
  };

  // Counts for tab badges
  const commentCount = comments.filter((c) => c.caseId === caseRecord.id).length;
  const docCount = documents.filter((d) => d.caseId === caseRecord.id).length;
  const pendingApprovals = approvals.filter(
    (a) => a.caseId === caseRecord.id && a.status === "pending",
  ).length;

  const countFor = (key: TabKey): number | null => {
    switch (key) {
      case "comments":
        return commentCount;
      case "audit":
        return null;
      case "documents":
        return docCount;
      case "approvals":
        return pendingApprovals;
      default:
        return null;
    }
  };

  return (
    <Shell
      breadcrumb={<Crumb parts={["Cases", caseRecord.ref]} />}
      actions={
        <>
          {canCreateCaseTask && (
            <PrimaryButton
              onClick={() => {
                setTaskTitle("");
                setTaskDescription("");
                setTaskPriority("medium");
                setTaskDueDate("");
                setTaskRequiredForStage(false);
                setAddTaskOpen(true);
              }}
            >
              + Add task
            </PrimaryButton>
          )}
          <Select
            value={caseRecord.status}
            disabled={!canEditRecord(caseRecord)}
            onChange={(e) =>
              void updateCase(caseRecord.id, {
                status: e.target.value as CaseRecord["status"],
              }).catch((error: unknown) =>
                window.alert(
                  error instanceof Error ? error.message : "Unable to update case status.",
                ),
              )
            }
            className="rounded-lg border border-border bg-white/70 px-2.5 py-1.5 text-sm outline-none"
          >
            <option value="open">Open</option>
            <option value="in_review">In Review</option>
            <option value="blocked">Blocked</option>
            <option value="resolved">Resolved</option>
          </Select>
          {canEditRecord(caseRecord) && <GhostButton onClick={openEdit}>Edit</GhostButton>}
          {canPerformAction("cases.delete", caseRecord.organizationId) &&
            canEditRecord(caseRecord) && (
              <DangerButton onClick={() => setConfirmDelete(true)}>Archive case</DangerButton>
            )}
        </>
      }
    >
      <div className="px-6 py-6 max-w-[1100px]">
        {/* Header / case info */}
        <div className="rise flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{caseRecord.title}</h1>
              <Tag tone={toneForStatus(caseRecord.status)}>{statusLabel[caseRecord.status]}</Tag>
            </div>
            <p className="text-sm text-muted mt-1 max-w-2xl">
              {caseRecord.summary || "No summary provided."}
            </p>
            <div className="flex items-center gap-3 mt-3">
              <div className="text-[11px] font-mono text-muted uppercase tracking-[0.05em]">
                Workflow:{" "}
                <span className="font-medium text-foreground">
                  {workflow?.name || "Deleted Workflow"}
                </span>
              </div>
              <div className="text-[11px] font-mono text-muted uppercase tracking-[0.05em]">
                Priority:{" "}
                <span className={`font-medium text-${toneForPriority(caseRecord.priority)}`}>
                  {caseRecord.priority}
                </span>
              </div>
              <div className="text-[11px] font-mono text-muted uppercase tracking-[0.05em]">
                Owner:{" "}
                <span className="font-medium text-foreground">
                  {caseRecord.owner || "Unassigned"}
                </span>
              </div>
            </div>
            {caseRecord.stageConviction && (
              <div className="mt-3 max-w-2xl rounded-lg border border-primary/15 bg-primary/5 px-3 py-2">
                <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
                  Latest stage conviction
                </p>
                <p className="mt-1 text-sm text-foreground/80 whitespace-pre-wrap">
                  {caseRecord.stageConviction}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Conveyor */}
        {workflow && workflow.stages.length > 0 && (
          <div
            className="rise mt-6 rounded-xl bg-surface backdrop-blur-xl border border-border p-4"
            style={{ animationDelay: "60ms" }}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.15em] text-muted mb-3">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" /> Case Progress
            </div>
            <div className="flex items-center overflow-x-auto pb-1">
              {workflow.stages.map((s, i) => {
                const isActive = i === caseRecord.stageIndex;
                const isPast = i < caseRecord.stageIndex;

                return (
                  <div key={s.id} className="flex items-center shrink-0">
                    {i > 0 && (
                      <div
                        className={`w-8 h-px shrink-0 ${isPast || isActive ? "bg-primary/50" : "bg-border"}`}
                      />
                    )}
                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        className={`size-7 rounded-full grid place-items-center text-xs font-bold transition-colors ${
                          isActive
                            ? "bg-primary text-primary-foreground shadow-sm ring-4 ring-primary/10"
                            : isPast
                              ? "bg-success text-primary-foreground"
                              : "bg-surface-solid border border-border text-muted"
                        }`}
                      >
                        {isPast ? "✓" : i + 1}
                      </div>
                      <span
                        className={`text-xs ${isActive ? "font-bold text-foreground" : "font-medium text-muted"}`}
                      >
                        {s.name}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab bar */}
        <div className="rise mt-6" style={{ animationDelay: "100ms" }}>
          <div className="flex items-center gap-1 border-b border-border overflow-x-auto">
            {TABS.map((t) => {
              const active = activeTab === t.key;
              const count = countFor(t.key);
              return (
                <button
                  key={t.key}
                  onClick={() => setActiveTab(t.key)}
                  className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors flex items-center gap-2 whitespace-nowrap ${
                    active
                      ? "border-primary text-primary"
                      : "border-transparent text-muted hover:text-foreground"
                  }`}
                >
                  {t.label}
                  {count !== null && count > 0 && (
                    <span
                      className={`text-[10px] font-mono ${active ? "text-primary/60" : "text-muted/60"}`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Tab content */}
          <div className="mt-4">
            {activeTab === "overview" && (
              <>
                {workflow ? (
                  <div
                    className="rise rounded-xl bg-surface backdrop-blur-xl border border-border overflow-hidden"
                    style={{ animationDelay: "120ms" }}
                  >
                    <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-surface-solid">
                      <span className="size-6 rounded-full bg-primary text-primary-foreground grid place-items-center text-[11px] font-bold">
                        {caseRecord.stageIndex + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          {workflow.stages[caseRecord.stageIndex]?.name || "Unknown stage"}
                        </p>
                        {workflow.stages[caseRecord.stageIndex]?.description && (
                          <p className="text-[11px] text-muted">
                            {workflow.stages[caseRecord.stageIndex]?.description}
                          </p>
                        )}
                      </div>
                      <div className="ml-auto flex items-center gap-2">
                        <button
                          onClick={() => advanceStage(1)}
                          disabled={caseRecord.stageIndex === workflow.stages.length - 1}
                          className="text-[11px] font-mono text-primary hover:text-primary px-2 py-1 rounded disabled:opacity-30 disabled:hover:text-primary bg-primary/10 hover:bg-primary/20 transition-colors"
                        >
                          Next stage →
                        </button>
                      </div>
                    </div>
                    <div className="px-4 pb-4 pt-2 min-h-[200px]">
                      {workflow.stages[caseRecord.stageIndex]?.nodes.length === 0 ? (
                        <p className="text-sm text-muted text-center mt-8">
                          No workflow checklist items in this stage.
                        </p>
                      ) : (
                        <ChecklistTree
                          nodes={workflow.stages[caseRecord.stageIndex]?.nodes || []}
                          parentId={null}
                          depth={0}
                          caseRecord={caseRecord}
                          toggleableNodeIds={
                            new Set(
                              tasks
                                .filter(
                                  (task) =>
                                    task.caseId === caseRecord.id &&
                                    task.status !== "completed" &&
                                    typeof task.templateNodeId === "string",
                                )
                                .map((task) => task.templateNodeId as string),
                            )
                          }
                          onToggle={(nodeId) => {
                            if (!canEditRecord(caseRecord)) {
                              window.alert("You do not have permission to update this case.");
                              return;
                            }
                            void toggleNode(caseRecord.id, nodeId).catch((error: unknown) =>
                              window.alert(
                                error instanceof Error ? error.message : "Unable to complete task.",
                              ),
                            );
                          }}
                        />
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-surface backdrop-blur-xl border border-border p-8 text-center">
                    <p className="text-sm font-medium">Workflow missing</p>
                    <p className="text-sm text-muted mt-1">
                      The workflow for this case is unavailable or has been deleted.
                    </p>
                  </div>
                )}
                <CaseTasksPanel
                  tasks={caseTasks}
                  currentUserId={currentUser?.id}
                  canCompleteTasks={canPerformAction("case_tasks.edit")}
                  onComplete={(taskId) =>
                    void completeTask(taskId).catch((error: unknown) =>
                      window.alert(
                        error instanceof Error ? error.message : "Unable to complete task.",
                      ),
                    )
                  }
                />
              </>
            )}

            {activeTab === "comments" && <CommentsTab caseId={caseRecord.id} />}
            {activeTab === "audit" && <AuditTab caseId={caseRecord.id} />}
            {activeTab === "documents" && <DocumentsTab caseId={caseRecord.id} />}
            {activeTab === "approvals" && <ApprovalsTab caseId={caseRecord.id} />}
          </div>
        </div>
      </div>

      {/* Edit modal */}
      <Modal open={editModal} title="Edit case" onClose={() => setEditModal(false)}>
        <Field label="Title">
          <TextInput
            value={form.title}
            autoFocus
            placeholder="Case title"
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </Field>
        <Field label="Summary">
          <TextArea
            value={form.summary}
            placeholder="Brief description"
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
          />
        </Field>
        <Field label="Priority">
          <Select
            value={form.priority}
            onChange={(e) => setForm({ ...form, priority: e.target.value })}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </Select>
        </Field>
        <Field label="Owner">
          <TextInput
            value={form.owner}
            placeholder="Unassigned"
            onChange={(e) => setForm({ ...form, owner: e.target.value })}
          />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton onClick={() => setEditModal(false)}>Cancel</GhostButton>
          <PrimaryButton onClick={saveEdit}>Save</PrimaryButton>
        </div>
      </Modal>

      <Modal
        open={addTaskOpen}
        title={`Add task · ${caseRecord.ref}`}
        onClose={() => {
          if (!creatingTask) setAddTaskOpen(false);
        }}
      >
        <Field label="Task title">
          <TextInput
            autoFocus
            value={taskTitle}
            onChange={(event) => setTaskTitle(event.target.value)}
            placeholder="Describe the work to be done"
            maxLength={255}
          />
        </Field>
        <Field label="Description">
          <TextArea
            value={taskDescription}
            onChange={(event) => setTaskDescription(event.target.value)}
            placeholder="Optional details"
            maxLength={10000}
          />
        </Field>
        <Field label="Priority">
          <Select
            value={taskPriority}
            onChange={(event) => setTaskPriority(event.target.value as "low" | "medium" | "high")}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </Select>
        </Field>
        <Field label="Due date (optional)">
          <TextInput
            type="date"
            value={taskDueDate}
            onChange={(event) => setTaskDueDate(event.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={taskRequiredForStage}
            disabled={!canRequireStageCompletion}
            onChange={(event) => setTaskRequiredForStage(event.target.checked)}
          />
          Required for stage completion
        </label>
        {!canRequireStageCompletion && (
          <p className="text-xs text-muted">
            This case needs an active workflow stage before a task can block stage completion.
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton onClick={() => setAddTaskOpen(false)} disabled={creatingTask}>
            Cancel
          </GhostButton>
          <PrimaryButton
            onClick={() => void submitCaseTask()}
            disabled={!taskTitle.trim() || creatingTask || !canCreateCaseTask}
          >
            {creatingTask ? "Adding..." : "Add task"}
          </PrimaryButton>
        </div>
      </Modal>

      {/* Stage approval modal */}
      <Modal
        open={!!stageAdvance}
        title="Approve stage and move forward"
        onClose={() => {
          setStageAdvance(null);
          setStageConviction("");
        }}
      >
        <Field label="Conviction / completion note">
          <TextArea
            value={stageConviction}
            autoFocus
            placeholder="Explain why this stage is complete and provide the decision rationale..."
            onChange={(event) => {
              setStageConviction(event.target.value);
              setStageIdempotencyKey(newIdempotencyKey());
            }}
          />
        </Field>
        {stageAdvance && workflow && (
          <p className="text-[11px] text-muted">
            Moving from{" "}
            <span className="font-medium text-foreground">
              {workflow.stages[caseRecord.stageIndex]?.name}
            </span>{" "}
            to{" "}
            <span className="font-medium text-foreground">
              {workflow.stages[stageAdvance.targetIndex]?.name}
            </span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton
            onClick={() => {
              setStageAdvance(null);
              setStageConviction("");
            }}
          >
            Cancel
          </GhostButton>
          <PrimaryButton onClick={confirmStageAdvance} disabled={!stageConviction.trim()}>
            Approve & move forward
          </PrimaryButton>
        </div>
      </Modal>

      {/* Delete modal */}
      <Modal open={confirmDelete} title="Archive case" onClose={() => setConfirmDelete(false)}>
        <p className="text-sm text-muted">
          Archive case <span className="text-foreground font-medium">{caseRecord.ref}</span>? Its
          workflow history and associated documents are retained.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton onClick={() => setConfirmDelete(false)}>Cancel</GhostButton>
          <button
            onClick={() => {
              if (
                !canPerformAction("cases.delete", caseRecord.organizationId) ||
                !canEditRecord(caseRecord)
              ) {
                window.alert("You do not have permission to delete this case.");
                return;
              }
              void deleteCase(caseRecord.id)
                .then(() => navigate({ to: "/cases" }))
                .catch((error: unknown) =>
                  window.alert(error instanceof Error ? error.message : "Unable to archive case."),
                );
            }}
            className="px-3.5 py-2 rounded-lg text-sm font-semibold bg-danger text-primary-foreground hover:bg-danger/90"
          >
            Archive
          </button>
        </div>
      </Modal>
    </Shell>
  );
}
