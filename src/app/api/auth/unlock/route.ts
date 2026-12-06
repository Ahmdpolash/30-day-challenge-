import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  clearFailedAttempts,
  recordFailedAttempt,
  setSessionCookie,
  verifyPinAgainstDatabase,
} from "@/lib/server/auth";

export async function POST(request: NextRequest) {
  const clientKey =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

  const waitSeconds = checkRateLimit(clientKey);
  if (waitSeconds !== null) {
    return NextResponse.json(
      {
        error: `Too many attempts. Try again in ${waitSeconds}s.`,
        retryAfter: waitSeconds,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const body = (await request.json()) as { pin?: string };
    const pin = typeof body.pin === "string" ? body.pin.trim() : "";

    if (!/^\d{4}$/.test(pin)) {
      return NextResponse.json(
        { error: "Enter a 4-digit PIN." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const result = await verifyPinAgainstDatabase(pin);
    if (!result.ok) {
      recordFailedAttempt(clientKey);
      return NextResponse.json(
        { error: "Incorrect PIN." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    clearFailedAttempts(clientKey);
    const expiresAt = Date.now() + Math.round(result.sessionHours * 3600 * 1000);

    const response = NextResponse.json(
      {
        unlocked: true,
        expiresAt,
        sessionHours: result.sessionHours,
        offlineSalt: result.offlineSalt,
        offlineHash: result.offlineHash,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    setSessionCookie(response, expiresAt);
    return response;
  } catch (error) {
    console.error("[POST /api/auth/unlock]", error);
    return NextResponse.json(
      { error: "Unable to verify PIN right now." },
      { status: 500 }
    );
  }
}

