"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Plus, Settings2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { SelectField, TextField } from "@/components/app/fields";
import { TaskForm } from "@/components/app/task-form";
import { addColumnAction, createTaskAction, deleteColumnAction, reorderColumnsAction, updateColumnAction } from "@/app/actions";

const CATS = [
  { value: "todo", label: "counts as To Do" },
  { value: "in_progress", label: "counts as In Progress" },
  { value: "waiting", label: "counts as Waiting on Client" },
  { value: "done", label: "counts as Done" },
];

export function BoardTools({ board, clients, projects, columns }: { board: string; clients: { id: string; name: string }[]; projects: { id: string; name: string; clientId: string }[]; columns: { id: string; name: string; category: string; isDefault: boolean }[] }) {
  const [panel, setPanel] = useState<null | "task" | "columns">(null);
  const [, start] = useTransition();
  const move = (i: number, d: -1 | 1) => {
    const ids = columns.map((c) => c.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    start(async () => {
      const r = await reorderColumnsAction(board, ids);
      if (r && !r.ok) toast.error(r.error);
    });
  };
  return (
    <div className="mb-3">
      <div className="flex gap-2">
        <Button size="sm" onClick={() => setPanel(panel === "task" ? null : "task")}><Plus /> Add task</Button>
        <Button size="sm" variant="outline" onClick={() => setPanel(panel === "columns" ? null : "columns")}><Settings2 /> Columns</Button>
      </div>
      {panel === "task" ? (
        <div className="mt-3 max-w-xl rounded-xl border bg-card p-3">
          <TaskForm action={createTaskAction} clients={clients} projects={projects} fixedClient={board} compact onDone={() => setPanel(null)} />
        </div>
      ) : null}
      {panel === "columns" ? (
        <div className="mt-3 grid max-w-3xl gap-3 rounded-xl border bg-card p-3">
          <ul className="space-y-2">
            {columns.map((c, i) => (
              <li key={c.id} className="flex flex-wrap items-end gap-2">
                <ActionForm action={updateColumnAction} className="flex flex-1 flex-wrap items-end gap-2 space-y-0">
                  <input type="hidden" name="columnId" value={c.id} />
                  <TextField label="Name" name="name" defaultValue={c.name} className="min-w-36 flex-1" />
                  {c.isDefault ? <input type="hidden" name="category" value={c.category} /> : <SelectField label="Status" name="category" defaultValue={c.category} options={CATS} />}
                  <SubmitButton size="sm" variant="outline">Save</SubmitButton>
                </ActionForm>
                <Button size="icon-sm" variant="ghost" aria-label={`Move ${c.name} left`} onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={`Move ${c.name} right`} onClick={() => move(i, 1)} disabled={i === columns.length - 1}><ArrowDown /></Button>
                {!c.isDefault ? (
                  <Button size="icon-sm" variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => start(async () => { const r = await deleteColumnAction(c.id); if (r && !r.ok) toast.error(r.error); else toast.success("Column deleted"); })}><Trash2 /></Button>
                ) : null}
              </li>
            ))}
          </ul>
          <ActionForm action={addColumnAction} resetOnSuccess className="flex flex-wrap items-end gap-2 space-y-0 border-t pt-3">
            <input type="hidden" name="board" value={board} />
            <TextField label="New column" name="name" placeholder="e.g. Client review" required className="flex-1" />
            <SelectField label="Status" name="category" defaultValue="in_progress" options={CATS} />
            <SubmitButton size="sm">Add column</SubmitButton>
          </ActionForm>
        </div>
      ) : null}
    </div>
  );
}
