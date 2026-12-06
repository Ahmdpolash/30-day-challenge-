import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendPushToAllDevices } from "@/lib/server/push";
import { normalizeNoteItems } from "@/lib/server/journal-service";
import { diffDays } from "@/lib/dates";

function getLocalDateAndHour(now: Date, offsetMinutes: number): {
  isoDate: string;
  hour: number;
} {
  const shifted = new Date(now.getTime() + offsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return {
    isoDate: `${y}-${m}-${d}`,
    hour: shifted.getUTCHours(),
  };
}

function isAuthorizedCron(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return true;

  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader === `Bearer ${expected}`) return true;

  const querySecret = request.nextUrl.searchParams.get("secret");
  if (querySecret === expected) return true;

  return false;
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();

  try {
    const summary = {
      checkedAt: now.toISOString(),
      dueNotesSent: 0,
      nightlySent: false,
      nightlyReason: "skipped",
    };

    // 1. Fire ONLY due note reminders where user explicitly turned reminder ON
    const dueNotes = await prisma.note.findMany({
      where: {
        reminderAt: { lte: now },
        reminderSent: false,
      },
      orderBy: { reminderAt: "asc" },
    });

    for (const note of dueNotes) {
      const items = normalizeNoteItems(note.items);
      const bodyPreview =
        note.mode === "paragraph"
          ? note.content.trim().slice(0, 120)
          : items
              .filter((i) => i.text.trim().length > 0 && !i.checked)
              .slice(0, 3)
              .map((i) => `• ${i.text.trim()}`)
              .join(" ");

      const res = await sendPushToAllDevices({
        title: note.title.trim()
          ? `Sabr Reminder · ${note.title.trim()}`
          : "Sabr · Note Reminder",
        body: bodyPreview || "Open your note in Sabr.",
        url: "/?tab=notes",
        tag: `sabr-note-${note.id}`,
      });

      if (res.sent > 0) {
        await prisma.note.update({
          where: { id: note.id },
          data: { reminderSent: true },
        });
        summary.dueNotesSent += 1;
      }
    }

    // 2. Smart Nightly Check-in Reminder (9:00 PM - 11:59 PM BD Time UTC+6)
    const settings = await prisma.notificationSettings.upsert({
      where: { id: "default" },
      create: { id: "default", nightlyEnabled: true },
      update: {},
    });

    if (settings.nightlyEnabled) {
      const { isoDate: todayLocal, hour } = getLocalDateAndHour(
        now,
        settings.timezoneOffsetMin
      );

      if (hour >= settings.nightlyStartHour && hour <= settings.nightlyEndHour) {
        // Two gentle slots: first slot 21:00-22:59 (after Isha), final slot 23:00-23:59 (before midnight)
        const currentSlot = hour >= 23 ? 23 : 21;
        const alreadySentThisSlot =
          settings.lastNightlySentDate === todayLocal &&
          settings.lastNightlySentHour !== null &&
          settings.lastNightlySentHour >= currentSlot;

        if (!alreadySentThisSlot) {
          const latestCycle = await prisma.cycle.findFirst({
            orderBy: { cycleNumber: "desc" },
          });

          let needsReminder = true;

          if (latestCycle) {
            const dayNumber = diffDays(latestCycle.startDate, todayLocal) + 1;
            if (dayNumber >= 1 && dayNumber <= latestCycle.totalDays) {
              const entry = await prisma.dailyEntry.findUnique({
                where: {
                  cycleId_dayNumber: {
                    cycleId: latestCycle.id,
                    dayNumber,
                  },
                },
              });

              if (entry) {
                const prayersDone = [
                  entry.fajr,
                  entry.dhuhr,
                  entry.asr,
                  entry.maghrib,
                  entry.isha,
                ].filter(Boolean).length;
                const tasksObj =
                  entry.completedTasks &&
                  typeof entry.completedTasks === "object" &&
                  !Array.isArray(entry.completedTasks)
                    ? (entry.completedTasks as Record<string, boolean>)
                    : {};
                const tasksDone = Object.values(tasksObj).filter(Boolean).length;
                const hasDiary = entry.diaryText.trim().length > 0;

                // Consider updated if user wrote in diary OR logged at least 4 prayers/tasks today
                if (hasDiary || prayersDone + tasksDone >= 4) {
                  needsReminder = false;
                  summary.nightlyReason = "already_updated_today";
                }
              }
            }
          }

          if (needsReminder) {
            const isFinalNudge = currentSlot === 23;
            const res = await sendPushToAllDevices({
              title: "Sabr · صبر",
              body: isFinalNudge
                ? "Before 12:00 AM — take a quiet minute to log today's goals & diary."
                : "Esha time has passed — you haven't logged today's daily update yet.",
              url: "/",
              tag: `sabr-nightly-${todayLocal}`,
            });

            if (res.sent > 0) {
              await prisma.notificationSettings.update({
                where: { id: "default" },
                data: {
                  lastNightlySentDate: todayLocal,
                  lastNightlySentHour: currentSlot,
                },
              });
              summary.nightlySent = true;
              summary.nightlyReason =
                isFinalNudge ? "sent_final_nudge" : "sent_after_isha";
            } else {
              summary.nightlyReason = "no_subscribed_devices";
            }
          }
        } else {
          summary.nightlyReason = "already_sent_this_slot";
        }
      } else {
        summary.nightlyReason = `outside_window_hour_${hour}`;
      }
    } else {
      summary.nightlyReason = "nightly_disabled";
    }

    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[GET /api/cron/reminders]", error);
    return NextResponse.json(
      { error: "Reminder cron check failed" },
      { status: 500 }
    );
  }
}

export const POST = GET;

