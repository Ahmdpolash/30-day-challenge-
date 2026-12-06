import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";

export async function POST(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      categoryId?: string;
      label?: string;
    };
    const categoryId = body.categoryId ?? "";
    const label = (body.label ?? "").trim();

    if (!categoryId || !label) {
      return NextResponse.json(
        { error: "categoryId and label are required" },
        { status: 400 }
      );
    }

    const last = await prisma.goalTask.findFirst({
      where: { categoryId },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });

    const created = await prisma.goalTask.create({
      data: {
        categoryId,
        label,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });

    return NextResponse.json(
      { id: created.id, label: created.label, categoryId: created.categoryId },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/journal/goals/task]", error);
    return NextResponse.json(
      { error: "Failed to create task" },
      { status: 500 }
    );
  }
}

