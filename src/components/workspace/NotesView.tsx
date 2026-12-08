"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlignLeft,
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  BookOpen,
  Check,
  CheckSquare,
  FolderLock,
  List,
  Pin,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import type { NotePatch, SaveState } from "@/hooks/useJournal";
import { formatSavedTime, formatShortDate } from "@/lib/dates";
import type {
  NotebookPageRecord,
  NoteItem,
  NoteMode,
  NoteRecord,
} from "@/types/journal";
import { DocsVaultView } from "@/components/workspace/DocsVaultView";
import { NotesDiaryBook } from "@/components/workspace/NotesDiaryBook";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface NotesViewProps {
  notes: NoteRecord[];
  notebookPages: NotebookPageRecord[];
  todayISO: string;
  noteIdMap: Record<string, string>;
  saveState: SaveState;
  isOnline: boolean;
  onCreateNote: (mode?: NoteMode) => Promise<NoteRecord | null>;
  onUpdateNote: (noteId: string, patch: NotePatch, immediate?: boolean) => void;
  onDeleteNote: (noteId: string) => Promise<void>;
  onEnsureNotebookPage: (pageNumber: number) => void;
  onUpdateNotebookPage: (
    pageNumber: number,
    patch: { title?: string; content?: string }
  ) => void;
  onFlushSaves: () => Promise<void>;
  onOpenNotifications: () => void;
}

const MODE_OPTIONS: {
  id: NoteMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "paragraph", label: "Paragraph", icon: AlignLeft },
  { id: "list", label: "List", icon: List },
  { id: "checkbox", label: "Checklist", icon: CheckSquare },
];

function makeItemId(): string {
  return `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function formatNoteDate(isoTimestamp: string): string {
  try {
    const isoDate = isoTimestamp.slice(0, 10);
    return formatShortDate(isoDate);
  } catch {
    return "";
  }
}

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatReminderLabel(iso: string): string {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  } catch {
    return "";
  }
}

function makePresetReminderISO(kind: "tomorrow_9am" | "tomorrow_8pm" | "in_2h"): string {
  const now = new Date();
  if (kind === "in_2h") {
    return new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
  }
  const next = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    kind === "tomorrow_9am" ? 9 : 20,
    0,
    0,
    0
  );
  return next.toISOString();
}

function isNoteEmpty(note: NoteRecord): boolean {
  if (note.title.trim().length > 0) return false;
  if (note.content.trim().length > 0) return false;
  return !note.items.some((it) => it.text.trim().length > 0);
}

export function NotesView({
  notes,
  notebookPages,
  todayISO,
  noteIdMap,
  saveState,
  isOnline,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onEnsureNotebookPage,
  onUpdateNotebookPage,
  onFlushSaves,
  onOpenNotifications,
}: NotesViewProps) {
  const [section, setSection] = useState<"notes" | "diary" | "docs">("notes");
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showReminderBar, setShowReminderBar] = useState(false);
  const [focusItemId, setFocusItemId] = useState<string | null>(null);

  const paragraphRef = useRef<HTMLTextAreaElement | null>(null);
  const itemInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const resolvedOpenId = openNoteId ? noteIdMap[openNoteId] ?? openNoteId : null;

  const activeNote = useMemo(
    () =>
      resolvedOpenId
        ? notes.find((n) => n.id === resolvedOpenId) ?? null
        : null,
    [notes, resolvedOpenId]
  );

  // Auto-size paragraph diary textarea cleanly to 36px ruled lines
  useEffect(() => {
    const el = paragraphRef.current;
    if (!el || !activeNote || activeNote.mode !== "paragraph") return;
    el.style.height = "auto";
    const minPx = 432; // 12 ruled lines
    const snapped = Math.ceil(Math.max(minPx, el.scrollHeight) / 36) * 36;
    el.style.height = `${snapped}px`;
  }, [activeNote]);

  // Focus newly added list/checkbox item immediately
  useEffect(() => {
    if (!focusItemId) return;
    const input = itemInputRefs.current.get(focusItemId);
    if (input) {
      input.focus();
      setFocusItemId(null);
    }
  }, [focusItemId, activeNote?.items]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => {
      if (n.title.toLowerCase().includes(q)) return true;
      if (n.content.toLowerCase().includes(q)) return true;
      return n.items.some((it) => it.text.toLowerCase().includes(q));
    });
  }, [notes, searchQuery]);

  const handleCreate = async (mode: NoteMode = "paragraph") => {
    if (creating) return;
    setCreating(true);
    try {
      const created = await onCreateNote(mode);
      if (created) {
        setOpenNoteId(created.id);
        setConfirmDeleteId(null);
      }
    } finally {
      setCreating(false);
    }
  };

  const handleCloseEditor = async () => {
    await onFlushSaves();
    // Auto-clean completely blank accidental note when closing
    if (activeNote && isNoteEmpty(activeNote)) {
      await onDeleteNote(activeNote.id);
    }
    setOpenNoteId(null);
    setConfirmDeleteId(null);
    setShowReminderBar(false);
  };

  const handleSwitchMode = (note: NoteRecord, nextMode: NoteMode) => {
    if (note.mode === nextMode) return;

    if (nextMode === "paragraph") {
      // Convert list/checkbox items into clean paragraph lines
      const joined =
        note.items.length > 0
          ? note.items
              .map((i) => i.text)
              .filter((t) => t.trim().length > 0)
              .join("\n")
          : note.content;
      onUpdateNote(note.id, { mode: "paragraph", content: joined }, true);
      return;
    }

    // Switching to list or checkbox
    if (note.mode === "paragraph") {
      const lines = note.content
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const nextItems: NoteItem[] =
        lines.length > 0
          ? lines.map((text) => ({ id: makeItemId(), text, checked: false }))
          : [{ id: makeItemId(), text: "", checked: false }];
      onUpdateNote(note.id, { mode: nextMode, items: nextItems }, true);
      return;
    }

    // Switching between list <-> checkbox keeps existing items intact
    const ensured =
      note.items.length > 0
        ? note.items
        : [{ id: makeItemId(), text: "", checked: false }];
    onUpdateNote(note.id, { mode: nextMode, items: ensured }, true);
  };

  const handleItemTextChange = (
    note: NoteRecord,
    itemId: string,
    text: string
  ) => {
    const nextItems = note.items.map((it) =>
      it.id === itemId ? { ...it, text } : it
    );
    onUpdateNote(note.id, { items: nextItems });
  };

  const handleItemToggle = (note: NoteRecord, itemId: string) => {
    const nextItems = note.items.map((it) =>
      it.id === itemId ? { ...it, checked: !it.checked } : it
    );
    onUpdateNote(note.id, { items: nextItems }, true);
  };

  const handleInsertItemAfter = (note: NoteRecord, afterIndex: number) => {
    const newItem: NoteItem = { id: makeItemId(), text: "", checked: false };
    const nextItems = [...note.items];
    nextItems.splice(afterIndex + 1, 0, newItem);
    onUpdateNote(note.id, { items: nextItems }, true);
    setFocusItemId(newItem.id);
  };

  const handleRemoveItem = (note: NoteRecord, index: number) => {
    if (note.items.length <= 1) {
      onUpdateNote(
        note.id,
        { items: [{ ...note.items[0], text: "", checked: false }] },
        true
      );
      return;
    }
    const prevItem = note.items[Math.max(0, index - 1)];
    const nextItems = note.items.filter((_, idx) => idx !== index);
    onUpdateNote(note.id, { items: nextItems }, true);
    if (prevItem) setFocusItemId(prevItem.id);
  };

  // --- DIARY-STYLE NOTE EDITOR VIEW ---
  if (activeNote) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        {/* Top editor toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <button
            type="button"
            onClick={() => void handleCloseEditor()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground hover:border-border-strong transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Notes
          </button>

          {/* 3-mode switch: Paragraph | List | Checklist */}
          <div
            role="radiogroup"
            aria-label="Note format"
            className="inline-flex items-center rounded-lg border border-border bg-surface p-0.5"
          >
            {MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = activeNote.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleSwitchMode(activeNote, opt.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                    active
                      ? "bg-accent-soft text-accent"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="h-3 w-3" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            {/* Opt-in reminder toggle for this specific note only */}
            <button
              type="button"
              onClick={() => setShowReminderBar((v) => !v)}
              title={
                activeNote.reminderAt && !activeNote.reminderSent
                  ? `Reminder set: ${formatReminderLabel(activeNote.reminderAt)}`
                  : "Set reminder for this note"
              }
              aria-label="Set reminder for this note"
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer",
                activeNote.reminderAt && !activeNote.reminderSent
                  ? "border-accent/50 bg-accent-soft text-accent"
                  : showReminderBar
                  ? "border-border-strong bg-surface-subtle text-foreground"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground"
              )}
            >
              {activeNote.reminderAt && !activeNote.reminderSent ? (
                <BellRing className="h-3.5 w-3.5" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateNote(activeNote.id, { pinned: !activeNote.pinned }, true)
              }
              title={activeNote.pinned ? "Unpin note" : "Pin note"}
              aria-label={activeNote.pinned ? "Unpin note" : "Pin note"}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer",
                activeNote.pinned
                  ? "border-accent/50 bg-accent-soft text-accent"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground"
              )}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setConfirmDeleteId(activeNote.id)}
              title="Delete note"
              aria-label="Delete note"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Opt-in Note Reminder Panel (only shown when user taps the bell icon) */}
        {showReminderBar && (
          <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Bell className="h-3.5 w-3.5 text-accent" />
                <span>
                  {activeNote.reminderAt && !activeNote.reminderSent
                    ? `Reminder ON · ${formatReminderLabel(activeNote.reminderAt)}`
                    : "Reminder OFF (only notifies when you turn it on)"}
                </span>
              </div>

              {activeNote.reminderAt && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateNote(
                      activeNote.id,
                      { reminderAt: null, reminderSent: false },
                      true
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <BellOff className="h-3 w-3" />
                  Turn off
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onUpdateNote(
                    activeNote.id,
                    {
                      reminderAt: makePresetReminderISO("tomorrow_9am"),
                      reminderSent: false,
                    },
                    true
                  )
                }
                className="rounded-md border border-border bg-background/70 px-2.5 py-1 text-[11px] font-medium text-foreground-secondary hover:border-accent/50 hover:text-accent transition-colors cursor-pointer"
              >
                Tomorrow 9 AM
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateNote(
                    activeNote.id,
                    {
                      reminderAt: makePresetReminderISO("tomorrow_8pm"),
                      reminderSent: false,
                    },
                    true
                  )
                }
                className="rounded-md border border-border bg-background/70 px-2.5 py-1 text-[11px] font-medium text-foreground-secondary hover:border-accent/50 hover:text-accent transition-colors cursor-pointer"
              >
                Tomorrow 8 PM
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateNote(
                    activeNote.id,
                    {
                      reminderAt: makePresetReminderISO("in_2h"),
                      reminderSent: false,
                    },
                    true
                  )
                }
                className="rounded-md border border-border bg-background/70 px-2.5 py-1 text-[11px] font-medium text-foreground-secondary hover:border-accent/50 hover:text-accent transition-colors cursor-pointer"
              >
                In 2 hours
              </button>
              <input
                type="datetime-local"
                value={toDateTimeLocalValue(activeNote.reminderAt)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    onUpdateNote(
                      activeNote.id,
                      { reminderAt: null, reminderSent: false },
                      true
                    );
                    return;
                  }
                  const parsed = new Date(val);
                  if (!Number.isNaN(parsed.getTime())) {
                    onUpdateNote(
                      activeNote.id,
                      {
                        reminderAt: parsed.toISOString(),
                        reminderSent: false,
                      },
                      true
                    );
                  }
                }}
                aria-label="Pick custom reminder date and time"
                className="h-7 rounded-md border border-border bg-background/70 px-2 text-base sm:text-[11px] text-foreground focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-0.5 text-[11px] text-muted-foreground">
              <span>Make sure push alerts are enabled on your phone.</span>
              <button
                type="button"
                onClick={onOpenNotifications}
                className="font-medium text-accent hover:underline cursor-pointer"
              >
                Notification settings →
              </button>
            </div>
          </div>
        )}

        {/* Confirm delete inline bar */}
        {confirmDeleteId === activeNote.id && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3.5 py-2.5 text-xs">
            <span>Delete this note permanently?</span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                onClick={async () => {
                  const id = activeNote.id;
                  setOpenNoteId(null);
                  setConfirmDeleteId(null);
                  await onDeleteNote(id);
                }}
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
          </div>
        )}

        {/* Realistic diary-style paper canvas for the note */}
        <article className="diary-sheet rounded-[4px] overflow-hidden shadow-[0_12px_30px_-18px_rgba(28,20,12,0.25)]">
          {/* Subtle left vertical margin line */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-5 sm:left-14 w-[1px]"
            style={{ backgroundColor: "var(--paper-margin)" }}
          />

          {/* Title & live save status printed at top of the paper */}
          <header className="relative border-b border-[var(--paper-border)] pl-8 pr-4 pt-6 pb-3.5 sm:pl-20 sm:pr-10">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono opacity-65 mb-2">
              <span>{formatNoteDate(activeNote.updatedAt)}</span>
              <span>
                {saveState === "saving" ? (
                  "Saving…"
                ) : saveState === "offline" ? (
                  "Saved offline"
                ) : saveState === "error" ? (
                  <span className="text-red-600 dark:text-red-400">
                    Sync error
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Check className="h-3 w-3 text-accent" />
                    Saved {formatSavedTime(activeNote.updatedAt)}
                  </span>
                )}
              </span>
            </div>

            <input
              type="text"
              value={activeNote.title}
              onChange={(e) =>
                onUpdateNote(activeNote.id, { title: e.target.value })
              }
              placeholder="Note title (বাংলা বা English)..."
              className="w-full bg-transparent font-serif text-xl sm:text-2xl font-medium text-[var(--paper-ink)] placeholder:opacity-40 focus:outline-none"
            />
          </header>

          {/* Body: adapts cleanly to Paragraph / List / Checklist */}
          <div className="relative pl-8 pr-4 pt-3 pb-8 sm:pl-20 sm:pr-10 min-h-[440px]">
            {activeNote.mode === "paragraph" ? (
              <textarea
                ref={paragraphRef}
                value={activeNote.content}
                onChange={(e) =>
                  onUpdateNote(activeNote.id, { content: e.target.value })
                }
                placeholder="যা মনে আসে লিখুন — বাংলা বা English..."
                spellCheck={false}
                className="diary-textarea diary-font-classic diary-ruled w-full resize-none overflow-hidden bg-transparent focus:outline-none placeholder:opacity-40"
              />
            ) : (
              <div className="space-y-1.5 pt-1">
                {activeNote.items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="group flex items-center gap-2.5 py-1 border-b border-[var(--paper-line)]"
                  >
                    {activeNote.mode === "checkbox" ? (
                      <Checkbox
                        checked={item.checked}
                        onCheckedChange={() =>
                          handleItemToggle(activeNote, item.id)
                        }
                      />
                    ) : (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent/80 ml-1" />
                    )}

                    <input
                      ref={(node) => {
                        if (node) {
                          itemInputRefs.current.set(item.id, node);
                        } else {
                          itemInputRefs.current.delete(item.id);
                        }
                      }}
                      type="text"
                      value={item.text}
                      onChange={(e) =>
                        handleItemTextChange(activeNote, item.id, e.target.value)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleInsertItemAfter(activeNote, idx);
                        } else if (
                          e.key === "Backspace" &&
                          item.text === "" &&
                          activeNote.items.length > 1
                        ) {
                          e.preventDefault();
                          handleRemoveItem(activeNote, idx);
                        }
                      }}
                      placeholder={
                        activeNote.mode === "checkbox"
                          ? "Checklist item..."
                          : "List point..."
                      }
                      className={cn(
                        "flex-1 bg-transparent py-1 text-base sm:text-[15.5px] leading-relaxed text-[var(--paper-ink)] placeholder:opacity-40 focus:outline-none",
                        activeNote.mode === "checkbox" &&
                          item.checked &&
                          "line-through opacity-50"
                      )}
                    />

                    <button
                      type="button"
                      onClick={() => handleRemoveItem(activeNote, idx)}
                      aria-label="Remove item"
                      className="p-1 opacity-45 sm:opacity-0 sm:group-hover:opacity-75 hover:opacity-100 text-muted-foreground transition-opacity cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    handleInsertItemAfter(
                      activeNote,
                      Math.max(0, activeNote.items.length - 1)
                    )
                  }
                  className="mt-2 inline-flex items-center gap-1.5 py-1.5 text-xs font-medium text-accent hover:underline cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add {activeNote.mode === "checkbox" ? "checkbox" : "item"}
                </button>
              </div>
            )}
          </div>
        </article>
      </div>
    );
  }

  // --- NOTES, PERSONAL MULTI-PAGE DIARY & DOCS CONTAINER ---
  const sectionBar = (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div
        role="tablist"
        aria-label="Notes, personal diary, and documents"
        className="inline-flex items-center rounded-lg border border-border bg-surface p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={section === "notes"}
          onClick={() => setSection("notes")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            section === "notes"
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <StickyNote className="h-3.5 w-3.5" />
          <span>Notes</span>
          {notes.length > 0 && (
            <span className="font-mono text-[10px] opacity-80">
              ({notes.length})
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={section === "diary"}
          onClick={() => setSection("diary")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            section === "diary"
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>Diary</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={section === "docs"}
          onClick={() => setSection("docs")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            section === "docs"
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <FolderLock className="h-3.5 w-3.5" />
          <span>Docs</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          onClick={onOpenNotifications}
          title="Notification & reminder settings"
        >
          <Bell className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="hidden sm:inline">Alerts</span>
        </Button>
        {section === "notes" && (
          <Button
            size="sm"
            onClick={() => void handleCreate("paragraph")}
            disabled={creating}
          >
            <Plus className="h-4 w-4" />
            New Note
          </Button>
        )}
      </div>
    </div>
  );

  if (section === "diary") {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-5">
        {sectionBar}
        <NotesDiaryBook
          pages={notebookPages}
          todayISO={todayISO}
          saveState={saveState}
          onEnsurePage={onEnsureNotebookPage}
          onUpdatePage={onUpdateNotebookPage}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div className="rounded-2xl border border-border bg-surface px-4 py-5 sm:px-6 sm:py-6 shadow-[0_2px_10px_-4px_rgba(24,20,14,0.06)] space-y-5">
        <div className="border-b border-border pb-4">{sectionBar}</div>

        {section === "docs" ? (
          <DocsVaultView isOnline={isOnline} />
        ) : (
          <>
            {/* Quick 1-tap mode starter bar */}
        <div className="flex flex-wrap items-center gap-2">
          {MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={creating}
                onClick={() => void handleCreate(opt.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 py-1.5 text-xs font-medium text-foreground-secondary hover:border-accent/50 hover:text-accent transition-colors cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <Icon className="h-3.5 w-3.5" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Quiet search filter when you have 3+ notes */}
        {notes.length >= 3 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes..."
              className="h-9 w-full rounded-lg border border-border bg-background/60 pl-8 pr-8 text-base sm:text-xs text-foreground placeholder:text-muted-foreground/65 focus:border-accent/60 focus:bg-surface focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Notes grid (Google Keep style) */}
        {filteredNotes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-12 px-4 text-center space-y-2">
            <p className="text-sm text-muted-foreground">
              {notes.length === 0
                ? "No notes yet. Tap + New Note to start writing."
                : "No notes match your search."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filteredNotes.map((note) => {
              const modeInfo =
                MODE_OPTIONS.find((m) => m.id === note.mode) ?? MODE_OPTIONS[0];
              const ModeIcon = modeInfo.icon;
              const visibleItems = note.items
                .filter((i) => i.text.trim().length > 0)
                .slice(0, 4);
              const extraCount = Math.max(
                0,
                note.items.filter((i) => i.text.trim().length > 0).length - 4
              );

              return (
                <div
                  key={note.id}
                  onClick={() => setOpenNoteId(note.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setOpenNoteId(note.id);
                    }
                  }}
                  className={cn(
                    "group relative flex flex-col justify-between rounded-xl border p-4 text-left transition-all cursor-pointer",
                    note.pinned
                      ? "border-accent/45 bg-[var(--paper-bg)]"
                      : "border-border bg-[var(--paper-bg)]/80 hover:border-border-strong"
                  )}
                >
                  <div className="space-y-2">
                    {/* Card top row: title + pin */}
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-serif text-[15.5px] font-medium leading-snug text-foreground line-clamp-1">
                        {note.title.trim() || "Untitled note"}
                      </h3>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateNote(note.id, { pinned: !note.pinned }, true);
                        }}
                        aria-label={note.pinned ? "Unpin" : "Pin"}
                        className={cn(
                          "shrink-0 rounded p-1 transition-colors cursor-pointer",
                          note.pinned
                            ? "text-accent"
                            : "text-muted-foreground/45 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:text-foreground"
                        )}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Preview body based on note mode */}
                    {note.mode === "paragraph" ? (
                      <p className="text-xs leading-relaxed text-foreground-secondary line-clamp-4 whitespace-pre-line">
                        {note.content.trim() || (
                          <span className="italic text-muted-foreground/60">
                            Empty note...
                          </span>
                        )}
                      </p>
                    ) : visibleItems.length > 0 ? (
                      <ul className="space-y-1">
                        {visibleItems.map((it) => (
                          <li
                            key={it.id}
                            className="flex items-center gap-2 text-xs text-foreground-secondary"
                          >
                            {note.mode === "checkbox" ? (
                              <span
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleItemToggle(note, it.id);
                                }}
                                className={cn(
                                  "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border cursor-pointer",
                                  it.checked
                                    ? "border-accent bg-accent text-accent-foreground"
                                    : "border-border-strong bg-surface"
                                )}
                              >
                                {it.checked && (
                                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                                )}
                              </span>
                            ) : (
                              <span className="h-1 w-1 shrink-0 rounded-full bg-accent/80" />
                            )}
                            <span
                              className={cn(
                                "truncate",
                                note.mode === "checkbox" &&
                                  it.checked &&
                                  "line-through opacity-55"
                              )}
                            >
                              {it.text}
                            </span>
                          </li>
                        ))}
                        {extraCount > 0 && (
                          <li className="text-[11px] text-muted-foreground pl-5">
                            +{extraCount} more
                          </li>
                        )}
                      </ul>
                    ) : (
                      <p className="text-xs italic text-muted-foreground/60">
                        Empty {modeInfo.label.toLowerCase()}...
                      </p>
                    )}
                  </div>

                  {/* Card footer */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--paper-border)]/70 pt-2.5 text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <ModeIcon className="h-3 w-3" />
                        {modeInfo.label}
                      </span>
                      {note.reminderAt && !note.reminderSent && (
                        <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                          <BellRing className="h-2.5 w-2.5" />
                          {formatReminderLabel(note.reminderAt)}
                        </span>
                      )}
                    </div>
                    <span className="font-mono">
                      {formatNoteDate(note.updatedAt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}

