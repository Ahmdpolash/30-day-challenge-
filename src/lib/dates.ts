import type { DayTemporalStatus } from "@/types/journal";

/**
 * Formats a Date in the user's local timezone as YYYY-MM-DD.
 */
export function toLocalISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTodayISODate(): string {
  return toLocalISODate(new Date());
}

/**
 * Parses a YYYY-MM-DD string into a local Date at noon to avoid DST edge cases.
 */
export function parseISODate(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/**
 * Returns a new YYYY-MM-DD string shifted by `days` calendar days.
 */
export function addDays(isoDate: string, days: number): string {
  const date = parseISODate(isoDate);
  date.setDate(date.getDate() + days);
  return toLocalISODate(date);
}

/**
 * Difference in whole calendar days: (isoB - isoA).
 */
export function diffDays(isoA: string, isoB: string): number {
  const a = parseISODate(isoA);
  const b = parseISODate(isoB);
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

/**
 * Computes the calendar date (YYYY-MM-DD) for a 1-based challenge dayNumber.
 */
export function getDateForDayNumber(startDate: string, dayNumber: number): string {
  return addDays(startDate, dayNumber - 1);
}

/**
 * Returns the current challenge day number based on today's local date.
 * Returns null if today is before startDate, or clamped/raw via helper.
 */
export function getCurrentDayNumber(
  startDate: string,
  totalDays: number,
  todayISO: string = getTodayISODate()
): number {
  const raw = diffDays(startDate, todayISO) + 1;
  if (raw < 1) return 1;
  if (raw > totalDays) return totalDays;
  return raw;
}

export function getRawCurrentDayOffset(
  startDate: string,
  todayISO: string = getTodayISODate()
): number {
  return diffDays(startDate, todayISO) + 1;
}

export function getDayTemporalStatus(
  entryDate: string,
  todayISO: string = getTodayISODate()
): DayTemporalStatus {
  if (entryDate === todayISO) return "today";
  return entryDate < todayISO ? "past" : "upcoming";
}

export function formatDayNumber(dayNumber: number): string {
  return String(dayNumber).padStart(2, "0");
}

export function formatFullDate(isoDate: string): string {
  const date = parseISODate(isoDate);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatMonthDay(isoDate: string): string {
  const date = parseISODate(isoDate);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
  }).format(date);
}

export function formatShortDate(isoDate: string): string {
  const date = parseISODate(isoDate);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatWeekdayShort(isoDate: string): string {
  const date = parseISODate(isoDate);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
  }).format(date);
}

export function formatWeekdayLong(isoDate: string): string {
  const date = parseISODate(isoDate);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
  }).format(date);
}

export function formatSavedTime(isoTimestamp: string): string {
  try {
    const d = new Date(isoTimestamp);
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  } catch {
    return "";
  }
}

