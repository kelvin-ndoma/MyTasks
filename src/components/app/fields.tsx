"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export function Field({ label, hint, children, className }: { label: string; hint?: React.ReactNode; children: React.ReactElement<{ id?: string }>; className?: string }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function TextField({ label, hint, className, ...props }: { label: string; hint?: React.ReactNode; className?: string } & React.ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
        {props.required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <Input id={id} {...props} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function MoneyField(props: { label: string; hint?: React.ReactNode; className?: string } & React.ComponentProps<typeof Input>) {
  return <TextField inputMode="decimal" pattern="[0-9,]*(\.[0-9]{1,2})?" placeholder="0.00" autoComplete="off" {...props} />;
}

export function TextAreaField({ label, className, ...props }: { label: string; className?: string } & React.ComponentProps<typeof Textarea>) {
  const id = useId();
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</Label>
      <Textarea id={id} {...props} />
    </div>
  );
}

export const selectClass =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

export function SelectField({
  label,
  options,
  className,
  hint,
  placeholder,
  ...props
}: { label: string; options: readonly (string | { value: string; label: string })[]; className?: string; hint?: React.ReactNode; placeholder?: string } & React.ComponentProps<"select">) {
  const id = useId();
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
        {props.required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <select id={id} className={selectClass} {...props}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => {
          const v = typeof o === "string" ? { value: o, label: o } : o;
          return (
            <option key={v.value} value={v.value}>
              {v.label}
            </option>
          );
        })}
      </select>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function CheckboxField({ label, hint, ...props }: { label: string; hint?: React.ReactNode } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <input id={id} type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" {...props} />
      <div>
        <label htmlFor={id} className="text-sm">{label}</label>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}

/** Currency select that reveals exchange-rate fields for non-KES amounts. */
export function CurrencyWithFx({ defaultCurrency = "KES", today, name = "currency", fxRequired = true, locked = false, label = "Currency" }: { defaultCurrency?: string; today: string; name?: string; fxRequired?: boolean; locked?: boolean; label?: string }) {
  const [currency, setCurrency] = useState(defaultCurrency);
  return (
    <>
      {locked ? (
        <input type="hidden" name={name} value={currency} />
      ) : (
        <SelectField label={label} name={name} value={currency} onChange={(e) => setCurrency(e.target.value)} options={["KES", "USD"]} />
      )}
      {currency !== "KES" ? (
        <fieldset className="col-span-full grid gap-3 rounded-lg border border-dashed border-warning/50 bg-warning/5 p-3 sm:grid-cols-3">
          <legend className="px-1 text-xs font-medium text-warning">KES conversion (saved permanently with this record)</legend>
          <TextField label={`KES per 1 ${currency}`} name="fx.rate" inputMode="decimal" placeholder="129.25" required={fxRequired} />
          <TextField label="Rate date" name="fx.rateDate" type="date" defaultValue={today} required={fxRequired} />
          <TextField label="Rate source" name="fx.source" placeholder="CBK / bank statement" required={fxRequired} />
        </fieldset>
      ) : null}
    </>
  );
}
