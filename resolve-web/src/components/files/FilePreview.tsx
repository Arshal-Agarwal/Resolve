import { useEffect, useState } from "react";
import { fileStorageService } from "@/services/fileStorageService";
import type { StoredFileMetadata } from "@/types/file.types";

export function FilePreview({ file }: { file: StoredFileMetadata | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    setUrl(null);
    setText(null);
    if (!file) return;

    void fileStorageService
      .getFileBlob(file.id)
      .then(async (blob) => {
        if (!blob || cancelled) return;
        if (file.mimeType === "text/plain" || file.mimeType.startsWith("text/")) {
          setText((await blob.text()).slice(0, 100000));
        } else if (
          file.mimeType === "application/pdf" ||
          [
            "image/png",
            "image/jpeg",
            "image/gif",
            "image/webp",
            "image/avif",
            "image/bmp",
          ].includes(file.mimeType)
        ) {
          activeUrl = URL.createObjectURL(blob);
          setUrl(activeUrl);
        }
      })
      .catch(() => {
        if (!cancelled) setText("The stored file could not be opened.");
      });
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [file]);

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
  if (text !== null) {
    return (
      <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-surface-solid p-4 text-xs">
        {text}
      </pre>
    );
  }
  return (
    <div className="rounded-lg border border-border p-8 text-center">
      <p className="text-sm font-medium">{file.originalName}</p>
      <p className="mt-2 text-sm text-muted">Preview unavailable — download to open this file.</p>
    </div>
  );
}
