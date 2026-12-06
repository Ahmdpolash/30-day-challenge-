import { NextRequest, NextResponse } from "next/server";
import {
  getJournalPayload,
  sanitizeISODate,
} from "@/lib/server/journal-service";

export async function GET(request: NextRequest) {
  const todayParam = request.nextUrl.searchParams.get("today");
  const cycleId = request.nextUrl.searchParams.get("cycleId");

  try {
    const todayISO = sanitizeISODate(todayParam);
    const payload = await getJournalPayload(todayISO, cycleId);

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[GET /api/journal]", error);
    return NextResponse.json(
      { error: "Failed to load journal data" },
      { status: 500 }
    );
  }
}

