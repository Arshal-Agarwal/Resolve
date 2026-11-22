import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import {
  DangerButton,
  Field,
  Modal,
  PrimaryButton,
  Select,
  Tag,
  TextInput,
} from "@/components/bits";

export const Route = createFileRoute("/demo/crud")({
  head: () => ({
    meta: [
      { title: "SQLite CRUD Demo — Resolve" },
      {
        name: "description",
        content: "Demonstrates persistent SQLite database operations in Resolve.",
      },
    ],
  }),
  component: CrudDemoPage,
});

type DemoRecord = {
  id: number;
  name: string;
  email: string;
  department: string;
  designation: string;
  status: "Active" | "Inactive";
  created_at: string;
  updated_at: string | null;
};

type RecordsResponse = {
  records: DemoRecord[];
  summary: {
    total: number;
    active: number;
    departments: { department: string; count: number }[];
  };
};

type RecordForm = Omit<DemoRecord, "id" | "created_at" | "updated_at">;
type Notice = { tone: "success" | "error"; message: string };

const API_BASE_URL = import.meta.env["VITE_DEMO_API_URL"] || "http://127.0.0.1:8001";
const EMPTY_FORM: RecordForm = {
  name: "",
  email: "",
  department: "Engineering",
  designation: "",
  status: "Active",
};

async function requestApi<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${API_BASE_URL}/api/demo-records${path}`, {
    ...init,
    headers,
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null &&
      "message" in payload.error &&
      typeof payload.error.message === "string"
        ? payload.error.message
        : undefined;
    throw new Error(message || `Request failed with status ${response.status}.`);
  }
  return payload as T;
}

function CrudDemoPage() {
  const [records, setRecords] = useState<DemoRecord[]>([]);
  const [summary, setSummary] = useState<RecordsResponse["summary"]>({
    total: 0,
    active: 0,
    departments: [],
  });
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState("");
  const [settledSearch, setSettledSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState<DemoRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<RecordForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<DemoRecord | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    const timeout = window.setTimeout(() => setSettledSearch(search.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams();
    if (settledSearch) query.set("search", settledSearch);
    if (department !== "all") query.set("department", department);
    if (status !== "all") query.set("status", status);
    const queryString = query.toString();
    const suffix = queryString ? `?${queryString}` : "";

    setLoading(true);
    requestApi<RecordsResponse>(suffix, { signal: controller.signal })
      .then((result) => {
        setRecords(result.records);
        setSummary(result.summary);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const message = error instanceof Error ? error.message : "Unable to load records.";
        setNotice({ tone: "error", message });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [settledSearch, department, status, refreshKey]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const activeRate = useMemo(
    () => (summary.total ? Math.round((summary.active / summary.total) * 100) : 0),
    [summary.active, summary.total],
  );

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM });
    setFormOpen(true);
  };

  const openEdit = (record: DemoRecord) => {
    setEditing(record);
    setForm({
      name: record.name,
      email: record.email,
      department: record.department,
      designation: record.designation,
      status: record.status,
    });
    setFormOpen(true);
  };

  const submitForm = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    try {
      const path = editing ? `/${editing.id}` : "";
      await requestApi<{ record: DemoRecord }>(path, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      setFormOpen(false);
      setNotice({
        tone: "success",
        message: editing ? "Record updated successfully." : "Record added successfully.",
      });
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setNotice({
        tone: "error",
        message: error instanceof Error ? error.message : "Unable to save record.",
      });
    } finally {
      setSaving(false);
    }
  };

  const deleteSelected = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await requestApi<{ message: string }>(`/${confirmDelete.id}`, { method: "DELETE" });
      setNotice({ tone: "success", message: `${confirmDelete.name} was deleted.` });
      setConfirmDelete(null);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setNotice({
        tone: "error",
        message: error instanceof Error ? error.message : "Unable to delete record.",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Shell breadcrumb={<Crumb parts={["Demonstration", "SQLite CRUD"]} />}>
      <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="rise">
            <div className="mb-2 flex items-center gap-2">
              <Tag tone="primary">PERSISTENT SQLITE</Tag>
              <span className="text-xs text-muted">Standalone database demo</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Resolve Database Management Demo
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Demonstrates persistent SQLite create, read, update and delete operations. Records are
              stored in a local database file and survive restarts.
            </p>
          </div>
          <PrimaryButton onClick={openCreate} className="shrink-0">
            + Add Record
          </PrimaryButton>
        </div>

        <section className="rise mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <KpiCard label="Total records" value={summary.total} detail="Stored in SQLite" />
          <KpiCard
            label="Active records"
            value={summary.active}
            detail={`${activeRate}% of all records`}
            tone="success"
          />
          <KpiCard
            label="Departments"
            value={summary.departments.length}
            detail="Represented in the database"
            tone="primary"
          />
        </section>

        <section className="rise mt-6 rounded-xl border border-border bg-surface p-4 backdrop-blur-xl sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Employee records</h2>
              <p className="mt-0.5 text-xs text-muted">
                Search, filter and manage records stored in the SQLite database.
              </p>
            </div>
            <span className="font-mono text-xs text-muted">
              {records.length} shown / {summary.total} total
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <TextInput
              aria-label="Search by name or email"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name or email"
              className="min-w-[220px] flex-1"
            />
            <Select
              aria-label="Filter by department"
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              className="min-w-[170px]"
            >
              <option value="all">All departments</option>
              {summary.departments.map((item) => (
                <option key={item.department} value={item.department}>
                  {item.department} ({item.count})
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="min-w-[140px]"
            >
              <option value="all">All statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </Select>
          </div>

          <div className="mt-4 overflow-hidden rounded-lg border border-border">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="bg-foreground/[0.025]">
                  <tr className="border-b border-border text-[10px] font-mono uppercase tracking-[0.12em] text-muted">
                    <th className="px-4 py-3">Name / email</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Designation</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((record) => (
                    <tr
                      key={record.id}
                      className="border-b border-border last:border-0 hover:bg-foreground/[0.025]"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium">{record.name}</div>
                        <div className="mt-0.5 text-xs text-muted">{record.email}</div>
                      </td>
                      <td className="px-4 py-3 text-muted">{record.department}</td>
                      <td className="px-4 py-3">{record.designation}</td>
                      <td className="px-4 py-3">
                        <Tag tone={record.status === "Active" ? "success" : "muted"}>
                          {record.status.toUpperCase()}
                        </Tag>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {formatDate(record.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => openEdit(record)}
                          className="rounded-md px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => setConfirmDelete(record)}
                          className="rounded-md px-2.5 py-1.5 text-xs font-medium text-danger hover:bg-danger/10"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {loading ? (
              <div className="p-10 text-center text-sm text-muted" role="status">
                Loading records from SQLite…
              </div>
            ) : records.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-medium">No records found</p>
                <p className="mt-1 text-xs text-muted">
                  {summary.total === 0
                    ? "Add a record to get started."
                    : "Try changing the search or filters."}
                </p>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <Modal
        open={formOpen}
        title={editing ? "Edit record" : "Add a record"}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={submitForm} className="space-y-3">
          <Field label="Full name">
            <TextInput
              required
              maxLength={200}
              autoComplete="name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Alex Morgan"
            />
          </Field>
          <Field label="Email address">
            <TextInput
              required
              type="email"
              maxLength={200}
              autoComplete="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="alex.morgan@example.com"
            />
          </Field>
          <Field label="Department">
            <TextInput
              required
              maxLength={200}
              value={form.department}
              onChange={(event) => setForm({ ...form, department: event.target.value })}
              placeholder="Engineering"
            />
          </Field>
          <Field label="Designation">
            <TextInput
              required
              maxLength={200}
              value={form.designation}
              onChange={(event) => setForm({ ...form, designation: event.target.value })}
              placeholder="Software Engineer"
            />
          </Field>
          <Field label="Status">
            <Select
              value={form.status}
              onChange={(event) =>
                setForm({ ...form, status: event.target.value as RecordForm["status"] })
              }
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </Select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-foreground/5"
            >
              Cancel
            </button>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? "Saving…" : editing ? "Save changes" : "Add record"}
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      <Modal open={!!confirmDelete} title="Delete record?" onClose={() => setConfirmDelete(null)}>
        <p className="text-sm text-muted">
          This permanently removes{" "}
          <span className="font-semibold text-foreground">{confirmDelete?.name}</span> from the
          SQLite database.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={() => setConfirmDelete(null)}
            className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-foreground/5"
          >
            Cancel
          </button>
          <DangerButton onClick={() => void deleteSelected()} disabled={deleting}>
            {deleting ? "Deleting…" : "Delete record"}
          </DangerButton>
        </div>
      </Modal>

      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`fixed bottom-4 right-4 z-[70] w-[min(400px,calc(100vw-32px))] rounded-xl border p-4 text-sm shadow-xl backdrop-blur-xl ${
            notice.tone === "error"
              ? "border-danger/30 bg-surface-solid text-danger"
              : "border-success/30 bg-surface-solid text-success"
          }`}
        >
          {notice.message}
        </div>
      )}
    </Shell>
  );
}

function KpiCard({
  label,
  value,
  detail,
  tone = "muted",
}: {
  label: string;
  value: number;
  detail: string;
  tone?: "muted" | "success" | "primary";
}) {
  const valueTone =
    tone === "success" ? "text-success" : tone === "primary" ? "text-primary" : "text-foreground";
  return (
    <div className="rounded-xl border border-border bg-surface p-4 backdrop-blur-xl">
      <p className="text-xs font-medium text-muted">{label}</p>
      <div className="mt-2 flex items-end justify-between gap-2">
        <p className={`text-3xl font-bold tracking-tight ${valueTone}`}>{value}</p>
        <p className="pb-1 text-right text-[11px] text-muted">{detail}</p>
      </div>
    </div>
  );
}

function formatDate(value: string) {
  const date = new Date(`${value.replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
