import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";

export async function POST(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as { title?: string };
    const title = (body.title ?? "").trim();
    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const last = await prisma.goalCategory.findFirst({
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });

    const created = await prisma.goalCategory.create({
      data: {
        title,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
      include: { tasks: true },
    });

    return NextResponse.json(
      {
        id: created.id,
        title: created.title,
        hasPrayers: created.hasPrayers,
        autoDiaryTask: created.autoDiaryTask,
        tasks: [],
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/journal/goals/category]", error);
    return NextResponse.json(
      { error: "Failed to create category" },
      { status: 500 }
    );
  }
}

