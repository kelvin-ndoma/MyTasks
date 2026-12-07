"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionForm, SubmitButton, type ActionState } from "@/components/app/action-form";
import { CurrencyWithFx, MoneyField, TextField } from "@/components/app/fields";

export function SalaryForm({ action, today }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; today: string }) {
  const [rows, setRows] = useState([{ label: "SHIF" }, { label: "Housing levy" }, { label: "NSSF" }]);
  return (
    <ActionForm action={action} resetOnSuccess>
      <TextField label="Employer" name="employer" required />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Pay period" name="periodMonth" type="month" defaultValue={today.slice(0, 7)} required />
        <TextField label="Pay date" name="payDate" type="date" defaultValue={today} required />
        <MoneyField label="Gross salary" name="gross" required />
        <MoneyField label="PAYE" name="paye" required />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-xs font-medium text-muted-foreground">Other payslip deductions (as printed)</legend>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <TextField label="Label" name={`otherDeductions[${i}][label]`} defaultValue={r.label} />
            <MoneyField label="Amount" name={`otherDeductions[${i}][amount]`} />
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}><X /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, { label: "" }])}><Plus /> Deduction</Button>
      </fieldset>
      <MoneyField label="Net pay" name="net" required hint="Must equal gross − PAYE − other deductions." />
      <div className="grid gap-3"><CurrencyWithFx today={today} /></div>
      <SubmitButton>Save payslip</SubmitButton>
    </ActionForm>
  );
}
