import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import { Field, Modal, PrimaryButton, Select, Tag, TextInput } from "@/components/bits";
import { formatBytes, timeAgo, useResolve } from "@/lib/resolve-store";
import { FileUpload } from "@/components/files/FileUpload";
import { FilePreview } from "@/components/files/FilePreview";
import { useFileAttachments } from "@/hooks/useFileAttachments";
import {
  downloadDocument,
  downloadDocumentVersion,
  listDocumentVersions,
  uploadDocumentVersion,
  type DocumentVersionDto,
} from "@/services/documentsApi";
import { toStoredFileMetadata, type StoredFileMetadata } from "@/types/file.types";
import { useAuthorization } from "@/auth/context/AuthContext";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/documents/")({ component: DocumentsPage });

function DocumentsPage() {
  const { documents, cases, deleteDocument, reload, ready } = useResolve();
  const { hasPermission, canAccessDocument, canAccessFile, canAccessCase, canPerformAction } =
    useAuthorization();
  const { accessToken } = useAuth();
  const { upload } = useFileAttachments();
  const [query, setQuery] = useState("");
  const [scan, setScan] = useState("all");
  const [caseFilter, setCaseFilter] = useState("all");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [processing, setProcessing] = useState(false);
  const [previewFile, setPreviewFile] = useState<StoredFileMetadata | null>(null);
  const [caseId, setCaseId] = useState(cases[0]?.id ?? "");
  const [metadata, setMetadata] = useState<Record<string, StoredFileMetadata>>({});
  const [versionDocument, setVersionDocument] = useState<(typeof documents)[number] | null>(null);
  const [versions, setVersions] = useState<DocumentVersionDto[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionFiles, setVersionFiles] = useState<File[]>([]);
  const [versionUploading, setVersionUploading] = useState(false);

  useEffect(() => {
    setMetadata(Object.fromEntries(documents.map((item) => [item.id, toStoredFileMetadata(item)])));
  }, [documents]);

  const accessibleCases = useMemo(
    () => cases.filter((item) => canAccessCase(item.id)),
    [cases, canAccessCase],
  );

  useEffect(() => {
    if (!accessibleCases.some((item) => item.id === caseId)) {
      setCaseId(accessibleCases[0]?.id ?? "");
    }
  }, [caseId, accessibleCases]);
  const selectedCase = accessibleCases.find((item) => item.id === caseId);

  const filtered = useMemo(
    () =>
      documents.filter((document) => {
        if (!canAccessDocument(document.id)) return false;
        if (scan !== "all" && document.scanStatus !== scan) return false;
        if (caseFilter !== "all" && document.caseId !== caseFilter) return false;
        return document.filename.toLowerCase().includes(query.toLowerCase());
      }),
    [documents, query, scan, caseFilter, canAccessDocument],
  );

  const openVersionHistory = async (item: (typeof documents)[number]) => {
    if (!accessToken) {
      window.alert("Your session has expired. Sign in again.");
      return;
    }
    setVersionDocument(item);
    setVersions([]);
    setVersionsLoading(true);
    try {
      setVersions(await listDocumentVersions(item.id, accessToken));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Unable to load document versions.");
      setVersionDocument(null);
    } finally {
      setVersionsLoading(false);
    }
  };

  if (!ready) return null;

  return (
    <Shell
      breadcrumb={<Crumb parts={["Operations", "Documents"]} />}
      actions={
        hasPermission("documents.upload") ? (
          <PrimaryButton onClick={() => setUploadOpen(true)}>+ Upload document</PrimaryButton>
        ) : null
      }
    >
      <div className="mx-auto max-w-[1100px] px-6 py-6">
        <div className="rise">
          <h1 className="text-2xl font-bold tracking-tight">Documents</h1>
          <p className="mt-1 text-sm text-muted">
            Authorized documents, scan states and versioned service metadata.
          </p>
        </div>
        <div className="rise mt-5 flex flex-wrap gap-2">
          <TextInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search filename"
            className="min-w-[240px] flex-1"
          />
          <Select value={scan} onChange={(event) => setScan(event.target.value)}>
            <option value="all">All scan states</option>
            <option value="pending">Pending</option>
            <option value="clean">Clean</option>
            <option value="infected">Infected</option>
            <option value="failed">Failed</option>
          </Select>
          <Select value={caseFilter} onChange={(event) => setCaseFilter(event.target.value)}>
            <option value="all">All cases</option>
            {cases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.ref}
              </option>
            ))}
          </Select>
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
                  <th className="px-4 py-3">Filename</th>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Scan</th>
                  <th className="px-4 py-3">Uploaded</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((document) => {
                  const caseRecord = cases.find((item) => item.id === document.caseId);
                  return (
                    <tr key={document.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 font-medium">{document.filename}</td>
                      <td className="px-4 py-3">
                        {caseRecord ? (
                          <Link
                            to="/cases/$id"
                            params={{ id: caseRecord.id }}
                            className="text-primary"
                          >
                            {caseRecord.ref}
                          </Link>
                        ) : (
                          "Unlinked"
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted">{formatBytes(document.sizeBytes)}</td>
                      <td className="px-4 py-3">
                        <Tag
                          tone={
                            document.scanStatus === "clean"
                              ? "success"
                              : document.scanStatus === "infected" ||
                                  document.scanStatus === "failed"
                                ? "danger"
                                : "warn"
                          }
                        >
                          {document.scanStatus.toUpperCase()}
                        </Tag>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {timeAgo(document.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          {document.fileId && (
                            <>
                              {canPerformAction("documents.view") && (
                                <button
                                  className="text-xs text-primary"
                                  onClick={async () => {
                                    if (!document.fileId || !canAccessFile(document.fileId)) {
                                      window.alert("You do not have permission to view this file.");
                                      return;
                                    }
                                    try {
                                      setPreviewFile(metadata[document.fileId] ?? null);
                                    } catch (error) {
                                      window.alert(
                                        error instanceof Error
                                          ? error.message
                                          : "Unable to open file.",
                                      );
                                    }
                                  }}
                                >
                                  View
                                </button>
                              )}
                              {canPerformAction("documents.view") && (
                                <button
                                  className="text-xs text-muted"
                                  onClick={() => void openVersionHistory(document)}
                                >
                                  Versions
                                </button>
                              )}
                              {canPerformAction("documents.download") && (
                                <button
                                  className="text-xs text-muted"
                                  onClick={() => {
                                    if (!document.fileId || !canAccessFile(document.fileId)) {
                                      window.alert(
                                        "You do not have permission to download this file.",
                                      );
                                      return;
                                    }
                                    if (!accessToken) {
                                      window.alert("Your session has expired. Sign in again.");
                                      return;
                                    }
                                    void downloadDocument(
                                      document.fileId,
                                      document.filename,
                                      accessToken,
                                    ).catch((error: unknown) =>
                                      window.alert(
                                        error instanceof Error ? error.message : "Download failed.",
                                      ),
                                    );
                                  }}
                                >
                                  Download
                                </button>
                              )}
                            </>
                          )}
                          {canPerformAction("documents.delete") && (
                            <button
                              className="text-xs text-danger"
                              onClick={() => {
                                if (!window.confirm(`Archive ${document.filename}?`)) return;
                                if (
                                  (document.fileId && !canAccessFile(document.fileId)) ||
                                  !canAccessDocument(document.id)
                                ) {
                                  window.alert(
                                    "You do not have permission to delete this document.",
                                  );
                                  return;
                                }
                                void deleteDocument(document.id).catch((error: unknown) =>
                                  window.alert(
                                    error instanceof Error
                                      ? error.message
                                      : "Unable to archive document.",
                                  ),
                                );
                              }}
                            >
                              Archive
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtered.length === 0 && (
            <div className="p-10 text-center text-sm text-muted">
              No documents match the current filters.
            </div>
          )}
        </div>
      </div>
      <Modal open={uploadOpen} title="Upload document" onClose={() => setUploadOpen(false)}>
        <Field label="Files">
          <FileUpload files={selectedFiles} onChange={setSelectedFiles} disabled={processing} />
        </Field>
        <Field label="Case">
          <Select
            value={caseId}
            disabled={accessibleCases.length === 0 || processing}
            onChange={(event) => setCaseId(event.target.value)}
          >
            {accessibleCases.length === 0 && (
              <option value="">No accessible cases available</option>
            )}
            {accessibleCases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.ref} · {item.title}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setUploadOpen(false)}
            disabled={processing}
            className="px-3 py-2 text-sm text-muted"
          >
            Cancel
          </button>
          <PrimaryButton
            disabled={!selectedFiles.length || !selectedCase || processing}
            onClick={async () => {
              if (!canPerformAction("documents.upload")) {
                window.alert("You do not have permission to upload documents.");
                return;
              }
              if (!selectedCase) {
                window.alert("Select an accessible case before uploading documents.");
                return;
              }
              setProcessing(true);
              try {
                for (const file of selectedFiles) {
                  await upload(file, "case", selectedCase.id);
                }
                setUploadOpen(false);
                setSelectedFiles([]);
              } catch (error) {
                window.alert(error instanceof Error ? error.message : "Upload failed.");
              } finally {
                setProcessing(false);
              }
            }}
          >
            {processing ? "Uploading..." : "Upload"}
          </PrimaryButton>
        </div>
      </Modal>
      <Modal open={!!previewFile} title="File preview" onClose={() => setPreviewFile(null)}>
        <FilePreview file={previewFile} />
      </Modal>
      <Modal
        open={!!versionDocument}
        title={versionDocument ? `Versions · ${versionDocument.filename}` : "Document versions"}
        onClose={() => {
          setVersionDocument(null);
          setVersionFiles([]);
        }}
      >
        {canPerformAction("documents.upload") && (
          <div className="space-y-2 border-b border-border pb-4">
            <Field label="Upload a new version">
              <FileUpload
                files={versionFiles}
                onChange={setVersionFiles}
                disabled={versionUploading}
              />
            </Field>
            <div className="flex justify-end">
              <PrimaryButton
                disabled={!versionDocument || versionFiles.length === 0 || versionUploading}
                onClick={() => {
                  if (!versionDocument || !accessToken) return;
                  void (async () => {
                    setVersionUploading(true);
                    try {
                      for (const file of versionFiles) {
                        await uploadDocumentVersion(versionDocument.id, file, accessToken);
                      }
                      setVersionFiles([]);
                      setVersions(await listDocumentVersions(versionDocument.id, accessToken));
                      await reload();
                    } catch (error) {
                      window.alert(
                        error instanceof Error
                          ? error.message
                          : "Unable to upload document version.",
                      );
                    } finally {
                      setVersionUploading(false);
                    }
                  })();
                }}
              >
                {versionUploading ? "Uploading..." : "Upload version"}
              </PrimaryButton>
            </div>
          </div>
        )}
        {versionsLoading ? (
          <p className="py-6 text-sm text-muted">Loading version history...</p>
        ) : versions.length > 0 ? (
          <div className="mt-4 divide-y divide-border">
            {versions.map((version) => (
              <div key={version.versionNumber} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    Version {version.versionNumber} · {version.filename}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {formatBytes(version.sizeBytes)} · {version.scanStatus.toUpperCase()} ·{" "}
                    {timeAgo(version.createdAt)}
                  </p>
                  <p className="mt-1 truncate font-mono text-[10px] text-muted">
                    SHA-256 {version.checksum}
                  </p>
                </div>
                {canPerformAction("documents.download") && (
                  <button
                    className="text-xs text-primary disabled:opacity-40"
                    disabled={
                      version.scanStatus.toLowerCase() !== "clean" ||
                      !accessToken ||
                      !versionDocument
                    }
                    onClick={() => {
                      if (!versionDocument || !accessToken) return;
                      void downloadDocumentVersion(
                        versionDocument.id,
                        version.versionNumber,
                        version.filename,
                        accessToken,
                      ).catch((error: unknown) =>
                        window.alert(
                          error instanceof Error
                            ? error.message
                            : "Unable to download document version.",
                        ),
                      );
                    }}
                  >
                    Download
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          !versionsLoading && <p className="py-6 text-sm text-muted">No versions are available.</p>
        )}
      </Modal>
    </Shell>
  );
}
