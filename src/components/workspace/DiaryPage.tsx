"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlignJustify,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Check,
  FileText,
  Lock,
  Type,
} from "lucide-react";
import {
  formatDayNumber,
  formatFullDate,
  formatMonthDay,
  formatSavedTime,
  getDayTemporalStatus,
} from "@/lib/dates";
import type { SaveState } from "@/hooks/useJournal";
import type { DailyEntry } from "@/types/journal";
import { cn } from "@/lib/utils";

type DiaryFontId = "classic" | "handwritten" | "clean" | "editorial";

interface DiaryFontOption {
  id: DiaryFontId;
  label: string;
  sample: string;
  className: string;
}

const DIARY_FONTS: DiaryFontOption[] = [
  {
    id: "classic",
    label: "Classic",
    sample: "ক",
    className: "diary-font-classic",
  },
  {
    id: "handwritten",
    label: "Handwritten",
    sample: "ক",
    className: "diary-font-handwritten",
  },
  {
    id: "clean",
    label: "Clean",
    sample: "ক",
    className: "diary-font-clean",
  },
  {
    id: "editorial",
    label: "Book",
    sample: "ক",
    className: "diary-font-editorial",
  },
];

const FONT_STORAGE_KEY = "personal-reset-notebook:diary-font";
const fontListeners = new Set<() => void>();

function readStoredFont(): DiaryFontId {
  if (typeof window === "undefined") return "classic";
  try {
    const val = window.localStorage.getItem(FONT_STORAGE_KEY) as DiaryFontId | null;
    if (val && DIARY_FONTS.some((f) => f.id === val)) return val;
    return "classic";
  } catch {
    return "classic";
  }
}

function subscribeFont(cb: () => void): () => void {
  fontListeners.add(cb);
  return () => {
    fontListeners.delete(cb);
  };
}

function saveFont(next: DiaryFontId) {
  try {
    window.localStorage.setItem(FONT_STORAGE_KEY, next);
  } catch {
    // ignore
  }
  for (const listener of fontListeners) {
    listener();
  }
}

interface DiaryPageProps {
  entry: DailyEntry;
  allEntries: DailyEntry[];
  todayISO: string;
  totalDays: number;
  maxAccessibleDay: number;
  turnDirection: number; // 1 = next page (forward), -1 = previous page (backward)
  saveState: SaveState;
  onChangeText: (value: string) => void;
  onSelectDay: (dayNumber: number) => void;
}

/**
 * Physical 3D page-turn variants pivoted around the left book spine (originX: 0).
 * - Going forward (direction = 1): outgoing page lifts and flips left over the spine
 *   to reveal the next page sitting underneath.
 * - Going backward (direction = -1): previous page sweeps back from the left spine
 *   and lays flat onto the current page.
 */
const pageTurnVariants = {
  enter: (direction: number) =>
    direction >= 0
      ? {
          rotateY: 0,
          opacity: 0.88,
          scale: 0.992,
          zIndex: 10,
        }
      : {
          rotateY: -88,
          opacity: 0.95,
          scale: 1,
          zIndex: 20,
        },
  center: {
    rotateY: 0,
    opacity: 1,
    scale: 1,
    zIndex: 15,
    transition: {
      rotateY: { duration: 0.52, ease: [0.22, 1, 0.36, 1] as const },
      opacity: { duration: 0.35, ease: "easeOut" as const },
      scale: { duration: 0.4, ease: [0.22, 1, 0.36, 1] as const },
    },
  },
  exit: (direction: number) =>
    direction >= 0
      ? {
          rotateY: -94,
          opacity: 0,
          scale: 1,
          zIndex: 25,
          transition: {
            rotateY: { duration: 0.5, ease: [0.4, 0, 0.2, 1] as const },
            opacity: { duration: 0.38, delay: 0.14, ease: "easeIn" as const },
          },
        }
      : {
          rotateY: 0,
          opacity: 0.8,
          scale: 0.992,
          zIndex: 5,
          transition: {
            duration: 0.36,
            ease: "easeOut" as const,
          },
        },
};

export function DiaryPage({
  entry,
  allEntries,
  todayISO,
  totalDays,
  maxAccessibleDay,
  turnDirection,
  saveState,
  onChangeText,
  onSelectDay,
}: DiaryPageProps) {
  const [ruled, setRuled] = useState(true);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const fontId = useSyncExternalStore<DiaryFontId>(
    subscribeFont,
    readStoredFont,
    () => "classic"
  );
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeFont =
    DIARY_FONTS.find((f) => f.id === fontId) ?? DIARY_FONTS[0];

  const status = getDayTemporalStatus(entry.date, todayISO);
  const prevDay = entry.dayNumber > 1 ? entry.dayNumber - 1 : null;
  const nextDay =
    entry.dayNumber < maxAccessibleDay ? entry.dayNumber + 1 : null;
  const isNextLocked =
    entry.dayNumber < totalDays && entry.dayNumber >= maxAccessibleDay;

  const writtenDays = useMemo(
    () =>
      allEntries.filter(
        (e) =>
          e.dayNumber <= maxAccessibleDay && e.diaryText.trim().length > 0
      ),
    [allEntries, maxAccessibleDay]
  );

  // Auto-grow the writing sheet smoothly to exact 36px multiples
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const minPx = 540; // 15 ruled lines
    const nextHeight = Math.max(minPx, el.scrollHeight);
    const snapped = Math.ceil(nextHeight / 36) * 36;
    el.style.height = `${snapped}px`;
  }, [entry.diaryText, entry.dayNumber, fontId]);

  const wordCount = useMemo(() => {
    const trimmed = entry.diaryText.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [entry.diaryText]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      {/* Quiet paper & font controls above the notebook */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Font switcher (Bangla + English pairings) */}
          <div
            role="radiogroup"
            aria-label="Diary font style"
            className="inline-flex items-center rounded-md border border-border bg-surface p-0.5"
          >
            <Type className="ml-1.5 mr-1 h-3 w-3 text-muted-foreground/75" />
            {DIARY_FONTS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={fontId === opt.id}
                onClick={() => saveFont(opt.id)}
                className={cn(
                  "rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer",
                  fontId === opt.id
                    ? "bg-accent-soft font-medium text-accent"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Ruled / Plain toggle */}
          <button
            type="button"
            onClick={() => setRuled((r) => !r)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] text-foreground-secondary hover:border-border-strong transition-colors cursor-pointer"
          >
            {ruled ? (
              <>
                <AlignJustify className="h-3 w-3" />
                Ruled
              </>
            ) : (
              <>
                <FileText className="h-3 w-3" />
                Plain
              </>
            )}
          </button>

          {/* Written pages bookmark drawer */}
          <button
            type="button"
            onClick={() => setShowBookmarks((b) => !b)}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] transition-colors cursor-pointer",
              showBookmarks
                ? "border-accent/50 bg-accent-soft text-accent"
                : "border-border bg-surface text-foreground-secondary hover:border-border-strong"
            )}
          >
            <BookMarked className="h-3 w-3" />
            Written ({writtenDays.length})
          </button>
        </div>

        <div className="flex items-center gap-3 font-mono text-[11px]">
          {wordCount > 0 && <span>{wordCount} words</span>}
          {saveState === "saving" ? (
            <span className="text-muted-foreground">Saving…</span>
          ) : saveState === "offline" ? (
            <span className="text-muted-foreground">Saved offline</span>
          ) : saveState === "error" ? (
            <span className="text-red-600 dark:text-red-400">Sync error</span>
          ) : entry.diaryText.trim().length > 0 ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Check className="h-3 w-3 text-accent" />
              Saved {formatSavedTime(entry.updatedAt)}
            </span>
          ) : null}
        </div>
      </div>

      {/* Collapsible list of written diary pages */}
      {showBookmarks && (
        <div className="rounded-lg border border-border bg-surface p-3">
          {writtenDays.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No diary pages written yet. Start writing below—your pages will appear here.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {writtenDays.map((item) => (
                <button
                  key={item.dayNumber}
                  type="button"
                  onClick={() => {
                    onSelectDay(item.dayNumber);
                    setShowBookmarks(false);
                  }}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer",
                    item.dayNumber === entry.dayNumber
                      ? "border-accent bg-accent-soft font-medium text-accent"
                      : "border-border bg-background/60 text-foreground-secondary hover:border-border-strong"
                  )}
                >
                  Day {formatDayNumber(item.dayNumber)} ·{" "}
                  {formatMonthDay(item.date)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3D Physical Book Stage */}
      <div className="diary-book-stage pb-3 pr-2.5">
        <div className="diary-book-stack">
          {/* Underneath paper sheet visible while the top page physically turns */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[3px_6px_6px_3px] border border-[var(--paper-border)] bg-[var(--paper-bg)] overflow-hidden"
          >
            <div
              className="absolute inset-y-0 left-5 sm:left-14 w-[1px]"
              style={{ backgroundColor: "var(--paper-margin)" }}
            />
            {ruled && (
              <div className="diary-ruled absolute inset-x-0 top-[76px] bottom-12 opacity-60" />
            )}
          </div>

          {/* Animated turning page */}
          <div className="relative grid">
            <AnimatePresence initial={false} custom={turnDirection} mode="sync">
              <motion.article
                key={entry.dayNumber}
                custom={turnDirection}
                variants={pageTurnVariants}
                initial="enter"
                animate="center"
                exit="exit"
                style={{
                  transformOrigin: "0% 50%",
                  gridArea: "1 / 1",
                }}
                className="diary-sheet overflow-hidden"
              >
                {/* Dynamic turning shadow that deepens subtly while page rotates */}
                <motion.div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10"
                  initial={{
                    opacity: turnDirection < 0 ? 0.3 : 0.16,
                    background:
                      "linear-gradient(to right, rgba(20,14,8,0.22) 0%, rgba(20,14,8,0.06) 35%, transparent 100%)",
                  }}
                  animate={{ opacity: 0 }}
                  exit={{
                    opacity: turnDirection >= 0 ? 0.32 : 0.18,
                  }}
                  transition={{ duration: 0.45 }}
                />

                {/* Classic vertical margin line */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-5 sm:left-14 w-[1px]"
                  style={{ backgroundColor: "var(--paper-margin)" }}
                />

                {/* Printed diary page header */}
                <header className="relative flex flex-wrap items-baseline justify-between gap-1.5 border-b border-[var(--paper-border)] pl-8 pr-4 pt-6 pb-3.5 sm:pl-20 sm:pr-10 sm:pt-7 sm:pb-4">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xs uppercase tracking-widest opacity-60">
                      Day {formatDayNumber(entry.dayNumber)}
                    </span>
                    {status === "today" && (
                      <span className="text-[11px] font-medium text-accent">
                        · Today
                      </span>
                    )}
                    {status === "upcoming" && (
                      <span className="text-[11px] opacity-60">· Upcoming</span>
                    )}
                  </div>

                  <time
                    dateTime={entry.date}
                    className="font-serif text-xs sm:text-[15px] italic opacity-75"
                  >
                    {formatFullDate(entry.date)}
                  </time>
                </header>

                {/* Open writing surface (Bangla + English, aligned to ruled lines) */}
                <div className="relative pl-8 pr-4 pt-2 pb-6 sm:pl-20 sm:pr-10">
                  <textarea
                    ref={textareaRef}
                    value={entry.diaryText}
                    onChange={(e) => onChangeText(e.target.value)}
                    placeholder="এখানে যা ইচ্ছা লিখুন — বাংলা বা English..."
                    spellCheck={false}
                    aria-label={`Diary page for Day ${entry.dayNumber}`}
                    className={cn(
                      "diary-textarea w-full resize-none overflow-hidden bg-transparent focus:outline-none placeholder:opacity-40",
                      activeFont.className,
                      ruled && "diary-ruled"
                    )}
                  />
                </div>

                {/* Printed diary page footer */}
                <footer className="relative flex items-center justify-between border-t border-[var(--paper-border)] pl-8 pr-10 py-3.5 sm:pl-20 sm:pr-14 text-xs opacity-75">
                  {prevDay ? (
                    <button
                      type="button"
                      onClick={() => onSelectDay(prevDay)}
                      className="inline-flex items-center gap-1.5 hover:opacity-100 hover:text-accent transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Page {formatDayNumber(prevDay)}
                    </button>
                  ) : (
                    <span />
                  )}

                  <span className="font-mono text-[11px] opacity-70">
                    {formatDayNumber(entry.dayNumber)} / {totalDays}
                  </span>

                  {nextDay ? (
                    <button
                      type="button"
                      onClick={() => onSelectDay(nextDay)}
                      className="inline-flex items-center gap-1.5 hover:opacity-100 hover:text-accent transition-colors cursor-pointer"
                    >
                      Page {formatDayNumber(nextDay)}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : isNextLocked ? (
                    <span
                      className="inline-flex items-center gap-1 text-[11px] opacity-55"
                      title="Tomorrow's page unlocks automatically at midnight"
                    >
                      <Lock className="h-3 w-3" />
                      Tomorrow
                    </span>
                  ) : (
                    <span />
                  )}
                </footer>

                {/* Clickable realistic dog-ear page corner curl to turn to next page */}
                {nextDay && (
                  <button
                    type="button"
                    onClick={() => onSelectDay(nextDay)}
                    aria-label={`Turn to Page ${formatDayNumber(nextDay)}`}
                    title={`Turn to Page ${formatDayNumber(nextDay)}`}
                    className="diary-corner-curl z-20"
                  />
                )}
              </motion.article>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
