import { requireOwner } from "@/lib/session";
import { listSalary } from "@/services/ledger";
import { todayInNairobi, formatDate } from "@/lib/dates";
import { EmptyState, Money, PageHeader, Section, StatusBadge, DownloadLink } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { TextField } from "@/components/app/fields";
import { SalaryForm } from "./salary-form";
import { createSalaryAction, reverseSalaryAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Salary" };

export default async function SalaryPage() {
  const owner = await requireOwner();
  const rows = await listSalary(owner.id);
  const today = todayInNairobi();
  return (
    <div className="space-y-4">
      <PageHeader title="Employment salary" description="Actual employment pay from payslips — separate from contractor fees. Client retainers belong on invoices, not here." actions={<DownloadLink href="/api/exports/salary" className={buttonVariants({ size: "sm", variant: "ghost" })}>Export CSV</DownloadLink>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Section title="Payslips">
          {!rows.length ? <EmptyState title="No salary recorded" /> : (
            <ul className="divide-y text-sm">
              {rows.map((s) => (
                <li key={String(s._id)} className={`py-2 ${s.status === "reversed" ? "opacity-60" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{s.employer} · {s.periodMonth}</span>
                    <StatusBadge value={s.status ?? "active"} />
                  </div>
                  <div className="mt-1 grid grid-cols-2 gap-x-4 text-xs sm:grid-cols-4">
                    <span>Gross <Money minor={s.grossMinor} currency={s.currency} /></span>
                    <span>PAYE <Money minor={s.payeMinor} currency={s.currency} /></span>
                    <span>Other <Money minor={s.otherDeductions.reduce((a, d) => a + d.amountMinor, 0)} currency={s.currency} /></span>
                    <span>Net <Money minor={s.netMinor} currency={s.currency} className="font-semibold" /></span>
                  </div>
                  <div className="text-xs text-muted-foreground">Paid {formatDate(s.payDate)}{s.otherDeductions.length ? ` · ${s.otherDeductions.map((d) => d.label).join(", ")}` : ""}{s.reversalReason ? ` · reversed: ${s.reversalReason}` : ""}</div>
                  {s.status === "active" ? (
                    <details className="mt-1 text-xs"><summary className="cursor-pointer text-muted-foreground">Reverse</summary>
                      <ActionForm action={reverseSalaryAction} className="mt-2 flex items-end gap-2 space-y-0"><input type="hidden" name="id" value={String(s._id)} /><TextField label="Reason" name="reason" required /><SubmitButton size="sm" variant="destructive">Reverse</SubmitButton></ActionForm>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Record payslip"><SalaryForm action={createSalaryAction} today={today} /></Section>
      </div>
    </div>
  );
}
