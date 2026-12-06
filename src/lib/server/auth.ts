import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE_NAME = "sabr_session";
export const DEFAULT_SESSION_HOURS = 2.5; // 2 hours 30 minutes

const RATE_LIMIT_WINDOW_MS = 30_000;
const RATE_LIMIT_MAX_FAILURES = 5;

const failedAttemptsByKey = new Map<
  string,
  { count: number; lockedUntil: number }
>();

function getSigningSecret(): string {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    return process.env.AUTH_SECRET;
  }
  const fallbackBase = process.env.DATABASE_URL ?? "sabr-local-fallback-secret";
  return crypto
    .createHmac("sha256", "sabr-session-signing-key-v1")
    .update(fallbackBase)
    .digest("hex");
}

export function hashPinScrypt(pin: string, salt: string): string {
  return crypto.scryptSync(pin, salt, 64).toString("hex");
}

export function hashPinOfflineVerifier(pin: string, salt: string): string {
  return crypto.createHash("sha256").update(`${salt}:${pin}`).digest("hex");
}

export function createSessionToken(expiresAt: number): string {
  const payload = `${expiresAt}`;
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined | null
): { valid: boolean; expiresAt: number | null } {
  if (!token || !token.includes(".")) {
    return { valid: false, expiresAt: null };
  }

  const [expiresStr, providedSig] = token.split(".");
  if (!expiresStr || !providedSig) {
    return { valid: false, expiresAt: null };
  }

  const expiresAt = Number(expiresStr);
  if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
    return { valid: false, expiresAt: null };
  }

  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(expiresStr)
    .digest("hex");

  const providedBuf = Buffer.from(providedSig, "hex");
  const expectedBuf = Buffer.from(expectedSig, "hex");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, expiresAt: null };
  }

  return { valid: true, expiresAt };
}

export function getSessionFromRequest(request: NextRequest): {
  valid: boolean;
  expiresAt: number | null;
} {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

/**
 * Guard for all protected API routes.
 * Returns a 401 NextResponse when locked/expired, or null if authorized.
 */
export function requireUnlockedSession(
  request: NextRequest
): NextResponse | null {
  const session = getSessionFromRequest(request);
  if (!session.valid) {
    return NextResponse.json(
      { error: "Locked. Please unlock with your 4-digit PIN." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  return null;
}

export function setSessionCookie(response: NextResponse, expiresAt: number) {
  const maxAgeSeconds = Math.max(
    1,
    Math.floor((expiresAt - Date.now()) / 1000)
  );
  response.cookies.set(SESSION_COOKIE_NAME, createSessionToken(expiresAt), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function checkRateLimit(clientKey: string): number | null {
  const record = failedAttemptsByKey.get(clientKey);
  if (!record) return null;
  if (record.lockedUntil > Date.now()) {
    return Math.ceil((record.lockedUntil - Date.now()) / 1000);
  }
  return null;
}

export function recordFailedAttempt(clientKey: string) {
  const existing = failedAttemptsByKey.get(clientKey);
  const nextCount = (existing?.count ?? 0) + 1;
  if (nextCount >= RATE_LIMIT_MAX_FAILURES) {
    failedAttemptsByKey.set(clientKey, {
      count: 0,
      lockedUntil: Date.now() + RATE_LIMIT_WINDOW_MS,
    });
  } else {
    failedAttemptsByKey.set(clientKey, {
      count: nextCount,
      lockedUntil: 0,
    });
  }
}

export function clearFailedAttempts(clientKey: string) {
  failedAttemptsByKey.delete(clientKey);
}

export async function verifyPinAgainstDatabase(pin: string): Promise<{
  ok: boolean;
  sessionHours: number;
  offlineSalt: string;
  offlineHash: string;
}> {
  const sec = await prisma.appSecurity.findUnique({
    where: { id: "default" },
  });

  if (!sec) {
    throw new Error("App PIN security record is not initialized.");
  }

  const candidateHash = hashPinScrypt(pin, sec.pinSalt);
  const candidateBuf = Buffer.from(candidateHash, "hex");
  const storedBuf = Buffer.from(sec.pinHash, "hex");

  const ok =
    candidateBuf.length === storedBuf.length &&
    crypto.timingSafeEqual(candidateBuf, storedBuf);

  return {
    ok,
    sessionHours: sec.sessionHours || DEFAULT_SESSION_HOURS,
    offlineSalt: sec.offlineSalt,
    offlineHash: sec.offlineHash,
  };
}

