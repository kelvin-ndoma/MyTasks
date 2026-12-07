import { BellOff, ChevronDown } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { ensureObligations, listTaxPayments } from "@/services/tax";
import { diffDays, formatDate, todayInNairobi } from "@/lib/dates";
import { Money, PageHeader, Section, StatusBadge } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { ActionButton } from "@/components/app/action-button";
import { MoneyField, SelectField, TextField } from "@/components/app/fields";
import { recordTaxPaymentAction, setInstallmentsEnabledAction, toggleObligationAction, updateObligationAction, voidTaxPaymentAction } from "@/app/actions";
import { YearNav, taxYears } from "../year-nav";
import { cn } from "@/lib/utils";

export const metadata = { title: "Tax deadlines" };

type Obligation = Awaited<ReturnType<typeof ensureObligations>>[number];

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function whenText(o: Obligation, today: string) {
  if (o.status === "paid" || o.status === "filed") return `${o.status === "paid" ? "Paid" : "Filed"}${o.completedOn ? ` ${formatDate(o.completedOn)}` : ""}${o.reference ? ` · ref ${o.reference}` : ""}`;
  if (o.status === "not_applicable") return "Marked not applicable";
  if (!o.dueDate) return "Due date to confirm";
  const d = diffDays(o.dueDate, today);
  return d < 0 ? `${-d} days overdue` : d === 0 ? "Due today" : `In ${d} days`;
}

function Row({ o, today }: { o: Obligation; today: string }) {
  const overdue = o.status === "upcoming" && !!o.dueDate && o.dueDate < today;
  const done = o.status === "paid" || o.status === "filed" || o.status === "not_applicable";
  const [, m, d] = (o.dueDate ?? "").split("-");
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
          <span className={cn("grid w-12 shrink-0 place-items-center rounded-lg py-1 text-center leading-tight", overdue ? "bg-destructive/10 text-destructive" : done ? "bg-success/10 text-success" : "bg-muted")}>
            {o.dueDate ? (
              <>
                <span className="text-[10px] font-medium uppercase">{MONTH[Number(m) - 1]}</span>
                <span className="text-lg font-semibold tabular">{Number(d)}</span>
              </>
            ) : (
              <span className="py-1.5 text-xs font-semibold">TBC</span>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className={cn("block font-medium", done && "text-muted-foreground line-through decoration-1")}>{o.label}</span>
            <span className={cn("block text-xs", overdue ? "text-destructive" : "text-muted-foreground")}>{whenText(o, today)}</span>
          </span>
          <StatusBadge value={o.status ?? "upcoming"} className="hidden sm:inline-flex" />
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
        </summary>
        <div className="space-y-2 px-4 pb-4 sm:pl-19">
          {o.notes ? <p className="text-xs text-muted-foreground">{o.notes}</p> : null}
          <ActionForm action={updateObligationAction} className="grid gap-2 space-y-0 rounded-lg bg-muted/40 p-3 sm:grid-cols-2 lg:grid-cols-[repeat(4,1fr)_auto] lg:items-end">
            <input type="hidden" name="id" value={String(o._id)} />
            <SelectField label="Status" name="status" defaultValue={o.status ?? "upcoming"} options={[{ value: "upcoming", label: "Upcoming" }, { value: "paid", label: "Paid" }, { value: "filed", label: "Filed" }, { value: "not_applicable", label: "Not applicable" }, { value: "needs_confirmation", label: "Date to confirm" }]} />
            <TextField label="Due date" name="dueDate" type="date" defaultValue={o.dueDate ?? ""} />
            <TextField label="PRN / acknowledgement" name="reference" defaultValue={o.reference ?? ""} />
            <TextField label="Done on" name="completedOn" type="date" defaultValue={o.completedOn ?? ""} />
            <SubmitButton size="sm">Save</SubmitButton>
          </ActionForm>
          {o.kind !== "installment" ? (
            <ActionButton size="xs" variant="ghost" run={toggleObligationAction.bind(null, String(o._id), false)}>Turn off this reminder</ActionButton>
          ) : null}
        </div>
      </details>
    </li>
  );
}

export default async function ObligationsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const owner = await requireOwner();
  const today = todayInNairobi();
  const current = Number(today.slice(0, 4));
  const year = Number((await searchParams).year) || current;
  const [obligations, payments] = await Promise.all([ensureObligations(owner.id, year), listTaxPayments(owner.id, year)]);
  const byDate = (a: Obligation, b: Obligation) => ((a.dueDate ?? "9999") < (b.dueDate ?? "9999") ? -1 : 1);
  const active = obligations.filter((o) => o.enabled).sort(byDate);
  const installments = obligations.filter((o) => o.kind === "installment");
  const installmentsOn = installments.some((o) => o.enabled);
  const otherOff = obligations.filter((o) => !o.enabled && o.kind !== "installment");
  const paidTotal = payments.filter((p) => p.status === "active").reduce((a, p) => a + p.amountMinor, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Deadlines · ${year}`}
        description="Payment and filing dates for this year of income, in Nairobi time. Open a deadline to mark it paid or filed. Dates the app couldn't confirm are left for you to set."
        actions={<YearNav year={year} base="/tax/obligations" years={taxYears(current)} />}
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-4">
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {active.map((o) => <Row key={String(o._id)} o={o} today={today} />)}
            {!active.length ? <li className="px-4 py-6 text-center text-sm text-muted-foreground">No reminders switched on for {year}.</li> : null}
          </ul>

          {installments.length ? (
            <div className={cn("flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center", installmentsOn ? "bg-card" : "border-dashed bg-muted/30")}>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-medium">Installment tax reminders are {installmentsOn ? "on" : "off"}</span>
                <span className="block text-xs text-muted-foreground">
                  Four payments on the 20th of April, June, September and December. They usually apply when no tax is deducted from your income and the year&apos;s tax is over KSh 40,000.
                </span>
              </span>
              <ActionButton size="sm" variant={installmentsOn ? "outline" : "default"} run={setInstallmentsEnabledAction.bind(null, year, !installmentsOn)}>
                {installmentsOn ? "Turn off" : "Turn on all 4"}
              </ActionButton>
            </div>
          ) : null}

          {otherOff.length ? (
            <div className="rounded-xl border border-dashed p-4">
              <p className="mb-2 flex items-center gap-2 text-sm font-medium text-muted-foreground"><BellOff className="size-4" /> Switched off</p>
              <ul className="space-y-1 text-sm">
                {otherOff.map((o) => (
                  <li key={String(o._id)} className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{o.label}</span>
                    <ActionButton size="xs" variant="outline" run={toggleObligationAction.bind(null, String(o._id), true)}>Turn on</ActionButton>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="space-y-5">
          <Section title="Record a payment to KRA">
            <ActionForm action={recordTaxPaymentAction} resetOnSuccess>
              <input type="hidden" name="year" value={year} />
              <div className="grid grid-cols-2 gap-3">
                <SelectField label="Kind" name="kind" options={[{ value: "installment", label: "Installment tax" }, { value: "balance", label: "Balance of tax" }, { value: "other", label: "Other" }]} />
                <TextField label="Date paid" name="date" type="date" defaultValue={today} required />
                <MoneyField label="Amount (KES)" name="amount" required />
                <TextField label="PRN / reference" name="reference" required />
              </div>
              <SelectField label="Marks this deadline paid (optional)" name="obligationId" placeholder="None" options={obligations.filter((o) => o.status === "upcoming" && o.enabled).map((o) => ({ value: String(o._id), label: o.label }))} />
              <SubmitButton>Record payment</SubmitButton>
            </ActionForm>
          </Section>

          <Section title={`Paid to KRA in ${year}`} actions={<Money minor={paidTotal} className="text-sm font-semibold" />}>
            <ul className="divide-y text-sm">
              {payments.map((p) => (
                <li key={String(p._id)} className={cn("flex items-center justify-between gap-2 py-2", p.status === "void" && "opacity-50 line-through")}>
                  <span className="min-w-0">
                    <span className="block">{formatDate(p.date)} · {p.kind === "balance" ? "Balance" : p.kind === "installment" ? "Installment" : "Other"}</span>
                    <span className="block truncate text-xs text-muted-foreground">{p.reference}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Money minor={p.amountMinor} />
                    {p.status === "active" ? <ActionButton size="xs" variant="ghost" confirm="Void this tax payment?" run={voidTaxPaymentAction.bind(null, String(p._id))}>Void</ActionButton> : null}
                  </span>
                </li>
              ))}
              {!payments.length ? <li className="py-2 text-muted-foreground">Nothing recorded yet.</li> : null}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
