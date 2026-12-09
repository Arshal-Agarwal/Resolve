import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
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
  countNodes,
  uid,
  useResolve,
  type NodeKind,
  type Workflow,
  type WorkflowNode,
  type WorkflowStage,
} from "@/lib/resolve-store";
import { FileUpload } from "@/components/files/FileUpload";
import { useFileAttachments } from "@/hooks/useFileAttachments";
import { FileAttachmentList } from "@/components/files/FileAttachmentList";
import { FilePreview } from "@/components/files/FilePreview";
import { toStoredFileMetadata, type StoredFileMetadata } from "@/types/file.types";
import { useAuthorization } from "@/auth/context/AuthContext";

export const Route = createFileRoute("/workflows/$id")({
  head: () => ({
    meta: [
      { title: "Workflow builder — Resolve" },
      {
        name: "description",
        content: "Edit stages, nested tasks and approval gates for a custom workflow.",
      },
      { property: "og:title", content: "Workflow builder — Resolve" },
      {
        property: "og:description",
        content: "Edit stages, nested tasks and approval gates for a custom workflow.",
      },
    ],
  }),
  component: WorkflowBuilder,
});

function NodeTree({
  nodes,
  parentId,
  depth,
  onAddChild,
  onRename,
  onDelete,
  onMove,
}: {
  nodes: WorkflowNode[];
  parentId: string | null;
  depth: number;
  onAddChild: (parentId: string) => void;
  onRename: (node: WorkflowNode) => void;
  onDelete: (nodeId: string) => void;
  onMove: (nodeId: string, direction: -1 | 1) => void;
}) {
  const children = nodes.filter((n) => n.parentId === parentId);
  if (children.length === 0) return null;
  return (
    <div
      className={`space-y-2 py-2 ${depth > 0 ? "ml-4 pl-4 border-l border-dashed border-border" : "ml-4 pl-4 border-l border-border"}`}
    >
      {children.map((n, index) => (
        <div key={n.id}>
          <div className="group flex items-center gap-2.5">
            {n.kind === "approval" ? (
              <span className="size-4 rounded bg-warn/15 text-warn grid place-items-center text-[9px] font-bold ring-1 ring-warn/30">
                A
              </span>
            ) : (
              <span className="size-4 rounded border border-border bg-surface-solid" />
            )}
            <span className={`text-sm ${n.kind === "approval" ? "font-medium" : ""}`}>
              {n.title}
            </span>
            <span className="text-[11px] font-mono text-muted">
              {n.kind === "approval" ? "gate" : "task"}
            </span>
            <div className="ml-auto flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                aria-label={`Move ${n.title} up`}
                disabled={index === 0}
                onClick={() => onMove(n.id, -1)}
                className="text-[11px] font-mono text-muted hover:text-foreground px-1.5 py-0.5 rounded disabled:opacity-30"
              >
                ↑
              </button>
              <button
                aria-label={`Move ${n.title} down`}
                disabled={index === children.length - 1}
                onClick={() => onMove(n.id, 1)}
                className="text-[11px] font-mono text-muted hover:text-foreground px-1.5 py-0.5 rounded disabled:opacity-30"
              >
                ↓
              </button>
              <button
                onClick={() => onAddChild(n.id)}
                className="text-[11px] font-mono text-muted hover:text-primary px-1.5 py-0.5 rounded"
              >
                + sub
              </button>
              <button
                onClick={() => onRename(n)}
                className="text-[11px] font-mono text-muted hover:text-foreground px-1.5 py-0.5 rounded"
              >
                edit
              </button>
              <button
                onClick={() => onDelete(n.id)}
                className="text-[11px] font-mono text-muted hover:text-danger px-1.5 py-0.5 rounded"
              >
                del
              </button>
            </div>
          </div>
          <NodeTree
            nodes={nodes}
            parentId={n.id}
            depth={depth + 1}
            onAddChild={onAddChild}
            onRename={onRename}
            onDelete={onDelete}
            onMove={onMove}
          />
        </div>
      ))}
    </div>
  );
}

function WorkflowBuilder() {
  const { id } = Route.useParams();
  const {
    workflows,
    cases,
    documents,
    users,
    teams,
    roles,
    updateWorkflow,
    deleteWorkflow,
    removeAttachment,
    attachmentRelationships,
    ready,
  } = useResolve();
  const { canEditRecord, canPerformAction, currentUser } = useAuthorization();
  const { upload } = useFileAttachments();
  const navigate = useNavigate();
  const wf = workflows.find((w) => w.id === id);

  const [stageModal, setStageModal] = useState<{ open: boolean; stage: WorkflowStage | null }>({
    open: false,
    stage: null,
  });
  const [stageForm, setStageForm] = useState({ name: "", description: "" });
  const [nodeModal, setNodeModal] = useState<{
    open: boolean;
    stageId: string;
    parentId: string | null;
    node: WorkflowNode | null;
  }>({ open: false, stageId: "", parentId: null, node: null });
  const [nodeForm, setNodeForm] = useState<{
    title: string;
    kind: NodeKind;
    config: Record<string, unknown>;
  }>({
    title: "",
    kind: "task",
    config: { description: "", required: false, priority: "medium" },
  });
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [workflowUploadOpen, setWorkflowUploadOpen] = useState(false);
  const [workflowSelectedFiles, setWorkflowSelectedFiles] = useState<File[]>([]);
  const [metadata, setMetadata] = useState<Record<string, StoredFileMetadata>>({});
  const [previewFile, setPreviewFile] = useState<StoredFileMetadata | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setMetadata(
      Object.fromEntries(
        documents.map((document) => [document.id, toStoredFileMetadata(document)]),
      ),
    );
  }, [documents]);

  if (!ready) return null;

  if (!wf) {
    return (
      <Shell breadcrumb={<Crumb parts={["Workflows", "Unknown"]} />}>
        <div className="px-6 py-10">
          <p className="text-sm font-medium">This workflow no longer exists.</p>
          <Link to="/app" className="text-sm text-primary mt-2 inline-block">
            Back to workflows
          </Link>
        </div>
      </Shell>
    );
  }

  const setStages = (stages: WorkflowStage[]) => updateWorkflow(wf.id, { stages });
  const { tasks, gates } = countNodes(wf);
  const running = cases.filter((c) => c.workflowId === wf.id);

  const saveStage = async () => {
    if (!stageForm.name.trim()) return;
    if (!canEditRecord(wf)) {
      window.alert("You do not have permission to edit this workflow.");
      return;
    }
    if (stageModal.stage) {
      let nodeIds: Record<string, string> | undefined;
      try {
        nodeIds = await setStages(
          wf.stages.map((s) =>
            s.id === stageModal.stage!.id
              ? { ...s, name: stageForm.name, description: stageForm.description }
              : s,
          ),
        );
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Unable to save stage.");
        return;
      }
    } else {
      try {
        await setStages([
          ...wf.stages,
          { id: uid(), name: stageForm.name, description: stageForm.description, nodes: [] },
        ]);
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Unable to create stage.");
        return;
      }
    }
    setStageModal({ open: false, stage: null });
  };

  const moveStage = (index: number, dir: -1 | 1) => {
    const next = [...wf.stages];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index]!, next[target]!] = [next[target]!, next[index]!];
    void setStages(next).catch((error: unknown) =>
      window.alert(error instanceof Error ? error.message : "Unable to reorder stages."),
    );
  };

  const deleteStage = async (stageId: string) => {
    if (!canEditRecord(wf)) return;
    const stage = wf.stages.find((item) => item.id === stageId);
    if (!stage) return;
    const nodeIds = new Set(stage.nodes.map((node) => node.id));
    try {
      for (const relationship of attachmentRelationships.filter(
        (item) => item.entityType === "workflow_task" && nodeIds.has(item.entityId),
      )) {
        await removeAttachment(relationship.id);
      }
      await setStages(wf.stages.filter((item) => item.id !== stageId));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to delete stage.");
    }
  };

  const moveNode = (stageId: string, nodeId: string, direction: -1 | 1) => {
    const stage = wf.stages.find((item) => item.id === stageId);
    const target = stage?.nodes.find((item) => item.id === nodeId);
    if (!stage || !target) return;
    const siblings = stage.nodes.filter((item) => item.parentId === target.parentId);
    const siblingIndex = siblings.findIndex((item) => item.id === nodeId);
    const neighbor = siblings[siblingIndex + direction];
    if (!neighbor) return;
    const reordered = [...stage.nodes];
    const sourceIndex = reordered.findIndex((item) => item.id === nodeId);
    const targetIndex = reordered.findIndex((item) => item.id === neighbor.id);
    [reordered[sourceIndex], reordered[targetIndex]] = [
      reordered[targetIndex]!,
      reordered[sourceIndex]!,
    ];
    void setStages(
      wf.stages.map((item) => (item.id === stageId ? { ...item, nodes: reordered } : item)),
    ).catch((error: unknown) =>
      window.alert(error instanceof Error ? error.message : "Unable to reorder workflow nodes."),
    );
  };

  const saveNode = async () => {
    if (!nodeForm.title.trim()) return;
    if (!canEditRecord(wf)) {
      window.alert("You do not have permission to manage workflow tasks.");
      return;
    }
    const rawConfig = nodeForm.config;
    const config =
      nodeForm.kind === "task"
        ? {
            description:
              typeof rawConfig["description"] === "string" ? rawConfig["description"] : "",
            required: rawConfig["required"] === true,
            priority:
              rawConfig["priority"] === "high" || rawConfig["priority"] === "low"
                ? rawConfig["priority"]
                : "medium",
            ...(rawConfig["assigneeRule"] &&
            typeof rawConfig["assigneeRule"] === "object" &&
            "type" in rawConfig["assigneeRule"] &&
            "id" in rawConfig["assigneeRule"]
              ? { assigneeRule: rawConfig["assigneeRule"] }
              : {}),
            ...(typeof rawConfig["durationDays"] === "number" && rawConfig["durationDays"] > 0
              ? { dueDateRule: { durationDays: rawConfig["durationDays"] } }
              : {}),
          }
        : {
            ...(rawConfig["approver"] &&
            typeof rawConfig["approver"] === "object" &&
            "type" in rawConfig["approver"] &&
            "id" in rawConfig["approver"]
              ? { approver: rawConfig["approver"] }
              : {}),
            reasonRequired: true,
            ...(typeof rawConfig["expiresInHours"] === "number" && rawConfig["expiresInHours"] > 0
              ? { expiresInHours: rawConfig["expiresInHours"] }
              : {}),
          };
    if (nodeForm.kind === "approval" && !("approver" in config)) {
      window.alert("Select an approver before saving an approval gate.");
      return;
    }
    const nodeId = nodeModal.node?.id ?? uid();
    let nodeIds: Record<string, string> | undefined;
    try {
      nodeIds = await setStages(
        wf.stages.map((s) => {
          if (s.id !== nodeModal.stageId) return s;
          if (nodeModal.node) {
            return {
              ...s,
              nodes: s.nodes.map((n) =>
                n.id === nodeModal.node!.id ? { ...n, title: nodeForm.title, config } : n,
              ),
            };
          }
          return {
            ...s,
            nodes: [
              ...s.nodes,
              {
                id: nodeId,
                title: nodeForm.title,
                kind: nodeForm.kind,
                parentId: nodeModal.parentId,
                config,
              },
            ],
          };
        }),
      );
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to save workflow node.");
      return;
    }
    for (const file of selectedFiles) {
      try {
        const persistedNodeId = nodeIds?.[`${nodeModal.stageId}:${nodeId}`] ?? nodeId;
        await upload(file, "workflow_task", persistedNodeId);
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Upload failed.");
        return;
      }
    }
    setSelectedFiles([]);
    setNodeModal({ open: false, stageId: "", parentId: null, node: null });
  };

  const deleteNode = async (stageId: string, nodeId: string) => {
    if (!canEditRecord(wf)) return;
    const stage = wf.stages.find((item) => item.id === stageId);
    if (!stage) return;
    const doomed = new Set([nodeId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of stage.nodes) {
        if (node.parentId && doomed.has(node.parentId) && !doomed.has(node.id)) {
          doomed.add(node.id);
          changed = true;
        }
      }
    }
    try {
      for (const relationship of attachmentRelationships.filter(
        (item) => item.entityType === "workflow_task" && doomed.has(item.entityId),
      )) {
        await removeAttachment(relationship.id);
      }
      await setStages(
        wf.stages.map((currentStage) => ({
          ...currentStage,
          nodes:
            currentStage.id === stageId
              ? currentStage.nodes.filter((node) => !doomed.has(node.id))
              : currentStage.nodes,
        })),
      );
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to delete workflow node.");
    }
  };

  const toneFor = (s: Workflow["status"]) =>
    s === "active" ? "success" : s === "draft" ? "warn" : "muted";

  return (
    <Shell
      breadcrumb={<Crumb parts={["Workflows", wf.name]} />}
      actions={
        <>
          <Select
            value={wf.status}
            disabled={!canEditRecord(wf)}
            onChange={(e) =>
              void updateWorkflow(wf.id, {
                status: e.target.value as Workflow["status"],
              }).catch((error: unknown) =>
                window.alert(error instanceof Error ? error.message : "Unable to update workflow."),
              )
            }
            className="rounded-lg border border-border bg-white/70 px-2.5 py-1.5 text-sm outline-none"
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Select>
          <GhostButton
            onClick={() => {
              setStageForm({ name: "", description: "" });
              setStageModal({ open: true, stage: null });
            }}
          >
            + Stage
          </GhostButton>
          {canPerformAction("workflows.manage", wf.organizationId) && canEditRecord(wf) && (
            <DangerButton onClick={() => setConfirmDelete(true)}>Delete workflow</DangerButton>
          )}
        </>
      }
    >
      <div className="px-6 py-6 max-w-[1100px]">
        <div className="rise flex items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{wf.name}</h1>
              <Tag tone={toneFor(wf.status)}>{wf.status.toUpperCase()}</Tag>
            </div>
            <p className="text-sm text-muted mt-1">
              {wf.stages.length} stages · {gates} approval gates · {tasks} tasks · {running.length}{" "}
              cases
            </p>
          </div>
          <PrimaryButton
            className="shrink-0"
            onClick={() => {
              setStageForm({ name: "", description: "" });
              setStageModal({ open: true, stage: null });
            }}
          >
            + New stage
          </PrimaryButton>
        </div>

        <div className="rise mt-6 rounded-xl bg-surface backdrop-blur-xl border border-border overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Workflow Supporting Documents
            </p>
            <GhostButton
              className="text-xs"
              onClick={() => {
                setWorkflowSelectedFiles([]);
                setWorkflowUploadOpen(true);
              }}
            >
              + Upload
            </GhostButton>
          </div>
          <FileAttachmentList
            relationships={attachmentRelationships.filter(
              (relationship) =>
                relationship.entityType === "workflow" && relationship.entityId === wf.id,
            )}
            metadata={metadata}
            onRemove={(relationship) => {
              if (window.confirm("Remove this attachment from the workflow?")) {
                void removeAttachment(relationship.id).catch((error: unknown) =>
                  window.alert(
                    error instanceof Error ? error.message : "Unable to unlink document.",
                  ),
                );
              }
            }}
            onView={(fileId) => {
              setPreviewFile(metadata[fileId] ?? null);
            }}
            emptyText="No supporting documents attached to this workflow."
          />
        </div>

        {wf.stages.length > 0 && (
          <div
            className="rise mt-6 rounded-xl bg-surface backdrop-blur-xl border border-border p-4"
            style={{ animationDelay: "60ms" }}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.15em] text-muted mb-3">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" /> Conveyor · gates
              must be unlatched in order
            </div>
            <div className="flex items-center overflow-x-auto pb-1">
              {wf.stages.map((s, i) => (
                <div key={s.id} className="flex items-center shrink-0">
                  {i > 0 && <div className="w-8 h-px bg-border shrink-0" />}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="size-7 rounded-full bg-surface-solid border border-border grid place-items-center text-xs font-bold text-muted">
                      {i + 1}
                    </div>
                    <span className="text-xs font-medium">{s.name}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 space-y-2.5">
          {wf.stages.length === 0 && (
            <div className="rounded-xl bg-surface backdrop-blur-xl border border-border p-8 text-center">
              <p className="text-sm font-medium">No stages yet</p>
              <p className="text-sm text-muted mt-1">
                Add a stage, then nest tasks and approval gates inside it.
              </p>
            </div>
          )}

          {wf.stages.map((s, i) => (
            <div
              key={s.id}
              className="rise rounded-xl bg-surface backdrop-blur-xl border border-border overflow-hidden"
              style={{ animationDelay: `${120 + i * 60}ms` }}
            >
              <div className="flex items-center gap-3 px-4 py-3">
                <span className="size-6 rounded-full bg-surface-solid border border-border grid place-items-center text-[11px] font-bold text-muted">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{s.name}</p>
                  {s.description && <p className="text-[11px] text-muted">{s.description}</p>}
                </div>
                <span className="text-[11px] font-mono text-muted">{s.nodes.length} items</span>
                <div className="ml-auto flex items-center gap-1">
                  <button
                    onClick={() => moveStage(i, -1)}
                    className="text-[11px] font-mono text-muted hover:text-foreground px-1.5 py-0.5 rounded"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => moveStage(i, 1)}
                    className="text-[11px] font-mono text-muted hover:text-foreground px-1.5 py-0.5 rounded"
                  >
                    ↓
                  </button>
                  <button
                    onClick={() => {
                      setNodeForm({
                        title: "",
                        kind: "task",
                        config: { description: "", required: false, priority: "medium" },
                      });
                      setSelectedFiles([]);
                      setNodeModal({ open: true, stageId: s.id, parentId: null, node: null });
                    }}
                    className="text-[11px] font-mono text-muted hover:text-primary px-1.5 py-0.5 rounded"
                  >
                    + item
                  </button>
                  <button
                    onClick={() => {
                      setStageForm({ name: s.name, description: s.description });
                      setStageModal({ open: true, stage: s });
                    }}
                    className="text-[11px] font-mono text-muted hover:text-foreground px-1.5 py-0.5 rounded"
                  >
                    edit
                  </button>
                  <button
                    onClick={() => deleteStage(s.id)}
                    className="text-[11px] font-mono text-muted hover:text-danger px-1.5 py-0.5 rounded"
                  >
                    del
                  </button>
                </div>
              </div>
              {s.nodes.length > 0 && (
                <div className="px-4 pb-3 pt-1 border-t border-border">
                  <NodeTree
                    nodes={s.nodes}
                    parentId={null}
                    depth={0}
                    onAddChild={(parentId) => {
                      setNodeForm({
                        title: "",
                        kind: "task",
                        config: { description: "", required: false, priority: "medium" },
                      });
                      setSelectedFiles([]);
                      setNodeModal({ open: true, stageId: s.id, parentId, node: null });
                    }}
                    onRename={(node) => {
                      setNodeForm({
                        title: node.title,
                        kind: node.kind,
                        config: node.config ?? {},
                      });
                      setSelectedFiles([]);
                      setNodeModal({
                        open: true,
                        stageId: s.id,
                        parentId: node.parentId,
                        node,
                      });
                    }}
                    onDelete={(nodeId) => deleteNode(s.id, nodeId)}
                    onMove={(nodeId, direction) => moveNode(s.id, nodeId, direction)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <Modal
        open={stageModal.open}
        title={stageModal.stage ? "Edit stage" : "New stage"}
        onClose={() => setStageModal({ open: false, stage: null })}
      >
        <Field label="Stage name">
          <TextInput
            autoFocus
            value={stageForm.name}
            placeholder="Investigation"
            onChange={(e) => setStageForm({ ...stageForm, name: e.target.value })}
          />
        </Field>
        <Field label="Description">
          <TextArea
            value={stageForm.description}
            placeholder="What happens in this stage"
            onChange={(e) => setStageForm({ ...stageForm, description: e.target.value })}
          />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton onClick={() => setStageModal({ open: false, stage: null })}>
            Cancel
          </GhostButton>
          <PrimaryButton onClick={saveStage}>{stageModal.stage ? "Save" : "Add"}</PrimaryButton>
        </div>
      </Modal>

      <Modal
        open={workflowUploadOpen}
        title="Add workflow supporting documents"
        onClose={() => setWorkflowUploadOpen(false)}
      >
        <Field label="Supporting files">
          <FileUpload files={workflowSelectedFiles} onChange={setWorkflowSelectedFiles} />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton onClick={() => setWorkflowUploadOpen(false)}>Cancel</GhostButton>
          <PrimaryButton
            disabled={workflowSelectedFiles.length === 0}
            onClick={() => {
              void (async () => {
                try {
                  for (const file of workflowSelectedFiles) {
                    await upload(file, "workflow", wf.id);
                  }
                  setWorkflowSelectedFiles([]);
                  setWorkflowUploadOpen(false);
                } catch (error) {
                  window.alert(error instanceof Error ? error.message : "Upload failed.");
                }
              })();
            }}
          >
            Upload
          </PrimaryButton>
        </div>
      </Modal>

      <Modal
        open={nodeModal.open}
        title={nodeModal.node ? "Edit item" : nodeModal.parentId ? "New sub-item" : "New item"}
        onClose={() => setNodeModal({ open: false, stageId: "", parentId: null, node: null })}
      >
        <Field label="Title">
          <TextInput
            autoFocus
            value={nodeForm.title}
            placeholder="Collect evidence logs"
            onChange={(e) => setNodeForm({ ...nodeForm, title: e.target.value })}
          />
        </Field>
        <Field label="Type">
          <Select
            disabled={Boolean(nodeModal.node)}
            value={nodeForm.kind}
            onChange={(e) => {
              const kind = e.target.value as NodeKind;
              setNodeForm({
                ...nodeForm,
                kind,
                config:
                  kind === "task"
                    ? { description: "", required: false, priority: "medium" }
                    : { reasonRequired: true },
              });
            }}
          >
            <option value="task">Task</option>
            <option value="approval">Approval gate</option>
          </Select>
        </Field>
        {nodeForm.kind === "task" ? (
          <>
            <Field label="Description">
              <TextArea
                value={
                  typeof nodeForm.config["description"] === "string"
                    ? nodeForm.config["description"]
                    : ""
                }
                onChange={(event) =>
                  setNodeForm({
                    ...nodeForm,
                    config: { ...nodeForm.config, description: event.target.value },
                  })
                }
              />
            </Field>
            <Field label="Priority">
              <Select
                value={
                  nodeForm.config["priority"] === "high" || nodeForm.config["priority"] === "low"
                    ? nodeForm.config["priority"]
                    : "medium"
                }
                onChange={(event) =>
                  setNodeForm({
                    ...nodeForm,
                    config: { ...nodeForm.config, priority: event.target.value },
                  })
                }
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-sm text-muted">
              <input
                type="checkbox"
                checked={nodeForm.config["required"] === true}
                onChange={(event) =>
                  setNodeForm({
                    ...nodeForm,
                    config: { ...nodeForm.config, required: event.target.checked },
                  })
                }
              />
              Required for stage completion
            </label>
            <Field label="Assign to">
              <Select
                value={(() => {
                  const rule = nodeForm.config["assigneeRule"];
                  if (
                    rule &&
                    typeof rule === "object" &&
                    "type" in rule &&
                    "id" in rule &&
                    (rule.type === "user" || rule.type === "team") &&
                    typeof rule.id === "string"
                  ) {
                    return `${rule.type}:${rule.id}`;
                  }
                  return "";
                })()}
                onChange={(event) => {
                  const [type, id] = event.target.value.split(":");
                  const config = { ...nodeForm.config };
                  if ((type === "user" || type === "team") && id) {
                    config["assigneeRule"] = { type, id };
                  } else {
                    delete config["assigneeRule"];
                  }
                  setNodeForm({ ...nodeForm, config });
                }}
              >
                <option value="">Unassigned</option>
                <optgroup label="Users">
                  {users.map((user) => (
                    <option key={user.id} value={`user:${user.id}`}>
                      {user.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Teams">
                  {teams.map((team) => (
                    <option key={team.id} value={`team:${team.id}`}>
                      {team.name}
                    </option>
                  ))}
                </optgroup>
              </Select>
            </Field>
            <Field label="Due in (days)">
              <TextInput
                type="number"
                min={1}
                max={3650}
                value={
                  typeof nodeForm.config["durationDays"] === "number"
                    ? nodeForm.config["durationDays"]
                    : ""
                }
                onChange={(event) =>
                  setNodeForm({
                    ...nodeForm,
                    config: {
                      ...nodeForm.config,
                      durationDays: event.target.value ? Number(event.target.value) : undefined,
                    },
                  })
                }
              />
            </Field>
          </>
        ) : (
          <>
            <Field label="Approver">
              <Select
                value={(() => {
                  const approver = nodeForm.config["approver"];
                  if (
                    approver &&
                    typeof approver === "object" &&
                    "type" in approver &&
                    "id" in approver &&
                    (approver.type === "user" || approver.type === "role") &&
                    typeof approver.id === "string"
                  ) {
                    return `${approver.type}:${approver.id}`;
                  }
                  return "";
                })()}
                onChange={(event) => {
                  const [type, id] = event.target.value.split(":");
                  const config = { ...nodeForm.config };
                  if ((type === "user" || type === "role") && id) {
                    config["approver"] = { type, id };
                  } else {
                    delete config["approver"];
                  }
                  setNodeForm({ ...nodeForm, config });
                }}
              >
                <option value="">Select an approver</option>
                <optgroup label="Users">
                  {users.map((user) => (
                    <option key={user.id} value={`user:${user.id}`}>
                      {user.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Roles">
                  {roles.map((role) => (
                    <option key={role.id} value={`role:${role.id}`}>
                      {role.name}
                    </option>
                  ))}
                </optgroup>
              </Select>
            </Field>
            <Field label="Approval expires in (hours)">
              <TextInput
                type="number"
                min={1}
                max={8760}
                value={
                  typeof nodeForm.config["expiresInHours"] === "number"
                    ? nodeForm.config["expiresInHours"]
                    : ""
                }
                onChange={(event) =>
                  setNodeForm({
                    ...nodeForm,
                    config: {
                      ...nodeForm.config,
                      expiresInHours: event.target.value ? Number(event.target.value) : undefined,
                    },
                  })
                }
              />
            </Field>
            <p className="text-xs text-muted">
              An approval reason is required when the case is created.
            </p>
          </>
        )}
        <Field label="Task Supporting Files">
          <FileUpload files={selectedFiles} onChange={setSelectedFiles} />
        </Field>
        {nodeModal.node && (
          <div className="rounded-lg border border-border">
            <FileAttachmentList
              relationships={attachmentRelationships.filter(
                (relationship) =>
                  relationship.entityType === "workflow_task" &&
                  relationship.entityId === nodeModal.node?.id,
              )}
              metadata={metadata}
              onRemove={(relationship) => {
                if (window.confirm("Remove this attachment from the task?")) {
                  void removeAttachment(relationship.id).catch((error: unknown) =>
                    window.alert(
                      error instanceof Error ? error.message : "Unable to unlink document.",
                    ),
                  );
                }
              }}
              onView={(fileId) => {
                setPreviewFile(metadata[fileId] ?? null);
              }}
              emptyText="No supporting files yet."
            />
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton
            onClick={() => setNodeModal({ open: false, stageId: "", parentId: null, node: null })}
          >
            Cancel
          </GhostButton>
          <PrimaryButton onClick={() => void saveNode()}>
            {nodeModal.node ? "Save" : "Add"}
          </PrimaryButton>
        </div>
      </Modal>
      <Modal open={!!previewFile} title="File preview" onClose={() => setPreviewFile(null)}>
        <FilePreview file={previewFile} />
      </Modal>

      <Modal open={confirmDelete} title="Archive workflow" onClose={() => setConfirmDelete(false)}>
        <p className="text-sm text-muted">
          Archive <span className="text-foreground font-medium">{wf.name}</span>? {running.length}{" "}
          related case{running.length === 1 ? "" : "s"} remain available on their pinned workflow
          version.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <GhostButton onClick={() => setConfirmDelete(false)}>Cancel</GhostButton>
          <button
            onClick={() => {
              void deleteWorkflow(wf.id)
                .then(() => navigate({ to: "/workflows" }))
                .catch((error: unknown) =>
                  window.alert(
                    error instanceof Error ? error.message : "Unable to archive workflow.",
                  ),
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
