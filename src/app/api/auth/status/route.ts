import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/server/auth";

export async function GET(request: NextRequest) {
  const session = getSessionFromRequest(request);
  return NextResponse.json(
    {
      unlocked: session.valid,
      expiresAt: session.expiresAt,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

