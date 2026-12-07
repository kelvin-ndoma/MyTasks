import { requireOwner } from "@/lib/session";
import { listRecurringRules } from "@/services/recurring";
import { formOptions } from "@/lib/options";
import { todayInNairobi, formatDate } from "@/lib/dates";
import { Money, PageHeader, Section, StatusBadge, label } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { ActionButton } from "@/components/app/action-button";
import { MoneyField, SelectField, TextField } from "@/components/app/fields";
import { createRecurringInvoiceAction, createRecurringTaskAction, runRecurringNowAction, toggleRecurringRuleAction } from "@/app/actions";

export const metadata = { title: "Recurring" };

export default async function RecurringPage() {
  const owner = await requireOwner();
  const [rules, opts] = await Promise.all([listRecurringRules(owner.id), formOptions(owner.id)]);
  const today = todayInNairobi();
  const clientOptions = opts.clients.map((c) => ({ value: c.id, label: c.name }));
  return (
    <div className="space-y-4">
      <PageHeader
        title="Recurring tasks & invoices"
        description="Occurrences are generated once per date or billing period. Re-running the job never creates duplicates. Invoice drafts always wait for your review. Twice-a-month drafts appear on their issue day."
        actions={<ActionButton run={runRecurringNowAction} variant="default">Run now</ActionButton>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Recurring tasks">
          <ul className="mb-4 divide-y text-sm">
            {rules.tasks.map((r) => (
              <li key={String(r._id)} className="flex items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-medium">{r.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {label(r.frequency)}{(r.interval ?? 1) > 1 ? ` ×${r.interval}` : ""} from {formatDate(r.startDate)}
                    {r.endDate ? ` until ${formatDate(r.endDate)}` : ""} · {r.clientId ? opts.clientName.get(String(r.clientId)) : "Internal"} · created {r.leadDays}d ahead
                  </div>
                </div>
                <ActionButton run={toggleRecurringRuleAction.bind(null, "task", String(r._id), !r.active)} variant="ghost">{r.active ? "Pause" : "Resume"}</ActionButton>
              </li>
            ))}
            {!rules.tasks.length ? <li className="py-2 text-muted-foreground">None yet.</li> : null}
          </ul>
          <ActionForm action={createRecurringTaskAction} resetOnSuccess className="rounded-lg border p-3">
            <TextField label="Task title" name="title" required />
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Client" name="clientId" options={[{ value: "internal", label: "Internal" }, ...clientOptions]} />
              <SelectField label="Priority" name="priority" defaultValue="medium" options={["low", "medium", "high", "urgent"].map((p) => ({ value: p, label: label(p) }))} />
              <SelectField label="Repeats" name="frequency" options={[{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }, { value: "every_n_days", label: "Every N days (custom)" }]} />
              <TextField label="Every (interval)" name="interval" type="number" min={1} max={365} defaultValue={1} />
              <TextField label="First due date" name="startDate" type="date" defaultValue={today} required />
              <TextField label="End date (optional)" name="endDate" type="date" />
              <TextField label="Create this many days early" name="leadDays" type="number" min={0} max={60} defaultValue={7} />
            </div>
            <SubmitButton size="sm">Add recurring task</SubmitButton>
          </ActionForm>
        </Section>
        <Section title="Recurring invoice drafts (retainers & contracts)">
          <ul className="mb-4 divide-y text-sm">
            {rules.invoices.map((r) => (
              <li key={String(r._id)} className="flex items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-medium">{r.name} <StatusBadge value={r.active ? "active" : "excluded"} text={r.active ? "Active" : "Paused"} /></div>
                  <div className="text-xs text-muted-foreground">
                    {opts.clientName.get(String(r.clientId))} · <Money minor={r.lineItems.reduce((a, l) => a + l.amountMinor, 0)} currency={r.currency} /> {r.secondIssueDay ? `twice a month on days ${r.issueDay} and ${r.secondIssueDay}` : `monthly on day ${r.issueDay}`} · from {r.startMonth}{r.endMonth ? ` to ${r.endMonth}` : ""}
                  </div>
                </div>
                <ActionButton run={toggleRecurringRuleAction.bind(null, "invoice", String(r._id), !r.active)} variant="ghost">{r.active ? "Pause" : "Resume"}</ActionButton>
              </li>
            ))}
            {!rules.invoices.length ? <li className="py-2 text-muted-foreground">None yet.</li> : null}
          </ul>
          <ActionForm action={createRecurringInvoiceAction} resetOnSuccess className="rounded-lg border p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Client" name="clientId" required options={clientOptions} />
              <TextField label="Rule name" name="name" defaultValue="Monthly retainer" required />
              <TextField label="Line description" name="description" defaultValue="Monthly retainer" required className="sm:col-span-2" />
              <SelectField label="Currency" name="currency" options={["KES", "USD"]} />
              <SelectField label="Repeats" name="schedule" options={[{ value: "monthly", label: "Monthly" }, { value: "twice_monthly", label: "Twice a month" }]} />
              <MoneyField label="Amount per invoice" name="amount" required />
              <TextField label="Issue on day" name="issueDay" type="number" min={1} max={31} defaultValue={1} />
              <TextField label="Second issue day (twice a month)" name="secondIssueDay" type="number" min={1} max={31} placeholder="e.g. 15" />
              <TextField label="Due after (days)" name="dueInDays" type="number" min={0} max={120} defaultValue={14} />
              <TextField label="First month" name="startMonth" type="month" defaultValue={today.slice(0, 7)} required />
              <TextField label="Last month (optional)" name="endMonth" type="month" />
            </div>
            <SubmitButton size="sm">Add recurring invoice</SubmitButton>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
