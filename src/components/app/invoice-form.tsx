"use client";

import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { ActionForm, SubmitButton, type ActionState } from "./action-form";
import { MoneyField, SelectField, TextAreaField, TextField } from "./fields";

type Line = { description: string; quantity: string; unitPrice: string };

function addDays(d: string, n: number) {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export function InvoiceForm({
  action,
  clients,
  projects,
  today,
  defaults,
  lockedKind,
}: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  clients: { id: string; name: string; currency: string; terms: number }[];
  projects: { id: string; name: string; clientId: string }[];
  today: string;
  lockedKind?: boolean;
  defaults?: { id?: string; kind: string; clientId: string; projectId?: string | null; issueDate: string; dueDate: string; currency: string; lines: Line[]; paymentInstructions?: string; notes?: string };
}) {
  const first = clients.find((c) => c.id === defaults?.clientId) ?? clients[0];
  const [clientId, setClientId] = useState(defaults?.clientId ?? first?.id ?? "");
  const [currency, setCurrency] = useState(defaults?.currency ?? first?.currency ?? "KES");
  const [issueDate, setIssueDate] = useState(defaults?.issueDate ?? today);
  const [dueDate, setDueDate] = useState(defaults?.dueDate ?? addDays(today, first?.terms ?? 14));
  const [lines, setLines] = useState<Line[]>(defaults?.lines?.length ? defaults.lines : [{ description: "", quantity: "1", unitPrice: "" }]);

  const total = useMemo(() => {
    try {
      return lines.reduce((s, l) => s.plus(new Decimal(l.unitPrice.replace(/,/g, "") || 0).times(l.quantity || 0)), new Decimal(0)).toFixed(2);
    } catch {
      return "—";
    }
  }, [lines]);

  const onClient = (id: string) => {
    setClientId(id);
    const c = clients.find((x) => x.id === id);
    if (c) {
      setCurrency(c.currency);
      setDueDate(addDays(issueDate, c.terms));
    }
  };

  return (
    <ActionForm action={action}>
      {defaults?.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        {lockedKind ? (
          <input type="hidden" name="kind" value={defaults?.kind} />
        ) : (
          <SelectField label="Type" name="kind" defaultValue={defaults?.kind ?? "one_off"} options={[{ value: "retainer", label: "Monthly retainer" }, { value: "milestone", label: "Milestone" }, { value: "one_off", label: "One-off work" }, { value: "reimbursement", label: "Reimbursement" }]} />
        )}
        <SelectField label="Client" name="clientId" value={clientId} onChange={(e) => onClient(e.target.value)} required options={clients.map((c) => ({ value: c.id, label: c.name }))} />
        <SelectField label="Project (optional)" name="projectId" defaultValue={defaults?.projectId ?? ""} placeholder="None" options={projects.filter((p) => p.clientId === clientId).map((p) => ({ value: p.id, label: p.name }))} key={clientId} />
        <TextField label="Issue date" name="issueDate" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} required />
        <TextField label="Due date" name="dueDate" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
        <SelectField label="Currency" name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} options={["KES", "USD"]} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-xs font-medium text-muted-foreground">Line items</legend>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border p-2 sm:grid-cols-[3fr_1fr_1.3fr_auto]">
            <TextField label="Description" name={`lineItems[${i}][description]`} value={l.description} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} required className="col-span-2 sm:col-span-1" />
            <TextField label="Qty" name={`lineItems[${i}][quantity]`} inputMode="decimal" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
            <MoneyField label={`Unit price (${currency})`} name={`lineItems[${i}][unitPrice]`} value={l.unitPrice} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitPrice: e.target.value } : x)))} required />
            <Button type="button" variant="ghost" size="icon-sm" className="self-end" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><X /></Button>
          </div>
        ))}
        <div className="flex items-center justify-between">
          <Button type="button" variant="outline" size="sm" onClick={() => setLines([...lines, { description: "", quantity: "1", unitPrice: "" }])}><Plus /> Add line</Button>
          <div className="text-sm">Total: <span className="font-semibold tabular">{currency} {total}</span></div>
        </div>
      </fieldset>
      <TextAreaField label="Payment instructions" name="paymentInstructions" rows={3} defaultValue={defaults?.paymentInstructions} placeholder="Bank: … / M-Pesa Paybill …" />
      <TextAreaField label="Notes on invoice" name="notes" rows={2} defaultValue={defaults?.notes} />
      <SubmitButton>{defaults?.id ? "Save draft" : "Create draft"}</SubmitButton>
      <p className="text-xs text-muted-foreground">Drafts can be edited freely. Issuing assigns the next invoice number and locks the content.</p>
    </ActionForm>
  );
}
