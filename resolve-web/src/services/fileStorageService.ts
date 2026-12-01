import type { StoredFileRecord } from "@/types/file.types";

const DB_NAME = "resolve_prototype_storage";
const STORE_NAME = "files";
const DB_VERSION = 1;

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Unable to open IndexedDB."));
  });
  return databasePromise;
}

async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const request = operation(tx.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      const error = request.error;
      if (error?.name === "QuotaExceededError") {
        reject(new Error("Storage quota exceeded. Remove large or unused files and try again."));
      } else {
        reject(error ?? new Error("IndexedDB operation failed."));
      }
    };
  });
}

export const fileStorageService = {
  async saveFile(file: File, id = crypto.randomUUID()) {
    if (file.size === 0) throw new Error("Empty files cannot be uploaded.");
    const record: StoredFileRecord = {
      id,
      originalName: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      uploadedAt: new Date().toISOString(),
      lastModified: file.lastModified,
      storageType: "indexeddb",
      blob: file,
    };
    await transaction("readwrite", (store) => store.put(record));
    return record;
  },
  async getFile(fileId: string) {
    const record = await transaction<StoredFileRecord | undefined>("readonly", (store) =>
      store.get(fileId),
    );
    return record ?? null;
  },
  async getFileMetadata(fileId: string) {
    const record = await this.getFile(fileId);
    if (!record) return null;
    const { blob: _blob, ...metadata } = record;
    return metadata;
  },
  async getAllFiles() {
    const records = await transaction<StoredFileRecord[]>("readonly", (store) => store.getAll());
    return records;
  },
  async deleteFile(fileId: string) {
    await transaction("readwrite", (store) => store.delete(fileId));
  },
  async getFileBlob(fileId: string) {
    const record = await this.getFile(fileId);
    return record?.blob ?? null;
  },
  async getFilePreviewUrl(fileId: string) {
    const blob = await this.getFileBlob(fileId);
    return blob ? URL.createObjectURL(blob) : null;
  },
  async downloadFile(fileId: string) {
    const record = await this.getFile(fileId);
    if (!record) throw new Error("The stored file could not be found.");
    const url = URL.createObjectURL(record.blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = record.originalName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  },
  async deleteFileIfOrphaned(fileId: string, relationships: { fileId: string }[]) {
    if (relationships.some((relationship) => relationship.fileId === fileId)) return false;
    await this.deleteFile(fileId);
    return true;
  },
};
