import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";

export async function PATCH(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as { nightlyEnabled?: boolean };
    if (typeof body.nightlyEnabled !== "boolean") {
      return NextResponse.json(
        { error: "nightlyEnabled boolean required" },
        { status: 400 }
      );
    }

    const updated = await prisma.notificationSettings.upsert({
      where: { id: "default" },
      create: { id: "default", nightlyEnabled: body.nightlyEnabled },
      update: { nightlyEnabled: body.nightlyEnabled },
    });

    return NextResponse.json({
      nightlyEnabled: updated.nightlyEnabled,
    });
  } catch (error) {
    console.error("[PATCH /api/push/settings]", error);
    return NextResponse.json(
      { error: "Failed to update notification settings" },
      { status: 500 }
    );
  }
}

