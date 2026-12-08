"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  deleteVaultBlobOffline,
  formatBytes,
  getVaultBlobOffline,
  listOfflineCachedIds,
  prepareFileForUpload,
  readCachedVaultMetaList,
  saveVaultBlobOffline,
  writeCachedVaultMetaList,
} from "@/lib/vault-offline";
import type { VaultCategory, VaultFileMeta } from "@/types/journal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const CATEGORIES: { id: VaultCategory; label: string }[] = [
  { id: "id", label: "ID" },
  { id: "career", label: "Career" },
  { id: "personal", label: "Personal" },
  { id: "other", label: "Other" },
];

interface DocsVaultViewProps {
  isOnline: boolean;
}

export function DocsVaultView({ isOnline }: DocsVaultViewProps) {
  const [files, setFiles] = useState<VaultFileMeta[]>([]);
  const [cachedIds, setCachedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<boolean>(true);
  const [filterCat, setFilterCat] = useState<"all" | VaultCategory>("all");

  // Upload drawer state
  const [showUpload, setShowUpload] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [titleInput, setTitleInput] = useState("");
  const [categoryInput, setCategoryInput] = useState<VaultCategory>("id");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Preview modal state
  const [previewDoc, setPreviewDoc] = useState<{
    meta: VaultFileMeta;
    url: string;
  } | null>(null);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const cacheMissingDocsInBackground = useCallback(
    async (list: VaultFileMeta[], existingCached: Set<string>) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      for (const doc of list) {
        if (existingCached.has(doc.id)) continue;
        try {
          const res = await fetch(`/api/vault/${doc.id}`, {
            cache: "no-store",
          });
          if (!res.ok) continue;
          const blob = await res.blob();
          await saveVaultBlobOffline(doc.id, blob, doc.mimeType);
          setCachedIds((prev) => {
            const next = new Set(prev);
            next.add(doc.id);
            return next;
          });
        } catch {
          // stop background caching if connection drops
          break;
        }
      }
    },
    []
  );

  // Instant offline-first load + cross-device sync on mount, focus, and reconnect
  useEffect(() => {
    let active = true;
    let lastPullAt = 0;

    const pullServerDocs = async (force = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setLoading(false);
        return;
      }
      if (!force && Date.now() - lastPullAt < 3_000) return;
      lastPullAt = Date.now();

      try {
        const res = await fetch("/api/vault", { cache: "no-store" });
        if (!active) return;
        if (res.status === 401) {
          window.dispatchEvent(new Event("sabr:session-expired"));
          return;
        }
        if (res.ok) {
          const serverList = (await res.json()) as VaultFileMeta[];
          const serverIds = new Set(serverList.map((f) => f.id));
          const localCached = await listOfflineCachedIds();

          // Prune IndexedDB copies for docs deleted from another device
          for (const id of localCached) {
            if (!serverIds.has(id)) {
              await deleteVaultBlobOffline(id);
              localCached.delete(id);
            }
          }

          if (!active) return;
          setFiles(serverList);
          setCachedIds(new Set(localCached));
          writeCachedVaultMetaList(serverList);
          void cacheMissingDocsInBackground(serverList, localCached);
        }
      } catch {
        // stay on cached list cleanly
      } finally {
        if (active) setLoading(false);
      }
    };

    const boot = async () => {
      const localList = readCachedVaultMetaList();
      const localCached = await listOfflineCachedIds();
      if (!active) return;

      if (localList.length > 0) {
        setFiles(localList);
        setLoading(false);
      }
      setCachedIds(localCached);
      await pullServerDocs(true);
    };

    void boot();

    const onSyncEvent = () => {
      if (document.visibilityState === "visible") {
        void pullServerDocs(false);
      }
    };

    window.addEventListener("focus", onSyncEvent);
    window.addEventListener("online", onSyncEvent);
    document.addEventListener("visibilitychange", onSyncEvent);

    return () => {
      active = false;
      window.removeEventListener("focus", onSyncEvent);
      window.removeEventListener("online", onSyncEvent);
      document.removeEventListener("visibilitychange", onSyncEvent);
    };
  }, [cacheMissingDocsInBackground]);

  // Clean up preview Object URL on unmount/change
  useEffect(() => {
    return () => {
      if (previewDoc?.url) {
        URL.revokeObjectURL(previewDoc.url);
      }
    };
  }, [previewDoc]);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const f = e.target.files?.[0] ?? null;
    if (!f) return;
    setSelectedFile(f);
    if (!titleInput.trim()) {
      setTitleInput(f.name.replace(/\.[^/.]+$/, ""));
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError("Please choose a PDF or image file.");
      return;
    }
    if (!isOnline) {
      setUploadError("Connect to the internet to upload a new document.");
      return;
    }

    setUploading(true);
    setUploadError(null);

    try {
      const prepared = await prepareFileForUpload(selectedFile);
      if (prepared.size > 3.8 * 1024 * 1024) {
        setUploadError(
          `File is ${formatBytes(prepared.size)}. Maximum allowed size is 3.8 MB.`
        );
        return;
      }

      const formData = new FormData();
      formData.append("file", prepared);
      formData.append("title", titleInput.trim() || prepared.name);
      formData.append("category", categoryInput);

      const res = await fetch("/api/vault", {
        method: "POST",
        body: formData,
      });

      if (res.status === 401) {
        window.dispatchEvent(new Event("sabr:session-expired"));
        return;
      }

      const body = (await res.json().catch(() => ({}))) as VaultFileMeta & {
        error?: string;
      };
      if (!res.ok) {
        setUploadError(body.error || "Upload failed.");
        return;
      }

      // Immediately store the uploaded blob offline in IndexedDB!
      await saveVaultBlobOffline(body.id, prepared, body.mimeType);

      setFiles((prev) => {
        const next = [body, ...prev];
        writeCachedVaultMetaList(next);
        return next;
      });
      setCachedIds((prev) => {
        const next = new Set(prev);
        next.add(body.id);
        return next;
      });

      // Reset form cleanly
      setSelectedFile(null);
      setTitleInput("");
      setCategoryInput("id");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setShowUpload(false);
    } catch {
      setUploadError("Network error while uploading. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const getDocumentBlob = async (meta: VaultFileMeta): Promise<Blob | null> => {
    // 1. Try instant local IndexedDB cache first (works 100% offline!)
    const cached = await getVaultBlobOffline(meta.id);
    if (cached) return cached;

    // 2. Fallback to live Neon PostgreSQL stream and cache for next offline open
    if (!isOnline) return null;
    const res = await fetch(`/api/vault/${meta.id}`, { cache: "no-store" });
    if (res.status === 401) {
      window.dispatchEvent(new Event("sabr:session-expired"));
      return null;
    }
    if (!res.ok) return null;

    const blob = await res.blob();
    await saveVaultBlobOffline(meta.id, blob, meta.mimeType);
    setCachedIds((prev) => {
      const next = new Set(prev);
      next.add(meta.id);
      return next;
    });
    return blob;
  };

  const handlePreview = async (meta: VaultFileMeta) => {
    setBusyDocId(meta.id);
    try {
      const blob = await getDocumentBlob(meta);
      if (!blob) return;
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
      const url = URL.createObjectURL(blob);
      setPreviewDoc({ meta, url });
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDownload = async (meta: VaultFileMeta) => {
    setBusyDocId(meta.id);
    try {
      const blob = await getDocumentBlob(meta);
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = meta.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyDocId(id);
    try {
      if (isOnline) {
        const res = await fetch(`/api/vault/${id}`, { method: "DELETE" });
        if (res.status === 401) {
          window.dispatchEvent(new Event("sabr:session-expired"));
          return;
        }
        if (!res.ok) return;
      }

      await deleteVaultBlobOffline(id);
      setFiles((prev) => {
        const next = prev.filter((f) => f.id !== id);
        writeCachedVaultMetaList(next);
        return next;
      });
      setCachedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setConfirmDeleteId(null);
    } finally {
      setBusyDocId(null);
    }
  };

  const visibleFiles = useMemo(() => {
    if (filterCat === "all") return files;
    return files.filter((f) => f.category === filterCat);
  }, [files, filterCat]);

  return (
    <div className="space-y-4">
      {/* Compact top action row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {files.length === 0
            ? "Keep Resume, NID, Passport & key PDFs ready offline."
            : `${files.length} ${files.length === 1 ? "document" : "documents"} · saved for offline access`}
        </p>

        <Button
          size="sm"
          disabled={!isOnline}
          onClick={() => {
            setShowUpload((v) => !v);
            setUploadError(null);
          }}
        >
          {showUpload ? (
            <>
              <X className="h-3.5 w-3.5" />
              Close
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" />
              Upload Doc
            </>
          )}
        </Button>
      </div>

      {/* Inline Upload Form */}
      {showUpload && (
        <form
          onSubmit={(e) => void handleUploadSubmit(e)}
          className="rounded-xl border border-border bg-background/70 p-4 space-y-3"
        >
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground-secondary">
              Choose File (PDF, JPG, PNG, WEBP · max 3.8 MB)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={handleFilePicked}
              className="block w-full text-xs text-foreground-secondary file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground hover:file:bg-surface-subtle cursor-pointer"
            />
            {selectedFile && (
              <p className="text-[11px] font-mono text-muted-foreground">
                {selectedFile.name} ({formatBytes(selectedFile.size)})
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="vault-doc-title"
              className="text-xs font-medium text-foreground-secondary"
            >
              Document Label
            </label>
            <input
              id="vault-doc-title"
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="e.g. Resume 2026, NID Front, Passport"
              className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-base sm:text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryInput(cat.id)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                    categoryInput === cat.id
                      ? "border-accent/50 bg-accent-soft text-accent"
                      : "border-border bg-surface text-muted-foreground hover:text-foreground"
                  )}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <Button type="submit" size="sm" disabled={uploading || !selectedFile}>
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "Uploading…" : "Save"}
            </Button>
          </div>

          {uploadError && (
            <p className="text-xs text-red-600 dark:text-red-400">
              {uploadError}
            </p>
          )}
        </form>
      )}

      {/* Category Filter Pills (shown when 3+ files) */}
      {files.length >= 3 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilterCat("all")}
            className={cn(
              "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
              filterCat === "all"
                ? "bg-surface-subtle text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            All ({files.length})
          </button>
          {CATEGORIES.map((cat) => {
            const count = files.filter((f) => f.category === cat.id).length;
            if (count === 0) return null;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setFilterCat(cat.id)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                  filterCat === cat.id
                    ? "bg-surface-subtle text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Documents List */}
      {loading && files.length === 0 ? (
        <div className="space-y-2.5">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-16 rounded-xl border border-border bg-surface-subtle/50 animate-pulse"
            />
          ))}
        </div>
      ) : visibleFiles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-12 px-4 text-center space-y-1.5">
          <p className="text-sm text-muted-foreground">
            No personal documents stored yet.
          </p>
          <p className="text-xs text-muted-foreground/75">
            Upload your Resume, NID, or Passport—stored privately behind your PIN and cached offline on your phone.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border/80 rounded-xl border border-border overflow-hidden">
          {visibleFiles.map((doc) => {
            const isPdf = doc.mimeType === "application/pdf";
            const isCachedOffline = cachedIds.has(doc.id);
            const isBusy = busyDocId === doc.id;
            const catLabel =
              CATEGORIES.find((c) => c.id === doc.category)?.label ?? "Doc";

            return (
              <div
                key={doc.id}
                className="flex flex-col gap-2.5 bg-background/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent">
                    {isPdf ? (
                      <FileText className="h-4 w-4" />
                    ) : (
                      <ImageIcon className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-medium text-foreground truncate">
                        {doc.title}
                      </h3>
                      <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {catLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-muted-foreground">
                      <span>{isPdf ? "PDF" : "IMG"}</span>
                      <span>·</span>
                      <span>{formatBytes(doc.sizeBytes)}</span>
                      {isCachedOffline && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-0.5 text-accent font-sans">
                            <CheckCircle2 className="h-3 w-3" />
                            Offline ready
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {confirmDeleteId === doc.id ? (
                  <div className="flex items-center gap-1.5 self-end sm:self-auto">
                    <Button
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleDelete(doc.id)}
                    >
                      Delete
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy || (!isOnline && !isCachedOffline)}
                      onClick={() => void handlePreview(doc)}
                      title="View document"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>View</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy || (!isOnline && !isCachedOffline)}
                      onClick={() => void handleDownload(doc)}
                      title="Download document"
                      aria-label={`Download ${doc.title}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                    <button
                      type="button"
                      disabled={!isOnline || isBusy}
                      onClick={() => setConfirmDeleteId(doc.id)}
                      aria-label={`Delete ${doc.title}`}
                      title="Delete document"
                      className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-red-600 dark:hover:text-red-400 disabled:opacity-35 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Full-View Document Preview Modal (works 100% offline from IndexedDB Blob) */}
      <Dialog
        open={Boolean(previewDoc)}
        onOpenChange={(open) => {
          if (!open) {
            if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
            setPreviewDoc(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle className="pr-8 truncate">
              {previewDoc?.meta.title}
            </DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {previewDoc?.meta.fileName} ·{" "}
              {previewDoc ? formatBytes(previewDoc.meta.sizeBytes) : ""}
            </DialogDescription>
          </DialogHeader>

          {previewDoc && (
            <div className="space-y-3">
              {previewDoc.meta.mimeType === "application/pdf" ? (
                <div className="space-y-2.5">
                  <iframe
                    src={previewDoc.url}
                    title={previewDoc.meta.title}
                    className="h-[60vh] w-full rounded-lg border border-border bg-white"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button asChild size="sm" variant="outline">
                      <a
                        href={previewDoc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open full PDF
                      </a>
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void handleDownload(previewDoc.meta)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="max-h-[65vh] overflow-auto rounded-lg border border-border bg-background/60 p-2 flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewDoc.url}
                      alt={previewDoc.meta.title}
                      className="max-h-[62vh] w-auto rounded object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      size="sm"
                      onClick={() => void handleDownload(previewDoc.meta)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

