import type { VaultFileMeta } from "@/types/journal";

const DB_NAME = "sabr-vault-offline-v1";
const DB_VERSION = 1;
const FILES_STORE = "files";
const META_LIST_KEY = "sabr:vault-meta-list:v1";

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FILES_STORE)) {
        db.createObjectStore(FILES_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function readCachedVaultMetaList(): VaultFileMeta[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(META_LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VaultFileMeta[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedVaultMetaList(list: VaultFileMeta[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(META_LIST_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export async function saveVaultBlobOffline(
  id: string,
  blob: Blob,
  mimeType: string
): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FILES_STORE, "readwrite");
      tx.objectStore(FILES_STORE).put({ id, blob, mimeType, savedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage failure gracefully
  }
}

export async function getVaultBlobOffline(id: string): Promise<Blob | null> {
  try {
    const db = await openVaultDb();
    const result = await new Promise<{ blob?: Blob } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(FILES_STORE, "readonly");
        const req = tx.objectStore(FILES_STORE).get(id);
        req.onsuccess = () =>
          resolve(req.result as { blob?: Blob } | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    return result?.blob ?? null;
  } catch {
    return null;
  }
}

export async function deleteVaultBlobOffline(id: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FILES_STORE, "readwrite");
      tx.objectStore(FILES_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function listOfflineCachedIds(): Promise<Set<string>> {
  try {
    const db = await openVaultDb();
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(FILES_STORE, "readonly");
      const req = tx.objectStore(FILES_STORE).getAllKeys();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return new Set(keys.map((k) => String(k)));
  } catch {
    return new Set();
  }
}

/**
 * Compresses large phone camera photos (> 1.1 MB) onto a crisp max-2000px JPEG
 * so NID/Passport photos stay sharp and upload smoothly under Vercel's 4.5 MB limit.
 * PDFs and small images are returned untouched.
 */
export async function prepareFileForUpload(file: File): Promise<File> {
  const isImage =
    file.type.startsWith("image/") &&
    (file.type === "image/jpeg" ||
      file.type === "image/png" ||
      file.type === "image/webp");

  if (!isImage || file.size <= 1.1 * 1024 * 1024) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 2000;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const compressedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.84)
    );

    if (!compressedBlob || compressedBlob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^/.]+$/, "");
    return new File([compressedBlob], `${baseName}.jpg`, {
      type: "image/jpeg",
    });
  } catch {
    return file;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

