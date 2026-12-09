import { useCallback } from "react";
import { useAuth } from "@/lib/auth-context";
import { useResolve } from "@/lib/resolve-store";
import { uploadDocument } from "@/services/documentsApi";
import type { AttachmentEntityType } from "@/types/file.types";

export function useFileAttachments() {
  const { accessToken } = useAuth();
  const { reload } = useResolve();

  const upload = useCallback(
    async (
      file: File,
      resourceType: AttachmentEntityType,
      resourceId: string,
    ) => {
      if (!accessToken) throw new Error("Your session has expired. Sign in again.");
      const document = await uploadDocument(file, resourceType, resourceId, accessToken);
      await reload();
      return document;
    },
    [accessToken, reload],
  );

  return { upload };
}
