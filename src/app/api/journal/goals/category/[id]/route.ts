import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const body = (await request.json()) as { title?: string };
    const title = (body.title ?? "").trim();
    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const updated = await prisma.goalCategory.update({
      where: { id },
      data: { title },
    });

    return NextResponse.json({ id: updated.id, title: updated.title });
  } catch (error) {
    console.error("[PATCH /api/journal/goals/category/[id]]", error);
    return NextResponse.json(
      { error: "Failed to rename category" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const existing = await prisma.goalCategory.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Category not found" }, { status: 404 });
    }
    if (existing.hasPrayers || existing.autoDiaryTask) {
      return NextResponse.json(
        { error: "Core prayer/diary categories cannot be deleted" },
        { status: 400 }
      );
    }

    await prisma.goalCategory.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[DELETE /api/journal/goals/category/[id]]", error);
    return NextResponse.json(
      { error: "Failed to delete category" },
      { status: 500 }
    );
  }
}

