"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  BarChart2,
  BookOpen,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Lock,
  Moon,
  RefreshCw,
  StickyNote,
  Sun,
  WifiOff,
} from "lucide-react";
import { useJournal } from "@/hooks/useJournal";
import { useTheme } from "@/components/layout/ThemeProvider";
import { usePinLock } from "@/components/layout/PinLockProvider";
import {
  formatDayNumber,
  formatShortDate,
  getDayTemporalStatus,
} from "@/lib/dates";
import { GoalsSheet } from "@/components/workspace/GoalsSheet";
import { DiaryPage } from "@/components/workspace/DiaryPage";
import { NotesView } from "@/components/workspace/NotesView";
import { MiniProgressSheet } from "@/components/workspace/MiniProgressSheet";
import { DayPickerDialog } from "@/components/workspace/DayPickerDialog";
import { NotificationSettingsDialog } from "@/components/workspace/NotificationSettingsDialog";
import { WorkspaceSkeleton } from "@/components/workspace/WorkspaceSkeleton";
import { SabrBrand } from "@/components/workspace/SabrBrand";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type WorkspaceTab = "goals" | "diary" | "notes" | "progress";

const TABS: {
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "goals", label: "Goals", icon: CheckSquare },
  { id: "diary", label: "Diary", icon: BookOpen },
  { id: "notes", label: "Notes", icon: StickyNote },
  { id: "progress", label: "Progress", icon: BarChart2 },
];

export function NotebookWorkspace() {
  const {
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
    createNote,
    updateNote,
    deleteNote,
    ensureNotebookPage,
    updateNotebookPage,
  } = useJournal();
  const { theme, toggleTheme } = useTheme();
  const { lockNow } = usePinLock();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("goals");
  const [dayNav, setDayNav] = useState<{
    day: number | null;
    direction: number;
  }>({ day: null, direction: 1 });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // Support deep link from push notifications (e.g. /?tab=notes)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab === "notes" || tab === "diary" || tab === "progress" || tab === "goals") {
      Promise.resolve().then(() => setActiveTab(tab));
    }
  }, []);

  const totalDays = data?.activeCycle.totalDays ?? 30;

  // Strictly lock future dates: max accessible day is today (never future dates)
  const maxAccessibleDay = useMemo(() => {
    if (!todayISO || entriesList.length === 0) return 1;
    let maxDay = 1;
    for (const item of entriesList) {
      if (getDayTemporalStatus(item.date, todayISO) !== "upcoming") {
        maxDay = Math.max(maxDay, item.dayNumber);
      }
    }
    return Math.min(totalDays, maxDay);
  }, [entriesList, todayISO, totalDays]);

  // If dayNav.day is null, automatically tracks currentDayNumber (auto-flips on date change!)
  const selectedDay = Math.max(
    1,
    Math.min(maxAccessibleDay, dayNav.day ?? currentDayNumber)
  );
  const entry = getEntry(selectedDay);

  const handleSwitchTab = useCallback(
    (nextTab: WorkspaceTab) => {
      if (nextTab === activeTab) return;
      void flushAllSaves();
      setActiveTab(nextTab);
    },
    [activeTab, flushAllSaves]
  );

  const handleSelectCycle = useCallback(
    async (cycleId: string) => {
      await switchCycle(cycleId);
      setDayNav({
        day: cycleId === data?.latestCycleId ? null : 1,
        direction: 1,
      });
    },
    [switchCycle, data?.latestCycleId]
  );

  const goToDay = useCallback(
    (nextDay: number) => {
      const clamped = Math.max(1, Math.min(maxAccessibleDay, nextDay));
      void flushAllSaves();
      setDayNav((prev) => {
        const current = Math.min(
          maxAccessibleDay,
          prev.day ?? currentDayNumber
        );
        return {
          day: clamped === currentDayNumber ? null : clamped,
          direction: clamped >= current ? 1 : -1,
        };
      });
    },
    [maxAccessibleDay, currentDayNumber, flushAllSaves]
  );

  // Keyboard arrow navigation between unlocked days when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (
        isTyping ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        pickerOpen ||
        activeTab === "notes"
      ) {
        return;
      }

      if (e.key === "ArrowLeft" && selectedDay > 1) {
        goToDay(selectedDay - 1);
      } else if (e.key === "ArrowRight" && selectedDay < maxAccessibleDay) {
        goToDay(selectedDay + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedDay, maxAccessibleDay, pickerOpen, activeTab, goToDay]);

  if (loading && !data) {
    return <WorkspaceSkeleton />;
  }

  if (error || !data || !entry) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background px-6 text-center space-y-4">
        <p className="text-sm text-muted-foreground">
          {error ?? "Unable to load your notebook."}
        </p>
        <Button size="sm" onClick={() => void reload()}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      </div>
    );
  }

  const isNextLocked =
    selectedDay >= maxAccessibleDay && selectedDay < totalDays;

  return (
    <div className="min-h-screen flex flex-col overflow-x-hidden bg-background text-foreground">
      {/* Slim indeterminate preloader line during background sync / cycle switch */}
      {isFetching && (
        <div className="fixed inset-x-0 top-0 z-50 h-[2px] overflow-hidden bg-transparent pointer-events-none">
          <div className="top-fetch-bar h-full rounded-full bg-accent" />
        </div>
      )}

      {/* Slim sticky top bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-13 max-w-3xl items-center justify-between gap-2 px-3.5 sm:px-6">
          {/* Left: Sabr Arabic calligraphy brand + Desktop 4-tab switch */}
          <div className="flex items-center gap-3 shrink-0">
            <SabrBrand onClick={() => handleSwitchTab("goals")} />

            <div
              role="tablist"
              aria-label="Workspace view"
              className="hidden md:inline-flex shrink-0 items-center rounded-lg border border-border bg-surface p-0.5"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSwitchTab(tab.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                      isActive
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact day pager + 30-day picker trigger */}
          <div className="flex items-center gap-0.5 min-w-0">
            <button
              type="button"
              disabled={selectedDay <= 1}
              onClick={() => goToDay(selectedDay - 1)}
              aria-label="Previous day"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
              title="Open 30-day calendar & cycles"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="font-mono whitespace-nowrap">
                Day {formatDayNumber(selectedDay)}
              </span>
              <span className="text-muted-foreground whitespace-nowrap">
                · {formatShortDate(entry.date)}
              </span>
            </button>

            <button
              type="button"
              disabled={selectedDay >= maxAccessibleDay}
              onClick={() => goToDay(selectedDay + 1)}
              aria-label={
                isNextLocked
                  ? "Future date locked until tomorrow"
                  : "Next day"
              }
              title={isNextLocked ? "Locked until tomorrow" : "Next day"}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              {isNextLocked ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Quiet offline / sync indicator + theme toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!isOnline ? (
              <span
                title={
                  pendingSyncCount > 0
                    ? `Offline · ${pendingSyncCount} change(s) saved on device, will sync automatically`
                    : "Offline · changes save on device and sync automatically"
                }
                className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-1.5 py-1 text-[10.5px] text-muted-foreground"
              >
                <WifiOff className="h-3 w-3" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            ) : saveState === "saving" ? (
              <span
                title="Syncing to database..."
                className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse"
              />
            ) : saveState === "error" ? (
              <span
                title="Sync paused — will retry automatically"
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
              />
            ) : null}
            <button
              type="button"
              onClick={async () => {
                await flushAllSaves();
                await lockNow();
              }}
              aria-label="Lock Sabr"
              title="Lock Sabr now"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
            >
              {theme === "light" ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Archived cycle notice bar when viewing a completed past cycle */}
      {isViewingArchivedCycle && activeTab !== "notes" && (
        <div className="border-b border-border bg-surface-subtle/60 px-4 py-2 text-center text-xs text-foreground-secondary">
          Viewing archived{" "}
          <strong>Cycle {formatDayNumber(data.activeCycle.cycleNumber)}</strong>{" "}
          ({formatShortDate(data.activeCycle.startDate)} –{" "}
          {formatShortDate(data.activeCycle.endDate)}).{" "}
          <button
            type="button"
            onClick={() => void handleSelectCycle(data.latestCycleId)}
            className="font-medium text-accent hover:underline cursor-pointer"
          >
            Return to current cycle →
          </button>
        </div>
      )}

      {/* Main content */}
      <main className="flex-1 px-3.5 pt-5 pb-28 sm:px-6 sm:pt-8 md:pb-12">
        {activeTab === "goals" ? (
          <GoalsSheet
            entry={entry}
            goals={data.goals}
            todayISO={todayISO}
            onTogglePrayer={(prayerId) => togglePrayer(selectedDay, prayerId)}
            onToggleTask={(taskId) => toggleTask(selectedDay, taskId)}
            onUpdateScreenTime={(hours) =>
              updateScreenTime(selectedDay, hours)
            }
            onUpdateTaskNote={(noteKey, value) =>
              updateTaskNote(selectedDay, noteKey, value)
            }
            onAddTask={(catId, label) => void addTask(catId, label)}
            onRenameTask={(catId, taskId, label) =>
              void renameTask(catId, taskId, label)
            }
            onDeleteTask={(catId, taskId) => void deleteTask(catId, taskId)}
            onAddCategory={(title) => void addCategory(title)}
            onRenameCategory={(catId, title) =>
              void renameCategory(catId, title)
            }
            onDeleteCategory={(catId) => void deleteCategory(catId)}
            onOpenDiary={() => setActiveTab("diary")}
          />
        ) : activeTab === "diary" ? (
          <DiaryPage
            entry={entry}
            allEntries={entriesList}
            todayISO={todayISO}
            totalDays={totalDays}
            maxAccessibleDay={maxAccessibleDay}
            turnDirection={dayNav.direction}
            saveState={saveState}
            onChangeText={(value) => updateDiaryText(selectedDay, value)}
            onSelectDay={goToDay}
          />
        ) : activeTab === "notes" ? (
          <NotesView
            notes={notes}
            notebookPages={notebookPages}
            todayISO={todayISO}
            noteIdMap={noteIdMap}
            saveState={saveState}
            isOnline={isOnline}
            onCreateNote={createNote}
            onUpdateNote={updateNote}
            onDeleteNote={deleteNote}
            onEnsureNotebookPage={ensureNotebookPage}
            onUpdateNotebookPage={updateNotebookPage}
            onFlushSaves={flushAllSaves}
            onOpenNotifications={() => setNotificationsOpen(true)}
          />
        ) : (
          <MiniProgressSheet
            entries={entriesList}
            goals={data.goals}
            cycles={data.cycles}
            activeCycle={data.activeCycle}
            latestCycleId={data.latestCycleId}
            todayISO={todayISO}
            currentDayNumber={currentDayNumber}
            isFetching={isFetching}
            onSelectCycle={(cycleId) => void handleSelectCycle(cycleId)}
            onOpenDay={(day, targetTab = "goals") => {
              goToDay(day);
              handleSwitchTab(targetTab);
            }}
          />
        )}
      </main>

      {/* Soft bottom fade scrim so scrolling text never clashes with the floating glass dock */}
      <div
        aria-hidden="true"
        className="apple-dock-scrim pointer-events-none fixed inset-x-0 bottom-0 z-30 h-24 md:hidden"
      />

      {/* Apple iOS-style floating liquid glass bottom navbar (mobile only) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-3.5 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 md:hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="apple-glass-dock grid grid-cols-4 gap-0.5 rounded-full p-1.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSwitchTab(tab.id)}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[10.5px] font-medium transition-colors cursor-pointer select-none",
                  isActive
                    ? "text-accent"
                    : "text-foreground-secondary/80 hover:text-foreground"
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="apple-glass-pill"
                    transition={{
                      type: "spring",
                      stiffness: 420,
                      damping: 32,
                    }}
                    className="apple-glass-pill absolute inset-0 rounded-full"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4" />
                <span className="relative z-10 leading-none">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <DayPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        selectedDay={selectedDay}
        onSelectDay={goToDay}
        onOpenNotifications={() => setNotificationsOpen(true)}
      />

      <NotificationSettingsDialog
        open={notificationsOpen}
        onOpenChange={setNotificationsOpen}
      />
    </div>
  );
}
