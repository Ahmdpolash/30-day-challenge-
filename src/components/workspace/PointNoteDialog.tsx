"use client";

import React from "react";
import { Trash2 } from "lucide-react";
import { formatDayNumber, formatMonthDay } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface PointNoteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  dayNumber: number;
  date: string;
  value: string;
  onChange: (value: string) => void;
}

export function PointNoteDialog({
  open,
  onOpenChange,
  title,
  dayNumber,
  date,
  value,
  onChange,
}: PointNoteDialogProps) {
  const hasContent = value.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="pr-6 text-base leading-snug">
            {title}
          </DialogTitle>
          <DialogDescription className="font-mono text-xs">
            Day {formatDayNumber(dayNumber)} · {formatMonthDay(date)}
          </DialogDescription>
        </DialogHeader>

        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={5}
          autoFocus
          placeholder="কেন পারলাম না, কয় ওয়াক্ত হলো, বা যা মনে রাখতে চান লিখুন (বাংলা বা English)..."
          className="w-full resize-none rounded-lg border border-border bg-background/60 px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/65 focus:border-accent/60 focus:bg-surface focus:outline-none"
        />

        <div className="flex items-center justify-between gap-2 pt-1">
          {hasContent ? (
            <button
              type="button"
              onClick={() => onChange("")}
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear note
            </button>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              Auto-saved
            </span>
          )}

          <Button size="sm" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

