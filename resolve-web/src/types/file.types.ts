export type AttachmentEntityType =
  "document" | "case" | "case_task" | "workflow_task" | "workflow" | "approval";

export interface StoredFileMetadata {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  lastModified: number;
  storageType: "indexeddb";
}

export interface StoredFileRecord extends StoredFileMetadata {
  blob: Blob;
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
