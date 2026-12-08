"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getCurrentDayNumber, getTodayISODate } from "@/lib/dates";
import {
  enqueueOfflineOp,
  flushOfflineQueue,
  getOfflineQueueCount,
  readOfflineQueue,
} from "@/lib/offline-queue";
import type {
  CycleSummary,
  DailyEntry,
  GoalCategory,
  JournalPayload,
  NotebookPageRecord,
  NoteItem,
  NoteMode,
  NoteRecord,
  PrayerId,
} from "@/types/journal";

export type SaveState = "idle" | "saving" | "saved" | "offline" | "error";

export interface NotePatch {
  title?: string;
  mode?: NoteMode;
  content?: string;
  items?: NoteItem[];
  pinned?: boolean;
  reminderAt?: string | null;
  reminderSent?: boolean;
}

interface JournalContextValue {
  data: JournalPayload | null;
  loading: boolean;
  isFetching: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  error: string | null;
  saveState: SaveState;
  todayISO: string;
  currentDayNumber: number;
  entriesList: DailyEntry[];
  notes: NoteRecord[];
  notebookPages: NotebookPageRecord[];
  noteIdMap: Record<string, string>;
  isViewingArchivedCycle: boolean;
  getEntry: (dayNumber: number) => DailyEntry | undefined;
  reload: (cycleId?: string) => Promise<void>;
  switchCycle: (cycleId: string) => Promise<void>;
  flushAllSaves: () => Promise<void>;
  togglePrayer: (dayNumber: number, prayerId: PrayerId) => void;
  toggleTask: (dayNumber: number, taskId: string) => void;
  updateScreenTime: (dayNumber: number, hours: number | null) => void;
  updateTaskNote: (dayNumber: number, noteKey: string, value: string) => void;
  updateDiaryText: (dayNumber: number, value: string) => void;
  addTask: (categoryId: string, label: string) => Promise<void>;
  renameTask: (
    categoryId: string,
    taskId: string,
    label: string
  ) => Promise<void>;
  deleteTask: (categoryId: string, taskId: string) => Promise<void>;
  addCategory: (title: string) => Promise<void>;
  renameCategory: (categoryId: string, title: string) => Promise<void>;
  deleteCategory: (categoryId: string) => Promise<void>;
  updateStartDate: (startDate: string) => Promise<void>;
  startNewCycle: () => Promise<void>;
  createNote: (mode?: NoteMode) => Promise<NoteRecord | null>;
  updateNote: (noteId: string, patch: NotePatch, immediate?: boolean) => void;
  deleteNote: (noteId: string) => Promise<void>;
  ensureNotebookPage: (pageNumber: number) => void;
  updateNotebookPage: (
    pageNumber: number,
    patch: { title?: string; content?: string }
  ) => void;
}

const JournalContext = createContext<JournalContextValue | null>(null);

const SWR_CACHE_KEY = "notebook:swr-snapshot:v1";

// Timing tuned for smooth real-time saving without per-character API spam
const TEXT_DEBOUNCE_MS = 1100;
const TEXT_MAX_WAIT_MS = 5000;
const TOGGLE_COALESCE_MS = 260;

function readSwrCache(): { todayISO: string; payload: JournalPayload } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SWR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      todayISO?: string;
      payload?: JournalPayload;
    };
    if (parsed?.payload?.activeCycle && Array.isArray(parsed.payload.notes)) {
      const today = parsed.todayISO || getTodayISODate();
      const pages = Array.isArray(parsed.payload.notebookPages)
        ? parsed.payload.notebookPages
        : [
            {
              id: "notebook-page-1",
              pageNumber: 1,
              title: "",
              content: "",
              dateLabel: today,
              createdAt: parsed.payload.activeCycle.createdAt,
              updatedAt: parsed.payload.activeCycle.createdAt,
            },
          ];
      return {
        todayISO: today,
        payload: { ...parsed.payload, notebookPages: pages },
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeSwrCache(todayISO: string, payload: JournalPayload) {
  if (typeof window === "undefined") return;
  if (payload.activeCycle.id !== payload.latestCycleId) return;
  try {
    window.localStorage.setItem(
      SWR_CACHE_KEY,
      JSON.stringify({ todayISO, payload })
    );
  } catch {
    // ignore quota errors
  }
}

function sortNotes(list: NoteRecord[]): NoteRecord[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function makeTempId(prefix: string): string {
  return `offline_${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

async function requestJournalPayload(
  today: string,
  cycleId?: string
): Promise<JournalPayload> {
  const params = new URLSearchParams({ today });
  if (cycleId) params.set("cycleId", cycleId);

  const res = await fetch(`/api/journal?${params.toString()}`, {
    cache: "no-store",
  });

  if (res.status === 401) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sabr:session-expired"));
    }
    throw new Error("SESSION_LOCKED");
  }

  if (!res.ok) {
    throw new Error(`Failed to load (${res.status})`);
  }

  return (await res.json()) as JournalPayload;
}

export function JournalProvider({ children }: { children: React.ReactNode }) {
  const [todayISO, setTodayISO] = useState<string>("");
  const [data, setData] = useState<JournalPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [noteIdMap, setNoteIdMap] = useState<Record<string, string>>({});

  const fetchSeqRef = useRef<number>(0);
  const lastSyncPullAtRef = useRef<number>(0);
  const activeCycleIdRef = useRef<string | undefined>(undefined);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxWaitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setAndCacheData = useCallback(
    (
      updater: (prev: JournalPayload | null) => JournalPayload | null,
      overrideToday?: string
    ) => {
      setData((prev) => {
        const next = updater(prev);
        if (next) {
          writeSwrCache(overrideToday ?? getTodayISODate(), next);
        }
        return next;
      });
    },
    []
  );

  const clearFlushTimers = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (maxWaitTimerRef.current) {
      clearTimeout(maxWaitTimerRef.current);
      maxWaitTimerRef.current = null;
    }
  }, []);

  const drainQueueToServer = useCallback(async () => {
    clearFlushTimers();

    const currentCount = getOfflineQueueCount();
    setPendingSyncCount(currentCount);
    if (currentCount === 0) return { remainingCount: 0, hadNetworkError: false };

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setIsOnline(false);
      setSaveState("offline");
      return { remainingCount: currentCount, hadNetworkError: true };
    }

    setSaveState("saving");
    const result = await flushOfflineQueue({
      onEntrySynced: (saved) => {
        setAndCacheData((prev) => {
          if (!prev || prev.activeCycle.id !== saved.cycleId) return prev;
          return {
            ...prev,
            entries: {
              ...prev.entries,
              [saved.dayNumber]: {
                ...prev.entries[saved.dayNumber],
                id: saved.id,
                updatedAt: saved.updatedAt,
              },
            },
          };
        });
      },
      onNoteCreated: (tempId, saved) => {
        setNoteIdMap((prev) => ({ ...prev, [tempId]: saved.id }));
        setAndCacheData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            notes: sortNotes(
              prev.notes.map((n) =>
                n.id === tempId
                  ? { ...n, id: saved.id, updatedAt: saved.updatedAt }
                  : n
              )
            ),
          };
        });
      },
      onNoteUpdated: (saved) => {
        setAndCacheData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            notes: sortNotes(
              prev.notes.map((n) =>
                n.id === saved.id ? { ...n, updatedAt: saved.updatedAt } : n
              )
            ),
          };
        });
      },
      onNotebookPageSynced: (saved) => {
        setAndCacheData((prev) => {
          if (!prev) return prev;
          const exists = prev.notebookPages.some(
            (p) => p.pageNumber === saved.pageNumber
          );
          const nextPages = exists
            ? prev.notebookPages.map((p) =>
                p.pageNumber === saved.pageNumber
                  ? { ...p, id: saved.id, updatedAt: saved.updatedAt }
                  : p
              )
            : [...prev.notebookPages, saved].sort(
                (a, b) => a.pageNumber - b.pageNumber
              );
          return { ...prev, notebookPages: nextPages };
        });
      },
      onCategoryCreated: (tempId, saved) => {
        setAndCacheData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            goals: prev.goals.map((cat) =>
              cat.id === tempId ? { ...cat, id: saved.id } : cat
            ),
          };
        });
      },
      onTaskCreated: (categoryId, tempId, saved) => {
        setAndCacheData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            goals: prev.goals.map((cat) =>
              cat.id === categoryId
                ? {
                    ...cat,
                    tasks: cat.tasks.map((t) =>
                      t.id === tempId ? { ...t, id: saved.id } : t
                    ),
                  }
                : cat
            ),
          };
        });
      },
    });

    setPendingSyncCount(result.remainingCount);
    if (result.remainingCount === 0) {
      setSaveState("saved");
    } else if (
      result.hadNetworkError ||
      (typeof navigator !== "undefined" && navigator.onLine === false)
    ) {
      setSaveState("offline");
    } else {
      setSaveState("error");
    }

    return result;
  }, [clearFlushTimers, setAndCacheData]);

  const scheduleQueueFlush = useCallback(
    (kind: "text" | "toggle") => {
      setPendingSyncCount(getOfflineQueueCount());

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setIsOnline(false);
        setSaveState("offline");
        return;
      }

      setSaveState("saving");
      const debounceMs =
        kind === "toggle" ? TOGGLE_COALESCE_MS : TEXT_DEBOUNCE_MS;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      debounceTimerRef.current = setTimeout(() => {
        void drainQueueToServer();
      }, debounceMs);

      if (kind === "text" && !maxWaitTimerRef.current) {
        maxWaitTimerRef.current = setTimeout(() => {
          void drainQueueToServer();
        }, TEXT_MAX_WAIT_MS);
      }
    },
    [drainQueueToServer]
  );

  const flushAllSaves = useCallback(async () => {
    await drainQueueToServer();
  }, [drainQueueToServer]);

  const fetchJournal = useCallback(
    async (today: string, cycleId?: string) => {
      const seq = ++fetchSeqRef.current;

      // Always flush queued offline changes BEFORE pulling server state so nothing gets overwritten
      const flushRes = await drainQueueToServer();
      if (flushRes.remainingCount > 0) {
        // Still offline or unsynced items remain — stay on local snapshot cleanly
        setLoading(false);
        setIsFetching(false);
        return;
      }

      setIsFetching(true);
      try {
        const payload = await requestJournalPayload(today, cycleId);
        if (seq !== fetchSeqRef.current) return;
        activeCycleIdRef.current = payload.activeCycle.id;
        lastSyncPullAtRef.current = Date.now();
        setError(null);
        setAndCacheData(() => payload, today);
        setTodayISO(today);
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        console.error("Failed to fetch journal:", err);
        const cached = readSwrCache();
        if (!cached) {
          setError("Could not connect to database. Please check your internet.");
        }
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
          setIsFetching(false);
        }
      }
    },
    [drainQueueToServer, setAndCacheData]
  );

  // Boot: instant offline-ready SWR hydrate + queue sync + online/offline & midnight listeners
  useEffect(() => {
    let active = true;
    const initialToday = getTodayISODate();
    const initialOnline =
      typeof navigator !== "undefined" ? navigator.onLine : true;

    const cached = readSwrCache();
    Promise.resolve().then(() => {
      if (!active) return;
      setIsOnline(initialOnline);
      setPendingSyncCount(getOfflineQueueCount());
      setTodayISO(initialToday);
      if (cached) {
        setData(cached.payload);
        setLoading(false);
        if (!initialOnline) {
          setSaveState(getOfflineQueueCount() > 0 ? "offline" : "idle");
        }
      }
    });

    if (initialOnline) {
      Promise.resolve().then(() => {
        if (!active) return;
        void fetchJournal(initialToday);
      });
    } else if (!cached) {
      Promise.resolve().then(() => {
        if (!active) return;
        setError("You are offline. Connect once to load your Sabr workspace.");
        setLoading(false);
      });
    }

    const flushViaBeacon = () => {
      if (typeof navigator === "undefined" || navigator.onLine === false) return;
      const ops = readOfflineQueue();
      for (const op of ops) {
        if (op.type === "entry_upsert") {
          const blob = new Blob(
            [
              JSON.stringify({
                cycleId: op.entry.cycleId,
                dayNumber: op.entry.dayNumber,
                todayISO: op.todayISO,
                prayers: op.entry.prayers,
                screenTimeHours: op.entry.screenTimeHours,
                completedTasks: op.entry.completedTasks,
                taskNotes: op.entry.taskNotes,
                diaryText: op.entry.diaryText,
              }),
            ],
            { type: "application/json" }
          );
          navigator.sendBeacon?.("/api/journal/entry", blob);
        } else if (op.type === "note_update") {
          const blob = new Blob(
            [
              JSON.stringify({
                title: op.note.title,
                mode: op.note.mode,
                content: op.note.content,
                items: op.note.items,
                pinned: op.note.pinned,
                reminderAt: op.note.reminderAt,
              }),
            ],
            { type: "application/json" }
          );
          navigator.sendBeacon?.(`/api/notes/${op.noteId}`, blob);
        } else if (op.type === "notebook_page_upsert") {
          const blob = new Blob(
            [
              JSON.stringify({
                pageNumber: op.page.pageNumber,
                title: op.page.title,
                content: op.page.content,
                dateLabel: op.page.dateLabel,
              }),
            ],
            { type: "application/json" }
          );
          navigator.sendBeacon?.("/api/notebook/page", blob);
        }
      }
    };

    const handleOnline = () => {
      if (!active) return;
      setIsOnline(true);
      void fetchJournal(getTodayISODate());
    };

    const handleOffline = () => {
      if (!active) return;
      setIsOnline(false);
      if (getOfflineQueueCount() > 0) {
        setSaveState("offline");
      }
    };

    const checkDateAndSync = (forcePull = false) => {
      if (document.visibilityState === "hidden") {
        flushViaBeacon();
        return;
      }
      const latestToday = getTodayISODate();
      let dateChanged = false;
      setTodayISO((prev) => {
        if (prev && prev !== latestToday) {
          dateChanged = true;
        }
        return latestToday;
      });

      if (!navigator.onLine) return;

      const msSinceLastPull = Date.now() - lastSyncPullAtRef.current;
      const hasPendingLocal = getOfflineQueueCount() > 0;

      // Flush local offline queue first if anything is pending
      if (hasPendingLocal) {
        void drainQueueToServer().then((res) => {
          if (res.remainingCount === 0 && (dateChanged || forcePull)) {
            void fetchJournal(
              latestToday,
              dateChanged ? undefined : activeCycleIdRef.current
            );
          }
        });
        return;
      }

      // Pull fresh Neon DB state on date change, foreground return (>3s), or background poll (>25s)
      if (
        dateChanged ||
        (forcePull && msSinceLastPull > 3_000) ||
        (!forcePull &&
          document.visibilityState === "visible" &&
          msSinceLastPull > 25_000)
      ) {
        void fetchJournal(
          latestToday,
          dateChanged ? undefined : activeCycleIdRef.current
        );
      }
    };

    const onForeground = () => checkDateAndSync(true);

    const retryInterval = window.setInterval(() => {
      checkDateAndSync(false);
    }, 25_000);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", onForeground);
    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("beforeunload", flushViaBeacon);

    return () => {
      active = false;
      window.clearInterval(retryInterval);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", onForeground);
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("beforeunload", flushViaBeacon);
    };
  }, [drainQueueToServer, fetchJournal]);

  const reload = useCallback(
    async (cycleId?: string) => {
      if (!data) setLoading(true);
      await fetchJournal(getTodayISODate(), cycleId);
    },
    [data, fetchJournal]
  );

  const switchCycle = useCallback(
    async (cycleId: string) => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }
      await fetchJournal(getTodayISODate(), cycleId);
    },
    [fetchJournal]
  );

  const mutateEntry = useCallback(
    (
      dayNumber: number,
      updater: (prev: DailyEntry) => DailyEntry,
      kind: "text" | "toggle"
    ) => {
      const timestamp = new Date().toISOString();
      const today = getTodayISODate();

      setAndCacheData((prev) => {
        if (!prev) return prev;
        const existing = prev.entries[dayNumber];
        if (!existing) return prev;
        const updated: DailyEntry = {
          ...updater(existing),
          updatedAt: timestamp,
        };

        enqueueOfflineOp({
          type: "entry_upsert",
          key: `${updated.cycleId}:${updated.dayNumber}`,
          entry: updated,
          todayISO: today,
        });

        return {
          ...prev,
          entries: {
            ...prev.entries,
            [dayNumber]: updated,
          },
        };
      }, today);

      scheduleQueueFlush(kind);
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const togglePrayer = useCallback(
    (dayNumber: number, prayerId: PrayerId) => {
      mutateEntry(
        dayNumber,
        (entry) => ({
          ...entry,
          prayers: {
            ...entry.prayers,
            [prayerId]: !entry.prayers[prayerId],
          },
        }),
        "toggle"
      );
    },
    [mutateEntry]
  );

  const toggleTask = useCallback(
    (dayNumber: number, taskId: string) => {
      mutateEntry(
        dayNumber,
        (entry) => ({
          ...entry,
          completedTasks: {
            ...entry.completedTasks,
            [taskId]: !entry.completedTasks[taskId],
          },
        }),
        "toggle"
      );
    },
    [mutateEntry]
  );

  const updateScreenTime = useCallback(
    (dayNumber: number, hours: number | null) => {
      mutateEntry(
        dayNumber,
        (entry) => ({
          ...entry,
          screenTimeHours: hours,
        }),
        "text"
      );
    },
    [mutateEntry]
  );

  const updateTaskNote = useCallback(
    (dayNumber: number, noteKey: string, value: string) => {
      mutateEntry(
        dayNumber,
        (entry) => {
          const nextNotes = { ...entry.taskNotes };
          if (value.trim().length === 0) {
            delete nextNotes[noteKey];
          } else {
            nextNotes[noteKey] = value;
          }
          return { ...entry, taskNotes: nextNotes };
        },
        "text"
      );
    },
    [mutateEntry]
  );

  const updateDiaryText = useCallback(
    (dayNumber: number, value: string) => {
      mutateEntry(
        dayNumber,
        (entry) => ({
          ...entry,
          diaryText: value,
        }),
        "text"
      );
    },
    [mutateEntry]
  );

  // --- Offline-capable Custom Goals CRUD ---
  const addTask = useCallback(
    async (categoryId: string, label: string) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      const tempId = makeTempId("task");

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: prev.goals.map((cat) =>
            cat.id === categoryId
              ? {
                  ...cat,
                  tasks: [...cat.tasks, { id: tempId, label: trimmed }],
                }
              : cat
          ),
        };
      });

      enqueueOfflineOp({
        type: "goal_add_task",
        tempId,
        categoryId,
        label: trimmed,
      });
      scheduleQueueFlush("toggle");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const renameTask = useCallback(
    async (categoryId: string, taskId: string, label: string) => {
      const trimmed = label.trim();
      if (!trimmed) return;

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: prev.goals.map((cat) =>
            cat.id === categoryId
              ? {
                  ...cat,
                  tasks: cat.tasks.map((t) =>
                    t.id === taskId ? { ...t, label: trimmed } : t
                  ),
                }
              : cat
          ),
        };
      });

      enqueueOfflineOp({ type: "goal_rename_task", taskId, label: trimmed });
      scheduleQueueFlush("toggle");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const deleteTask = useCallback(
    async (categoryId: string, taskId: string) => {
      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: prev.goals.map((cat) =>
            cat.id === categoryId
              ? { ...cat, tasks: cat.tasks.filter((t) => t.id !== taskId) }
              : cat
          ),
        };
      });

      enqueueOfflineOp({ type: "goal_delete_task", taskId });
      scheduleQueueFlush("toggle");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const addCategory = useCallback(
    async (title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const tempId = makeTempId("cat");
      const optimistic: GoalCategory = {
        id: tempId,
        title: trimmed,
        tasks: [],
      };

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: [...prev.goals, optimistic],
        };
      });

      enqueueOfflineOp({ type: "goal_add_category", tempId, title: trimmed });
      scheduleQueueFlush("toggle");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const renameCategory = useCallback(
    async (categoryId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: prev.goals.map((cat) =>
            cat.id === categoryId ? { ...cat, title: trimmed } : cat
          ),
        };
      });

      enqueueOfflineOp({
        type: "goal_rename_category",
        categoryId,
        title: trimmed,
      });
      scheduleQueueFlush("toggle");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const deleteCategory = useCallback(
    async (categoryId: string) => {
      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: prev.goals.filter((cat) => cat.id !== categoryId),
        };
      });

      enqueueOfflineOp({ type: "goal_delete_category", categoryId });
      scheduleQueueFlush("toggle");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const updateStartDate = useCallback(
    async (startDate: string) => {
      if (!data) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      await drainQueueToServer();
      setIsFetching(true);
      try {
        const today = getTodayISODate();
        const res = await fetch("/api/journal/cycle", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cycleId: data.activeCycle.id,
            startDate,
            todayISO: today,
          }),
        });
        if (!res.ok) return;
        const updated = (await res.json()) as JournalPayload;
        setAndCacheData(() => updated, today);
      } finally {
        setIsFetching(false);
      }
    },
    [data, drainQueueToServer, setAndCacheData]
  );

  const startNewCycle = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    await drainQueueToServer();
    setIsFetching(true);
    try {
      const today = getTodayISODate();
      const res = await fetch("/api/journal/cycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ todayISO: today }),
      });
      if (!res.ok) return;
      const created = (await res.json()) as JournalPayload;
      setAndCacheData(() => created, today);
    } finally {
      setIsFetching(false);
    }
  }, [drainQueueToServer, setAndCacheData]);

  // --- Offline-First Notes CRUD ---
  const createNote = useCallback(
    async (mode: NoteMode = "paragraph"): Promise<NoteRecord | null> => {
      const now = new Date().toISOString();
      const tempId = makeTempId("note");
      const initialItems: NoteItem[] =
        mode === "paragraph"
          ? []
          : [
              {
                id: `item_${Date.now().toString(36)}`,
                text: "",
                checked: false,
              },
            ];

      const optimisticNote: NoteRecord = {
        id: tempId,
        title: "",
        mode,
        content: "",
        items: initialItems,
        pinned: false,
        reminderAt: null,
        reminderSent: false,
        createdAt: now,
        updatedAt: now,
      };

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          notes: sortNotes([optimisticNote, ...prev.notes]),
        };
      });

      enqueueOfflineOp({
        type: "note_create",
        tempId,
        note: optimisticNote,
      });

      scheduleQueueFlush("toggle");
      return optimisticNote;
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const updateNote = useCallback(
    (noteId: string, patch: NotePatch, immediate = false) => {
      const now = new Date().toISOString();
      setAndCacheData((prev) => {
        if (!prev) return prev;
        const target = prev.notes.find((n) => n.id === noteId);
        if (!target) return prev;

        const updated: NoteRecord = {
          ...target,
          ...patch,
          updatedAt: now,
        };

        enqueueOfflineOp({
          type: "note_update",
          noteId: updated.id,
          note: updated,
        });

        return {
          ...prev,
          notes: sortNotes(
            prev.notes.map((n) => (n.id === noteId ? updated : n))
          ),
        };
      });

      scheduleQueueFlush(immediate ? "toggle" : "text");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const deleteNote = useCallback(
    async (noteId: string) => {
      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          notes: prev.notes.filter((n) => n.id !== noteId),
        };
      });

      enqueueOfflineOp({ type: "note_delete", noteId });
      scheduleQueueFlush("toggle");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  // --- Multi-page Personal Notebook Diary CRUD (real-time + offline synced) ---
  const ensureNotebookPage = useCallback(
    (pageNumber: number) => {
      const safeNum = Math.max(1, Math.floor(pageNumber));
      const now = new Date().toISOString();
      const today = getTodayISODate();
      setAndCacheData((prev) => {
        if (!prev) return prev;
        if (prev.notebookPages.some((p) => p.pageNumber === safeNum)) {
          return prev;
        }
        const created: NotebookPageRecord = {
          id: `notebook-page-${safeNum}`,
          pageNumber: safeNum,
          title: "",
          content: "",
          dateLabel: today,
          createdAt: now,
          updatedAt: now,
        };
        return {
          ...prev,
          notebookPages: [...prev.notebookPages, created].sort(
            (a, b) => a.pageNumber - b.pageNumber
          ),
        };
      }, today);
    },
    [setAndCacheData]
  );

  const updateNotebookPage = useCallback(
    (pageNumber: number, patch: { title?: string; content?: string }) => {
      const safeNum = Math.max(1, Math.floor(pageNumber));
      const now = new Date().toISOString();
      const today = getTodayISODate();

      setAndCacheData((prev) => {
        if (!prev) return prev;
        const existing = prev.notebookPages.find(
          (p) => p.pageNumber === safeNum
        );
        const updated: NotebookPageRecord = existing
          ? {
              ...existing,
              title: patch.title !== undefined ? patch.title : existing.title,
              content:
                patch.content !== undefined ? patch.content : existing.content,
              dateLabel: existing.dateLabel || today,
              updatedAt: now,
            }
          : {
              id: `notebook-page-${safeNum}`,
              pageNumber: safeNum,
              title: patch.title ?? "",
              content: patch.content ?? "",
              dateLabel: today,
              createdAt: now,
              updatedAt: now,
            };

        enqueueOfflineOp({
          type: "notebook_page_upsert",
          pageNumber: safeNum,
          page: updated,
        });

        const nextPages = existing
          ? prev.notebookPages.map((p) =>
              p.pageNumber === safeNum ? updated : p
            )
          : [...prev.notebookPages, updated].sort(
              (a, b) => a.pageNumber - b.pageNumber
            );

        return {
          ...prev,
          notebookPages: nextPages,
        };
      }, today);

      scheduleQueueFlush("text");
    },
    [scheduleQueueFlush, setAndCacheData]
  );

  const entriesList = useMemo(() => {
    if (!data) return [];
    return Object.values(data.entries).sort(
      (a, b) => a.dayNumber - b.dayNumber
    );
  }, [data]);

  const notes = useMemo(() => data?.notes ?? [], [data]);

  const notebookPages = useMemo(() => {
    const pages = data?.notebookPages ?? [];
    return [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [data]);

  const currentDayNumber = useMemo(() => {
    if (!data || !todayISO) return 1;
    return getCurrentDayNumber(
      data.activeCycle.startDate,
      data.activeCycle.totalDays,
      todayISO
    );
  }, [data, todayISO]);

  const isViewingArchivedCycle = useMemo(() => {
    if (!data) return false;
    return data.activeCycle.id !== data.latestCycleId;
  }, [data]);

  const getEntry = useCallback(
    (dayNumber: number) => data?.entries[dayNumber],
    [data]
  );

  const value = useMemo<JournalContextValue>(
    () => ({
      data,
      loading,
      isFetching,
      isOnline,
      pendingSyncCount,
      error,
      saveState,
      todayISO,
      currentDayNumber,
      entriesList,
      notes,
      notebookPages,
      noteIdMap,
      isViewingArchivedCycle,
      getEntry,
      reload,
      switchCycle,
      flushAllSaves,
      togglePrayer,
      toggleTask,
      updateScreenTime,
      updateTaskNote,
      updateDiaryText,
      addTask,
      renameTask,
      deleteTask,
      addCategory,
      renameCategory,
      deleteCategory,
      updateStartDate,
      startNewCycle,
      createNote,
      updateNote,
      deleteNote,
      ensureNotebookPage,
      updateNotebookPage,
    }),
    [
      data,
      loading,
      isFetching,
      isOnline,
      pendingSyncCount,
      error,
      saveState,
      todayISO,
      currentDayNumber,
      entriesList,
      notes,
      notebookPages,
      noteIdMap,
      isViewingArchivedCycle,
      getEntry,
      reload,
      switchCycle,
      flushAllSaves,
      togglePrayer,
      toggleTask,
      updateScreenTime,
      updateTaskNote,
      updateDiaryText,
      addTask,
      renameTask,
      deleteTask,
      addCategory,
      renameCategory,
      deleteCategory,
      updateStartDate,
      startNewCycle,
      createNote,
      updateNote,
      deleteNote,
      ensureNotebookPage,
      updateNotebookPage,
    ]
  );

  return (
    <JournalContext.Provider value={value}>{children}</JournalContext.Provider>
  );
}

export function useJournal(): JournalContextValue {
  const ctx = useContext(JournalContext);
  if (!ctx) {
    throw new Error("useJournal must be used within JournalProvider");
  }
  return ctx;
}

export type { CycleSummary };
