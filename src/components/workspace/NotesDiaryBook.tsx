"use client";

import React, {
  useCallback,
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
  Plus,
  Type,
} from "lucide-react";
import type { SaveState } from "@/hooks/useJournal";
import { formatDayNumber, formatSavedTime, formatShortDate } from "@/lib/dates";
import type { NotebookPageRecord } from "@/types/journal";
import { cn } from "@/lib/utils";

type DiaryFontId = "classic" | "handwritten" | "clean" | "editorial";

const DIARY_FONTS: { id: DiaryFontId; label: string; className: string }[] = [
  { id: "classic", label: "Classic", className: "diary-font-classic" },
  { id: "handwritten", label: "Handwritten", className: "diary-font-handwritten" },
  { id: "clean", label: "Clean", className: "diary-font-clean" },
  { id: "editorial", label: "Book", className: "diary-font-editorial" },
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

const LINE_HEIGHT_PX = 36;
const LINES_PER_PAGE = 16;
const PAGE_HEIGHT_PX = LINE_HEIGHT_PX * LINES_PER_PAGE; // 576px exact 16-line physical sheet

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
      rotateY: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const },
      opacity: { duration: 0.32, ease: "easeOut" as const },
      scale: { duration: 0.38, ease: [0.22, 1, 0.36, 1] as const },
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
            rotateY: { duration: 0.48, ease: [0.4, 0, 0.2, 1] as const },
            opacity: { duration: 0.36, delay: 0.14, ease: "easeIn" as const },
          },
        }
      : {
          rotateY: 0,
          opacity: 0.8,
          scale: 0.992,
          zIndex: 5,
          transition: {
            duration: 0.34,
            ease: "easeOut" as const,
          },
        },
};

interface NotesDiaryBookProps {
  pages: NotebookPageRecord[];
  todayISO: string;
  saveState: SaveState;
  onEnsurePage: (pageNumber: number) => void;
  onUpdatePage: (
    pageNumber: number,
    patch: { title?: string; content?: string }
  ) => void;
}

export function NotesDiaryBook({
  pages,
  todayISO,
  saveState,
  onEnsurePage,
  onUpdatePage,
}: NotesDiaryBookProps) {
  // Default to the latest written page (or Page 1)
  const initialPageNum = useMemo(() => {
    const written = pages.filter(
      (p) => p.content.trim().length > 0 || p.title.trim().length > 0
    );
    if (written.length > 0) {
      return written[written.length - 1].pageNumber;
    }
    return 1;
  }, [pages]);

  const [nav, setNav] = useState<{ page: number | null; direction: number }>({
    page: null,
    direction: 1,
  });
  const [ruled, setRuled] = useState(true);
  const [showIndex, setShowIndex] = useState(false);

  const fontId = useSyncExternalStore<DiaryFontId>(
    subscribeFont,
    readStoredFont,
    () => "classic"
  );
  const activeFont =
    DIARY_FONTS.find((f) => f.id === fontId) ?? DIARY_FONTS[0];

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposingRef = useRef(false);
  const focusNextPageRef = useRef(false);

  const activePageNumber = Math.max(1, nav.page ?? initialPageNum);

  const totalPages = useMemo(() => {
    const maxExisting = pages.reduce(
      (max, p) => Math.max(max, p.pageNumber),
      1
    );
    return Math.max(maxExisting, activePageNumber);
  }, [pages, activePageNumber]);

  const currentPage: NotebookPageRecord = useMemo(() => {
    const found = pages.find((p) => p.pageNumber === activePageNumber);
    if (found) return found;
    return {
      id: `notebook-page-${activePageNumber}`,
      pageNumber: activePageNumber,
      title: "",
      content: "",
      dateLabel: todayISO,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [pages, activePageNumber, todayISO]);

  const goToPage = useCallback(
    (targetPage: number, autoFocus = false) => {
      const safeTarget = Math.max(1, Math.floor(targetPage));
      onEnsurePage(safeTarget);
      if (autoFocus) {
        focusNextPageRef.current = true;
      }
      setNav((prev) => {
        const cur = prev.page ?? initialPageNum;
        return {
          page: safeTarget,
          direction: safeTarget >= cur ? 1 : -1,
        };
      });
    },
    [onEnsurePage, initialPageNum]
  );

  // Focus textarea seamlessly after an automatic page overflow flip
  useEffect(() => {
    if (!focusNextPageRef.current) return;
    focusNextPageRef.current = false;
    const timer = window.setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const pos = el.value.length;
        el.setSelectionRange(pos, pos);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activePageNumber]);

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const el = e.target;
    const nextValue = el.value;
    const cursorAtEnd = el.selectionEnd >= nextValue.length - 1;

    // Update immediately
    onUpdatePage(activePageNumber, { content: nextValue });

    // Auto-flip to next page when user finishes filling all 16 lines (skip mid-Bangla IME composition)
    if (!isComposingRef.current && cursorAtEnd && el.scrollHeight > PAGE_HEIGHT_PX + 4) {
      // Find a clean word/line break near the end so a Bangla/English word isn't sliced in half
      let splitIdx = nextValue.lastIndexOf("\n");
      if (splitIdx < nextValue.length - 48) {
        const lastSpace = nextValue.lastIndexOf(" ");
        splitIdx = lastSpace > nextValue.length - 48 ? lastSpace : nextValue.length - 1;
      }

      if (splitIdx > 0) {
        const stayOnPage = nextValue.slice(0, splitIdx).replace(/[ \t]+$/, "");
        const overflowText = nextValue.slice(splitIdx).replace(/^[ \n]+/, "");

        const nextNum = activePageNumber + 1;
        const existingNext = pages.find((p) => p.pageNumber === nextNum);
        const mergedNextContent = existingNext?.content
          ? overflowText
            ? `${overflowText}\n${existingNext.content}`
            : existingNext.content
          : overflowText;

        onUpdatePage(activePageNumber, { content: stayOnPage });
        onEnsurePage(nextNum);
        onUpdatePage(nextNum, { content: mergedNextContent });
        goToPage(nextNum, true);
      }
    }
  };

  const wordCount = useMemo(() => {
    const trimmed = currentPage.content.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [currentPage.content]);

  const prevPage = activePageNumber > 1 ? activePageNumber - 1 : null;
  const nextPage = activePageNumber + 1;

  return (
    <div className="space-y-4">
      {/* Quiet utility controls above the physical book */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Font switcher (shared with Daily Diary) */}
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

          {/* All Pages index drawer */}
          <button
            type="button"
            onClick={() => setShowIndex((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] transition-colors cursor-pointer",
              showIndex
                ? "border-accent/50 bg-accent-soft text-accent"
                : "border-border bg-surface text-foreground-secondary hover:border-border-strong"
            )}
          >
            <BookMarked className="h-3 w-3" />
            Pages ({totalPages})
          </button>

          {/* Direct + New Page button */}
          <button
            type="button"
            onClick={() => goToPage(totalPages + 1, true)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-accent hover:border-accent/50 transition-colors cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            New Page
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
          ) : currentPage.content.trim().length > 0 ||
            currentPage.title.trim().length > 0 ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Check className="h-3 w-3 text-accent" />
              Saved {formatSavedTime(currentPage.updatedAt)}
            </span>
          ) : null}
        </div>
      </div>

      {/* Collapsible Pages Index */}
      {showIndex && (
        <div className="rounded-xl border border-border bg-surface p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Jump to any diary page</span>
            <span>Auto-turns when a page fills up</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => {
              const p = pages.find((x) => x.pageNumber === num);
              const snippet =
                p?.title.trim() ||
                p?.content.trim().split("\n")[0]?.slice(0, 28) ||
                "Blank page";
              const isCurrent = num === activePageNumber;

              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => {
                    goToPage(num);
                    setShowIndex(false);
                  }}
                  className={cn(
                    "flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer",
                    isCurrent
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-border bg-background/60 text-foreground-secondary hover:border-border-strong"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-1 font-mono text-[11px]">
                    <span className="font-medium">
                      Page {formatDayNumber(num)}
                    </span>
                    {p?.dateLabel && (
                      <span className="text-[10px] opacity-70">
                        {formatShortDate(p.dateLabel)}
                      </span>
                    )}
                  </div>
                  <span className="mt-0.5 w-full truncate text-[11px] opacity-80">
                    {snippet}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3D Physical Notebook Stage */}
      <div className="diary-book-stage pb-3 pr-2.5">
        <div className="diary-book-stack">
          {/* Underneath sheet visible during 3D page turn */}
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

          <div className="relative grid">
            <AnimatePresence initial={false} custom={nav.direction} mode="sync">
              <motion.article
                key={activePageNumber}
                custom={nav.direction}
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
                {/* Dynamic turning shadow */}
                <motion.div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10"
                  initial={{
                    opacity: nav.direction < 0 ? 0.3 : 0.16,
                    background:
                      "linear-gradient(to right, rgba(20,14,8,0.22) 0%, rgba(20,14,8,0.06) 35%, transparent 100%)",
                  }}
                  animate={{ opacity: 0 }}
                  exit={{
                    opacity: nav.direction >= 0 ? 0.32 : 0.18,
                  }}
                  transition={{ duration: 0.44 }}
                />

                {/* Classic vertical margin line */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-5 sm:left-14 w-[1px]"
                  style={{ backgroundColor: "var(--paper-margin)" }}
                />

                {/* Printed page header: Page XX + optional title + date */}
                <header className="relative flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--paper-border)] pl-8 pr-4 pt-6 pb-3.5 sm:pl-20 sm:pr-10 sm:pt-7 sm:pb-4">
                  <div className="flex flex-1 items-baseline gap-2.5 min-w-[160px]">
                    <span className="font-mono text-xs uppercase tracking-widest opacity-60 shrink-0">
                      Page {formatDayNumber(activePageNumber)}
                    </span>
                    <input
                      type="text"
                      value={currentPage.title}
                      onChange={(e) =>
                        onUpdatePage(activePageNumber, {
                          title: e.target.value,
                        })
                      }
                      placeholder="শিরোনাম / Topic (optional)..."
                      aria-label={`Heading for Page ${activePageNumber}`}
                      className="flex-1 min-w-0 bg-transparent font-serif text-sm sm:text-[15px] text-[var(--paper-ink)] placeholder:italic placeholder:opacity-40 focus:outline-none"
                    />
                  </div>

                  {currentPage.dateLabel && (
                    <span className="font-serif text-xs sm:text-sm italic opacity-65 shrink-0">
                      {formatShortDate(currentPage.dateLabel)}
                    </span>
                  )}
                </header>

                {/* Fixed 16-line ruled diary leaf — automatically turns to next page when full */}
                <div className="relative pl-8 pr-4 pt-2 pb-5 sm:pl-20 sm:pr-10">
                  <textarea
                    ref={textareaRef}
                    value={currentPage.content}
                    onChange={handleContentChange}
                    onCompositionStart={() => {
                      isComposingRef.current = true;
                    }}
                    onCompositionEnd={() => {
                      isComposingRef.current = false;
                    }}
                    placeholder="এখানে আপনার ব্যক্তিগত ডায়েরি লিখুন — পাতা ভরে গেলে অটো পরের পাতায় চলে যাবে..."
                    spellCheck={false}
                    aria-label={`Personal diary page ${activePageNumber}`}
                    style={{ height: `${PAGE_HEIGHT_PX}px` }}
                    className={cn(
                      "diary-textarea w-full resize-none overflow-y-auto bg-transparent focus:outline-none placeholder:opacity-40",
                      activeFont.className,
                      ruled && "diary-ruled"
                    )}
                  />
                </div>

                {/* Printed diary footer with Previous / Next Page controls */}
                <footer className="relative flex items-center justify-between border-t border-[var(--paper-border)] pl-8 pr-10 py-3.5 sm:pl-20 sm:pr-14 text-xs opacity-75">
                  {prevPage ? (
                    <button
                      type="button"
                      onClick={() => goToPage(prevPage)}
                      className="inline-flex items-center gap-1.5 hover:opacity-100 hover:text-accent transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Page {formatDayNumber(prevPage)}
                    </button>
                  ) : (
                    <span />
                  )}

                  <span className="font-mono text-[11px] opacity-70">
                    {formatDayNumber(activePageNumber)} /{" "}
                    {formatDayNumber(totalPages)}
                  </span>

                  <button
                    type="button"
                    onClick={() => goToPage(nextPage, true)}
                    className="inline-flex items-center gap-1.5 hover:opacity-100 hover:text-accent transition-colors cursor-pointer"
                  >
                    {nextPage > totalPages
                      ? `New Page ${formatDayNumber(nextPage)}`
                      : `Page ${formatDayNumber(nextPage)}`}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </footer>

                {/* Clickable folded corner curl to turn to the next page */}
                <button
                  type="button"
                  onClick={() => goToPage(nextPage, true)}
                  aria-label={`Turn to Page ${formatDayNumber(nextPage)}`}
                  title={`Turn to Page ${formatDayNumber(nextPage)}`}
                  className="diary-corner-curl z-20"
                />
              </motion.article>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

