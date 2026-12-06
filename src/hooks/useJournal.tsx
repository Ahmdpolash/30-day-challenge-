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
import type {
  CycleSummary,
  DailyEntry,
  GoalCategory,
  JournalPayload,
  NoteItem,
  NoteMode,
  NoteRecord,
  PrayerId,
} from "@/types/journal";

export type SaveState = "idle" | "saving" | "saved" | "error";

export interface NotePatch {
  title?: string;
  mode?: NoteMode;
  content?: string;
  items?: NoteItem[];
  pinned?: boolean;
}

interface JournalContextValue {
  data: JournalPayload | null;
  loading: boolean;
  error: string | null;
  saveState: SaveState;
  todayISO: string;
  currentDayNumber: number;
  entriesList: DailyEntry[];
  notes: NoteRecord[];
  isViewingArchivedCycle: boolean;
  getEntry: (dayNumber: number) => DailyEntry | undefined;
  reload: (cycleId?: string) => Promise<void>;
  switchCycle: (cycleId: string) => Promise<void>;
  flushAllSaves: () => Promise<void>;
  togglePrayer: (dayNumber: number, prayerId: PrayerId) => void;
  toggleTask: (dayNumber: number, taskId: string) => void;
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
}

const JournalContext = createContext<JournalContextValue | null>(null);

const SWR_CACHE_KEY = "notebook:swr-snapshot:v1";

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
      return {
        todayISO: parsed.todayISO || getTodayISODate(),
        payload: parsed.payload,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeSwrCache(todayISO: string, payload: JournalPayload) {
  if (typeof window === "undefined") return;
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

async function requestJournalPayload(
  today: string,
  cycleId?: string
): Promise<JournalPayload> {
  const params = new URLSearchParams({ today });
  if (cycleId) params.set("cycleId", cycleId);

  const res = await fetch(`/api/journal?${params.toString()}`, {
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Failed to load (${res.status})`);
  }

  return (await res.json()) as JournalPayload;
}

export function JournalProvider({ children }: { children: React.ReactNode }) {
  const [todayISO, setTodayISO] = useState<string>("");
  const [data, setData] = useState<JournalPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");

  // Pending debounced entry saves keyed by `${cycleId}:${dayNumber}`
  const pendingEntryTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const pendingEntriesRef = useRef<Map<string, DailyEntry>>(new Map());

  // Pending debounced note saves keyed by noteId
  const pendingNoteTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const pendingNotesRef = useRef<Map<string, NoteRecord>>(new Map());

  const activeCycleIdRef = useRef<string | null>(null);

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

  const persistEntryNow = useCallback(
    async (entry: DailyEntry, currentTodayISO: string) => {
      const key = `${entry.cycleId}:${entry.dayNumber}`;
      pendingEntriesRef.current.delete(key);
      setSaveState("saving");

      try {
        const res = await fetch("/api/journal/entry", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cycleId: entry.cycleId,
            dayNumber: entry.dayNumber,
            todayISO: currentTodayISO,
            prayers: entry.prayers,
            completedTasks: entry.completedTasks,
            taskNotes: entry.taskNotes,
            diaryText: entry.diaryText,
          }),
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const saved = (await res.json()) as DailyEntry;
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
        setSaveState("saved");
      } catch (err) {
        console.error("Failed to save entry:", err);
        setSaveState("error");
      }
    },
    [setAndCacheData]
  );

  const persistNoteNow = useCallback(
    async (note: NoteRecord) => {
      pendingNotesRef.current.delete(note.id);
      setSaveState("saving");

      try {
        const res = await fetch(`/api/notes/${note.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: note.title,
            mode: note.mode,
            content: note.content,
            items: note.items,
            pinned: note.pinned,
          }),
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const saved = (await res.json()) as NoteRecord;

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
        setSaveState("saved");
      } catch (err) {
        console.error("Failed to save note:", err);
        setSaveState("error");
      }
    },
    [setAndCacheData]
  );

  const flushAllSaves = useCallback(async () => {
    const today = getTodayISODate();
    const promises: Promise<void>[] = [];

    for (const [key, timer] of pendingEntryTimersRef.current.entries()) {
      clearTimeout(timer);
      pendingEntryTimersRef.current.delete(key);
    }
    for (const entry of pendingEntriesRef.current.values()) {
      promises.push(persistEntryNow(entry, today));
    }

    for (const [key, timer] of pendingNoteTimersRef.current.entries()) {
      clearTimeout(timer);
      pendingNoteTimersRef.current.delete(key);
    }
    for (const note of pendingNotesRef.current.values()) {
      promises.push(persistNoteNow(note));
    }

    if (promises.length > 0) {
      await Promise.allSettled(promises);
    }
  }, [persistEntryNow, persistNoteNow]);

  const scheduleEntrySave = useCallback(
    (entry: DailyEntry, debounceMs: number) => {
      const today = getTodayISODate();
      const key = `${entry.cycleId}:${entry.dayNumber}`;

      const existingTimer = pendingEntryTimersRef.current.get(key);
      if (existingTimer) {
        clearTimeout(existingTimer);
        pendingEntryTimersRef.current.delete(key);
      }

      if (debounceMs <= 0) {
        void persistEntryNow(entry, today);
        return;
      }

      pendingEntriesRef.current.set(key, entry);
      setSaveState("saving");
      const timer = setTimeout(() => {
        pendingEntryTimersRef.current.delete(key);
        const latest = pendingEntriesRef.current.get(key);
        if (latest) {
          void persistEntryNow(latest, getTodayISODate());
        }
      }, debounceMs);

      pendingEntryTimersRef.current.set(key, timer);
    },
    [persistEntryNow]
  );

  const scheduleNoteSave = useCallback(
    (note: NoteRecord, debounceMs: number) => {
      const existingTimer = pendingNoteTimersRef.current.get(note.id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        pendingNoteTimersRef.current.delete(note.id);
      }

      if (debounceMs <= 0) {
        void persistNoteNow(note);
        return;
      }

      pendingNotesRef.current.set(note.id, note);
      setSaveState("saving");
      const timer = setTimeout(() => {
        pendingNoteTimersRef.current.delete(note.id);
        const latest = pendingNotesRef.current.get(note.id);
        if (latest) {
          void persistNoteNow(latest);
        }
      }, debounceMs);

      pendingNoteTimersRef.current.set(note.id, timer);
    },
    [persistNoteNow]
  );

  const fetchJournal = useCallback(
    async (today: string, cycleId?: string) => {
      try {
        const payload = await requestJournalPayload(today, cycleId);
        activeCycleIdRef.current = payload.activeCycle.id;
        setError(null);
        setAndCacheData(() => payload, today);
        setTodayISO(today);
      } catch (err) {
        console.error("Failed to fetch journal:", err);
        setError("Could not connect to database. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [setAndCacheData]
  );

  // Instant SWR hydrate + background fresh fetch from Neon + midnight date rollover
  useEffect(() => {
    let active = true;
    const initialToday = getTodayISODate();

    // Hydrate instantly from last synced snapshot if available (zero wait on repeat visits)
    const cached = readSwrCache();
    if (cached) {
      Promise.resolve().then(() => {
        if (!active) return;
        activeCycleIdRef.current = cached.payload.activeCycle.id;
        setTodayISO(initialToday);
        setData(cached.payload);
        setLoading(false);
      });
    }

    // Always revalidate fresh truth from Neon PostgreSQL
    requestJournalPayload(initialToday)
      .then((payload) => {
        if (!active) return;
        activeCycleIdRef.current = payload.activeCycle.id;
        setError(null);
        setData(payload);
        setTodayISO(initialToday);
        writeSwrCache(initialToday, payload);
      })
      .catch((err) => {
        if (!active) return;
        console.error("Failed to fetch journal:", err);
        if (!cached) {
          setError("Could not connect to database. Please try again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const checkDateRollover = () => {
      const latestToday = getTodayISODate();
      setTodayISO((prev) => {
        if (prev && prev !== latestToday) {
          requestJournalPayload(latestToday)
            .then((payload) => {
              if (!active) return;
              activeCycleIdRef.current = payload.activeCycle.id;
              setError(null);
              setData(payload);
              writeSwrCache(latestToday, payload);
            })
            .catch(() => {
              // ignore transient error
            });
        }
        return latestToday;
      });
    };

    const handleBeforeUnload = () => {
      for (const entry of pendingEntriesRef.current.values()) {
        const blob = new Blob(
          [
            JSON.stringify({
              cycleId: entry.cycleId,
              dayNumber: entry.dayNumber,
              todayISO: getTodayISODate(),
              prayers: entry.prayers,
              completedTasks: entry.completedTasks,
              taskNotes: entry.taskNotes,
              diaryText: entry.diaryText,
            }),
          ],
          { type: "application/json" }
        );
        navigator.sendBeacon?.("/api/journal/entry", blob);
      }

      for (const note of pendingNotesRef.current.values()) {
        const blob = new Blob(
          [
            JSON.stringify({
              title: note.title,
              mode: note.mode,
              content: note.content,
              items: note.items,
              pinned: note.pinned,
            }),
          ],
          { type: "application/json" }
        );
        navigator.sendBeacon?.(`/api/notes/${note.id}`, blob);
      }
    };

    const interval = window.setInterval(checkDateRollover, 60_000);
    window.addEventListener("focus", checkDateRollover);
    document.addEventListener("visibilitychange", checkDateRollover);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", checkDateRollover);
      document.removeEventListener("visibilitychange", checkDateRollover);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, []);

  const reload = useCallback(
    async (cycleId?: string) => {
      await flushAllSaves();
      setLoading(true);
      await fetchJournal(getTodayISODate(), cycleId);
    },
    [fetchJournal, flushAllSaves]
  );

  const switchCycle = useCallback(
    async (cycleId: string) => {
      await flushAllSaves();
      await fetchJournal(getTodayISODate(), cycleId);
    },
    [fetchJournal, flushAllSaves]
  );

  const mutateEntry = useCallback(
    (
      dayNumber: number,
      updater: (prev: DailyEntry) => DailyEntry,
      debounceMs: number
    ) => {
      const timestamp = new Date().toISOString();
      setAndCacheData((prev) => {
        if (!prev) return prev;
        const existing = prev.entries[dayNumber];
        if (!existing) return prev;
        const updated: DailyEntry = {
          ...updater(existing),
          updatedAt: timestamp,
        };
        scheduleEntrySave(updated, debounceMs);
        return {
          ...prev,
          entries: {
            ...prev.entries,
            [dayNumber]: updated,
          },
        };
      });
    },
    [scheduleEntrySave, setAndCacheData]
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
        0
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
        0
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
        400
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
        450
      );
    },
    [mutateEntry]
  );

  const addTask = useCallback(
    async (categoryId: string, label: string) => {
      const trimmed = label.trim();
      if (!trimmed) return;

      const res = await fetch("/api/journal/goals/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId, label: trimmed }),
      });
      if (!res.ok) return;
      const created = (await res.json()) as { id: string; label: string };

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: prev.goals.map((cat) =>
            cat.id === categoryId
              ? {
                  ...cat,
                  tasks: [
                    ...cat.tasks,
                    { id: created.id, label: created.label },
                  ],
                }
              : cat
          ),
        };
      });
    },
    [setAndCacheData]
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

      await fetch(`/api/journal/goals/task/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: trimmed }),
      });
    },
    [setAndCacheData]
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

      await fetch(`/api/journal/goals/task/${taskId}`, {
        method: "DELETE",
      });
    },
    [setAndCacheData]
  );

  const addCategory = useCallback(
    async (title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;

      const res = await fetch("/api/journal/goals/category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) return;
      const created = (await res.json()) as GoalCategory;

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          goals: [...prev.goals, created],
        };
      });
    },
    [setAndCacheData]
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

      await fetch(`/api/journal/goals/category/${categoryId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
    },
    [setAndCacheData]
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

      await fetch(`/api/journal/goals/category/${categoryId}`, {
        method: "DELETE",
      });
    },
    [setAndCacheData]
  );

  const updateStartDate = useCallback(
    async (startDate: string) => {
      if (!data) return;
      await flushAllSaves();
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
    },
    [data, flushAllSaves, setAndCacheData]
  );

  const startNewCycle = useCallback(async () => {
    await flushAllSaves();
    const today = getTodayISODate();
    const res = await fetch("/api/journal/cycle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ todayISO: today }),
    });
    if (!res.ok) return;
    const created = (await res.json()) as JournalPayload;
    activeCycleIdRef.current = created.activeCycle.id;
    setAndCacheData(() => created, today);
  }, [flushAllSaves, setAndCacheData]);

  // --- Notes CRUD (real-time PostgreSQL persistence) ---
  const createNote = useCallback(
    async (mode: NoteMode = "paragraph"): Promise<NoteRecord | null> => {
      const initialItems: NoteItem[] =
        mode === "paragraph"
          ? []
          : [{ id: `item_${Date.now().toString(36)}`, text: "", checked: false }];

      setSaveState("saving");
      try {
        const res = await fetch("/api/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "",
            mode,
            content: "",
            items: initialItems,
            pinned: false,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const created = (await res.json()) as NoteRecord;

        setAndCacheData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            notes: sortNotes([created, ...prev.notes]),
          };
        });
        setSaveState("saved");
        return created;
      } catch (err) {
        console.error("Failed to create note:", err);
        setSaveState("error");
        return null;
      }
    },
    [setAndCacheData]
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

        scheduleNoteSave(updated, immediate ? 0 : 400);

        return {
          ...prev,
          notes: sortNotes(
            prev.notes.map((n) => (n.id === noteId ? updated : n))
          ),
        };
      });
    },
    [scheduleNoteSave, setAndCacheData]
  );

  const deleteNote = useCallback(
    async (noteId: string) => {
      const pendingTimer = pendingNoteTimersRef.current.get(noteId);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingNoteTimersRef.current.delete(noteId);
      }
      pendingNotesRef.current.delete(noteId);

      setAndCacheData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          notes: prev.notes.filter((n) => n.id !== noteId),
        };
      });

      await fetch(`/api/notes/${noteId}`, { method: "DELETE" });
    },
    [setAndCacheData]
  );

  const entriesList = useMemo(() => {
    if (!data) return [];
    return Object.values(data.entries).sort(
      (a, b) => a.dayNumber - b.dayNumber
    );
  }, [data]);

  const notes = useMemo(() => data?.notes ?? [], [data]);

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
      error,
      saveState,
      todayISO,
      currentDayNumber,
      entriesList,
      notes,
      isViewingArchivedCycle,
      getEntry,
      reload,
      switchCycle,
      flushAllSaves,
      togglePrayer,
      toggleTask,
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
    }),
    [
      data,
      loading,
      error,
      saveState,
      todayISO,
      currentDayNumber,
      entriesList,
      notes,
      isViewingArchivedCycle,
      getEntry,
      reload,
      switchCycle,
      flushAllSaves,
      togglePrayer,
      toggleTask,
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
