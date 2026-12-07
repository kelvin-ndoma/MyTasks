"use client";

import { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { ActionForm, SubmitButton, type ActionState } from "./action-form";
import { CheckboxField, MoneyField, SelectField, TextAreaField, TextField } from "./fields";

const num = (s: string) => {
  try {
    return new Decimal((s || "0").replace(/,/g, ""));
  } catch {
    return new Decimal(0);
  }
};

export function PaymentForm({
  action,
  invoiceId,
  currency,
  balance,
  today,
  certificates,
  correction,
  defaults,
}: {
  action: (s: ActionState, fd: FormData) => Promise<ActionState>;
  invoiceId: string;
  currency: string;
  balance: string;
  today: string;
  certificates: { id: string; label: string }[];
  correction?: { paymentId: string };
  defaults?: { date: string; method: string; reference?: string; cashReceived: string; withholding: string; fee: string; feeDeductedFromPayment: boolean; fx?: { rate: string; rateDate: string; source: string } | null };
}) {
  const [cash, setCash] = useState(defaults?.cashReceived ?? "");
  const [wht, setWht] = useState(defaults?.withholding ?? "");
  const [fee, setFee] = useState(defaults?.fee ?? "");
  const [deducted, setDeducted] = useState(defaults?.feeDeductedFromPayment ?? false);
  const [key] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())));
  const settlement = useMemo(() => num(cash).plus(num(wht)).plus(deducted ? num(fee) : 0), [cash, wht, fee, deducted]);
  const remaining = num(balance).minus(settlement);

  return (
    <ActionForm action={action} resetOnSuccess={!correction}>
      <input type="hidden" name="invoiceId" value={invoiceId} />
      {correction ? <input type="hidden" name="paymentId" value={correction.paymentId} /> : <input type="hidden" name="idempotencyKey" value={key} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Payment date" name="date" type="date" defaultValue={defaults?.date ?? today} required />
        <SelectField label="Method" name="method" defaultValue={defaults?.method ?? "bank"} options={[{ value: "bank", label: "Bank transfer" }, { value: "mpesa", label: "M-Pesa" }, { value: "card", label: "Card" }, { value: "paypal", label: "PayPal" }, { value: "cash", label: "Cash" }, { value: "other", label: "Other" }]} />
        <TextField label="Reference" name="reference" defaultValue={defaults?.reference} placeholder="M-Pesa code / bank ref" />
        <MoneyField label={`Cash received (${currency})`} name="cashReceived" value={cash} onChange={(e) => setCash(e.target.value)} hint="What actually landed in your account" />
        <MoneyField label={`Withholding tax deducted (${currency})`} name="withholding" value={wht} onChange={(e) => setWht(e.target.value)} />
        <MoneyField label={`Transaction fee (${currency})`} name="fee" value={fee} onChange={(e) => setFee(e.target.value)} />
      </div>
      <CheckboxField label="The fee was deducted before the money reached me" name="feeDeductedFromPayment" checked={deducted} onChange={(e) => setDeducted(e.target.checked)} hint="Then it still counts toward settling the invoice. Leave unticked for charges you paid separately." />
      {num(wht).gt(0) && certificates.length ? (
        <SelectField label="Withholding certificate (optional)" name="certificateId" placeholder="Not received yet" options={certificates.map((c) => ({ value: c.id, label: c.label }))} />
      ) : null}
      {currency !== "KES" ? (
        <fieldset className="grid gap-3 rounded-lg border border-dashed border-warning/50 bg-warning/5 p-3 sm:grid-cols-3">
          <legend className="px-1 text-xs font-medium text-warning">KES conversion for this payment — saved permanently</legend>
          <TextField label={`KES per 1 ${currency}`} name="fx.rate" inputMode="decimal" required defaultValue={defaults?.fx?.rate} />
          <TextField label="Rate date" name="fx.rateDate" type="date" required defaultValue={defaults?.fx?.rateDate ?? today} />
          <TextField label="Rate source" name="fx.source" required defaultValue={defaults?.fx?.source} placeholder="Bank statement / CBK" />
        </fieldset>
      ) : null}
      <TextAreaField label="Notes" name="notes" rows={2} />
      {correction ? <TextField label="Reason for correction" name="reason" required placeholder="e.g. amount typed wrongly" /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
        <span>Settles <strong className="tabular">{currency} {settlement.toFixed(2)}</strong></span>
        <span className={remaining.lt(0) ? "font-medium text-destructive" : ""}>Balance after: <strong className="tabular">{currency} {remaining.toFixed(2)}</strong></span>
      </div>
      <SubmitButton>{correction ? "Save correction" : "Record payment"}</SubmitButton>
    </ActionForm>
  );
}
