import { Prisma } from "@prisma/client";
import { DEFAULT_GOALS } from "@/config/goals";
import { addDays, getDateForDayNumber, getTodayISODate } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import type {
  CycleSummary,
  DailyEntry,
  GoalCategory,
  JournalPayload,
  PrayerStatus,
} from "@/types/journal";

const TOTAL_DAYS_PER_CYCLE = 30;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function sanitizeISODate(input: string | null | undefined): string {
  if (input && ISO_DATE_RE.test(input)) {
    return input;
  }
  return getTodayISODate();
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

/**
 * Populates the user's initial 9 goal categories into PostgreSQL once
 * when the database is brand new. Never overwrites user edits afterwards.
 */
export async function ensureGoalsInitialized(): Promise<void> {
  const count = await prisma.goalCategory.count();
  if (count > 0) return;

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

/**
 * Ensures an active 30-day cycle exists for `todayISO`.
 * - If no cycle exists yet -> creates Cycle 1 starting on `todayISO`.
 * - If the latest cycle has finished (`todayISO > endDate`) -> automatically
 *   archives it in place and creates Cycle N+1 starting fresh on `todayISO`.
 */
export async function ensureActiveCycle(todayISO: string) {
  const latest = await prisma.cycle.findFirst({
    orderBy: { cycleNumber: "desc" },
  });

  if (!latest) {
    try {
      return await prisma.cycle.create({
        data: {
          cycleNumber: 1,
          startDate: todayISO,
          totalDays: TOTAL_DAYS_PER_CYCLE,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        return (await prisma.cycle.findFirstOrThrow({
          orderBy: { cycleNumber: "desc" },
        }));
      }
      throw err;
    }
  }

  const latestEndDate = addDays(latest.startDate, latest.totalDays - 1);
  if (todayISO > latestEndDate) {
    try {
      return await prisma.cycle.create({
        data: {
          cycleNumber: latest.cycleNumber + 1,
          startDate: todayISO,
          totalDays: TOTAL_DAYS_PER_CYCLE,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        return (await prisma.cycle.findFirstOrThrow({
          orderBy: { cycleNumber: "desc" },
        }));
      }
      throw err;
    }
  }

  return latest;
}

export async function getJournalPayload(
  todayISO: string,
  requestedCycleId?: string | null
): Promise<JournalPayload> {
  await ensureGoalsInitialized();
  const latestCycle = await ensureActiveCycle(todayISO);

  const [allCycles, dbGoals] = await Promise.all([
    prisma.cycle.findMany({ orderBy: { cycleNumber: "asc" } }),
    prisma.goalCategory.findMany({
      orderBy: { sortOrder: "asc" },
      include: {
        tasks: { orderBy: { sortOrder: "asc" } },
      },
    }),
  ]);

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

  return {
    activeCycle: toCycleSummary(selectedCycle),
    latestCycleId: latestCycle.id,
    cycles: allCycles.map(toCycleSummary),
    goals,
    entries,
  };
}

export interface UpsertEntryInput {
  cycleId: string;
  dayNumber: number;
  todayISO: string;
  prayers: PrayerStatus;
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
    completedTasks: asRecord<boolean>(saved.completedTasks),
    taskNotes: asRecord<string>(saved.taskNotes),
    diaryText: saved.diaryText,
    createdAt: saved.createdAt.toISOString(),
    updatedAt: saved.updatedAt.toISOString(),
  };
}

