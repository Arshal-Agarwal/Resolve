export type AttachmentEntityType =
  "document" | "case" | "case_task" | "workflow_task" | "workflow" | "approval";

export interface StoredFileMetadata {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  storageType: "service";
}

export interface AttachmentRelationship {
  id: string;
  fileId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  uploadedAt: string;
  uploadedBy: string;
  description?: string;
}

export function toStoredFileMetadata(document: {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}): StoredFileMetadata {
  return {
    id: document.id,
    originalName: document.filename,
    mimeType: document.mimeType,
    size: document.sizeBytes,
    uploadedAt: document.createdAt,
    storageType: "service",
  };
}
