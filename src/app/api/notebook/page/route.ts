import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";
import { sanitizeISODate, toNotebookPageRecord } from "@/lib/server/journal-service";

export async function PATCH(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      pageNumber?: number;
      title?: string;
      content?: string;
      dateLabel?: string;
    };

    const pageNumber = Number(body.pageNumber);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 10000) {
      return NextResponse.json(
        { error: "Valid pageNumber is required" },
        { status: 400 }
      );
    }

    const title = typeof body.title === "string" ? body.title.slice(0, 140) : "";
    const content = typeof body.content === "string" ? body.content : "";
    const dateLabel = body.dateLabel ? sanitizeISODate(body.dateLabel) : "";

    const saved = await prisma.notebookPage.upsert({
      where: { pageNumber },
      create: {
        pageNumber,
        title,
        content,
        dateLabel,
      },
      update: {
        title,
        content,
        ...(dateLabel ? { dateLabel } : {}),
      },
    });

    return NextResponse.json(toNotebookPageRecord(saved));
  } catch (error) {
    console.error("[PATCH /api/notebook/page]", error);
    return NextResponse.json(
      { error: "Failed to save diary page" },
      { status: 500 }
    );
  }
}

// Accept POST for navigator.sendBeacon unload flush
export const POST = PATCH;

