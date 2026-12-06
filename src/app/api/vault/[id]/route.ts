import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  const { id } = await context.params;
  const download = request.nextUrl.searchParams.get("download") === "1";

  try {
    const file = await prisma.vaultFile.findUnique({
      where: { id },
    });

    if (!file) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 });
    }

    const encodedName = encodeURIComponent(file.fileName);
    const asciiFallback = file.fileName.replace(/[^\x20-\x7E]/g, "_");
    const disposition = download ? "attachment" : "inline";

    return new NextResponse(Buffer.from(file.data), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(file.sizeBytes),
        "Content-Disposition": `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[GET /api/vault/[id]]", error);
    return NextResponse.json(
      { error: "Failed to fetch document" },
      { status: 500 }
    );
  }
}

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
      category?: string;
    };

    const updateData: { title?: string; category?: string } = {};
    if (typeof body.title === "string" && body.title.trim()) {
      updateData.title = body.title.trim().slice(0, 120);
    }
    if (
      body.category === "id" ||
      body.category === "career" ||
      body.category === "personal" ||
      body.category === "other"
    ) {
      updateData.category = body.category;
    }

    const updated = await prisma.vaultFile.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        title: true,
        category: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error("[PATCH /api/vault/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update document" },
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

  const { id } = await context.params;
  try {
    await prisma.vaultFile.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[DELETE /api/vault/[id]]", error);
    return NextResponse.json(
      { error: "Failed to delete document" },
      { status: 500 }
    );
  }
}

