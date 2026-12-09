import { useEffect, useState } from "react";
import { createDocumentObjectUrl } from "@/services/documentsApi";
import type { StoredFileMetadata } from "@/types/file.types";
import { useAuth } from "@/lib/auth-context";

export function FilePreview({ file }: { file: StoredFileMetadata | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { accessToken } = useAuth();

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    setUrl(null);
    setError(null);
    if (!file) return;
    if (!accessToken) {
      setError("Your session has expired. Sign in again.");
      return;
    }
    void createDocumentObjectUrl(file.id, "preview", accessToken)
      .then((objectUrl) => {
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        activeUrl = objectUrl;
        setUrl(objectUrl);
      })
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "The document preview failed."),
      );
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [file, accessToken]);

  if (!file) return null;
  if (file.mimeType === "application/pdf" && url) {
    return (
      <iframe
        title={file.originalName}
        src={url}
        className="h-[60vh] w-full rounded-lg border border-border"
      />
    );
  }
  if (
    ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp"].includes(
      file.mimeType,
    ) &&
    url
  ) {
    return (
      <img
        src={url}
        alt={file.originalName}
        className="max-h-[60vh] w-full rounded-lg object-contain"
      />
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-4 text-sm">
        {error}
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-border p-8 text-center">
      <p className="text-sm font-medium">{file.originalName}</p>
      <p className="mt-2 text-sm text-muted">Preview unavailable — download to open this file.</p>
    </div>
  );
}
