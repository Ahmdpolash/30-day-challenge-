import { NextRequest, NextResponse } from "next/server";
import { requireUnlockedSession } from "@/lib/server/auth";
import {
  sanitizeISODate,
  upsertDailyEntry,
} from "@/lib/server/journal-service";
import type { PrayerStatus } from "@/types/journal";

export async function PATCH(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      cycleId?: string;
      dayNumber?: number;
      todayISO?: string;
      prayers?: PrayerStatus;
      screenTimeHours?: number | null;
      completedTasks?: Record<string, boolean>;
      taskNotes?: Record<string, string>;
      diaryText?: string;
    };

    if (!body.cycleId || typeof body.dayNumber !== "number") {
      return NextResponse.json(
        { error: "cycleId and dayNumber are required" },
        { status: 400 }
      );
    }

    const saved = await upsertDailyEntry({
      cycleId: body.cycleId,
      dayNumber: body.dayNumber,
      todayISO: sanitizeISODate(body.todayISO),
      prayers: body.prayers ?? {
        fajr: false,
        dhuhr: false,
        asr: false,
        maghrib: false,
        isha: false,
      },
      screenTimeHours: body.screenTimeHours ?? null,
      completedTasks: body.completedTasks ?? {},
      taskNotes: body.taskNotes ?? {},
      diaryText: body.diaryText ?? "",
    });

    return NextResponse.json(saved);
  } catch (error) {
    if (error instanceof Error && error.message === "FUTURE_LOCKED") {
      return NextResponse.json(
        { error: "Future dates are locked until they arrive." },
        { status: 403 }
      );
    }
    console.error("[PATCH /api/journal/entry]", error);
    return NextResponse.json(
      { error: "Failed to save daily entry" },
      { status: 500 }
    );
  }
}

// Also accept POST so navigator.sendBeacon flushes reliably on page unload
export const POST = PATCH;
