export type PrayerId = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";

export type DayTemporalStatus = "past" | "today" | "upcoming";

export type NoteMode = "paragraph" | "list" | "checkbox";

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
  screenTimeHours: number | null;
  completedTasks: Record<string, boolean>;
  taskNotes: Record<string, string>;
  diaryText: string;
  createdAt: string;
  updatedAt: string;
}

export interface NoteItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface NoteRecord {
  id: string;
  title: string;
  mode: NoteMode;
  content: string;
  items: NoteItem[];
  pinned: boolean;
  reminderAt: string | null;
  reminderSent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotebookPageRecord {
  id: string;
  pageNumber: number; // 1, 2, 3, ...
  title: string;
  content: string;
  dateLabel: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export interface JournalPayload {
  activeCycle: CycleSummary;
  latestCycleId: string;
  cycles: CycleSummary[];
  goals: GoalCategory[];
  entries: Record<number, DailyEntry>;
  notes: NoteRecord[];
  notebookPages: NotebookPageRecord[];
}

export type VaultCategory = "id" | "career" | "personal" | "other";

export interface VaultFileMeta {
  id: string;
  title: string;
  category: VaultCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}
