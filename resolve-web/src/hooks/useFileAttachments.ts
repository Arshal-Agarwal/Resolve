import { useCallback, useEffect, useState } from "react";
import { fileStorageService } from "@/services/fileStorageService";
import type { StoredFileMetadata } from "@/types/file.types";

export function useFileAttachments() {
  const [files, setFiles] = useState<StoredFileMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const records = await fileStorageService.getAllFiles();
      setFiles(records.map(({ blob: _blob, ...metadata }) => metadata));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to access local file storage.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => void refresh(), [refresh]);

  const save = useCallback(
    async (file: File) => {
      const record = await fileStorageService.saveFile(file);
      await refresh();
      return record;
    },
    [refresh],
  );

  return { files, loading, error, refresh, save };
}
