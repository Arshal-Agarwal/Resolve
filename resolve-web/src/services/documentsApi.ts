import { apiRequest, BackendApiError, newIdempotencyKey } from "@/services/backendApi";
import type { AttachmentEntityType } from "@/types/file.types";

export interface DocumentDto {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
  scanStatus: string;
  associations: Array<{
    id: string;
    resourceType: AttachmentEntityType;
    resourceId: string;
    description?: string | null;
    createdBy?: string;
    createdAt?: string;
  }>;
}

export interface DocumentVersionDto {
  versionNumber: number;
  filename: string;
  sizeBytes: number;
  checksum: string;
  scanStatus: string;
  scannedAt: string | null;
  uploadedBy: string;
  createdAt: string;
}

const pendingKeys = new WeakMap<File, Map<string, string>>();
const pendingVersionKeys = new WeakMap<File, Map<string, string>>();

function getUploadKey(file: File, resourceType: AttachmentEntityType, resourceId: string) {
  const context = `${resourceType}:${resourceId}`;
  let keys = pendingKeys.get(file);
  if (!keys) {
    keys = new Map<string, string>();
    pendingKeys.set(file, keys);
  }
  let key = keys.get(context);
  if (!key) {
    key = newIdempotencyKey();
    keys.set(context, key);
  }
  return key;
}

function getVersionUploadKey(file: File, documentId: string) {
  let keys = pendingVersionKeys.get(file);
  if (!keys) {
    keys = new Map<string, string>();
    pendingVersionKeys.set(file, keys);
  }
  let key = keys.get(documentId);
  if (!key) {
    key = newIdempotencyKey();
    keys.set(documentId, key);
  }
  return key;
}

export async function uploadDocument(
  file: File,
  resourceType: AttachmentEntityType,
  resourceId: string,
  accessToken: string,
): Promise<DocumentDto> {
  const form = new FormData();
  form.append("file", file);
  form.append("resourceType", resourceType);
  form.append("resourceId", resourceId);
  const document = await apiRequest<DocumentDto>("documents", "/api/v1/documents", accessToken, {
    method: "POST",
    headers: { "Idempotency-Key": getUploadKey(file, resourceType, resourceId) },
    body: form,
  });
  pendingKeys.get(file)?.delete(`${resourceType}:${resourceId}`);
  return document;
}

export async function unlinkDocumentAssociation(
  documentId: string,
  associationId: string,
  accessToken: string,
): Promise<void> {
  await apiRequest(
    "documents",
    `/api/v1/documents/${encodeURIComponent(documentId)}/associations/${encodeURIComponent(associationId)}`,
    accessToken,
    { method: "DELETE" },
  );
}

export async function listDocumentVersions(
  documentId: string,
  accessToken: string,
): Promise<DocumentVersionDto[]> {
  const response = await apiRequest<{ content: DocumentVersionDto[] }>(
    "documents",
    `/api/v1/documents/${encodeURIComponent(documentId)}/versions`,
    accessToken,
  );
  return response.content;
}

export async function uploadDocumentVersion(
  documentId: string,
  file: File,
  accessToken: string,
): Promise<void> {
  const form = new FormData();
  form.append("file", file);
  await apiRequest(
    "documents",
    `/api/v1/documents/${encodeURIComponent(documentId)}/versions`,
    accessToken,
    {
      method: "POST",
      headers: { "Idempotency-Key": getVersionUploadKey(file, documentId) },
      body: form,
    },
  );
  pendingVersionKeys.get(file)?.delete(documentId);
}

export async function downloadDocumentVersion(
  documentId: string,
  versionNumber: number,
  filename: string,
  accessToken: string,
): Promise<void> {
  const baseUrl = import.meta.env["VITE_DOCUMENT_API_URL"] || "http://localhost:3001";
  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/api/v1/documents/${encodeURIComponent(documentId)}/versions/${versionNumber}/download`,
    { headers: { Authorization: `Bearer ${accessToken}` }, credentials: "include" },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string;
      error?: { message?: string };
      code?: string;
    } | null;
    throw new BackendApiError(
      body?.message ||
        body?.error?.message ||
        `Document version request failed (${response.status}).`,
      response.status,
      body?.code,
    );
  }
  const url = URL.createObjectURL(await response.blob());
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export async function archiveDocument(documentId: string, accessToken: string): Promise<void> {
  await apiRequest(
    "documents",
    `/api/v1/documents/${encodeURIComponent(documentId)}`,
    accessToken,
    { method: "DELETE" },
  );
}

export async function createDocumentObjectUrl(
  documentId: string,
  mode: "preview" | "download",
  accessToken: string,
): Promise<string> {
  const baseUrl = import.meta.env["VITE_DOCUMENT_API_URL"] || "http://localhost:3001";
  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/api/v1/documents/${encodeURIComponent(documentId)}/${mode}`,
    { headers: { Authorization: `Bearer ${accessToken}` }, credentials: "include" },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string;
      error?: { message?: string };
      code?: string;
    } | null;
    throw new BackendApiError(
      body?.message || body?.error?.message || `Document request failed (${response.status}).`,
      response.status,
      body?.code,
    );
  }
  return URL.createObjectURL(await response.blob());
}

export async function downloadDocument(documentId: string, filename: string, accessToken: string) {
  const url = await createDocumentObjectUrl(documentId, "download", accessToken);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
