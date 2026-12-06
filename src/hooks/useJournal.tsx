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
  PrayerId,
} from "@/types/journal";

export type SaveState = "idle" | "saving" | "saved" | "error";

interface JournalContextValue {
  data: JournalPayload | null;
  loading: boolean;
  error: string | null;
  saveState: SaveState;
  todayISO: string;
  currentDayNumber: number;
  entriesList: DailyEntry[];
  isViewingArchivedCycle: boolean;
  getEntry: (dayNumber: number) => DailyEntry | undefined;
  reload: (cycleId?: string) => Promise<void>;
  switchCycle: (cycleId: string) => Promise<void>;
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
}

const JournalContext = createContext<JournalContextValue | null>(null);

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
  const pendingTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const pendingPayloadsRef = useRef<Map<string, DailyEntry>>(new Map());
  const activeCycleIdRef = useRef<string | null>(null);

  const persistEntryNow = useCallback(
    async (entry: DailyEntry, currentTodayISO: string) => {
      const key = `${entry.cycleId}:${entry.dayNumber}`;
      pendingPayloadsRef.current.delete(key);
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

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const saved = (await res.json()) as DailyEntry;
        setData((prev) => {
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
    []
  );

  const flushPendingSaves = useCallback(async () => {
    const today = getTodayISODate();
    const promises: Promise<void>[] = [];

    for (const [key, timer] of pendingTimersRef.current.entries()) {
      clearTimeout(timer);
      pendingTimersRef.current.delete(key);
    }

    for (const entry of pendingPayloadsRef.current.values()) {
      promises.push(persistEntryNow(entry, today));
    }

    if (promises.length > 0) {
      await Promise.allSettled(promises);
    }
  }, [persistEntryNow]);

  const scheduleEntrySave = useCallback(
    (entry: DailyEntry, debounceMs: number) => {
      const today = getTodayISODate();
      const key = `${entry.cycleId}:${entry.dayNumber}`;

      const existingTimer = pendingTimersRef.current.get(key);
      if (existingTimer) {
        clearTimeout(existingTimer);
        pendingTimersRef.current.delete(key);
      }

      if (debounceMs <= 0) {
        void persistEntryNow(entry, today);
        return;
      }

      pendingPayloadsRef.current.set(key, entry);
      setSaveState("saving");
      const timer = setTimeout(() => {
        pendingTimersRef.current.delete(key);
        const latest = pendingPayloadsRef.current.get(key);
        if (latest) {
          void persistEntryNow(latest, getTodayISODate());
        }
      }, debounceMs);

      pendingTimersRef.current.set(key, timer);
    },
    [persistEntryNow]
  );

  const fetchJournal = useCallback(
    async (today: string, cycleId?: string) => {
      try {
        const payload = await requestJournalPayload(today, cycleId);
        activeCycleIdRef.current = payload.activeCycle.id;
        setError(null);
        setData(payload);
        setTodayISO(today);
      } catch (err) {
        console.error("Failed to fetch journal:", err);
        setError("Could not connect to database. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Initial load + automatic midnight date rollover listener
  useEffect(() => {
    let active = true;
    const initialToday = getTodayISODate();

    requestJournalPayload(initialToday)
      .then((payload) => {
        if (!active) return;
        activeCycleIdRef.current = payload.activeCycle.id;
        setError(null);
        setData(payload);
        setTodayISO(initialToday);
      })
      .catch((err) => {
        if (!active) return;
        console.error("Failed to fetch journal:", err);
        setError("Could not connect to database. Please try again.");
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
            })
            .catch(() => {
              // ignore transient rollover error
            });
        }
        return latestToday;
      });
    };

    const handleBeforeUnload = () => {
      for (const entry of pendingPayloadsRef.current.values()) {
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
      await flushPendingSaves();
      setLoading(true);
      await fetchJournal(getTodayISODate(), cycleId);
    },
    [fetchJournal, flushPendingSaves]
  );

  const switchCycle = useCallback(
    async (cycleId: string) => {
      await flushPendingSaves();
      await fetchJournal(getTodayISODate(), cycleId);
    },
    [fetchJournal, flushPendingSaves]
  );

  const mutateEntry = useCallback(
    (
      dayNumber: number,
      updater: (prev: DailyEntry) => DailyEntry,
      debounceMs: number
    ) => {
      const timestamp = new Date().toISOString();
      setData((prev) => {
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
    [scheduleEntrySave]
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
        450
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
        500
      );
    },
    [mutateEntry]
  );

  const addTask = useCallback(async (categoryId: string, label: string) => {
    const trimmed = label.trim();
    if (!trimmed) return;

    const res = await fetch("/api/journal/goals/task", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categoryId, label: trimmed }),
    });
    if (!res.ok) return;
    const created = (await res.json()) as { id: string; label: string };

    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        goals: prev.goals.map((cat) =>
          cat.id === categoryId
            ? {
                ...cat,
                tasks: [...cat.tasks, { id: created.id, label: created.label }],
              }
            : cat
        ),
      };
    });
  }, []);

  const renameTask = useCallback(
    async (categoryId: string, taskId: string, label: string) => {
      const trimmed = label.trim();
      if (!trimmed) return;

      setData((prev) => {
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
    []
  );

  const deleteTask = useCallback(async (categoryId: string, taskId: string) => {
    setData((prev) => {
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
  }, []);

  const addCategory = useCallback(async (title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;

    const res = await fetch("/api/journal/goals/category", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: trimmed }),
    });
    if (!res.ok) return;
    const created = (await res.json()) as GoalCategory;

    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        goals: [...prev.goals, created],
      };
    });
  }, []);

  const renameCategory = useCallback(
    async (categoryId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;

      setData((prev) => {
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
    []
  );

  const deleteCategory = useCallback(async (categoryId: string) => {
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        goals: prev.goals.filter((cat) => cat.id !== categoryId),
      };
    });

    await fetch(`/api/journal/goals/category/${categoryId}`, {
      method: "DELETE",
    });
  }, []);

  const updateStartDate = useCallback(
    async (startDate: string) => {
      if (!data) return;
      await flushPendingSaves();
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
      setData(updated);
    },
    [data, flushPendingSaves]
  );

  const startNewCycle = useCallback(async () => {
    await flushPendingSaves();
    const today = getTodayISODate();
    const res = await fetch("/api/journal/cycle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ todayISO: today }),
    });
    if (!res.ok) return;
    const created = (await res.json()) as JournalPayload;
    activeCycleIdRef.current = created.activeCycle.id;
    setData(created);
  }, [flushPendingSaves]);

  const entriesList = useMemo(() => {
    if (!data) return [];
    return Object.values(data.entries).sort(
      (a, b) => a.dayNumber - b.dayNumber
    );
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
      error,
      saveState,
      todayISO,
      currentDayNumber,
      entriesList,
      isViewingArchivedCycle,
      getEntry,
      reload,
      switchCycle,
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
    }),
    [
      data,
      loading,
      error,
      saveState,
      todayISO,
      currentDayNumber,
      entriesList,
      isViewingArchivedCycle,
      getEntry,
      reload,
      switchCycle,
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
