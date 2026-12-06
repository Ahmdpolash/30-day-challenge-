import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";
import { isWebPushConfigured } from "@/lib/server/push";

export async function GET(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const [count, settings] = await prisma.$transaction([
      prisma.pushSubscription.count(),
      prisma.notificationSettings.findUnique({ where: { id: "default" } }),
    ]);

    return NextResponse.json(
      {
        configured: isWebPushConfigured(),
        publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null,
        subscribedCount: count,
        nightlyEnabled: settings?.nightlyEnabled ?? true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[GET /api/push/subscribe]", error);
    return NextResponse.json(
      { error: "Failed to read notification settings" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
    };

    const endpoint = body.endpoint?.trim() ?? "";
    const p256dh = body.keys?.p256dh?.trim() ?? "";
    const auth = body.keys?.auth?.trim() ?? "";

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { error: "Valid push subscription keys are required" },
        { status: 400 }
      );
    }

    const userAgent = request.headers.get("user-agent") ?? "";

    await prisma.$transaction([
      prisma.pushSubscription.upsert({
        where: { endpoint },
        create: { endpoint, p256dh, auth, userAgent },
        update: { p256dh, auth, userAgent },
      }),
      prisma.notificationSettings.upsert({
        where: { id: "default" },
        create: { id: "default", nightlyEnabled: true },
        update: {},
      }),
    ]);

    const subscribedCount = await prisma.pushSubscription.count();
    return NextResponse.json({ ok: true, subscribedCount });
  } catch (error) {
    console.error("[POST /api/push/subscribe]", error);
    return NextResponse.json(
      { error: "Failed to save push subscription" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      endpoint?: string;
    };
    if (body.endpoint) {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: body.endpoint },
      });
    }
    const subscribedCount = await prisma.pushSubscription.count();
    return NextResponse.json({ ok: true, subscribedCount });
  } catch (error) {
    console.error("[DELETE /api/push/subscribe]", error);
    return NextResponse.json(
      { error: "Failed to unsubscribe device" },
      { status: 500 }
    );
  }
}

