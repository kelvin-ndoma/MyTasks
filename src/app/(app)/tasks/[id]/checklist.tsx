"use client";

import { useTransition } from "react";
import { X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { Input } from "@/components/ui/input";
import { addChecklistItemAction, removeChecklistItemAction, toggleChecklistItemAction } from "@/app/actions";

export function ChecklistEditor({ taskId, items }: { taskId: string; items: { id: string; text: string; done: boolean }[] }) {
  const [, start] = useTransition();
  return (
    <div className="space-y-2">
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" defaultChecked={i.done} aria-label={i.text} onChange={(e) => start(() => toggleChecklistItemAction(taskId, i.id, e.target.checked).then(() => {}))} />
            <span className={i.done ? "text-muted-foreground line-through" : ""}>{i.text}</span>
            <button type="button" aria-label={`Remove ${i.text}`} className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => start(() => removeChecklistItemAction(taskId, i.id).then(() => {}))}><X className="size-3.5" /></button>
          </li>
        ))}
      </ul>
      <ActionForm action={addChecklistItemAction} resetOnSuccess className="flex gap-2 space-y-0">
        <input type="hidden" name="taskId" value={taskId} />
        <Input name="text" placeholder="Add checklist item" aria-label="New checklist item" required />
        <SubmitButton size="sm">Add</SubmitButton>
      </ActionForm>
    </div>
  );
}
