"use client";

import React, { useState } from "react";
import { Bell, Download, Feather, Lock, PlusCircle } from "lucide-react";
import { getDayCompletion } from "@/config/goals";
import { useJournal } from "@/hooks/useJournal";
import { usePwa } from "@/components/layout/PwaProvider";
import {
  formatDayNumber,
  formatShortDate,
  getDayTemporalStatus,
} from "@/lib/dates";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface DayPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDay: number;
  onSelectDay: (dayNumber: number) => void;
  onOpenNotifications: () => void;
}

export function DayPickerDialog({
  open,
  onOpenChange,
  selectedDay,
  onSelectDay,
  onOpenNotifications,
}: DayPickerDialogProps) {
  const {
    data,
    entriesList,
    todayISO,
    isOnline,
    isViewingArchivedCycle,
    switchCycle,
    updateStartDate,
    startNewCycle,
  } = useJournal();
  const { canInstall, promptInstall } = usePwa();

  const [draftDate, setDraftDate] = useState<string | null>(null);
  const [confirmNewCycle, setConfirmNewCycle] = useState(false);

  if (!data) return null;

  const { activeCycle, cycles, goals } = data;
  const dateValue = draftDate ?? activeCycle.startDate;

  const handleOpenChange = (next: boolean) => {
    setDraftDate(null);
    setConfirmNewCycle(false);
    onOpenChange(next);
  };

  const handleSaveStartDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dateValue) return;
    await updateStartDate(dateValue);
    setDraftDate(null);
  };

  const handleStartNewCycle = async () => {
    await startNewCycle();
    setConfirmNewCycle(false);
    onSelectDay(1);
    handleOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>Cycle {formatDayNumber(activeCycle.cycleNumber)}</span>
            <span className="font-mono text-xs font-normal text-muted-foreground">
              ({formatShortDate(activeCycle.startDate)} –{" "}
              {formatShortDate(activeCycle.endDate)})
            </span>
          </DialogTitle>
          <DialogDescription>
            Revisit any past day or cycle permanently. After Day 30 ends, the next cycle starts automatically.
          </DialogDescription>
        </DialogHeader>

        {/* Cycle archive switcher (shown automatically once you have 2+ cycles) */}
        {cycles.length > 1 && (
          <div className="flex flex-wrap gap-1.5 pb-1">
            {cycles.map((c) => {
              const isCurrent = c.id === activeCycle.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={async () => {
                    await switchCycle(c.id);
                    onSelectDay(1);
                  }}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer",
                    isCurrent
                      ? "border-accent bg-accent-soft font-medium text-accent"
                      : "border-border bg-surface text-foreground-secondary hover:border-border-strong"
                  )}
                >
                  Cycle {formatDayNumber(c.cycleNumber)} ·{" "}
                  {formatShortDate(c.startDate)}
                </button>
              );
            })}
          </div>
        )}

        {/* Compact 30-day grid */}
        <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-6 max-h-[50vh] overflow-y-auto pr-0.5">
          {entriesList.map((entry) => {
            const status = getDayTemporalStatus(entry.date, todayISO);
            const isLocked = status === "upcoming";
            const { done } = getDayCompletion(entry, goals);
            const hasDiary = entry.diaryText.trim().length > 0;
            const isSelected = entry.dayNumber === selectedDay;
            const isToday = status === "today";

            return (
              <button
                key={entry.dayNumber}
                type="button"
                disabled={isLocked}
                onClick={() => {
                  if (isLocked) return;
                  onSelectDay(entry.dayNumber);
                  handleOpenChange(false);
                }}
                title={
                  isLocked
                    ? `Unlocks on ${formatShortDate(entry.date)}`
                    : `Day ${formatDayNumber(entry.dayNumber)} · ${formatShortDate(entry.date)}`
                }
                className={cn(
                  "flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-colors",
                  isLocked
                    ? "border-dashed border-border bg-surface-subtle/35 text-muted-foreground/60 cursor-not-allowed"
                    : isSelected
                    ? "border-accent bg-accent-soft text-accent cursor-pointer"
                    : isToday
                    ? "border-accent/60 bg-surface text-foreground cursor-pointer"
                    : "border-border bg-surface text-foreground hover:border-border-strong cursor-pointer"
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-mono text-xs font-medium">
                    {formatDayNumber(entry.dayNumber)}
                  </span>
                  {isLocked ? (
                    <Lock className="h-2.5 w-2.5 opacity-55" />
                  ) : (
                    <div className="flex items-center gap-1">
                      {done > 0 && (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-accent"
                          title="Goals logged"
                        />
                      )}
                      {hasDiary && (
                        <Feather
                          className="h-2.5 w-2.5 text-accent"
                          aria-label="Diary written"
                        />
                      )}
                    </div>
                  )}
                </div>
                <span className="mt-0.5 text-[10px] text-muted-foreground">
                  {formatShortDate(entry.date)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Cycle start date & archive-to-new-cycle controls */}
        {!isViewingArchivedCycle && (
          <div className="border-t border-border pt-4 space-y-3">
            <form
              onSubmit={handleSaveStartDate}
              className="flex flex-wrap items-center gap-2"
            >
              <label
                htmlFor="start-date-input"
                className="text-xs text-muted-foreground"
              >
                Day 01 date:
              </label>
              <input
                id="start-date-input"
                type="date"
                max={todayISO}
                value={dateValue}
                onChange={(e) => setDraftDate(e.target.value)}
                className="h-8 rounded-md border border-border bg-surface px-2.5 text-base sm:text-xs text-foreground focus:border-accent focus:outline-none"
              />
              {dateValue !== activeCycle.startDate && (
                <Button type="submit" size="sm">
                  Save
                </Button>
              )}
            </form>

            {confirmNewCycle ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-subtle px-3 py-2 text-xs">
                <span>
                  Archive Cycle {formatDayNumber(activeCycle.cycleNumber)} and start Cycle{" "}
                  {formatDayNumber(activeCycle.cycleNumber + 1)} today?
                </span>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" onClick={handleStartNewCycle}>
                    Confirm
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmNewCycle(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => setConfirmNewCycle(true)}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-45 transition-colors cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                Archive &amp; start Cycle{" "}
                {formatDayNumber(activeCycle.cycleNumber + 1)} today
              </button>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    handleOpenChange(false);
                    onOpenNotifications();
                  }}
                >
                  <Bell className="h-3.5 w-3.5" />
                  Reminders
                </Button>
                {canInstall && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void promptInstall()}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Install App
                  </Button>
                )}
              </div>
            </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
