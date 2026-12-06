"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, Check, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface NotificationSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NotificationSettingsDialog({
  open,
  onOpenChange,
}: NotificationSettingsDialogProps) {
  const [supported, setSupported] = useState(true);
  const [permission, setPermission] =
    useState<NotificationPermission>("default");
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [subscribedCount, setSubscribedCount] = useState(0);
  const [nightlyEnabled, setNightlyEnabled] = useState(true);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    const canPush =
      typeof window !== "undefined" &&
      "Notification" in window &&
      "serviceWorker" in navigator &&
      "PushManager" in window;

    setSupported(canPush);
    if (!canPush) return;

    setPermission(Notification.permission);

    try {
      const [reg, res] = await Promise.all([
        navigator.serviceWorker.ready,
        fetch("/api/push/subscribe", { cache: "no-store" }),
      ]);

      const existingSub = await reg.pushManager.getSubscription();
      setDeviceSubscribed(Boolean(existingSub));

      if (res.ok) {
        const json = (await res.json()) as {
          publicKey?: string | null;
          subscribedCount?: number;
          nightlyEnabled?: boolean;
        };
        setPublicKey(json.publicKey ?? null);
        setSubscribedCount(json.subscribedCount ?? 0);
        setNightlyEnabled(json.nightlyEnabled ?? true);
      }
    } catch {
      // ignore offline read
    }
  }, []);

  const handleDialogOpenChange = (nextOpen: boolean) => {
    setStatusNote(null);
    onOpenChange(nextOpen);
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadState();
    });
    return () => {
      active = false;
    };
  }, [open, loadState]);

  const handleEnableDevice = async () => {
    if (!supported) return;
    setBusy(true);
    setStatusNote(null);

    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        setStatusNote("Notification permission was blocked in browser settings.");
        return;
      }

      const vapidKey =
        publicKey || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
      if (!vapidKey) {
        setStatusNote("Push VAPID key is not configured on the server.");
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey),
        });
      }

      const subJson = sub.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        }),
      });

      if (!res.ok) throw new Error("Failed to register subscription");
      const data = (await res.json()) as { subscribedCount?: number };
      setDeviceSubscribed(true);
      setSubscribedCount(data.subscribedCount ?? 1);
      setStatusNote("Notifications enabled on this device.");
    } catch (err) {
      console.error("Push subscribe error:", err);
      setStatusNote("Could not enable notifications. Try again online.");
    } finally {
      setBusy(false);
    }
  };

  const handleDisableDevice = async () => {
    setBusy(true);
    setStatusNote(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        const res = await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
        if (res.ok) {
          const data = (await res.json()) as { subscribedCount?: number };
          setSubscribedCount(data.subscribedCount ?? 0);
        }
      }
      setDeviceSubscribed(false);
      setStatusNote("Disabled on this device.");
    } catch {
      setStatusNote("Could not disable right now.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNightly = async () => {
    const next = !nightlyEnabled;
    setNightlyEnabled(next);
    try {
      await fetch("/api/push/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nightlyEnabled: next }),
      });
    } catch {
      setNightlyEnabled(!next);
    }
  };

  const handleSendTest = async () => {
    setBusy(true);
    setStatusNote(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      if (!res.ok) throw new Error("Test failed");
      const data = (await res.json()) as { sent?: number };
      if ((data.sent ?? 0) > 0) {
        setStatusNote("Test notification sent.");
      } else {
        setStatusNote("No active device found. Enable on this device first.");
      }
    } catch {
      setStatusNote("Could not send test notification.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-accent" />
            Notifications &amp; Reminders
          </DialogTitle>
          <DialogDescription>
            Receive reminders for notes you opt into and nightly daily-update nudges between 9:00 PM and 12:00 AM.
          </DialogDescription>
        </DialogHeader>

        {!supported ? (
          <div className="rounded-lg border border-border bg-surface-subtle/60 p-3.5 text-xs text-muted-foreground leading-relaxed">
            Push notifications aren&apos;t available in this browser tab. On iPhone, first tap <strong>Share → Add to Home Screen</strong> and open Sabr from your home screen.
          </div>
        ) : (
          <div className="space-y-4">
            {/* Device push status */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/60 p-3.5">
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-foreground">
                  This Device
                </div>
                <div className="text-xs text-muted-foreground">
                  {deviceSubscribed ? (
                    <span className="inline-flex items-center gap-1 text-accent">
                      <Check className="h-3 w-3" />
                      Active ({subscribedCount}{" "}
                      {subscribedCount === 1 ? "device" : "devices"} synced)
                    </span>
                  ) : permission === "denied" ? (
                    "Blocked in browser settings"
                  ) : (
                    "Off — tap to allow push alerts"
                  )}
                </div>
              </div>

              {deviceSubscribed ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleDisableDevice()}
                >
                  <BellOff className="h-3.5 w-3.5" />
                  Turn off
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleEnableDevice()}
                >
                  <Bell className="h-3.5 w-3.5" />
                  Enable
                </Button>
              )}
            </div>

            {/* Smart nightly daily check-in toggle */}
            <label className="flex items-start gap-3 rounded-xl border border-border bg-background/60 p-3.5 cursor-pointer select-none">
              <Checkbox
                checked={nightlyEnabled}
                onCheckedChange={() => void handleToggleNightly()}
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-foreground">
                  Nightly Check-in (9:00 PM – 12:00 AM)
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Quietly reminds you after Isha only if you haven&apos;t logged today&apos;s goals or diary yet.
                </p>
              </div>
            </label>

            {/* Test notification */}
            {deviceSubscribed && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-muted-foreground">
                  Verify push delivery right now
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleSendTest()}
                >
                  <Send className="h-3 w-3" />
                  Send test
                </Button>
              </div>
            )}

            {statusNote && (
              <p className="text-xs text-accent font-medium">{statusNote}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
