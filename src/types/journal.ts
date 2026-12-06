export type PrayerId = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";

export type DayTemporalStatus = "past" | "today" | "upcoming";

export interface PrayerStatus {
  fajr: boolean;
  dhuhr: boolean;
  asr: boolean;
  maghrib: boolean;
  isha: boolean;
}

export interface GoalTaskItem {
  id: string;
  label: string;
}

export interface GoalCategory {
  id: string;
  title: string;
  hasPrayers?: boolean;
  autoDiaryTask?: boolean;
  tasks: GoalTaskItem[];
}

export interface CycleSummary {
  id: string;
  cycleNumber: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  totalDays: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyEntry {
  id: string;
  cycleId: string;
  dayNumber: number; // 1..30
  date: string; // YYYY-MM-DD
  prayers: PrayerStatus;
  completedTasks: Record<string, boolean>;
  taskNotes: Record<string, string>;
  diaryText: string;
  createdAt: string;
  updatedAt: string;
}

export interface JournalPayload {
  activeCycle: CycleSummary;
  latestCycleId: string;
  cycles: CycleSummary[];
  goals: GoalCategory[];
  entries: Record<number, DailyEntry>;
}
