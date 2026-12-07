"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { CurrencyWithFx, MoneyField, SelectField, TextAreaField, TextField } from "@/components/app/fields";
import { recordPaymentReceivedAction } from "@/app/actions";

type ClientOpt = { id: string; name: string; currency: string };

export function PaymentReceivedForm({ clients, today, defaultClientId }: { clients: ClientOpt[]; today: string; defaultClientId?: string }) {
  const router = useRouter();
  const [clientId, setClientId] = useState(defaultClientId ?? clients[0]?.id ?? "");
  const [key] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())));
  const client = clients.find((c) => c.id === clientId);
  return (
    <ActionForm action={recordPaymentReceivedAction} onSuccess={(s) => s?.id && router.push(`/invoices/${s.id}`)}>
      <input type="hidden" name="idempotencyKey" value={key} />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Client" name="clientId" required value={clientId} onChange={(e) => setClientId(e.target.value)} options={clients.map((c) => ({ value: c.id, label: c.name }))} />
        <TextField label="Date received" name="date" type="date" defaultValue={today} max={today} required />
        <MoneyField label="Amount that landed" name="amount" required hint="Exactly what reached your account" />
        {/* key resets the currency when the client changes */}
        <CurrencyWithFx key={clientId} defaultCurrency={client?.currency ?? "KES"} today={today} label="Currency of that amount" />
        <SelectField label="Received via" name="method" defaultValue="bank" options={[{ value: "bank", label: "Bank transfer" }, { value: "mpesa", label: "M-Pesa" }, { value: "paypal", label: "PayPal" }, { value: "card", label: "Card" }, { value: "other", label: "Other" }]} />
        <TextField label="Reference" name="reference" placeholder="Bank / M-Pesa / PayPal reference" />
        <TextField label="Description" name="description" defaultValue="Contract services" required className="sm:col-span-2" />
        <TextAreaField label="Notes (optional)" name="notes" rows={2} className="sm:col-span-2" />
      </div>
      <SubmitButton>Record payment</SubmitButton>
    </ActionForm>
  );
}
