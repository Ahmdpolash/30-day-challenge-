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
    const body = (await request.json()) as { label?: string };
    const label = (body.label ?? "").trim();
    if (!label) {
      return NextResponse.json({ error: "Label is required" }, { status: 400 });
    }

    const updated = await prisma.goalTask.update({
      where: { id },
      data: { label },
    });

    return NextResponse.json({ id: updated.id, label: updated.label });
  } catch (error) {
    console.error("[PATCH /api/journal/goals/task/[id]]", error);
    return NextResponse.json(
      { error: "Failed to rename task" },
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
    await prisma.goalTask.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[DELETE /api/journal/goals/task/[id]]", error);
    return NextResponse.json(
      { error: "Failed to delete task" },
      { status: 500 }
    );
  }
}

