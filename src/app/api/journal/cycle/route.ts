import { NextRequest, NextResponse } from "next/server";
import { getDateForDayNumber } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";
import {
  getJournalPayload,
  sanitizeISODate,
} from "@/lib/server/journal-service";

export async function PATCH(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      cycleId?: string;
      startDate?: string;
      todayISO?: string;
    };

    if (!body.cycleId || !body.startDate) {
      return NextResponse.json(
        { error: "cycleId and startDate are required" },
        { status: 400 }
      );
    }

    const todayISO = sanitizeISODate(body.todayISO);
    const nextStartDate = sanitizeISODate(body.startDate);
    const safeStartDate = nextStartDate > todayISO ? todayISO : nextStartDate;

    const existingEntries = await prisma.dailyEntry.findMany({
      where: { cycleId: body.cycleId },
      select: { id: true, dayNumber: true },
    });

    await prisma.$transaction([
      prisma.cycle.update({
        where: { id: body.cycleId },
        data: { startDate: safeStartDate },
      }),
      ...existingEntries.map((entry) =>
        prisma.dailyEntry.update({
          where: { id: entry.id },
          data: { date: getDateForDayNumber(safeStartDate, entry.dayNumber) },
        })
      ),
    ]);

    const payload = await getJournalPayload(todayISO, body.cycleId);
    return NextResponse.json(payload);
  } catch (error) {
    console.error("[PATCH /api/journal/cycle]", error);
    return NextResponse.json(
      { error: "Failed to update cycle start date" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as { todayISO?: string };
    const todayISO = sanitizeISODate(body.todayISO);

    const latest = await prisma.cycle.findFirst({
      orderBy: { cycleNumber: "desc" },
    });

    const created = await prisma.cycle.create({
      data: {
        cycleNumber: (latest?.cycleNumber ?? 0) + 1,
        startDate: todayISO,
        totalDays: 30,
      },
    });

    const payload = await getJournalPayload(todayISO, created.id);
    return NextResponse.json(payload, { status: 201 });
  } catch (error) {
    console.error("[POST /api/journal/cycle]", error);
    return NextResponse.json(
      { error: "Failed to start new cycle" },
      { status: 500 }
    );
  }
}

