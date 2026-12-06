import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  normalizeNoteItems,
  sanitizeNoteMode,
  toNoteRecord,
} from "@/lib/server/journal-service";

export async function GET() {
  try {
    const notes = await prisma.note.findMany({
      orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
    });
    return NextResponse.json(notes.map(toNoteRecord), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[GET /api/notes]", error);
    return NextResponse.json(
      { error: "Failed to load notes" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      title?: string;
      mode?: string;
      content?: string;
      items?: unknown;
      pinned?: boolean;
    };

    const mode = sanitizeNoteMode(body.mode);
    const items = normalizeNoteItems(body.items);

    const created = await prisma.note.create({
      data: {
        title: typeof body.title === "string" ? body.title : "",
        mode,
        content: typeof body.content === "string" ? body.content : "",
        items: items as unknown as Prisma.InputJsonValue,
        pinned: Boolean(body.pinned),
      },
    });

    return NextResponse.json(toNoteRecord(created), { status: 201 });
  } catch (error) {
    console.error("[POST /api/notes]", error);
    return NextResponse.json(
      { error: "Failed to create note" },
      { status: 500 }
    );
  }
}

