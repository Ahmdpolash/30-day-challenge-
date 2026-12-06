"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Check,
  MessageSquareText,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { getDayCompletion, PRAYERS } from "@/config/goals";
import {
  formatDayNumber,
  formatFullDate,
  getDayTemporalStatus,
} from "@/lib/dates";
import type { DailyEntry, GoalCategory, PrayerId } from "@/types/journal";
import { Checkbox } from "@/components/ui/checkbox";
import { PointNoteDialog } from "@/components/workspace/PointNoteDialog";
import { cn } from "@/lib/utils";

interface GoalsSheetProps {
  entry: DailyEntry;
  goals: GoalCategory[];
  todayISO: string;
  onTogglePrayer: (prayerId: PrayerId) => void;
  onToggleTask: (taskId: string) => void;
  onUpdateScreenTime: (hours: number | null) => void;
  onUpdateTaskNote: (noteKey: string, value: string) => void;
  onAddTask: (categoryId: string, label: string) => void;
  onRenameTask: (categoryId: string, taskId: string, label: string) => void;
  onDeleteTask: (categoryId: string, taskId: string) => void;
  onAddCategory: (title: string) => void;
  onRenameCategory: (categoryId: string, title: string) => void;
  onDeleteCategory: (categoryId: string) => void;
  onOpenDiary: () => void;
}

interface ActiveNoteTarget {
  key: string;
  title: string;
}

export function GoalsSheet({
  entry,
  goals,
  todayISO,
  onTogglePrayer,
  onToggleTask,
  onUpdateScreenTime,
  onUpdateTaskNote,
  onAddTask,
  onRenameTask,
  onDeleteTask,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  onOpenDiary,
}: GoalsSheetProps) {
  const [editMode, setEditMode] = useState(false);
  const [activeNote, setActiveNote] = useState<ActiveNoteTarget | null>(null);
  const [screenDraft, setScreenDraft] = useState<{
    entryId: string;
    value: string;
  } | null>(null);

  const screenInputValue =
    screenDraft && screenDraft.entryId === entry.id
      ? screenDraft.value
      : entry.screenTimeHours !== null
      ? String(entry.screenTimeHours)
      : "";

  const handleScreenInputChange = (raw: string) => {
    // Allow empty or valid non-negative decimals up to 24h
    if (raw !== "" && !/^\d{0,2}(\.\d?)?$/.test(raw)) return;
    setScreenDraft({ entryId: entry.id, value: raw });

    if (raw === "") {
      onUpdateScreenTime(null);
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 24) {
      onUpdateScreenTime(Math.round(parsed * 10) / 10);
    }
  };

  // Quick inline add-task state per category
  const [addingInCat, setAddingInCat] = useState<string | null>(null);
  const [newTaskText, setNewTaskText] = useState("");

  // Inline rename task / category state
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTaskDraft, setEditingTaskDraft] = useState("");
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatDraft, setEditingCatDraft] = useState("");

  // Add new category state
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCatTitle, setNewCatTitle] = useState("");

  const status = getDayTemporalStatus(entry.date, todayISO);
  const { done, total, percent } = getDayCompletion(entry, goals);
  const hasDiary = entry.diaryText.trim().length > 0;

  const submitNewTask = (categoryId: string) => {
    if (newTaskText.trim()) {
      onAddTask(categoryId, newTaskText);
    }
    setNewTaskText("");
    setAddingInCat(null);
  };

  const submitNewCategory = () => {
    if (newCatTitle.trim()) {
      onAddCategory(newCatTitle);
    }
    setNewCatTitle("");
    setAddingCategory(false);
  };

  const renderNoteButton = (noteKey: string, title: string) => {
    const noteText = (entry.taskNotes[noteKey] ?? "").trim();
    const hasNote = noteText.length > 0;

    return (
      <button
        type="button"
        onClick={() => setActiveNote({ key: noteKey, title })}
        aria-label={hasNote ? `View note for ${title}` : `Add note for ${title}`}
        title={hasNote ? noteText : "Add note"}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors cursor-pointer",
          hasNote
            ? "bg-accent-soft text-accent font-medium hover:bg-accent-soft/80"
            : "text-muted-foreground/55 hover:bg-surface-subtle hover:text-foreground"
        )}
      >
        <MessageSquareText className="h-3.5 w-3.5" />
        {hasNote && <span>Note</span>}
      </button>
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl rounded-2xl border border-border bg-surface px-4 py-5 sm:px-7 sm:py-6 shadow-[0_2px_10px_-4px_rgba(24,20,14,0.06)]">
      {/* Quiet date + counter + edit toggle header */}
      <div className="flex items-end justify-between gap-3 pb-4 border-b border-border">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              Day {formatDayNumber(entry.dayNumber)}
            </h1>
            {status === "today" && (
              <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
                Today
              </span>
            )}
            {status === "upcoming" && (
              <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] text-muted-foreground">
                Upcoming
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground truncate">
            {formatFullDate(entry.date)}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right">
            <span className="font-mono text-sm font-medium text-foreground">
              {done}/{total}
            </span>
            <span className="ml-1 font-mono text-xs text-muted-foreground hidden xs:inline sm:inline">
              ({percent}%)
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditMode((m) => !m);
              setEditingTaskId(null);
              setEditingCatId(null);
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              editMode
                ? "border-accent bg-accent text-accent-foreground"
                : "border-border bg-surface text-foreground-secondary hover:border-border-strong hover:text-foreground"
            )}
          >
            {editMode ? (
              <>
                <Check className="h-3 w-3" />
                Done
              </>
            ) : (
              <>
                <Pencil className="h-3 w-3" />
                Edit
              </>
            )}
          </button>
        </div>
      </div>

      {/* Slim hairline progress bar */}
      <div className="h-[2px] w-full bg-border/60 overflow-hidden">
        <div
          className="h-full bg-accent transition-all duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>

      {/* Clean, customizable goal sections */}
      <div className="divide-y divide-border/80">
        {goals.map((goal, idx) => {
          const isEditingThisCat = editingCatId === goal.id;
          const isAddingInThisCat = addingInCat === goal.id;

          return (
            <section key={goal.id} className="py-4">
              {/* Category header */}
              <div className="flex items-center justify-between gap-2 mb-2.5">
                {isEditingThisCat ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onRenameCategory(goal.id, editingCatDraft);
                      setEditingCatId(null);
                    }}
                    className="flex flex-1 items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={editingCatDraft}
                      onChange={(e) => setEditingCatDraft(e.target.value)}
                      autoFocus
                      className="h-8 flex-1 rounded-md border border-accent/60 bg-surface px-2.5 text-base sm:text-xs font-medium text-foreground focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCatId(null)}
                      className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground-secondary truncate">
                        {goal.title}
                      </h2>
                    </div>

                    {(goal.id === "screen_sleep" ||
                      goal.title.toLowerCase().includes("screen")) && (
                      <label
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-background/80 px-2 py-0.5 text-xs focus-within:border-accent/60 focus-within:bg-surface transition-colors"
                        title="Daily phone screen time (hours)"
                      >
                        <Smartphone className="h-3 w-3 text-muted-foreground shrink-0" />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={screenInputValue}
                          onChange={(e) =>
                            handleScreenInputChange(e.target.value)
                          }
                          onBlur={() => setScreenDraft(null)}
                          placeholder="0.0"
                          aria-label="Daily screen time in hours"
                          className="w-10 bg-transparent text-center font-mono text-base sm:text-xs font-medium text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
                        />
                        <span className="text-[11px] text-muted-foreground">
                          hr
                        </span>
                      </label>
                    )}
                  </div>
                )}

                {!isEditingThisCat && (
                  <div className="flex items-center gap-1 shrink-0">
                    {editMode ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCatId(goal.id);
                            setEditingCatDraft(goal.title);
                          }}
                          aria-label={`Rename ${goal.title}`}
                          className="rounded p-1 text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!goal.hasPrayers && !goal.autoDiaryTask && (
                          <button
                            type="button"
                            onClick={() => onDeleteCategory(goal.id)}
                            aria-label={`Delete ${goal.title}`}
                            className="rounded p-1 text-muted-foreground hover:bg-surface-subtle hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingInCat(isAddingInThisCat ? null : goal.id);
                          setNewTaskText("");
                        }}
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground/80 hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        Add
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Five daily prayers block (mobile-friendly 3+2 / 5-col grid + dedicated note button) */}
              {goal.hasPrayers && (
                <div className="mb-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      5 Daily Prayers (
                      {PRAYERS.filter((p) => entry.prayers[p.id]).length}/5)
                    </span>
                    {renderNoteButton("prayers", "5 Daily Prayers")}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                    {PRAYERS.map((prayer) => {
                      const checked = Boolean(entry.prayers[prayer.id]);
                      return (
                        <button
                          key={prayer.id}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => onTogglePrayer(prayer.id)}
                          className={cn(
                            "flex items-center justify-center gap-1.5 rounded-lg border py-2.5 sm:py-2 px-2 text-xs font-medium transition-colors cursor-pointer",
                            checked
                              ? "border-accent/50 bg-accent-soft text-accent"
                              : "border-border bg-surface text-foreground-secondary hover:border-border-strong"
                          )}
                        >
                          {checked && (
                            <Check className="h-3 w-3 shrink-0 stroke-[2.6]" />
                          )}
                          <span className="truncate">{prayer.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Checklist rows */}
              <div className="space-y-0.5">
                {goal.autoDiaryTask && (
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <button
                      type="button"
                      onClick={onOpenDiary}
                      className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer group"
                    >
                      <span
                        className={cn(
                          "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border",
                          hasDiary
                            ? "border-accent bg-accent text-accent-foreground"
                            : "border-border-strong bg-surface"
                        )}
                      >
                        {hasDiary && <Check className="h-3 w-3 stroke-[2.6]" />}
                      </span>
                      <span
                        className={cn(
                          "text-sm leading-snug",
                          hasDiary
                            ? "text-muted-foreground line-through"
                            : "text-foreground group-hover:text-accent"
                        )}
                      >
                        Wrote in diary
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenDiary}
                      className="shrink-0 text-xs font-medium text-accent hover:underline cursor-pointer"
                    >
                      {hasDiary ? "View" : "Write →"}
                    </button>
                  </div>
                )}

                {goal.tasks.map((task) => {
                  const checked = Boolean(entry.completedTasks[task.id]);
                  const isEditingThisTask = editingTaskId === task.id;

                  if (isEditingThisTask) {
                    return (
                      <form
                        key={task.id}
                        onSubmit={(e) => {
                          e.preventDefault();
                          onRenameTask(goal.id, task.id, editingTaskDraft);
                          setEditingTaskId(null);
                        }}
                        className="flex items-center gap-1.5 py-1"
                      >
                        <input
                          type="text"
                          value={editingTaskDraft}
                          onChange={(e) => setEditingTaskDraft(e.target.value)}
                          autoFocus
                          className="h-9 flex-1 rounded-md border border-accent/60 bg-surface px-2.5 text-base sm:text-sm text-foreground focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="h-9 rounded-md bg-accent px-3 text-xs font-medium text-accent-foreground cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTaskId(null)}
                          className="p-2 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-2 py-1.5"
                    >
                      <label className="flex flex-1 items-start sm:items-center gap-2.5 min-w-0 cursor-pointer select-none">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => onToggleTask(task.id)}
                          className="mt-0.5 sm:mt-0"
                        />
                        <span
                          className={cn(
                            "text-sm leading-snug break-words",
                            checked
                              ? "text-muted-foreground line-through"
                              : "text-foreground"
                          )}
                        >
                          {task.label}
                        </span>
                      </label>

                      {editMode ? (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTaskId(task.id);
                              setEditingTaskDraft(task.label);
                            }}
                            aria-label={`Rename ${task.label}`}
                            className="rounded p-1.5 text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTask(goal.id, task.id)}
                            aria-label={`Delete ${task.label}`}
                            className="rounded p-1.5 text-muted-foreground hover:bg-surface-subtle hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        renderNoteButton(task.id, task.label)
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Inline quick-add task input */}
              {(isAddingInThisCat || editMode) && (
                <div className="mt-2">
                  {isAddingInThisCat ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitNewTask(goal.id);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={newTaskText}
                        onChange={(e) => setNewTaskText(e.target.value)}
                        autoFocus
                        placeholder="New item (e.g. Tahajjud, 12 tar age ghum)..."
                        className="h-9 flex-1 rounded-md border border-border-strong bg-surface px-2.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/65 focus:border-accent focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="h-9 rounded-md bg-accent px-3 text-xs font-medium text-accent-foreground hover:bg-accent-hover cursor-pointer"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingInCat(null);
                          setNewTaskText("");
                        }}
                        className="p-2 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingInCat(goal.id);
                        setNewTaskText("");
                      }}
                      className="inline-flex items-center gap-1 py-1 text-xs text-accent hover:underline cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add item to {goal.title}
                    </button>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Add new category control when editing */}
      {editMode && (
        <div className="border-t border-border pt-4">
          {addingCategory ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitNewCategory();
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={newCatTitle}
                onChange={(e) => setNewCatTitle(e.target.value)}
                autoFocus
                placeholder="New category name..."
                className="h-9 flex-1 rounded-md border border-border-strong bg-surface px-2.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/65 focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                className="h-9 rounded-md bg-accent px-3 text-xs font-medium text-accent-foreground cursor-pointer"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingCategory(false);
                  setNewCatTitle("");
                }}
                className="p-2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAddingCategory(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border-strong px-3 py-2 text-xs font-medium text-foreground-secondary hover:border-accent hover:text-accent transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add new category
            </button>
          )}
        </div>
      )}

      {/* Subtle footer shortcut to diary */}
      <div className="mt-6 flex justify-end border-t border-border pt-5">
        <button
          type="button"
          onClick={onOpenDiary}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline cursor-pointer"
        >
          Open Diary for Day {formatDayNumber(entry.dayNumber)}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Per-point note modal */}
      <PointNoteDialog
        open={Boolean(activeNote)}
        onOpenChange={(open) => {
          if (!open) setActiveNote(null);
        }}
        title={activeNote?.title ?? ""}
        dayNumber={entry.dayNumber}
        date={entry.date}
        value={activeNote ? entry.taskNotes[activeNote.key] ?? "" : ""}
        onChange={(val) => {
          if (activeNote) {
            onUpdateTaskNote(activeNote.key, val);
          }
        }}
      />
    </div>
  );
}
