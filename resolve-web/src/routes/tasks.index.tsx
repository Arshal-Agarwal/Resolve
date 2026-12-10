import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import { Field, Modal, PrimaryButton, Select, Tag, TextArea, TextInput } from "@/components/bits";
import { useResolve, type TaskRecord, type TaskStatus } from "@/lib/resolve-store";
import { FileUpload } from "@/components/files/FileUpload";
import { useFileAttachments } from "@/hooks/useFileAttachments";
import { FileAttachmentList } from "@/components/files/FileAttachmentList";
import { FilePreview } from "@/components/files/FilePreview";
import { toStoredFileMetadata, type StoredFileMetadata } from "@/types/file.types";
import { useAuthorization } from "@/auth/context/AuthContext";

export const Route = createFileRoute("/tasks/")({ component: TasksPage });

function TasksPage() {
  const {
    tasks,
    cases,
    documents,
    users,
    teams,
    createTask,
    updateTask,
    deleteTask,
    completeTask,
    removeAttachment,
    attachmentRelationships,
    ready,
  } = useResolve();
  const { currentUser, hasPermission, canAccessTask, canPerformAction, canEditRecord } =
    useAuthorization();
  const { upload } = useFileAttachments();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [assignee, setAssignee] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<TaskRecord | null>(null);
  const [pendingAttachmentTask, setPendingAttachmentTask] = useState<TaskRecord | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [metadata, setMetadata] = useState<Record<string, StoredFileMetadata>>({});
  const [previewFile, setPreviewFile] = useState<StoredFileMetadata | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    caseId: "",
    assignee: "",
    status: "pending" as TaskStatus,
    priority: "medium",
    dueDate: "",
    requiredForStage: false,
    dependsOnTaskIds: [] as string[],
  });

  useEffect(() => {
    setMetadata(
      Object.fromEntries(
        documents.map((document) => [document.id, toStoredFileMetadata(document)]),
      ),
    );
  }, [documents]);

  const caseById = new Map(cases.map((item) => [item.id, item]));
  const teamById = new Map(teams.map((item) => [item.id, item]));
  const filtered = useMemo(
    () =>
      tasks
        .filter((task) => {
          if (!canAccessTask(task.id)) return false;
          if (status !== "all" && task.status !== status) return false;
          if (assignee !== "all" && task.assignee !== assignee) return false;
          const text = `${task.title} ${task.description} ${task.assignee}`.toLowerCase();
          return text.includes(query.toLowerCase());
        })
        .filter((task) =>
          `${task.title} ${task.description} ${task.assignee}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        ),
    [tasks, status, assignee, query, canAccessTask],
  );

  const openCreate = () => {
    if (pendingAttachmentTask) {
      setCreateOpen(true);
      return;
    }
    setEditing(null);
    setSelectedFiles([]);
    setForm({
      title: "",
      description: "",
      caseId: cases[0]?.id ?? "",
      assignee: users[0] ? `user:${users[0].id}` : teams[0] ? `team:${teams[0].id}` : "",
      status: "pending",
      priority: "medium",
      dueDate: "",
      requiredForStage: false,
      dependsOnTaskIds: [],
    });
    setCreateOpen(true);
  };
  const openEdit = (task: TaskRecord) => {
    if (pendingAttachmentTask) return;
    setEditing(task);
    setSelectedFiles([]);
    setForm({
      title: task.title,
      description: task.description,
      caseId: task.caseId,
      assignee: task.assigneeTeamId
        ? `team:${task.assigneeTeamId}`
        : task.assigneeUserId
          ? `user:${task.assigneeUserId}`
          : "",
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate ? task.dueDate.slice(0, 10) : "",
      requiredForStage: task.requiredForStage,
      dependsOnTaskIds:
        task.dependsOnTaskIds ?? (task.dependsOnTaskId ? [task.dependsOnTaskId] : []),
    });
    setCreateOpen(true);
  };
  const uploadTaskAttachments = async (task: TaskRecord) => {
    const resourceType = task.workflowInstanceId ? "workflow_task" : "case_task";
    for (const file of selectedFiles) {
      await upload(file, resourceType, task.id);
      setSelectedFiles((current) => current.filter((selected) => selected !== file));
    }
  };
  const saveTask = async () => {
    if (!form.title.trim() || !form.caseId) return;
    if (
      (editing && !canEditRecord(editing)) ||
      (!editing && !pendingAttachmentTask && !canPerformAction("case_tasks.create"))
    ) {
      window.alert("You do not have permission to manage this task.");
      return;
    }
    if (pendingAttachmentTask) {
      await uploadTaskAttachments(pendingAttachmentTask);
      setPendingAttachmentTask(null);
      setCreateOpen(false);
      setSelectedFiles([]);
      return;
    }
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      caseId: form.caseId,
      ...(currentUser?.organizationId ? { organizationId: currentUser.organizationId } : {}),
      ...(currentUser?.id ? { createdBy: currentUser.id } : {}),
      ...(form.assignee.startsWith("user:")
        ? { assigneeUserId: form.assignee.slice("user:".length) }
        : {}),
      assignedRoleIds: [],
      relatedUserIds: form.assignee.startsWith("user:")
        ? [form.assignee.slice("user:".length)]
        : [],
      assignee:
        users.find((user) => `user:${user.id}` === form.assignee)?.name ||
        teams.find((team) => `team:${team.id}` === form.assignee)?.name ||
        "",
      status: editing ? form.status : "pending",
      ...(form.assignee.startsWith("team:")
        ? { assigneeTeamId: form.assignee.slice("team:".length) }
        : { assigneeTeamId: null }),
      ...(editing && form.status !== editing.status ? { status: form.status } : {}),
      priority: form.priority as TaskRecord["priority"],
      dueDate: form.dueDate ? new Date(`${form.dueDate}T12:00:00`).toISOString() : null,
      requiredForStage: form.requiredForStage,
      dependsOnTaskIds: form.dependsOnTaskIds,
    };
    if (editing) {
      await updateTask(editing.id, payload);
      await uploadTaskAttachments(editing);
      setCreateOpen(false);
      setSelectedFiles([]);
    } else {
      const task = await createTask(payload);
      setPendingAttachmentTask(task);
      await uploadTaskAttachments(task);
      setPendingAttachmentTask(null);
      setCreateOpen(false);
      setSelectedFiles([]);
    }
  };

  if (!ready) return null;

  const toneForStatus = (value: TaskStatus) =>
    value === "completed"
      ? "success"
      : value === "in_progress"
        ? "primary"
        : value === "cancelled"
          ? "danger"
          : "muted";

  return (
    <Shell
      breadcrumb={<Crumb parts={["Operations", "Tasks"]} />}
      actions={
        hasPermission("case_tasks.create") ? (
          <PrimaryButton onClick={openCreate}>+ New task</PrimaryButton>
        ) : null
      }
    >
      <div className="mx-auto max-w-[1100px] px-6 py-6">
        <div className="rise">
          <h1 className="text-2xl font-bold tracking-tight">Tasks</h1>
          <p className="mt-1 text-sm text-muted">
            Track work, dependencies and required-stage assignments.
          </p>
        </div>
        <div className="rise mt-5 flex flex-wrap gap-2">
          <TextInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tasks or assignees"
            className="min-w-[240px] flex-1"
          />
          <Select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In progress</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
            <option value="all">All assignees</option>
            {users.map((user) => (
              <option key={user.id} value={user.name}>
                {user.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="mt-4 space-y-2">
          {filtered.map((task) => (
            <div
              key={task.id}
              className="rise rounded-xl border border-border bg-surface px-4 py-3"
            >
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-medium">{task.title}</p>
                    <Tag tone={toneForStatus(task.status)}>
                      {task.status.replace("_", " ").toUpperCase()}
                    </Tag>
                    {task.requiredForStage && <Tag tone="warn">REQUIRED FOR STAGE</Tag>}
                  </div>
                  <p className="mt-1 text-sm text-muted">{task.description}</p>
                  <div className="mt-2 flex flex-wrap gap-3 font-mono text-[10px] text-muted">
                    <span>{caseById.get(task.caseId)?.ref ?? "Restricted case"}</span>
                    <span>Assignee: {task.assignee}</span>
                    {task.assigneeTeamId && (
                      <span>Team: {teamById.get(task.assigneeTeamId)?.name}</span>
                    )}
                    {task.dependsOnTaskIds && task.dependsOnTaskIds.length > 0 && (
                      <span>
                        Depends on:{" "}
                        {task.dependsOnTaskIds
                          .map(
                            (dependencyId) => tasks.find((item) => item.id === dependencyId)?.title,
                          )
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {canEditRecord(task) && (
                    <button
                      onClick={() => openEdit(task)}
                      className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-foreground/5"
                    >
                      Edit
                    </button>
                  )}
                  {task.status !== "completed" &&
                    canPerformAction("case_tasks.edit") &&
                    (task.assigneeUserId === currentUser?.id || canEditRecord(task)) && (
                      <PrimaryButton
                        onClick={() =>
                          void completeTask(task.id).catch((error: unknown) =>
                            window.alert(
                              error instanceof Error ? error.message : "Unable to complete task.",
                            ),
                          )
                        }
                        className="text-xs"
                      >
                        Complete
                      </PrimaryButton>
                    )}
                  {canPerformAction("case_tasks.delete") && (
                    <button
                      onClick={() =>
                        void deleteTask(task.id).catch((error: unknown) =>
                          window.alert(
                            error instanceof Error ? error.message : "Unable to delete task.",
                          ),
                        )
                      }
                      className="rounded-lg px-2 py-1.5 text-xs text-danger"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
        {filtered.length === 0 && (
          <div className="mt-4 rounded-xl border border-border bg-surface p-10 text-center text-sm text-muted">
            No tasks match the current filters.
          </div>
        )}
      </div>
      <Modal
        open={createOpen}
        title={editing ? "Edit task" : "Create task"}
        onClose={() => setCreateOpen(false)}
      >
        <Field label="Title">
          <TextInput
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
        </Field>
        <Field label="Description">
          <TextArea
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Case">
            <Select
              value={form.caseId}
              disabled={Boolean(editing)}
              onChange={(event) =>
                setForm({ ...form, caseId: event.target.value, dependsOnTaskIds: [] })
              }
            >
              <option value="">Select case</option>
              {cases.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.ref} · {item.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Assignee">
            <Select
              value={form.assignee}
              onChange={(event) => setForm({ ...form, assignee: event.target.value })}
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
          <Field label="Status">
            <Select
              value={form.status}
              disabled={
                !editing || editing.status === "completed" || editing.status === "cancelled"
              }
              onChange={(event) => setForm({ ...form, status: event.target.value as TaskStatus })}
            >
              <option value="pending">Pending</option>
              <option value="in_progress">In progress</option>
              {editing?.status === "completed" && <option value="completed">Completed</option>}
              {editing?.status === "cancelled" && <option value="cancelled">Cancelled</option>}
            </Select>
          </Field>
          <Field label="Priority">
            <Select
              value={form.priority}
              onChange={(event) => setForm({ ...form, priority: event.target.value })}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </Select>
          </Field>
          <Field label="Due date">
            <TextInput
              type="date"
              value={form.dueDate}
              onChange={(event) => setForm({ ...form, dueDate: event.target.value })}
            />
          </Field>
          <Field label="Depends on">
            <Select
              multiple
              value={form.dependsOnTaskIds}
              onChange={(event) =>
                setForm({
                  ...form,
                  dependsOnTaskIds: Array.from(
                    event.currentTarget.selectedOptions,
                    (option) => option.value,
                  ),
                })
              }
            >
              {tasks
                .filter((task) => task.caseId === form.caseId && task.id !== editing?.id)
                .map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.requiredForStage}
            onChange={(event) => setForm({ ...form, requiredForStage: event.target.checked })}
          />
          Required for stage advancement
        </label>
        <Field label="Task Supporting Files">
          <FileUpload files={selectedFiles} onChange={setSelectedFiles} />
        </Field>
        {editing && (
          <div className="rounded-lg border border-border">
            <FileAttachmentList
              relationships={attachmentRelationships.filter(
                (relationship) =>
                  (relationship.entityType === "case_task" ||
                    relationship.entityType === "workflow_task") &&
                  relationship.entityId === editing.id,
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
        <div className="flex justify-end gap-2">
          <button
            onClick={() => {
              if (pendingAttachmentTask) {
                setPendingAttachmentTask(null);
                setSelectedFiles([]);
              }
              setCreateOpen(false);
            }}
            className="px-3 py-2 text-sm text-muted"
          >
            {pendingAttachmentTask ? "Skip upload" : "Cancel"}
          </button>
          <PrimaryButton
            disabled={!form.title.trim() || !form.caseId}
            onClick={() =>
              void saveTask().catch((error: unknown) =>
                window.alert(error instanceof Error ? error.message : "Unable to save task."),
              )
            }
          >
            {pendingAttachmentTask
              ? "Retry supporting-file upload"
              : editing
                ? "Save changes"
                : "Create task"}
          </PrimaryButton>
        </div>
      </Modal>
      <Modal open={!!previewFile} title="File preview" onClose={() => setPreviewFile(null)}>
        <FilePreview file={previewFile} />
      </Modal>
    </Shell>
  );
}
