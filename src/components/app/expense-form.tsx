"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, SubmitButton, type ActionState } from "./action-form";
import { CheckboxField, CurrencyWithFx, MoneyField, SelectField, TextAreaField, TextField } from "./fields";

export function ExpenseForm({
  action,
  categories,
  clients,
  today,
  defaults,
  redirectToCreated = false,
}: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  categories: readonly string[];
  clients: { id: string; name: string }[];
  today: string;
  redirectToCreated?: boolean;
  defaults?: { id: string; date: string; currency: string; amount: string; vendor: string; category: string; paymentMethod: string; notes?: string; clientId?: string; usage: string; businessPercent: string; documentType: string; documentReference?: string; reimbursable: boolean };
}) {
  const [usage, setUsage] = useState(defaults?.usage ?? "business");
  const router = useRouter();
  return (
    <ActionForm action={action} resetOnSuccess={!defaults} onSuccess={(s) => { if (redirectToCreated && s?.id) router.push(`/expenses/${s.id}?new=1`); }}>
      {defaults ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Date" name="date" type="date" defaultValue={defaults?.date ?? today} required />
        <MoneyField label="Amount (total paid)" name="amount" defaultValue={defaults?.amount} required />
        <CurrencyWithFx today={today} defaultCurrency={defaults?.currency ?? "KES"} fxRequired={!defaults} />
        <TextField label="Vendor" name="vendor" defaultValue={defaults?.vendor} required />
        <SelectField label="Category" name="category" defaultValue={defaults?.category ?? categories[0]} options={categories} />
        <SelectField label="Paid with" name="paymentMethod" defaultValue={defaults?.paymentMethod ?? "M-Pesa"} options={["M-Pesa", "Bank transfer", "Card", "Cash", "PayPal", "Other"]} />
        <SelectField label="Use" name="usage" value={usage} onChange={(e) => setUsage(e.target.value)} options={[{ value: "business", label: "Business" }, { value: "mixed", label: "Mixed business/personal" }, { value: "personal", label: "Personal" }]} />
        {usage === "mixed" ? <TextField label="Business use %" name="businessPercent" inputMode="decimal" defaultValue={defaults?.businessPercent !== "100" ? defaults?.businessPercent : ""} placeholder="e.g. 60" required hint="Business share is calculated; tax treatment is reviewed separately." /> : null}
        <SelectField label="Client (optional)" name="clientId" defaultValue={defaults?.clientId ?? ""} placeholder="None" options={clients.map((c) => ({ value: c.id, label: c.name }))} />
        <SelectField label="Document" name="documentType" defaultValue={defaults?.documentType ?? "none"} options={[{ value: "none", label: "None yet" }, { value: "receipt", label: "Receipt" }, { value: "etims_invoice", label: "eTIMS invoice" }, { value: "supplier_invoice", label: "Supplier invoice" }, { value: "other", label: "Other" }]} />
        <TextField label="Document / eTIMS number" name="documentReference" defaultValue={defaults?.documentReference} />
      </div>
      <CheckboxField label="Reimbursable by the client" name="reimbursable" defaultChecked={defaults?.reimbursable} hint="Outstanding reimbursables can be billed in one draft invoice." />
      <TextAreaField label="Notes" name="notes" defaultValue={defaults?.notes} rows={2} />
      <SubmitButton className="w-full sm:w-auto">{defaults ? "Save expense" : "Save expense"}</SubmitButton>
      {!defaults ? <p className="text-xs text-muted-foreground">After saving you can attach a receipt photo or eTIMS PDF.</p> : null}
    </ActionForm>
  );
}
