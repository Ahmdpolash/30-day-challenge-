"use client";

import React, { useMemo } from "react";
import { Feather, Lock } from "lucide-react";
import { getDayCompletion, PRAYERS } from "@/config/goals";
import {
  formatDayNumber,
  formatMonthDay,
  getDayTemporalStatus,
} from "@/lib/dates";
import type { DailyEntry, GoalCategory } from "@/types/journal";
import { cn } from "@/lib/utils";

interface MiniProgressSheetProps {
  entries: DailyEntry[];
  goals: GoalCategory[];
  todayISO: string;
  currentDayNumber: number;
  onOpenDay: (dayNumber: number, tab?: "goals" | "diary") => void;
}

export function MiniProgressSheet({
  entries,
  goals,
  todayISO,
  currentDayNumber,
  onOpenDay,
}: MiniProgressSheetProps) {
  const stats = useMemo(() => {
    const unlocked = entries.filter(
      (e) => getDayTemporalStatus(e.date, todayISO) !== "upcoming"
    );

    const todayEntry = entries.find((e) => e.dayNumber === currentDayNumber);
    const todayComp = todayEntry
      ? getDayCompletion(todayEntry, goals)
      : { done: 0, total: 0, percent: 0 };

    let percentSum = 0;
    let prayersDone = 0;
    const prayersPossible = unlocked.length * PRAYERS.length;
    let diaryDays = 0;

    const categoryTotals: Record<string, { done: number; total: number }> = {};
    for (const g of goals) {
      categoryTotals[g.id] = { done: 0, total: 0 };
    }

    const dailyList: {
      entry: DailyEntry;
      comp: { done: number; total: number; percent: number };
      dayPrayers: number;
      hasDiary: boolean;
    }[] = [];

    for (const entry of unlocked) {
      const comp = getDayCompletion(entry, goals);
      percentSum += comp.percent;

      const dayPrayers = PRAYERS.filter((p) => entry.prayers[p.id]).length;
      prayersDone += dayPrayers;

      const hasDiary = entry.diaryText.trim().length > 0;
      if (hasDiary) diaryDays += 1;

      for (const g of goals) {
        if (g.hasPrayers) {
          categoryTotals[g.id].total += PRAYERS.length;
          categoryTotals[g.id].done += dayPrayers;
        }
        for (const t of g.tasks) {
          categoryTotals[g.id].total += 1;
          if (entry.completedTasks[t.id]) categoryTotals[g.id].done += 1;
        }
        if (g.autoDiaryTask) {
          categoryTotals[g.id].total += 1;
          if (hasDiary) categoryTotals[g.id].done += 1;
        }
      }

      dailyList.push({
        entry,
        comp,
        dayPrayers,
        hasDiary,
      });
    }

    const overallPercent =
      unlocked.length > 0 ? Math.round(percentSum / unlocked.length) : 0;
    const prayerPercent =
      prayersPossible > 0
        ? Math.round((prayersDone / prayersPossible) * 100)
        : 0;

    const categoryAverages = goals.map((g) => {
      const c = categoryTotals[g.id];
      const pct = c && c.total > 0 ? Math.round((c.done / c.total) * 100) : 0;
      return { id: g.id, title: g.title, percent: pct };
    });

    return {
      unlockedCount: unlocked.length,
      todayComp,
      overallPercent,
      prayerPercent,
      prayersDone,
      prayersPossible,
      diaryDays,
      dailyList: dailyList.reverse(),
      categoryAverages,
    };
  }, [entries, goals, todayISO, currentDayNumber]);

  const missedOverall = Math.max(0, 100 - stats.overallPercent);

  return (
    <div className="mx-auto w-full max-w-2xl rounded-2xl border border-border bg-surface px-4 py-5 sm:px-7 sm:py-6 shadow-[0_2px_10px_-4px_rgba(24,20,14,0.06)] space-y-6">
      {/* Header */}
      <div className="flex items-baseline justify-between gap-2 border-b border-border pb-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            Progress
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Day {formatDayNumber(currentDayNumber)} of {entries.length} ·{" "}
            {stats.unlockedCount} {stats.unlockedCount === 1 ? "day" : "days"}{" "}
            active
          </p>
        </div>

        <span className="font-mono text-xs text-muted-foreground">
          {stats.diaryDays}/{stats.unlockedCount} diary
        </span>
      </div>

      {/* 3 Compact Summary Tiles */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-border bg-background/60 p-3 sm:p-3.5">
          <div className="text-[11px] text-muted-foreground">Today</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-semibold text-foreground">
            {stats.todayComp.percent}%
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {stats.todayComp.done}/{stats.todayComp.total} done
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background/60 p-3 sm:p-3.5">
          <div className="text-[11px] text-muted-foreground">Overall</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-semibold text-accent">
            {stats.overallPercent}%
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {missedOverall}% missed
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background/60 p-3 sm:p-3.5">
          <div className="text-[11px] text-muted-foreground">Prayers</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-semibold text-foreground">
            {stats.prayerPercent}%
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
            {stats.prayersDone}/{stats.prayersPossible}
          </div>
        </div>
      </div>

      {/* Compact 30-day bar overview */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-foreground-secondary">
            30-Day Record
          </span>
          <span className="text-[11px] text-muted-foreground">
            Tap any unlocked day to open
          </span>
        </div>

        <div className="grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(30,minmax(0,1fr))]">
          {entries.map((entry) => {
            const status = getDayTemporalStatus(entry.date, todayISO);
            const isLocked = status === "upcoming";
            const isToday = status === "today";
            const comp = isLocked ? null : getDayCompletion(entry, goals);
            const heightPct = comp ? Math.max(10, comp.percent) : 0;

            return (
              <button
                key={entry.dayNumber}
                type="button"
                disabled={isLocked}
                onClick={() => onOpenDay(entry.dayNumber, "goals")}
                title={
                  isLocked
                    ? `Day ${formatDayNumber(entry.dayNumber)} (${formatMonthDay(entry.date)}) — Locked`
                    : `Day ${formatDayNumber(entry.dayNumber)} (${formatMonthDay(entry.date)}) — ${comp?.percent}%`
                }
                className={cn(
                  "flex flex-col items-center gap-1 group",
                  isLocked ? "cursor-not-allowed opacity-45" : "cursor-pointer"
                )}
              >
                <div className="flex h-14 w-full items-end rounded-[3px] bg-surface-subtle/80 p-[2px]">
                  {isLocked ? (
                    <div className="h-1 w-full rounded-full bg-border-strong/60" />
                  ) : (
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={cn(
                        "w-full rounded-[2px] transition-all",
                        isToday ? "bg-accent" : "bg-accent/70 group-hover:bg-accent"
                      )}
                    />
                  )}
                </div>
                <span
                  className={cn(
                    "font-mono text-[9px]",
                    isToday ? "font-semibold text-accent" : "text-muted-foreground"
                  )}
                >
                  {entry.dayNumber}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category completion percentages */}
      <div className="space-y-2.5 border-t border-border pt-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground-secondary">
          By Category
        </h2>

        <div className="space-y-2.5">
          {stats.categoryAverages.map((cat) => (
            <div key={cat.id} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-foreground">{cat.title}</span>
                <span className="font-mono text-muted-foreground shrink-0">
                  {cat.percent}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-300"
                  style={{ width: `${cat.percent}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Unlocked Day-by-day history (tap to view goals or diary) */}
      <div className="space-y-2 border-t border-border pt-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground-secondary">
            Daily History
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Lock className="h-3 w-3" />
            Future dates locked
          </span>
        </div>

        <div className="divide-y divide-border/70 rounded-xl border border-border overflow-hidden">
          {stats.dailyList.map(({ entry, comp, dayPrayers, hasDiary }) => {
            const isToday = entry.dayNumber === currentDayNumber;
            return (
              <div
                key={entry.dayNumber}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-background/40 hover:bg-surface-subtle/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenDay(entry.dayNumber, "goals")}
                  className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                >
                  <span className="font-mono text-xs font-medium text-foreground">
                    Day {formatDayNumber(entry.dayNumber)}
                  </span>
                  <span className="text-xs text-muted-foreground truncate">
                    {formatMonthDay(entry.date)}
                  </span>
                  {isToday && (
                    <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                      Today
                    </span>
                  )}
                </button>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {dayPrayers}/5
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenDay(entry.dayNumber, "diary")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer",
                      hasDiary
                        ? "bg-accent-soft text-accent font-medium"
                        : "text-muted-foreground/60 hover:text-foreground"
                    )}
                    title={hasDiary ? "Read diary page" : "Open diary page"}
                  >
                    <Feather className="h-3 w-3" />
                    <span className="hidden sm:inline">
                      {hasDiary ? "Diary" : "Empty"}
                    </span>
                  </button>
                  <span className="w-9 text-right font-mono text-xs font-semibold text-foreground">
                    {comp.percent}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
