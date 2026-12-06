import { NextRequest, NextResponse } from "next/server";
import { requireUnlockedSession } from "@/lib/server/auth";
import { sendPushToAllDevices } from "@/lib/server/push";

export async function POST(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const result = await sendPushToAllDevices({
      title: "সবর · নোটিফিকেশন চালু হয়েছে",
      body: "আপনার রিমাইন্ডারগুলো এখন থেকে সময়মতো এখানে চলে আসবে।",
      url: "/",
      tag: "sabr-test",
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("[POST /api/push/test]", error);
    return NextResponse.json(
      { error: "Failed to send test notification" },
      { status: 500 }
    );
  }
}

