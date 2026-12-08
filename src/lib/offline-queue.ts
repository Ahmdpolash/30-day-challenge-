import type {
  DailyEntry,
  NotebookPageRecord,
  NoteRecord,
} from "@/types/journal";

const QUEUE_STORAGE_KEY = "sabr:offline-queue:v1";

export type OfflineOp =
  | {
      type: "entry_upsert";
      key: string;
      entry: DailyEntry;
      todayISO: string;
    }
  | {
      type: "note_create";
      tempId: string;
      note: NoteRecord;
    }
  | {
      type: "note_update";
      noteId: string;
      note: NoteRecord;
    }
  | {
      type: "note_delete";
      noteId: string;
    }
  | {
      type: "notebook_page_upsert";
      pageNumber: number;
      page: NotebookPageRecord;
    }
  | {
      type: "goal_add_task";
      tempId: string;
      categoryId: string;
      label: string;
    }
  | {
      type: "goal_rename_task";
      taskId: string;
      label: string;
    }
  | {
      type: "goal_delete_task";
      taskId: string;
    }
  | {
      type: "goal_add_category";
      tempId: string;
      title: string;
    }
  | {
      type: "goal_rename_category";
      categoryId: string;
      title: string;
    }
  | {
      type: "goal_delete_category";
      categoryId: string;
    };

function isBrowser(): boolean {
  return (
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
  );
}

export function readOfflineQueue(): OfflineOp[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineOp[]) : [];
  } catch {
    return [];
  }
}

export function writeOfflineQueue(ops: OfflineOp[]): void {
  if (!isBrowser()) return;
  try {
    if (ops.length === 0) {
      window.localStorage.removeItem(QUEUE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(ops));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getOfflineQueueCount(): number {
  return readOfflineQueue().length;
}

/**
 * Enqueues an operation while deduplicating and collapsing redundant edits
 * (e.g., editing an offline-created note updates its create payload in place,
 * and deleting an unsynced note cancels its create cleanly).
 */
export function enqueueOfflineOp(op: OfflineOp): number {
  const queue = readOfflineQueue();

  if (op.type === "entry_upsert") {
    const idx = queue.findIndex(
      (q) => q.type === "entry_upsert" && q.key === op.key
    );
    if (idx >= 0) {
      queue[idx] = op;
    } else {
      queue.push(op);
    }
    writeOfflineQueue(queue);
    return queue.length;
  }

  if (op.type === "notebook_page_upsert") {
    const idx = queue.findIndex(
      (q) =>
        q.type === "notebook_page_upsert" && q.pageNumber === op.pageNumber
    );
    if (idx >= 0) {
      queue[idx] = op;
    } else {
      queue.push(op);
    }
    writeOfflineQueue(queue);
    return queue.length;
  }

  if (op.type === "note_create") {
    queue.push(op);
    writeOfflineQueue(queue);
    return queue.length;
  }

  if (op.type === "note_update") {
    const createIdx = queue.findIndex(
      (q) => q.type === "note_create" && q.tempId === op.noteId
    );
    if (createIdx >= 0) {
      const existingCreate = queue[createIdx] as Extract<
        OfflineOp,
        { type: "note_create" }
      >;
      queue[createIdx] = {
        ...existingCreate,
        note: op.note,
      };
      writeOfflineQueue(queue);
      return queue.length;
    }

    const updateIdx = queue.findIndex(
      (q) => q.type === "note_update" && q.noteId === op.noteId
    );
    if (updateIdx >= 0) {
      queue[updateIdx] = op;
    } else {
      queue.push(op);
    }
    writeOfflineQueue(queue);
    return queue.length;
  }

  if (op.type === "note_delete") {
    const createIdx = queue.findIndex(
      (q) => q.type === "note_create" && q.tempId === op.noteId
    );
    if (createIdx >= 0) {
      // Never reached server — just drop the pending create & any updates
      const filtered = queue.filter(
        (q) =>
          !(
            (q.type === "note_create" && q.tempId === op.noteId) ||
            (q.type === "note_update" && q.noteId === op.noteId)
          )
      );
      writeOfflineQueue(filtered);
      return filtered.length;
    }

    const filtered = queue.filter(
      (q) => !(q.type === "note_update" && q.noteId === op.noteId)
    );
    filtered.push(op);
    writeOfflineQueue(filtered);
    return filtered.length;
  }

  queue.push(op);
  writeOfflineQueue(queue);
  return queue.length;
}

export interface FlushCallbacks {
  onEntrySynced?: (saved: DailyEntry) => void;
  onNoteCreated?: (tempId: string, saved: NoteRecord) => void;
  onNoteUpdated?: (saved: NoteRecord) => void;
  onNotebookPageSynced?: (saved: NotebookPageRecord) => void;
  onTaskCreated?: (
    categoryId: string,
    tempId: string,
    saved: { id: string; label: string }
  ) => void;
  onCategoryCreated?: (
    tempId: string,
    saved: { id: string; title: string }
  ) => void;
}

export interface FlushResult {
  syncedCount: number;
  remainingCount: number;
  hadNetworkError: boolean;
}

let activeFlushPromise: Promise<FlushResult> | null = null;

function notifySessionExpired() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("sabr:session-expired"));
  }
}

async function executeSingleOp(
  op: OfflineOp,
  callbacks: FlushCallbacks,
  remainingOps: OfflineOp[]
): Promise<"ok" | "drop" | "retry"> {
  try {
    if (op.type === "entry_upsert") {
      const res = await fetch("/api/journal/entry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId: op.entry.cycleId,
          dayNumber: op.entry.dayNumber,
          todayISO: op.todayISO,
          prayers: op.entry.prayers,
          screenTimeHours: op.entry.screenTimeHours,
          completedTasks: op.entry.completedTasks,
          taskNotes: op.entry.taskNotes,
          diaryText: op.entry.diaryText,
        }),
      });
      if (res.status === 401) {
        notifySessionExpired();
        return "retry";
      }
      if (res.status >= 500) return "retry";
      if (!res.ok) return "drop";
      const saved = (await res.json()) as DailyEntry;
      callbacks.onEntrySynced?.(saved);
      return "ok";
    }

    if (op.type === "note_create") {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: op.note.title,
          mode: op.note.mode,
          content: op.note.content,
          items: op.note.items,
          pinned: op.note.pinned,
          reminderAt: op.note.reminderAt,
        }),
      });
      if (res.status === 401) {
        notifySessionExpired();
        return "retry";
      }
      if (res.status >= 500) return "retry";
      if (!res.ok) return "drop";
      const saved = (await res.json()) as NoteRecord;

      // Remap any subsequent queued ops referencing tempId -> saved.id
      for (const next of remainingOps) {
        if (next.type === "note_update" && next.noteId === op.tempId) {
          next.noteId = saved.id;
          next.note = { ...next.note, id: saved.id };
        } else if (next.type === "note_delete" && next.noteId === op.tempId) {
          next.noteId = saved.id;
        }
      }

      callbacks.onNoteCreated?.(op.tempId, saved);
      return "ok";
    }

    if (op.type === "note_update") {
      const res = await fetch(`/api/notes/${op.noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: op.note.title,
          mode: op.note.mode,
          content: op.note.content,
          items: op.note.items,
          pinned: op.note.pinned,
          reminderAt: op.note.reminderAt,
        }),
      });
      if (res.status === 401) {
        notifySessionExpired();
        return "retry";
      }
      if (res.status >= 500) return "retry";
      if (!res.ok) return "drop";
      const saved = (await res.json()) as NoteRecord;
      callbacks.onNoteUpdated?.(saved);
      return "ok";
    }

    if (op.type === "note_delete") {
      const res = await fetch(`/api/notes/${op.noteId}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        notifySessionExpired();
        return "retry";
      }
      if (res.status >= 500) return "retry";
      return "ok";
    }

    if (op.type === "notebook_page_upsert") {
      const res = await fetch("/api/notebook/page", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageNumber: op.page.pageNumber,
          title: op.page.title,
          content: op.page.content,
          dateLabel: op.page.dateLabel,
        }),
      });
      if (res.status === 401) {
        notifySessionExpired();
        return "retry";
      }
      if (res.status >= 500) return "retry";
      if (!res.ok) return "drop";
      const saved = (await res.json()) as NotebookPageRecord;
      callbacks.onNotebookPageSynced?.(saved);
      return "ok";
    }

    if (op.type === "goal_add_category") {
      const res = await fetch("/api/journal/goals/category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: op.title }),
      });
      if (res.status >= 500) return "retry";
      if (!res.ok) return "drop";
      const saved = (await res.json()) as { id: string; title: string };
      for (const next of remainingOps) {
        if (
          next.type === "goal_add_task" &&
          next.categoryId === op.tempId
        ) {
          next.categoryId = saved.id;
        } else if (
          (next.type === "goal_rename_category" ||
            next.type === "goal_delete_category") &&
          next.categoryId === op.tempId
        ) {
          next.categoryId = saved.id;
        }
      }
      callbacks.onCategoryCreated?.(op.tempId, saved);
      return "ok";
    }

    if (op.type === "goal_rename_category") {
      const res = await fetch(`/api/journal/goals/category/${op.categoryId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: op.title }),
      });
      if (res.status >= 500) return "retry";
      return "ok";
    }

    if (op.type === "goal_delete_category") {
      const res = await fetch(`/api/journal/goals/category/${op.categoryId}`, {
        method: "DELETE",
      });
      if (res.status >= 500) return "retry";
      return "ok";
    }

    if (op.type === "goal_add_task") {
      const res = await fetch("/api/journal/goals/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId: op.categoryId,
          label: op.label,
        }),
      });
      if (res.status >= 500) return "retry";
      if (!res.ok) return "drop";
      const saved = (await res.json()) as { id: string; label: string };
      for (const next of remainingOps) {
        if (
          (next.type === "goal_rename_task" ||
            next.type === "goal_delete_task") &&
          next.taskId === op.tempId
        ) {
          next.taskId = saved.id;
        }
      }
      callbacks.onTaskCreated?.(op.categoryId, op.tempId, saved);
      return "ok";
    }

    if (op.type === "goal_rename_task") {
      const res = await fetch(`/api/journal/goals/task/${op.taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: op.label }),
      });
      if (res.status >= 500) return "retry";
      return "ok";
    }

    if (op.type === "goal_delete_task") {
      const res = await fetch(`/api/journal/goals/task/${op.taskId}`, {
        method: "DELETE",
      });
      if (res.status >= 500) return "retry";
      return "ok";
    }

    return "drop";
  } catch {
    // Network unreachable / offline
    return "retry";
  }
}

/**
 * Drains the persistent offline queue sequentially so edits reach Neon PostgreSQL
 * in exact order without race conditions. Safe to call repeatedly.
 */
export function flushOfflineQueue(
  callbacks: FlushCallbacks = {}
): Promise<FlushResult> {
  if (activeFlushPromise) return activeFlushPromise;

  activeFlushPromise = (async () => {
    let syncedCount = 0;
    let hadNetworkError = false;

    while (true) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        hadNetworkError = readOfflineQueue().length > 0;
        break;
      }

      const queue = readOfflineQueue();
      if (queue.length === 0) break;

      const [head] = queue;
      let mappedIds: { from: string; to: string } | null = null;
      const wrappedCallbacks: FlushCallbacks = {
        ...callbacks,
        onNoteCreated: (tempId, saved) => {
          mappedIds = { from: tempId, to: saved.id };
          callbacks.onNoteCreated?.(tempId, saved);
        },
        onCategoryCreated: (tempId, saved) => {
          mappedIds = { from: tempId, to: saved.id };
          callbacks.onCategoryCreated?.(tempId, saved);
        },
        onTaskCreated: (catId, tempId, saved) => {
          mappedIds = { from: tempId, to: saved.id };
          callbacks.onTaskCreated?.(catId, tempId, saved);
        },
      };

      const outcome = await executeSingleOp(head, wrappedCallbacks, []);

      if (outcome === "retry") {
        hadNetworkError = true;
        break;
      }

      // Reload latest queue in case user typed new edits while head was in flight
      const latestQueue = readOfflineQueue();
      const headIndex = latestQueue.findIndex(
        (q) =>
          q.type === head.type &&
          (("key" in q && "key" in head && q.key === head.key) ||
            ("tempId" in q && "tempId" in head && q.tempId === head.tempId) ||
            ("noteId" in q && "noteId" in head && q.noteId === head.noteId) ||
            ("pageNumber" in q &&
              "pageNumber" in head &&
              q.pageNumber === head.pageNumber) ||
            ("taskId" in q && "taskId" in head && q.taskId === head.taskId) ||
            ("categoryId" in q &&
              "categoryId" in head &&
              q.categoryId === head.categoryId))
      );

      if (headIndex >= 0) {
        const currentOp = latestQueue[headIndex];
        const samePayload = JSON.stringify(currentOp) === JSON.stringify(head);

        if (samePayload) {
          latestQueue.splice(headIndex, 1);
        } else if (
          currentOp.type === "note_create" &&
          mappedIds !== null
        ) {
          // User edited this offline-created note while POST was in flight -> convert to note_update on real server ID
          const realId = (mappedIds as { from: string; to: string }).to;
          latestQueue[headIndex] = {
            type: "note_update",
            noteId: realId,
            note: { ...currentOp.note, id: realId },
          };
        }
      }

      // Remap any remaining queued ops that still reference the old tempId
      if (mappedIds !== null) {
        const { from, to } = mappedIds as { from: string; to: string };
        for (const item of latestQueue) {
          if (item.type === "note_update" && item.noteId === from) {
            item.noteId = to;
            item.note = { ...item.note, id: to };
          } else if (item.type === "note_delete" && item.noteId === from) {
            item.noteId = to;
          } else if (item.type === "goal_add_task" && item.categoryId === from) {
            item.categoryId = to;
          } else if (
            (item.type === "goal_rename_category" ||
              item.type === "goal_delete_category") &&
            item.categoryId === from
          ) {
            item.categoryId = to;
          } else if (
            (item.type === "goal_rename_task" ||
              item.type === "goal_delete_task") &&
            item.taskId === from
          ) {
            item.taskId = to;
          }
        }
      }

      writeOfflineQueue(latestQueue);

      if (outcome === "ok") {
        syncedCount += 1;
      }
    }

    return {
      syncedCount,
      remainingCount: readOfflineQueue().length,
      hadNetworkError,
    };
  })().finally(() => {
    activeFlushPromise = null;
  });

  return activeFlushPromise;
}
