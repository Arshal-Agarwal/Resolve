import { useRef, useState } from "react";
import { GhostButton } from "@/components/bits";
import { formatBytes } from "@/lib/resolve-store";

interface Props {
  files: File[];
  onChange: (files: File[]) => void;
  maxSizeBytes?: number;
  disabled?: boolean;
}

export function FileUpload({ files, onChange, maxSizeBytes = 10 * 1024 * 1024, disabled }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    const selected = Array.from(incoming);
    const valid: File[] = [];
    for (const file of selected) {
      if (file.size === 0) {
        setError("Empty files cannot be uploaded.");
        continue;
      }
      if (file.size > maxSizeBytes) {
        setError(`"${file.name}" exceeds the ${formatBytes(maxSizeBytes)} limit.`);
        continue;
      }
      if (!files.some((item) => item.name === file.name && item.size === file.size))
        valid.push(file);
    }
    if (valid.length) setError(null);
    onChange([...files, ...valid]);
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        disabled={disabled}
        onChange={(event) => {
          addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          addFiles(event.dataTransfer.files);
        }}
        className="w-full rounded-lg border border-dashed border-border px-4 py-4 text-sm text-muted hover:border-primary/50 hover:bg-primary/5"
      >
        Drop files here or click to browse
      </button>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      {files.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {files.map((file, index) => (
            <div
              key={`${file.name}-${file.size}-${index}`}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="text-[11px] text-muted">
                  {file.type || "Unknown type"} · {formatBytes(file.size)}
                </p>
              </div>
              <GhostButton
                className="text-xs text-danger"
                onClick={() => onChange(files.filter((_, itemIndex) => itemIndex !== index))}
              >
                Remove
              </GhostButton>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
