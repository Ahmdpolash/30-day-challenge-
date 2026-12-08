import { Prisma } from "@prisma/client";
import { DEFAULT_GOALS } from "@/config/goals";
import { addDays, getDateForDayNumber, getTodayISODate } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import type {
  CycleSummary,
  DailyEntry,
  GoalCategory,
  JournalPayload,
  NotebookPageRecord,
  NoteItem,
  NoteMode,
  NoteRecord,
  PrayerStatus,
} from "@/types/journal";

const TOTAL_DAYS_PER_CYCLE = 30;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function withNeonRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const code =
      err instanceof Prisma.PrismaClientKnownRequestError ? err.code : "";
    if (code === "P1001" || code === "P1017" || code === "P2024") {
      await new Promise((r) => setTimeout(r, 350));
      return await fn();
    }
    throw err;
  }
}

export function sanitizeISODate(input: string | null | undefined): string {
  if (input && ISO_DATE_RE.test(input)) {
    return input;
  }
  return getTodayISODate();
}

export function sanitizeScreenTime(input: unknown): number | null {
  if (input === null || input === undefined || input === "") return null;
  const num = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(num) || num < 0) return null;
  const clamped = Math.min(24, Math.round(num * 10) / 10);
  return clamped;
}

export function sanitizeNoteMode(input: unknown): NoteMode {
  if (input === "list" || input === "checkbox" || input === "paragraph") {
    return input;
  }
  return "paragraph";
}

export function normalizeNoteItems(val: Prisma.JsonValue | unknown): NoteItem[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, index) => ({
      id: typeof item.id === "string" && item.id ? item.id : `item_${index}`,
      text: typeof item.text === "string" ? item.text : "",
      checked: Boolean(item.checked),
    }));
}

export function toNoteRecord(n: {
  id: string;
  title: string;
  mode: string;
  content: string;
  items: Prisma.JsonValue;
  pinned: boolean;
  reminderAt: Date | null;
  reminderSent: boolean;
  createdAt: Date;
  updatedAt: Date;
}): NoteRecord {
  return {
    id: n.id,
    title: n.title,
    mode: sanitizeNoteMode(n.mode),
    content: n.content,
    items: normalizeNoteItems(n.items),
    pinned: n.pinned,
    reminderAt: n.reminderAt ? n.reminderAt.toISOString() : null,
    reminderSent: n.reminderSent,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  };
}

export function toNotebookPageRecord(p: {
  id: string;
  pageNumber: number;
  title: string;
  content: string;
  dateLabel: string;
  createdAt: Date;
  updatedAt: Date;
}): NotebookPageRecord {
  return {
    id: p.id,
    pageNumber: p.pageNumber,
    title: p.title,
    content: p.content,
    dateLabel: p.dateLabel,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function toCycleSummary(c: {
  id: string;
  cycleNumber: number;
  startDate: string;
  totalDays: number;
  createdAt: Date;
  updatedAt: Date;
}): CycleSummary {
  return {
    id: c.id,
    cycleNumber: c.cycleNumber,
    startDate: c.startDate,
    endDate: addDays(c.startDate, c.totalDays - 1),
    totalDays: c.totalDays,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function asRecord<T>(val: Prisma.JsonValue): Record<string, T> {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, T>;
  }
  return {};
}

async function seedDefaultGoalsOnce(): Promise<void> {
  const categoriesData = DEFAULT_GOALS.map((cat, i) => ({
    id: cat.id,
    title: cat.title,
    sortOrder: i,
    hasPrayers: Boolean(cat.hasPrayers),
    autoDiaryTask: Boolean(cat.autoDiaryTask),
  }));

  const tasksData = DEFAULT_GOALS.flatMap((cat) =>
    cat.tasks.map((t, idx) => ({
      id: t.id,
      categoryId: cat.id,
      label: t.label,
      sortOrder: idx,
    }))
  );

  await prisma.$transaction([
    prisma.goalCategory.createMany({
      data: categoriesData,
      skipDuplicates: true,
    }),
    prisma.goalTask.createMany({
      data: tasksData,
      skipDuplicates: true,
    }),
  ]);
}

async function createNextCycleSafe(cycleNumber: number, startDate: string) {
  try {
    return await prisma.cycle.create({
      data: {
        cycleNumber,
        startDate,
        totalDays: TOTAL_DAYS_PER_CYCLE,
      },
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return await prisma.cycle.findFirstOrThrow({
        orderBy: { cycleNumber: "desc" },
      });
    }
    throw err;
  }
}

/**
 * Parallelized fast loader: fetches cycles, goals, and notes in one batch,
 * auto-initializing defaults or rolling over to Cycle N+1 only when needed.
 */
export async function getJournalPayload(
  todayISO: string,
  requestedCycleId?: string | null
): Promise<JournalPayload> {
  const [initialCycles, initialGoals, dbNotes, dbNotebookPages] =
    await withNeonRetry(() =>
      prisma.$transaction([
        prisma.cycle.findMany({ orderBy: { cycleNumber: "asc" } }),
        prisma.goalCategory.findMany({
          orderBy: { sortOrder: "asc" },
          include: { tasks: { orderBy: { sortOrder: "asc" } } },
        }),
        prisma.note.findMany({
          orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
        }),
        prisma.notebookPage.findMany({
          orderBy: { pageNumber: "asc" },
        }),
      ])
    );

  let allCycles = initialCycles;
  let dbGoals = initialGoals;

  // Initialize default goals only on very first boot
  if (dbGoals.length === 0) {
    await seedDefaultGoalsOnce();
    dbGoals = await prisma.goalCategory.findMany({
      orderBy: { sortOrder: "asc" },
      include: { tasks: { orderBy: { sortOrder: "asc" } } },
    });
  }

  // Ensure Cycle 1 exists, or automatically roll over to Cycle N+1 after Day 30 ends
  if (allCycles.length === 0) {
    const created = await createNextCycleSafe(1, todayISO);
    allCycles = [created];
  } else {
    const latest = allCycles[allCycles.length - 1];
    const latestEnd = addDays(latest.startDate, latest.totalDays - 1);
    if (todayISO > latestEnd) {
      const nextCycle = await createNextCycleSafe(
        latest.cycleNumber + 1,
        todayISO
      );
      allCycles = [...allCycles, nextCycle];
    }
  }

  const latestCycle = allCycles[allCycles.length - 1];
  const selectedCycle =
    (requestedCycleId
      ? allCycles.find((c) => c.id === requestedCycleId)
      : null) ?? latestCycle;

  const dbEntries = await prisma.dailyEntry.findMany({
    where: { cycleId: selectedCycle.id },
  });

  const dbEntryByDay = new Map(dbEntries.map((e) => [e.dayNumber, e]));
  const entries: Record<number, DailyEntry> = {};

  for (let day = 1; day <= selectedCycle.totalDays; day++) {
    const date = getDateForDayNumber(selectedCycle.startDate, day);
    const saved = dbEntryByDay.get(day);

    if (saved) {
      entries[day] = {
        id: saved.id,
        cycleId: selectedCycle.id,
        dayNumber: day,
        date,
        prayers: {
          fajr: saved.fajr,
          dhuhr: saved.dhuhr,
          asr: saved.asr,
          maghrib: saved.maghrib,
          isha: saved.isha,
        },
        screenTimeHours: saved.screenTimeHours ?? null,
        completedTasks: asRecord<boolean>(saved.completedTasks),
        taskNotes: asRecord<string>(saved.taskNotes),
        diaryText: saved.diaryText,
        createdAt: saved.createdAt.toISOString(),
        updatedAt: saved.updatedAt.toISOString(),
      };
    } else {
      entries[day] = {
        id: `${selectedCycle.id}-day-${day}`,
        cycleId: selectedCycle.id,
        dayNumber: day,
        date,
        prayers: {
          fajr: false,
          dhuhr: false,
          asr: false,
          maghrib: false,
          isha: false,
        },
        screenTimeHours: null,
        completedTasks: {},
        taskNotes: {},
        diaryText: "",
        createdAt: selectedCycle.createdAt.toISOString(),
        updatedAt: selectedCycle.createdAt.toISOString(),
      };
    }
  }

  const goals: GoalCategory[] = dbGoals.map((g) => ({
    id: g.id,
    title: g.title,
    hasPrayers: g.hasPrayers,
    autoDiaryTask: g.autoDiaryTask,
    tasks: g.tasks.map((t) => ({ id: t.id, label: t.label })),
  }));

  const notebookPages: NotebookPageRecord[] =
    dbNotebookPages.length > 0
      ? dbNotebookPages.map(toNotebookPageRecord)
      : [
          {
            id: "notebook-page-1",
            pageNumber: 1,
            title: "",
            content: "",
            dateLabel: todayISO,
            createdAt: selectedCycle.createdAt.toISOString(),
            updatedAt: selectedCycle.createdAt.toISOString(),
          },
        ];

  return {
    activeCycle: toCycleSummary(selectedCycle),
    latestCycleId: latestCycle.id,
    cycles: allCycles.map(toCycleSummary),
    goals,
    entries,
    notes: dbNotes.map(toNoteRecord),
    notebookPages,
  };
}

export interface UpsertEntryInput {
  cycleId: string;
  dayNumber: number;
  todayISO: string;
  prayers: PrayerStatus;
  screenTimeHours?: number | null;
  completedTasks: Record<string, boolean>;
  taskNotes: Record<string, string>;
  diaryText: string;
}

export async function upsertDailyEntry(
  input: UpsertEntryInput
): Promise<DailyEntry> {
  const cycle = await prisma.cycle.findUnique({
    where: { id: input.cycleId },
  });

  if (!cycle) {
    throw new Error("Cycle not found");
  }

  if (
    !Number.isInteger(input.dayNumber) ||
    input.dayNumber < 1 ||
    input.dayNumber > cycle.totalDays
  ) {
    throw new Error("Invalid dayNumber");
  }

  const date = getDateForDayNumber(cycle.startDate, input.dayNumber);
  if (date > input.todayISO) {
    throw new Error("FUTURE_LOCKED");
  }

  const screenTimeHours = sanitizeScreenTime(input.screenTimeHours);

  const saved = await prisma.dailyEntry.upsert({
    where: {
      cycleId_dayNumber: {
        cycleId: cycle.id,
        dayNumber: input.dayNumber,
      },
    },
    create: {
      cycleId: cycle.id,
      dayNumber: input.dayNumber,
      date,
      fajr: Boolean(input.prayers.fajr),
      dhuhr: Boolean(input.prayers.dhuhr),
      asr: Boolean(input.prayers.asr),
      maghrib: Boolean(input.prayers.maghrib),
      isha: Boolean(input.prayers.isha),
      screenTimeHours,
      completedTasks: input.completedTasks,
      taskNotes: input.taskNotes,
      diaryText: input.diaryText,
    },
    update: {
      date,
      fajr: Boolean(input.prayers.fajr),
      dhuhr: Boolean(input.prayers.dhuhr),
      asr: Boolean(input.prayers.asr),
      maghrib: Boolean(input.prayers.maghrib),
      isha: Boolean(input.prayers.isha),
      screenTimeHours,
      completedTasks: input.completedTasks,
      taskNotes: input.taskNotes,
      diaryText: input.diaryText,
    },
  });

  return {
    id: saved.id,
    cycleId: saved.cycleId,
    dayNumber: saved.dayNumber,
    date: saved.date,
    prayers: {
      fajr: saved.fajr,
      dhuhr: saved.dhuhr,
      asr: saved.asr,
      maghrib: saved.maghrib,
      isha: saved.isha,
    },
    screenTimeHours: saved.screenTimeHours ?? null,
    completedTasks: asRecord<boolean>(saved.completedTasks),
    taskNotes: asRecord<string>(saved.taskNotes),
    diaryText: saved.diaryText,
    createdAt: saved.createdAt.toISOString(),
    updatedAt: saved.updatedAt.toISOString(),
  };
}
