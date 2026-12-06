"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { motion } from "framer-motion";
import { Delete, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

interface LockContextValue {
  unlocked: boolean;
  expiresAt: number | null;
  lockNow: () => Promise<void>;
}

const LockContext = createContext<LockContextValue>({
  unlocked: false,
  expiresAt: null,
  lockNow: async () => {},
});

const OFFLINE_VERIFIER_KEY = "sabr:offline-verifier:v1";
const SESSION_EXP_KEY = "sabr:session-exp:v1";
const DEFAULT_LOCK_MS = 2.5 * 60 * 60 * 1000; // 2.5 hours

interface OfflineVerifierRecord {
  salt: string;
  hash: string;
  sessionHours: number;
}

function readOfflineVerifier(): OfflineVerifierRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_VERIFIER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineVerifierRecord>;
    if (parsed.salt && parsed.hash) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        sessionHours: parsed.sessionHours || 2.5,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveOfflineVerifier(record: OfflineVerifierRecord) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OFFLINE_VERIFIER_KEY, JSON.stringify(record));
  } catch {
    // ignore
  }
}

function readLocalSessionExpiry(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_EXP_KEY);
    if (!raw) return null;
    const exp = Number(raw);
    return Number.isFinite(exp) && exp > Date.now() ? exp : null;
  } catch {
    return null;
  }
}

function saveLocalSessionExpiry(expiresAt: number | null) {
  if (typeof window === "undefined") return;
  try {
    if (!expiresAt) {
      window.localStorage.removeItem(SESSION_EXP_KEY);
    } else {
      window.localStorage.setItem(SESSION_EXP_KEY, String(expiresAt));
    }
  } catch {
    // ignore
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function PinLockProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<"checking" | "locked" | "unlocked">(
    "checking"
  );
  const [expiresAt, setExpiresAt] = useState<number | null>(null);

  // OTP PIN state
  const [digits, setDigits] = useState<string>("");
  const [verifying, setVerifying] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState<number>(0);

  const verifyingRef = useRef(false);

  const lockNow = useCallback(async () => {
    saveLocalSessionExpiry(null);
    setExpiresAt(null);
    setDigits("");
    setErrorMsg(null);
    setPhase("locked");
    if (typeof navigator !== "undefined" && navigator.onLine) {
      try {
        await fetch("/api/auth/lock", { method: "POST" });
      } catch {
        // ignore network error while locking
      }
    }
  }, []);

  // Verify initial session status strictly before rendering any app content
  useEffect(() => {
    let active = true;

    const checkStatus = async () => {
      const online = typeof navigator !== "undefined" ? navigator.onLine : true;

      if (!online) {
        const localExp = readLocalSessionExpiry();
        if (!active) return;
        if (localExp && localExp > Date.now()) {
          setExpiresAt(localExp);
          setPhase("unlocked");
        } else {
          saveLocalSessionExpiry(null);
          setExpiresAt(null);
          setPhase("locked");
        }
        return;
      }

      try {
        const res = await fetch("/api/auth/status", { cache: "no-store" });
        if (!active) return;
        if (!res.ok) {
          setPhase("locked");
          return;
        }
        const json = (await res.json()) as {
          unlocked?: boolean;
          expiresAt?: number | null;
        };
        if (json.unlocked && json.expiresAt && json.expiresAt > Date.now()) {
          saveLocalSessionExpiry(json.expiresAt);
          setExpiresAt(json.expiresAt);
          setPhase("unlocked");
        } else {
          saveLocalSessionExpiry(null);
          setExpiresAt(null);
          setPhase("locked");
        }
      } catch {
        // Network dropped during check: allow only valid unexpired local session
        const localExp = readLocalSessionExpiry();
        if (!active) return;
        if (localExp && localExp > Date.now()) {
          setExpiresAt(localExp);
          setPhase("unlocked");
        } else {
          setPhase("locked");
        }
      }
    };

    void checkStatus();

    // Immediately lock if any protected API returns 401
    const onExpiredEvent = () => {
      if (!active) return;
      saveLocalSessionExpiry(null);
      setExpiresAt(null);
      setDigits("");
      setPhase("locked");
    };

    window.addEventListener("sabr:session-expired", onExpiredEvent);
    return () => {
      active = false;
      window.removeEventListener("sabr:session-expired", onExpiredEvent);
    };
  }, []);

  // Strict 2.5-hour auto-lock timer + foreground expiry check (handles mobile sleep)
  useEffect(() => {
    if (phase !== "unlocked" || !expiresAt) return;

    const enforceExpiry = () => {
      if (Date.now() >= expiresAt) {
        void lockNow();
      }
    };

    const remainingMs = Math.max(0, expiresAt - Date.now());
    const exactTimer = window.setTimeout(enforceExpiry, remainingMs + 50);
    const pollInterval = window.setInterval(enforceExpiry, 15_000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        enforceExpiry();
      }
    };

    window.addEventListener("focus", enforceExpiry);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearTimeout(exactTimer);
      window.clearInterval(pollInterval);
      window.removeEventListener("focus", enforceExpiry);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [phase, expiresAt, lockNow]);

  const triggerWrongPin = useCallback((message: string) => {
    setErrorMsg(message);
    setShakeKey((k) => k + 1);
    setDigits("");
  }, []);

  const submitPin = useCallback(
    async (pin: string) => {
      if (verifyingRef.current || pin.length !== 4) return;
      verifyingRef.current = true;
      setVerifying(true);
      setErrorMsg(null);

      const online = typeof navigator !== "undefined" ? navigator.onLine : true;

      try {
        if (online) {
          const res = await fetch("/api/auth/unlock", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pin }),
          });
          const body = (await res.json().catch(() => ({}))) as {
            unlocked?: boolean;
            expiresAt?: number;
            sessionHours?: number;
            offlineSalt?: string;
            offlineHash?: string;
            error?: string;
          };

          if (res.ok && body.unlocked && body.expiresAt) {
            if (body.offlineSalt && body.offlineHash) {
              saveOfflineVerifier({
                salt: body.offlineSalt,
                hash: body.offlineHash,
                sessionHours: body.sessionHours ?? 2.5,
              });
            }
            saveLocalSessionExpiry(body.expiresAt);
            setExpiresAt(body.expiresAt);
            setDigits("");
            setPhase("unlocked");
            return;
          }

          triggerWrongPin(body.error || "Incorrect PIN.");
          return;
        }

        // Offline unlock path (uses salted SHA-256 verifier synced from previous online unlock)
        const verifier = readOfflineVerifier();
        if (!verifier || !window.crypto?.subtle) {
          triggerWrongPin("Connect to the internet once to unlock this device.");
          return;
        }

        const candidate = await sha256Hex(`${verifier.salt}:${pin}`);
        if (candidate === verifier.hash) {
          const exp =
            Date.now() +
            Math.round((verifier.sessionHours || 2.5) * 3600 * 1000 || DEFAULT_LOCK_MS);
          saveLocalSessionExpiry(exp);
          setExpiresAt(exp);
          setDigits("");
          setPhase("unlocked");
        } else {
          triggerWrongPin("Incorrect PIN.");
        }
      } catch {
        // Fallback to offline verifier if fetch threw due to sudden drop
        const verifier = readOfflineVerifier();
        if (verifier && window.crypto?.subtle) {
          const candidate = await sha256Hex(`${verifier.salt}:${pin}`);
          if (candidate === verifier.hash) {
            const exp =
              Date.now() + Math.round((verifier.sessionHours || 2.5) * 3600 * 1000);
            saveLocalSessionExpiry(exp);
            setExpiresAt(exp);
            setDigits("");
            setPhase("unlocked");
            return;
          }
          triggerWrongPin("Incorrect PIN.");
        } else {
          triggerWrongPin("Network unavailable. Please try again.");
        }
      } finally {
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [triggerWrongPin]
  );

  const appendDigit = useCallback(
    (d: string) => {
      if (verifyingRef.current) return;
      setErrorMsg(null);
      setDigits((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + d;
        if (next.length === 4) {
          void submitPin(next);
        }
        return next;
      });
    },
    [submitPin]
  );

  const removeDigit = useCallback(() => {
    if (verifyingRef.current) return;
    setErrorMsg(null);
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  const clearDigits = useCallback(() => {
    if (verifyingRef.current) return;
    setErrorMsg(null);
    setDigits("");
  }, []);

  // Desktop keyboard typing support directly on the lock modal
  useEffect(() => {
    if (phase !== "locked") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        removeDigit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        clearDigits();
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text")?.trim() ?? "";
      if (/^\d{4}$/.test(text)) {
        e.preventDefault();
        setDigits(text);
        void submitPin(text);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [phase, appendDigit, removeDigit, clearDigits, submitPin]);

  // Brief blank check state (never flashes private data!)
  if (phase === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-[#FDFAF1] shadow-sm">
            <span
              dir="rtl"
              lang="ar"
              className="font-arabic text-2xl leading-none pt-1"
            >
              صبر
            </span>
          </div>
          <div className="h-[2px] w-16 overflow-hidden rounded-full bg-border">
            <div className="top-fetch-bar h-full rounded-full bg-accent" />
          </div>
        </div>
      </div>
    );
  }

  // Strict 4-Digit OTP PIN Lock Modal
  if (phase === "locked") {
    const keypadRows = [
      ["1", "2", "3"],
      ["4", "5", "6"],
      ["7", "8", "9"],
    ];

    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4 py-8 text-foreground">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Unlock Sabr with 4-digit PIN"
          className="w-full max-w-[340px] rounded-2xl border border-border bg-surface px-6 py-7 shadow-[0_18px_40px_-22px_rgba(24,19,14,0.28)]"
        >
          {/* Brand + Lock heading */}
          <div className="flex flex-col items-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-[#FDFAF1] shadow-sm">
              <span
                dir="rtl"
                lang="ar"
                className="font-arabic text-[26px] leading-none pt-1"
              >
                صبر
              </span>
            </div>

            <div className="mt-3.5 flex items-center gap-1.5 text-sm font-semibold tracking-tight text-foreground">
              <Lock className="h-3.5 w-3.5 text-accent" />
              <span>Sabr Locked</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Enter your 4-digit PIN to continue
            </p>
          </div>

          {/* 4 OTP PIN Boxes */}
          <motion.div
            key={shakeKey}
            animate={
              shakeKey > 0
                ? { x: [0, -8, 8, -6, 6, -3, 3, 0] }
                : { x: 0 }
            }
            transition={{ duration: 0.36 }}
            className="mt-6 flex items-center justify-center gap-3"
          >
            {[0, 1, 2, 3].map((idx) => {
              const filled = idx < digits.length;
              const isCurrent = idx === digits.length && !verifying;
              return (
                <div
                  key={idx}
                  className={cn(
                    "flex h-13 w-12 items-center justify-center rounded-xl border bg-background/70 transition-all duration-150",
                    errorMsg
                      ? "border-red-500/70"
                      : isCurrent
                      ? "border-accent ring-2 ring-accent/20 bg-surface"
                      : filled
                      ? "border-accent/60 bg-accent-soft/40"
                      : "border-border"
                  )}
                >
                  {filled && (
                    <span className="h-2.5 w-2.5 rounded-full bg-foreground" />
                  )}
                </div>
              );
            })}
          </motion.div>

          {/* Status / Error line (fixed height to prevent layout jump) */}
          <div className="mt-3 h-5 text-center text-xs">
            {verifying ? (
              <span className="font-mono text-muted-foreground">
                Verifying…
              </span>
            ) : errorMsg ? (
              <span className="text-red-600 dark:text-red-400">{errorMsg}</span>
            ) : (
              <span className="text-[11px] text-muted-foreground/70">
                Auto-locks after 2.5 hours
              </span>
            )}
          </div>

          {/* Clean tactile numeric keypad (effortless on phone & clickable on desktop) */}
          <div className="mt-5 grid grid-cols-3 gap-2.5 select-none">
            {keypadRows.flat().map((num) => (
              <button
                key={num}
                type="button"
                disabled={verifying}
                onClick={() => appendDigit(num)}
                className="flex h-12 items-center justify-center rounded-xl border border-border bg-background/60 font-mono text-lg font-medium text-foreground transition-colors hover:bg-surface-subtle active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                {num}
              </button>
            ))}

            <button
              type="button"
              disabled={verifying || digits.length === 0}
              onClick={clearDigits}
              className="flex h-12 items-center justify-center rounded-xl text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground disabled:opacity-35 cursor-pointer"
            >
              Clear
            </button>

            <button
              type="button"
              disabled={verifying}
              onClick={() => appendDigit("0")}
              className="flex h-12 items-center justify-center rounded-xl border border-border bg-background/60 font-mono text-lg font-medium text-foreground transition-colors hover:bg-surface-subtle active:scale-95 disabled:opacity-40 cursor-pointer"
            >
              0
            </button>

            <button
              type="button"
              disabled={verifying || digits.length === 0}
              onClick={removeDigit}
              aria-label="Delete digit"
              className="flex h-12 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground disabled:opacity-35 cursor-pointer"
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <LockContext.Provider
      value={{
        unlocked: true,
        expiresAt,
        lockNow,
      }}
    >
      {children}
    </LockContext.Provider>
  );
}

export function usePinLock() {
  return useContext(LockContext);
}

