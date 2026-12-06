"use client";

import React from "react";

export function WorkspaceSkeleton() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Top bar skeleton matching exact header height */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/90">
        <div className="mx-auto flex h-13 max-w-3xl items-center justify-between gap-2 px-3.5 sm:px-6">
          <div className="hidden md:flex items-center gap-1 rounded-lg border border-border bg-surface p-1">
            <div className="h-6 w-16 rounded-md bg-surface-subtle animate-pulse" />
            <div className="h-6 w-14 rounded-md bg-surface-subtle/60 animate-pulse" />
            <div className="h-6 w-14 rounded-md bg-surface-subtle/60 animate-pulse" />
            <div className="h-6 w-18 rounded-md bg-surface-subtle/60 animate-pulse" />
          </div>
          <div className="md:hidden h-4 w-20 rounded bg-surface-subtle animate-pulse" />
          <div className="h-7 w-36 rounded-md bg-surface-subtle animate-pulse" />
          <div className="h-8 w-8 rounded-md bg-surface-subtle animate-pulse" />
        </div>
      </header>

      {/* Main framed sheet skeleton matching GoalsSheet geometry */}
      <main className="flex-1 px-3.5 pt-5 pb-28 sm:px-6 sm:pt-8 md:pb-12">
        <div className="mx-auto w-full max-w-2xl rounded-2xl border border-border bg-surface px-4 py-5 sm:px-7 sm:py-6 space-y-5">
          {/* Date + counter header */}
          <div className="flex items-end justify-between border-b border-border pb-4">
            <div className="space-y-2">
              <div className="h-5 w-24 rounded bg-surface-subtle animate-pulse" />
              <div className="h-3 w-40 rounded bg-surface-subtle/70 animate-pulse" />
            </div>
            <div className="flex items-center gap-2">
              <div className="h-4 w-14 rounded bg-surface-subtle animate-pulse" />
              <div className="h-7 w-14 rounded-md bg-surface-subtle animate-pulse" />
            </div>
          </div>

          {/* Prayers block skeleton */}
          <div className="space-y-3">
            <div className="h-3 w-36 rounded bg-surface-subtle animate-pulse" />
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-9 rounded-lg bg-surface-subtle/75 animate-pulse"
                />
              ))}
            </div>
            <div className="space-y-2.5 pt-1">
              <div className="h-4 w-48 rounded bg-surface-subtle/70 animate-pulse" />
              <div className="h-4 w-40 rounded bg-surface-subtle/60 animate-pulse" />
            </div>
          </div>

          {/* Additional category rows */}
          {[1, 2, 3].map((group) => (
            <div
              key={group}
              className="border-t border-border/70 pt-4 space-y-2.5"
            >
              <div className="h-3 w-40 rounded bg-surface-subtle animate-pulse" />
              <div className="h-4 w-60 max-w-full rounded bg-surface-subtle/70 animate-pulse" />
              <div className="h-4 w-48 max-w-full rounded bg-surface-subtle/55 animate-pulse" />
            </div>
          ))}
        </div>
      </main>

      {/* Floating mobile glass dock skeleton */}
      <div className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 md:hidden">
        <div className="apple-glass-dock flex items-center gap-2 rounded-full px-3 py-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-7 w-16 rounded-full bg-surface-subtle/70 animate-pulse"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

