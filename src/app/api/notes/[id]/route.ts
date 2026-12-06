import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";
import {
  normalizeNoteItems,
  sanitizeNoteMode,
  toNoteRecord,
} from "@/lib/server/journal-service";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  const { id } = await context.params;
  try {
    const body = (await request.json()) as {
      title?: string;
      mode?: string;
      content?: string;
      items?: unknown;
      pinned?: boolean;
      reminderAt?: string | null;
    };

    const updateData: Prisma.NoteUpdateInput = {};
    if (typeof body.title === "string") updateData.title = body.title;
    if (body.mode !== undefined) updateData.mode = sanitizeNoteMode(body.mode);
    if (typeof body.content === "string") updateData.content = body.content;
    if (body.items !== undefined) {
      updateData.items = normalizeNoteItems(
        body.items
      ) as unknown as Prisma.InputJsonValue;
    }
    if (typeof body.pinned === "boolean") updateData.pinned = body.pinned;
    if (body.reminderAt !== undefined) {
      if (body.reminderAt === null || body.reminderAt === "") {
        updateData.reminderAt = null;
        updateData.reminderSent = false;
      } else if (
        typeof body.reminderAt === "string" &&
        !Number.isNaN(Date.parse(body.reminderAt))
      ) {
        updateData.reminderAt = new Date(body.reminderAt);
        updateData.reminderSent = false;
      }
    }

    const updated = await prisma.note.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json(toNoteRecord(updated));
  } catch (error) {
    console.error("[PATCH /api/notes/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update note" },
      { status: 500 }
    );
  }
}

// Support sendBeacon flush on page unload
export const POST = PATCH;

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  const { id } = await context.params;
  try {
    await prisma.note.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[DELETE /api/notes/[id]]", error);
    return NextResponse.json(
      { error: "Failed to delete note" },
      { status: 500 }
    );
  }
}

