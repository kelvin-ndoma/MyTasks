"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { setTaskStatusAction } from "@/app/actions";
import { selectClass } from "./fields";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "waiting", label: "Waiting on Client" },
  { value: "done", label: "Done" },
];

/** Keyboard/mobile-friendly status change (no drag-and-drop needed). */
export function StatusMenu({ taskId, value, className }: { taskId: string; value: string; className?: string }) {
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Status"
      className={cn(selectClass, "h-8 w-auto text-xs", pending && "opacity-60", className)}
      defaultValue={value}
      disabled={pending}
      onChange={(e) => {
        const v = e.target.value as "todo";
        start(async () => {
          const r = await setTaskStatusAction(taskId, v);
          if (r && !r.ok) toast.error(r.error);
          else toast.success("Status updated");
        });
      }}
    >
      {OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
