import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUnlockedSession } from "@/lib/server/auth";
import type { VaultCategory, VaultFileMeta } from "@/types/journal";

const MAX_FILE_BYTES = Math.floor(3.8 * 1024 * 1024); // 3.8 MB (safely under Vercel 4.5 MB limit)

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

function sanitizeCategory(input: unknown): VaultCategory {
  if (
    input === "id" ||
    input === "career" ||
    input === "personal" ||
    input === "other"
  ) {
    return input;
  }
  return "id";
}

function toMeta(row: {
  id: string;
  title: string;
  category: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
  updatedAt: Date;
}): VaultFileMeta {
  return {
    id: row.id,
    title: row.title,
    category: sanitizeCategory(row.category),
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function GET(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const rows = await prisma.vaultFile.findMany({
      orderBy: { createdAt: "desc" },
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

    return NextResponse.json(rows.map(toMeta), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[GET /api/vault]", error);
    return NextResponse.json(
      { error: "Failed to load documents" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const denied = requireUnlockedSession(request);
  if (denied) return denied;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawTitle = formData.get("title");
    const rawCategory = formData.get("category");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "File is required" }, { status: 400 });
    }

    const mimeType =
      file.type === "image/jpg" ? "image/jpeg" : file.type.toLowerCase();

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        { error: "Only PDF, JPG, PNG, and WEBP files are supported." },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File must be smaller than 3.8 MB." },
        { status: 413 }
      );
    }

    const safeFileName = (file.name || "document").slice(0, 140);
    const defaultTitle = safeFileName.replace(/\.[^/.]+$/, "");
    const title =
      typeof rawTitle === "string" && rawTitle.trim().length > 0
        ? rawTitle.trim().slice(0, 120)
        : defaultTitle || "Document";
    const category = sanitizeCategory(
      typeof rawCategory === "string" ? rawCategory : "id"
    );

    const bytes = new Uint8Array(await file.arrayBuffer());

    const created = await prisma.vaultFile.create({
      data: {
        title,
        category,
        fileName: safeFileName,
        mimeType,
        sizeBytes: bytes.byteLength,
        data: bytes,
      },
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

    return NextResponse.json(toMeta(created), { status: 201 });
  } catch (error) {
    console.error("[POST /api/vault]", error);
    return NextResponse.json(
      { error: "Failed to upload document" },
      { status: 500 }
    );
  }
}

