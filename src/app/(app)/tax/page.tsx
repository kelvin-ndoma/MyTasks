import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, ChevronDown, ListChecks, ShieldCheck } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { computeTaxEstimate, getApplicability, getTaxProfile, listSavedEstimates, openObligations, type EstimateLine } from "@/services/tax";
import { diffDays, formatDate, formatTimestamp, todayInNairobi } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { Money, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/bits";
import { ActionButton } from "@/components/app/action-button";
import { saveEstimateAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { YearNav, taxYears } from "./year-nav";

export const metadata = { title: "Tax" };

/** One step of the calculation; expands to the records behind it. Zero lines are hidden by the caller. */
const PLAIN: Record<string, string> = {
  contractor: "Income from clients",
  employment: "Salary (gross)",
  other: "Other income",
  expenses: "Allowable business expenses",
  taxable: "Taxable income",
  gross_tax: "Tax at Kenyan rates",
  relief: "Personal relief",
  liability: "Tax for the year",
  paye: "PAYE already deducted",
  wht: "Withholding (verified certificates)",
  installments: "Installments paid",
  tax_payments: "Other tax payments",
  balance: "Still to pay",
  wht_received: "Certificate received, not yet verified",
  wht_pending: "Deducted, no certificate yet",
};

function Step({ line, op, strong }: { line: EstimateLine; op?: "+" | "−" | "="; strong?: boolean }) {
  const row = (
    <div className={cn("flex items-baseline justify-between gap-3 py-2", strong && "font-semibold")}>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="w-3 shrink-0 text-center text-muted-foreground">{op ?? ""}</span>
        <span className="min-w-0" title={line.label}>{PLAIN[line.key] ?? line.label}</span>
        {line.sources.length ? <span className="hidden shrink-0 text-xs font-normal text-muted-foreground sm:inline">· {line.sources.length} record{line.sources.length === 1 ? "" : "s"}</span> : null}
      </span>
      {line.amountMinor === null ? <span className="text-sm text-warning">not calculated</span> : <Money minor={line.amountMinor} />}
    </div>
  );
  if (!line.sources.length) return <li className={cn(strong && "border-t")}>{row}</li>;
  return (
    <li className={cn(strong && "border-t")}>
      <details className="group">
        <summary className="cursor-pointer list-none rounded-md hover:bg-muted/50 [&::-webkit-details-marker]:hidden">{row}</summary>
        <ul className="mb-2 ml-5 max-h-60 overflow-y-auto rounded-md bg-muted/50 p-2 text-xs">
          {line.sources.map((s) => (
            <li key={`${s.type}:${s.id}`} className="flex justify-between gap-2 py-0.5">
              {s.href ? <Link href={s.href} className="truncate underline-offset-2 hover:underline">{s.label}</Link> : <span className="truncate">{s.label}</span>}
              <Money minor={s.amountMinor} />
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

const nonZero = (l: EstimateLine) => l.amountMinor === null || l.amountMinor !== 0;

export default async function TaxPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const owner = await requireOwner();
  const today = todayInNairobi();
  const current = Number(today.slice(0, 4));
  const year = Number((await searchParams).year) || current;
  const [est, profile, checklist, saved, deadlines] = await Promise.all([
    computeTaxEstimate(owner.id, year, today),
    getTaxProfile(owner.id, year),
    getApplicability(owner.id, year),
    listSavedEstimates(owner.id, year),
    openObligations(owner.id, year),
  ]);
  const L = est.lines;
  const answered = checklist.filter((c) => c.status !== "pending").length;
  const todo = est.missing;
  const pendingWht = [est.pendingCredits.withholdingCertificateReceived, est.pendingCredits.withholdingNoCertificate].filter((l) => (l.amountMinor ?? 0) > 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Tax · ${year}`}
        description="Your estimated income tax, what's paid, and what's due next. An estimate from your records — nothing is filed with KRA."
        actions={<YearNav year={year} base="/tax" years={taxYears(current)} />}
      />

      {/* ---------- Not set up yet: one clear next step */}
      {!L ? (
        <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
          <div className="rounded-2xl border bg-card p-6">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="size-5" /></div>
            <h2 className="mt-4 text-lg font-semibold">Turn on your {year} tax estimate</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              {profile ? "Your tax profile is saved but not confirmed yet." : "Answer four quick questions so the app knows how you're taxed."} It takes about two minutes, and you can change it any time.
            </p>
            <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
              {["Estimated tax for the year", "How much to set aside", "Next tax deadline"].map((t) => (
                <li key={t} className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2"><CheckCircle2 className="size-4 shrink-0 text-primary" /> {t}</li>
              ))}
            </ul>
            <Link href={`/tax/profile?year=${year}`} className={cn(buttonVariants(), "mt-5")}>
              {profile ? "Review and confirm profile" : "Set up tax profile"} <ArrowRight />
            </Link>
          </div>
          <Deadlines deadlines={deadlines} today={today} year={year} />
        </div>
      ) : (
        <>
          {/* ---------- The numbers that matter */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label={`Estimated tax for ${year}`} value={<Money minor={L.liability.amountMinor} />} hint={L.taxableIncome.amountMinor !== null ? `On ${formatMoney(L.taxableIncome.amountMinor)} taxable income` : "Taxable income not calculated"} />
            <StatCard label="Paid so far" value={<Money minor={L.totalCredits.amountMinor} />} hint="Tax payments, PAYE and verified withholding" href={`/tax/obligations?year=${year}`} />
            <StatCard label="Still to pay" value={<Money minor={L.balance.amountMinor} />} hint={(L.balance.amountMinor ?? 0) > 0 ? "Before the balance due date" : "Nothing outstanding on these records"} tone={(L.balance.amountMinor ?? 0) > 0 ? "warn" : "good"} />
            <StatCard
              label="Set aside"
              value={<Money minor={est.reserve.setAsideMinor} />}
              hint={est.reserve.suggestedReserveMinor ? `Set aside ${formatMoney(est.reserve.suggestedReserveMinor)} more` : "You've set aside enough"}
              href="/transfers"
              tone={est.reserve.suggestedReserveMinor ? "warn" : "good"}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
            {/* ---------- How it's worked out */}
            <Section
              title="How it's worked out"
              actions={<span className="hidden text-xs text-muted-foreground sm:inline">KES · tap a line to see its records</span>}
            >
              <ul className="text-sm">
                <Step line={L.contractorIncome} />
                {nonZero(L.employmentIncome) ? <Step line={L.employmentIncome} op="+" /> : null}
                {nonZero(L.otherIncome) ? <Step line={L.otherIncome} op="+" /> : null}
                {nonZero(L.allowableExpenses) ? <Step line={L.allowableExpenses} op="−" /> : null}
                <Step line={L.taxableIncome} op="=" strong />
                <Step line={L.grossTax} />
                <Step line={L.personalRelief} op="−" />
                <Step line={L.liability} op="=" strong />
                {nonZero(L.payeCredit) ? <Step line={L.payeCredit} op="−" /> : null}
                {nonZero(L.withholdingVerified) ? <Step line={L.withholdingVerified} op="−" /> : null}
                {nonZero(L.installmentsPaid) ? <Step line={L.installmentsPaid} op="−" /> : null}
                {nonZero(L.otherTaxPayments) ? <Step line={L.otherTaxPayments} op="−" /> : null}
                <Step line={L.balance} op="=" strong />
              </ul>
              {est.bandLines.length ? (
                <details className="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-medium text-muted-foreground">Tax bands used</summary>
                  <table className="mt-2 w-full">
                    <tbody>
                      {est.bandLines.map((b, i) => (
                        <tr key={i} className="border-b last:border-0">
                          <td className="py-1">{formatMoney(b.fromMinor)} – {b.toMinor === null ? "above" : formatMoney(b.toMinor)}</td>
                          <td>{(Number(b.rate) * 100).toFixed(1)}%</td>
                          <td className="text-right"><Money minor={b.taxMinor} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              ) : null}
              <p className="mt-3 text-xs text-muted-foreground">
                Based on records up to {formatDate(est.asOf)} ({est.incomeBasis === "accrual" ? "income counted when invoiced" : "income counted when received"}).{" "}
                <Link href={`/tax/profile?year=${year}`} className="underline">Tax profile</Link>
              </p>
            </Section>

            <div className="space-y-5">
              <Deadlines deadlines={deadlines} today={today} year={year} />

              {todo.length ? (
                <Section title={`To do (${todo.length})`}>
                  <ul className="space-y-2 text-sm">
                    {todo.map((m) => (
                      <li key={m.key}>
                        <Link href={m.href} className="flex items-start gap-2 hover:text-primary">
                          <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", m.blocking ? "text-warning" : "text-muted-foreground")} />
                          <span>{m.message}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Section>
              ) : null}

              {pendingWht.length ? (
                <Section title="Withholding not yet counted">
                  <ul className="text-sm">{pendingWht.map((l) => <Step key={l.key} line={l} />)}</ul>
                  <Link href="/tax/withholding" className="mt-1 inline-block text-xs underline">Verify certificates</Link>
                </Section>
              ) : null}
            </div>
          </div>
        </>
      )}

      {/* ---------- Quiet footer: checklist progress, snapshots, rules */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href={`/tax/checklist?year=${year}`} className="flex items-center gap-3 rounded-xl border bg-card p-4 hover:border-primary/40">
          <ListChecks className="size-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Checklist: {answered} of {checklist.length} answered</span>
            <span className="block text-xs text-muted-foreground">Turnover Tax, VAT, eTIMS, installments and more</span>
          </span>
          <ArrowRight className="size-4 text-muted-foreground" />
        </Link>
        <div className="flex items-center gap-3 rounded-xl border bg-card p-4">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Snapshots</span>
            <span className="block text-xs text-muted-foreground">{saved.length ? `${saved.length} saved · latest ${formatTimestamp(saved[0].createdAt)}` : "Save the estimate to compare later"}</span>
          </span>
          {L ? <ActionButton run={saveEstimateAction.bind(null, year)}>Save now</ActionButton> : null}
        </div>
      </div>

      {saved.length || est.rulesUsed.length ? (
        <details className="group rounded-xl border bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
            Details: rules used{saved.length ? " and saved snapshots" : ""}
            <ChevronDown className="size-4 text-muted-foreground transition group-open:rotate-180" />
          </summary>
          <div className="space-y-4 border-t px-4 py-3 text-xs">
            {est.rulesUsed.length ? (
              <div>
                <p className="mb-1 font-medium">Rules used</p>
                <ul className="space-y-1 text-muted-foreground">
                  {est.rulesUsed.map((r) => <li key={r.key}>{r.title} (v{r.version}, checked {r.verifiedOn ? formatDate(r.verifiedOn) : "—"})</li>)}
                </ul>
                <Link href="/tax/rules" className="mt-1 inline-block underline">All rules and official sources</Link>
              </div>
            ) : null}
            {saved.length ? (
              <div>
                <p className="mb-1 font-medium">Saved snapshots</p>
                <ul className="divide-y">
                  {saved.map((s) => (
                    <li key={String(s._id)} className="flex justify-between gap-2 py-1.5">
                      <span>{formatTimestamp(s.createdAt)} · records to {formatDate(s.asOf)} <StatusBadge value={s.state} /></span>
                      <span>balance <Money minor={(s.result as { lines?: { balance?: { amountMinor: number | null } } })?.lines?.balance?.amountMinor ?? null} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function Deadlines({ deadlines, today, year }: { deadlines: { _id: unknown; label: string; dueDate?: string | null; status: string }[]; today: string; year: number }) {
  return (
    <Section title="Next deadlines" actions={<Link href={`/tax/obligations?year=${year}`} className="text-xs underline">All deadlines</Link>}>
      {deadlines.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing open for {year}.</p>
      ) : (
        <ul className="space-y-3">
          {deadlines.slice(0, 3).map((o) => {
            const days = o.dueDate ? diffDays(o.dueDate, today) : null; // days until due
            return (
              <li key={String(o._id)} className="flex items-start gap-3">
                <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg", days !== null && days < 0 ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
                  <CalendarClock className="size-4" />
                </span>
                <span className="min-w-0 text-sm">
                  <span className="block font-medium">{o.label}</span>
                  <span className={cn("block text-xs", days !== null && days < 0 ? "text-destructive" : "text-muted-foreground")}>
                    {o.dueDate
                      ? `${formatDate(o.dueDate)} · ${days! < 0 ? `${-days!} days overdue` : days === 0 ? "today" : `in ${days} days`}`
                      : "Due date to confirm"}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
