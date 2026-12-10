import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import {
  DangerButton,
  Field,
  Modal,
  PrimaryButton,
  Select,
  Tag,
  TextArea,
  TextInput,
} from "@/components/bits";
import { useResolve, type ApprovalRequest } from "@/lib/resolve-store";
import { FileAttachmentList } from "@/components/files/FileAttachmentList";
import { FilePreview } from "@/components/files/FilePreview";
import { toStoredFileMetadata, type StoredFileMetadata } from "@/types/file.types";
import { useAuthorization } from "@/auth/context/AuthContext";

export const Route = createFileRoute("/approvals/")({ component: ApprovalsPage });

function ApprovalsPage() {
  const {
    approvals,
    cases,
    documents,
    users,
    roles,
    createApproval,
    approveRequest,
    rejectRequest,
    attachmentRelationships,
    ready,
  } = useResolve();
  const { canAccessApproval, canDecideApproval, canPerformAction, hasPermission } =
    useAuthorization();
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [requestForm, setRequestForm] = useState({
    caseId: "",
    title: "Case approval request",
    approverType: "user" as "user" | "role",
    approverId: "",
    reason: "",
    expiresAt: "",
  });
  const [status, setStatus] = useState("all");
  const [caseId, setCaseId] = useState("all");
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

  const filtered = useMemo(
    () =>
      approvals
        .filter((approval) => {
          if (!canAccessApproval(approval.id)) return false;
          if (status !== "all" && approval.status !== status) return false;
          if (caseId !== "all" && approval.caseId !== caseId) return false;
          return true;
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [approvals, status, caseId, canAccessApproval],
  );

  const decide = (approval: ApprovalRequest, decision: "approved" | "rejected") => {
    if (
      !canAccessApproval(approval.id) ||
      !canDecideApproval(approval.id) ||
      (decision === "approved"
        ? !canPerformAction("approvals.approve")
        : !canPerformAction("approvals.reject"))
    ) {
      window.alert("You do not have permission to decide this approval.");
      return;
    }
    const note = notes[approval.id]?.trim() ?? "";
    void (
      decision === "approved" ? approveRequest(approval.id, note) : rejectRequest(approval.id, note)
    )
      .then(() => setNotes((current) => ({ ...current, [approval.id]: "" })))
      .catch((error: unknown) =>
        window.alert(error instanceof Error ? error.message : "Unable to decide approval."),
      );
  };

  const requestableCases = cases.filter(
    (item) =>
      item.workflowInstanceId && item.currentStageId && canPerformAction("approvals.request"),
  );
  const eligibleApprovers =
    requestForm.approverType === "user" ? users.filter((user) => user.status === "active") : roles;
  const canReadApproverDirectory = hasPermission(
    requestForm.approverType === "user" ? "users.view" : "roles.view",
  );
  const requestApproval = async () => {
    const caseRecord = requestableCases.find((item) => item.id === requestForm.caseId);
    if (!caseRecord?.workflowInstanceId || !caseRecord.currentStageId || !requestForm.approverId) {
      window.alert("Select a case with an active workflow stage and an approver.");
      return;
    }
    if (!requestForm.reason.trim()) {
      window.alert("Enter the reason for this approval.");
      return;
    }
    setCreating(true);
    try {
      await createApproval({
        caseId: caseRecord.id,
        workflowInstanceId: caseRecord.workflowInstanceId,
        stageId: caseRecord.currentStageId,
        title: requestForm.title.trim() || "Case approval request",
        approver: { type: requestForm.approverType, id: requestForm.approverId },
        reason: requestForm.reason.trim(),
        expiresAt: requestForm.expiresAt ? new Date(requestForm.expiresAt).toISOString() : null,
      });
      setCreateOpen(false);
      setRequestForm({
        caseId: "",
        title: "Case approval request",
        approverType: "user",
        approverId: "",
        reason: "",
        expiresAt: "",
      });
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to request approval.");
    } finally {
      setCreating(false);
    }
  };

  if (!ready) return null;

  return (
    <Shell
      breadcrumb={<Crumb parts={["Operations", "Approvals"]} />}
      actions={
        canPerformAction("approvals.request") ? (
          <PrimaryButton
            onClick={() => {
              const firstCase = requestableCases[0];
              setRequestForm((form) => ({
                ...form,
                caseId: firstCase?.id ?? "",
                approverId: "",
              }));
              setCreateOpen(true);
            }}
          >
            + Request approval
          </PrimaryButton>
        ) : null
      }
    >
      <div className="mx-auto max-w-[1100px] px-6 py-6">
        <div className="rise">
          <h1 className="text-2xl font-bold tracking-tight">Approvals</h1>
          <p className="mt-1 text-sm text-muted">Review pending decisions and approval history.</p>
        </div>
        <div className="rise mt-5 flex flex-wrap gap-2">
          <Select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="expired">Expired</option>
          </Select>
          <Select value={caseId} onChange={(event) => setCaseId(event.target.value)}>
            <option value="all">All cases</option>
            {cases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.ref}
              </option>
            ))}
          </Select>
        </div>
        <div className="mt-4 space-y-3">
          {filtered.map((approval) => {
            const caseRecord = cases.find((item) => item.id === approval.caseId);
            const tone =
              approval.status === "approved"
                ? "success"
                : approval.status === "rejected"
                  ? "danger"
                  : approval.status === "expired"
                    ? "muted"
                    : "warn";
            return (
              <div key={approval.id} className="rounded-xl border border-border bg-surface p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Tag tone={tone}>{approval.status.toUpperCase()}</Tag>
                      {approval.expiresAt && approval.status === "pending" && (
                        <span className="font-mono text-[10px] text-muted">
                          Expires {new Date(approval.expiresAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-medium">{approval.reason}</p>
                    <p className="mt-1 text-xs text-muted">
                      Requested by {approval.requestedBy} · Approver {approval.approver}
                    </p>
                    {caseRecord && (
                      <Link
                        to="/cases/$id"
                        params={{ id: caseRecord.id }}
                        className="mt-2 inline-block text-xs font-medium text-primary hover:underline"
                      >
                        Open {caseRecord.ref}
                      </Link>
                    )}
                  </div>
                </div>
                <section className="mt-4 border-t border-border pt-3">
                  <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
                    Supporting Documents
                  </p>
                  <div className="overflow-hidden rounded-lg border border-border">
                    <FileAttachmentList
                      relationships={attachmentRelationships.filter(
                        (relationship) =>
                          relationship.entityType === "approval" &&
                          relationship.entityId === approval.id,
                      )}
                      metadata={metadata}
                      onView={(fileId) => {
                        setPreviewFile(metadata[fileId] ?? null);
                      }}
                      emptyText="No supporting documents attached to this approval."
                    />
                  </div>
                </section>
                {approval.status === "pending" ? (
                  <div className="mt-3 space-y-2">
                    <TextArea
                      value={notes[approval.id] ?? ""}
                      onChange={(event) =>
                        setNotes((current) => ({ ...current, [approval.id]: event.target.value }))
                      }
                      placeholder="Decision notes (optional)"
                    />
                    <div className="flex gap-2">
                      {canDecideApproval(approval.id) && canPerformAction("approvals.approve") && (
                        <PrimaryButton onClick={() => decide(approval, "approved")}>
                          Approve
                        </PrimaryButton>
                      )}
                      {canDecideApproval(approval.id) && canPerformAction("approvals.reject") && (
                        <DangerButton onClick={() => decide(approval, "rejected")}>
                          Reject
                        </DangerButton>
                      )}
                    </div>
                  </div>
                ) : (
                  approval.decisionNotes && (
                    <div className="mt-3 rounded-lg bg-foreground/5 px-3 py-2 text-xs text-muted">
                      Decision: {approval.decisionNotes}
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
        {filtered.length === 0 && (
          <div className="mt-4 rounded-xl border border-border bg-surface p-10 text-center text-sm text-muted">
            No approvals match the current filters.
          </div>
        )}
      </div>
      <Modal open={!!previewFile} title="File preview" onClose={() => setPreviewFile(null)}>
        <FilePreview file={previewFile} />
      </Modal>
      <Modal open={createOpen} title="Request approval" onClose={() => setCreateOpen(false)}>
        {requestableCases.length === 0 && (
          <p
            role="status"
            className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-sm"
          >
            No cases have an active workflow stage. Start a case workflow before requesting
            approval.
          </p>
        )}
        <Field label="Case and current stage">
          <Select
            value={requestForm.caseId}
            disabled={requestableCases.length === 0}
            onChange={(event) => setRequestForm({ ...requestForm, caseId: event.target.value })}
          >
            {requestableCases.length === 0 && <option value="">No eligible cases</option>}
            {requestableCases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.ref} · {item.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Title">
          <TextInput
            value={requestForm.title}
            onChange={(event) => setRequestForm({ ...requestForm, title: event.target.value })}
          />
        </Field>
        <Field label="Approver type">
          <Select
            value={requestForm.approverType}
            onChange={(event) => {
              const approverType = event.target.value as "user" | "role";
              setRequestForm({ ...requestForm, approverType, approverId: "" });
            }}
          >
            <option value="user">User</option>
            <option value="role">Role</option>
          </Select>
        </Field>
        <Field label="Approver">
          <Select
            value={requestForm.approverId}
            onChange={(event) => setRequestForm({ ...requestForm, approverId: event.target.value })}
          >
            <option value="">Select an approver</option>
            {requestForm.approverType === "user"
              ? eligibleApprovers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))
              : eligibleApprovers.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
          </Select>
        </Field>
        {eligibleApprovers.length === 0 && (
          <p role="status" className="mb-3 text-xs text-muted">
            {canReadApproverDirectory
              ? `No ${requestForm.approverType === "user" ? "active users" : "roles"} are available.`
              : `Your role cannot read the ${requestForm.approverType === "user" ? "user" : "role"} directory. Ask an organization administrator to grant access.`}
          </p>
        )}
        <Field label="Reason">
          <TextArea
            value={requestForm.reason}
            onChange={(event) => setRequestForm({ ...requestForm, reason: event.target.value })}
            placeholder="Explain why this approval is required"
          />
        </Field>
        <Field label="Expires at (optional)">
          <TextInput
            type="datetime-local"
            value={requestForm.expiresAt}
            onChange={(event) => setRequestForm({ ...requestForm, expiresAt: event.target.value })}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setCreateOpen(false)}
            disabled={creating}
            className="px-3 py-2 text-sm text-muted"
          >
            Cancel
          </button>
          <PrimaryButton
            disabled={
              creating ||
              requestableCases.length === 0 ||
              !requestForm.caseId ||
              !requestForm.approverId ||
              !requestForm.reason.trim()
            }
            onClick={() => void requestApproval()}
          >
            {creating ? "Requesting..." : "Request approval"}
          </PrimaryButton>
        </div>
      </Modal>
    </Shell>
  );
}
