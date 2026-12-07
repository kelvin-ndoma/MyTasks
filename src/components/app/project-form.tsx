"use client";

import { ActionForm, SubmitButton, type ActionState } from "./action-form";
import { MoneyField, SelectField, TextAreaField, TextField } from "./fields";

export function ProjectForm({ action, clients, fixedClient, defaults, today }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; clients: { id: string; name: string }[]; fixedClient?: string; today: string; defaults?: { id: string; name: string; description?: string; status: string; startDate?: string | null; endDate?: string | null; billingType: string; currency: string; budget?: string } }) {
  return (
    <ActionForm action={action}>
      {defaults ? <input type="hidden" name="id" value={defaults.id} /> : null}
      {fixedClient ? <input type="hidden" name="clientId" value={fixedClient} /> : <SelectField label="Client" name="clientId" required options={clients.map((c) => ({ value: c.id, label: c.name }))} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Project name" name="name" required defaultValue={defaults?.name} className="sm:col-span-2" />
        <SelectField label="Status" name="status" defaultValue={defaults?.status ?? "active"} options={[{ value: "planned", label: "Planned" }, { value: "active", label: "Active" }, { value: "on_hold", label: "On hold" }, { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" }]} />
        <SelectField label="Billing arrangement" name="billingType" defaultValue={defaults?.billingType ?? "one_off"} options={[{ value: "retainer", label: "Monthly retainer" }, { value: "milestone", label: "Milestones" }, { value: "one_off", label: "One-off" }, { value: "hourly", label: "Hourly" }, { value: "non_billable", label: "Non-billable" }]} />
        <TextField label="Start date" name="startDate" type="date" defaultValue={defaults?.startDate ?? today} />
        <TextField label="End date" name="endDate" type="date" defaultValue={defaults?.endDate ?? ""} />
        <SelectField label="Currency" name="currency" defaultValue={defaults?.currency ?? "KES"} options={["KES", "USD"]} />
        <MoneyField label="Budget (optional)" name="budget" defaultValue={defaults?.budget} />
      </div>
      <TextAreaField label="Description" name="description" defaultValue={defaults?.description} rows={3} />
      <SubmitButton>{defaults ? "Save project" : "Create project"}</SubmitButton>
    </ActionForm>
  );
}
