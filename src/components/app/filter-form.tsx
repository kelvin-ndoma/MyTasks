"use client";

import { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * GET filter form. On phones the fields fold behind a "Filters" toggle (showing
 * how many are active) so results come first; from `sm` up they are always shown.
 */
export function FilterForm({ active = 0, className, children }: { active?: number; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-10 w-full items-center justify-between rounded-lg border bg-card px-3 text-sm font-medium sm:hidden"
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="size-4 text-muted-foreground" />
          Filters
          {active ? <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular">{active}</span> : null}
        </span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition", open && "rotate-180")} />
      </button>
      <form method="get" className={cn(open ? "mt-2 grid" : "hidden", "sm:mt-0 sm:grid", className)}>
        {children}
      </form>
    </div>
  );
}

