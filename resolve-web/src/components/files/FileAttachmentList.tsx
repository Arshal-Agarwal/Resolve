import { useState } from "react";
import { GhostButton } from "@/components/bits";
import { formatBytes, timeAgo } from "@/lib/resolve-store";
import { downloadDocument } from "@/services/documentsApi";
import type { AttachmentRelationship, StoredFileMetadata } from "@/types/file.types";
import { useAuthorization } from "@/auth/context/AuthContext";
import { useAuth } from "@/lib/auth-context";

interface Props {
  relationships: AttachmentRelationship[];
  metadata: Record<string, StoredFileMetadata>;
  onRemove?: (relationship: AttachmentRelationship) => void;
  onView?: (fileId: string) => void;
  emptyText?: string;
}

export function FileAttachmentList({
  relationships,
  metadata,
  onRemove,
  onView,
  emptyText = "No attachments yet.",
}: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const { canAccessFile, canPerformAction, currentUser } = useAuthorization();
  const { accessToken } = useAuth();

  const download = async (fileId: string) => {
    if (!canAccessFile(fileId)) {
      window.alert("You do not have permission to download this file.");
      return;
    }
    setBusyId(fileId);
    try {
      const file = metadata[fileId];
      if (!file || !accessToken) throw new Error("Document metadata is unavailable.");
      await downloadDocument(fileId, file.originalName, accessToken);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "The file could not be downloaded.");
    } finally {
      setBusyId(null);
    }
  };

  if (relationships.length === 0) {
    return <p className="py-8 text-center text-sm text-muted">{emptyText}</p>;
  }

  return (
    <div className="divide-y divide-border">
      {relationships.map((relationship) => {
        const file = metadata[relationship.fileId];
        const canRemove =
          Boolean(onRemove) &&
          canPerformAction("documents.delete") &&
          relationship.uploadedBy === currentUser?.id;
        if (!file) {
          return (
            <div key={relationship.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-danger">Stored file missing</p>
                <p className="mt-0.5 text-[11px] text-muted">File ID: {relationship.fileId}</p>
              </div>
              {canRemove && onRemove && (
                <GhostButton className="text-xs text-danger" onClick={() => onRemove(relationship)}>
                  Remove
                </GhostButton>
              )}
            </div>
          );
        }
        return (
          <div key={relationship.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{file.originalName}</p>
              <p className="mt-0.5 text-[11px] text-muted">
                {file.mimeType} · {formatBytes(file.size)} · {timeAgo(relationship.uploadedAt)}
              </p>
              {relationship.description && (
                <p className="mt-1 text-xs text-muted">{relationship.description}</p>
              )}
            </div>
            <div className="flex gap-1">
              <GhostButton
                className="text-xs"
                onClick={() => {
                  if (!canAccessFile(relationship.fileId)) {
                    window.alert("You do not have permission to view this file.");
                    return;
                  }
                  onView?.(relationship.fileId);
                }}
                disabled={busyId === relationship.fileId}
              >
                View
              </GhostButton>
              <GhostButton
                className="text-xs"
                onClick={() => void download(relationship.fileId)}
                disabled={busyId === relationship.fileId}
              >
                Download
              </GhostButton>
              {canRemove && onRemove && (
                <GhostButton className="text-xs text-danger" onClick={() => onRemove(relationship)}>
                  Remove
                </GhostButton>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
