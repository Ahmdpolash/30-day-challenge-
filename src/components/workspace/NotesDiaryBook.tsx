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
  Type,
} from "lucide-react";
import type { SaveState } from "@/hooks/useJournal";
import { formatSavedTime } from "@/lib/dates";
import type { NotebookPageRecord } from "@/types/journal";
import { cn } from "@/lib/utils";

type DiaryFontId = "classic" | "handwritten" | "clean" | "editorial";

const DIARY_FONTS: { id: DiaryFontId; label: string; className: string }[] = [
  { id: "classic", label: "Classic", className: "diary-font-classic" },
  {
    id: "handwritten",
    label: "Handwritten",
    className: "diary-font-handwritten",
  },
  { id: "clean", label: "Clean", className: "diary-font-clean" },
  { id: "editorial", label: "Book", className: "diary-font-editorial" },
];

const FONT_STORAGE_KEY = "personal-reset-notebook:diary-font";
const fontListeners = new Set<() => void>();

function readStoredFont(): DiaryFontId {
  if (typeof window === "undefined") return "classic";
  try {
    const val = window.localStorage.getItem(
      FONT_STORAGE_KEY
    ) as DiaryFontId | null;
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

function formatPageNumber(num: number): string {
  return String(num).padStart(2, "0");
}

const INITIAL_TOTAL_PAGES = 100;
const LINE_HEIGHT_PX = 36;
const LINES_PER_PAGE = 16;
const PAGE_HEIGHT_PX = LINE_HEIGHT_PX * LINES_PER_PAGE; // 576px exact 16-line sheet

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
  // Open to the latest page that has content, or Page 01 if brand new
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
  const [indexFilter, setIndexFilter] = useState<"all" | "written">("all");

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

  // Always starts with 100 free pages; expands automatically if you ever write past 100
  const totalPages = useMemo(() => {
    const maxStored = pages.reduce(
      (max, p) => Math.max(max, p.pageNumber),
      INITIAL_TOTAL_PAGES
    );
    return Math.max(INITIAL_TOTAL_PAGES, maxStored, activePageNumber);
  }, [pages, activePageNumber]);

  const pageMap = useMemo(() => {
    const map = new Map<number, NotebookPageRecord>();
    for (const p of pages) {
      map.set(p.pageNumber, p);
    }
    return map;
  }, [pages]);

  const writtenPages = useMemo(
    () =>
      pages.filter(
        (p) => p.content.trim().length > 0 || p.title.trim().length > 0
      ),
    [pages]
  );

  const currentPage: NotebookPageRecord = useMemo(() => {
    const found = pageMap.get(activePageNumber);
    if (found) return found;
    return {
      id: `notebook-page-${activePageNumber}`,
      pageNumber: activePageNumber,
      title: "",
      content: "",
      dateLabel: todayISO,
      createdAt: "",
      updatedAt: "",
    };
  }, [pageMap, activePageNumber, todayISO]);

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

    onUpdatePage(activePageNumber, { content: nextValue });

    // Auto-flip to next page when user finishes filling all 16 lines (skip mid-Bangla IME composition)
    if (
      !isComposingRef.current &&
      cursorAtEnd &&
      el.scrollHeight > PAGE_HEIGHT_PX + 4
    ) {
      let splitIdx = nextValue.lastIndexOf("\n");
      if (splitIdx < nextValue.length - 48) {
        const lastSpace = nextValue.lastIndexOf(" ");
        splitIdx =
          lastSpace > nextValue.length - 48 ? lastSpace : nextValue.length - 1;
      }

      if (splitIdx > 0) {
        const stayOnPage = nextValue.slice(0, splitIdx).replace(/[ \t]+$/, "");
        const overflowText = nextValue.slice(splitIdx).replace(/^[ \n]+/, "");

        const nextNum = activePageNumber + 1;
        const existingNext = pageMap.get(nextNum);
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

          {/* 100-Page Index drawer */}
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
            Pages ({writtenPages.length}/{totalPages})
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
          ) : (currentPage.content.trim().length > 0 ||
              currentPage.title.trim().length > 0) &&
            currentPage.updatedAt ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Check className="h-3 w-3 text-accent" />
              Saved {formatSavedTime(currentPage.updatedAt)}
            </span>
          ) : null}
        </div>
      </div>

      {/* Collapsible 100-Page Jump Index */}
      {showIndex && (
        <div className="rounded-xl border border-border bg-surface p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center rounded-md border border-border bg-background/80 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setIndexFilter("all")}
                className={cn(
                  "rounded px-2.5 py-0.5 transition-colors cursor-pointer",
                  indexFilter === "all"
                    ? "bg-accent-soft font-medium text-accent"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                All ({totalPages})
              </button>
              <button
                type="button"
                onClick={() => setIndexFilter("written")}
                className={cn(
                  "rounded px-2.5 py-0.5 transition-colors cursor-pointer",
                  indexFilter === "written"
                    ? "bg-accent-soft font-medium text-accent"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Written ({writtenPages.length})
              </button>
            </div>

            <span className="text-[11px] text-muted-foreground">
              No fixed dates · jump to any page
            </span>
          </div>

          {indexFilter === "written" ? (
            writtenPages.length === 0 ? (
              <p className="py-3 text-center text-xs text-muted-foreground">
                No pages written yet. Start on any page you like.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-60 overflow-y-auto pr-0.5">
                {writtenPages.map((p) => {
                  const snippet =
                    p.title.trim() ||
                    p.content.trim().split("\n")[0]?.slice(0, 42) ||
                    "";
                  const isCurrent = p.pageNumber === activePageNumber;
                  return (
                    <button
                      key={p.pageNumber}
                      type="button"
                      onClick={() => {
                        goToPage(p.pageNumber);
                        setShowIndex(false);
                      }}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer",
                        isCurrent
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-border bg-background/60 text-foreground-secondary hover:border-border-strong"
                      )}
                    >
                      <span className="font-mono text-xs font-medium shrink-0">
                        P.{formatPageNumber(p.pageNumber)}
                      </span>
                      <span className="flex-1 truncate text-xs opacity-85">
                        {snippet}
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10 max-h-60 overflow-y-auto pr-0.5">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                (num) => {
                  const p = pageMap.get(num);
                  const hasContent = Boolean(
                    p &&
                      (p.content.trim().length > 0 ||
                        p.title.trim().length > 0)
                  );
                  const isCurrent = num === activePageNumber;

                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        goToPage(num);
                        setShowIndex(false);
                      }}
                      title={
                        p?.title.trim()
                          ? `Page ${num} · ${p.title.trim()}`
                          : `Page ${num}`
                      }
                      className={cn(
                        "relative flex h-9 items-center justify-center rounded-md border font-mono text-xs transition-colors cursor-pointer",
                        isCurrent
                          ? "border-accent bg-accent text-accent-foreground font-semibold"
                          : hasContent
                          ? "border-accent/45 bg-accent-soft/70 text-accent font-medium hover:border-accent"
                          : "border-border bg-background/50 text-muted-foreground hover:border-border-strong hover:text-foreground"
                      )}
                    >
                      {formatPageNumber(num)}
                      {hasContent && !isCurrent && (
                        <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-accent" />
                      )}
                    </button>
                  );
                }
              )}
            </div>
          )}
        </div>
      )}

      {/* 3D Physical 100-Page Notebook Stage */}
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

                {/* Clean timeless header — no fixed date, just Page XX and optional topic */}
                <header className="relative flex items-baseline justify-between gap-3 border-b border-[var(--paper-border)] pl-8 pr-4 pt-6 pb-3.5 sm:pl-20 sm:pr-10 sm:pt-7 sm:pb-4">
                  <div className="flex flex-1 items-baseline gap-2.5 min-w-0">
                    <span className="font-mono text-xs uppercase tracking-widest opacity-60 shrink-0">
                      Page {formatPageNumber(activePageNumber)}
                    </span>
                    <input
                      type="text"
                      value={currentPage.title}
                      onChange={(e) =>
                        onUpdatePage(activePageNumber, {
                          title: e.target.value,
                        })
                      }
                      placeholder="শিরোনাম বা তারিখ (ইচ্ছামতো, optional)..."
                      aria-label={`Optional heading for Page ${activePageNumber}`}
                      className="flex-1 min-w-0 bg-transparent font-serif text-sm sm:text-[15px] text-[var(--paper-ink)] placeholder:italic placeholder:opacity-40 focus:outline-none"
                    />
                  </div>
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
                    placeholder="যেকোনো দিন যা ইচ্ছা লিখুন — বাংলা বা English..."
                    spellCheck={false}
                    aria-label={`Free notebook diary page ${activePageNumber}`}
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
                      Page {formatPageNumber(prevPage)}
                    </button>
                  ) : (
                    <span />
                  )}

                  <span className="font-mono text-[11px] opacity-70">
                    {formatPageNumber(activePageNumber)} / {totalPages}
                  </span>

                  <button
                    type="button"
                    onClick={() => goToPage(nextPage, true)}
                    className="inline-flex items-center gap-1.5 hover:opacity-100 hover:text-accent transition-colors cursor-pointer"
                  >
                    Page {formatPageNumber(nextPage)}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </footer>

                {/* Clickable folded corner curl to turn to the next page */}
                <button
                  type="button"
                  onClick={() => goToPage(nextPage, true)}
                  aria-label={`Turn to Page ${formatPageNumber(nextPage)}`}
                  title={`Turn to Page ${formatPageNumber(nextPage)}`}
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
