"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, type ActionState } from "./action-form";
import { SelectField, TextAreaField, TextField } from "./fields";

type Opt = { id: string; name: string };
type ProjectOpt = Opt & { clientId: string };

export function TaskForm({
  action,
  clients,
  projects,
  defaults,
  submitLabel = "Add task",
  compact = false,
  fixedClient,
  onDone,
}: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  clients: Opt[];
  projects: ProjectOpt[];
  defaults?: { id?: string; title?: string; description?: string; clientId?: string | null; projectId?: string | null; priority?: string; dueDate?: string | null; labels?: string[] };
  submitLabel?: string;
  compact?: boolean;
  fixedClient?: string;
  onDone?: () => void;
}) {
  const [client, setClient] = useState(fixedClient ?? defaults?.clientId ?? "internal");
  const projectOptions = projects.filter((p) => p.clientId === client).map((p) => ({ value: p.id, label: p.name }));
  return (
    <ActionForm action={action} resetOnSuccess={!defaults?.id} onSuccess={onDone}>
      {defaults?.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <TextField label="Title" name="title" required defaultValue={defaults?.title} autoFocus={!defaults?.id} placeholder="What needs doing?" />
      <div className="grid gap-3 sm:grid-cols-2">
        {fixedClient ? (
          <input type="hidden" name="clientId" value={fixedClient} />
        ) : (
          <SelectField label="Client" name="clientId" value={client} onChange={(e) => setClient(e.target.value)} options={[{ value: "internal", label: "Internal (no client)" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />
        )}
        <SelectField label="Project" name="projectId" defaultValue={defaults?.projectId ?? ""} placeholder="No project" options={projectOptions} disabled={client === "internal"} key={client} />
        <SelectField label="Priority" name="priority" defaultValue={defaults?.priority ?? "medium"} options={[{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }]} />
        <TextField label="Due date" name="dueDate" type="date" defaultValue={defaults?.dueDate ?? ""} />
      </div>
      {!compact ? (
        <>
          <TextField label="Labels" name="labels" defaultValue={defaults?.labels?.join(", ")} placeholder="ads, design (comma-separated)" />
          <TextAreaField label="Description" name="description" defaultValue={defaults?.description} rows={4} />
        </>
      ) : null}
      <SubmitButton className="w-full sm:w-auto">{submitLabel}</SubmitButton>
    </ActionForm>
  );
}
