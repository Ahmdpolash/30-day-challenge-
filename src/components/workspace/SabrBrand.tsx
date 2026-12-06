"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface SabrBrandProps {
  onClick?: () => void;
  className?: string;
}

export function SabrBrand({ onClick, className }: SabrBrandProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Sabr home"
      className={cn(
        "group inline-flex items-center gap-2 text-left transition-opacity hover:opacity-85 cursor-pointer select-none",
        className
      )}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-[#FDFAF1] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
        <span
          dir="rtl"
          lang="ar"
          className="font-arabic text-[15px] leading-none pt-0.5"
        >
          صبر
        </span>
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className="font-serif text-[15px] font-medium tracking-tight text-foreground">
          Sabr
        </span>
      </span>
    </button>
  );
}

