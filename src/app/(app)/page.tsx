import Link from "next/link";
import { AlertTriangle, Banknote, CheckSquare, FileText, Receipt } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { dashboardData } from "@/services/insights";
import { listClients } from "@/services/clients";
import { formatDate, diffDays } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { Money, PageHeader, Section, StatCard, StatusBadge, label } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata = { title: "Home" };

type TaskLite = { _id: unknown; title: string; dueDate?: string | null; clientId?: unknown; priority?: string | null };

function TaskList({ tasks, names, today, empty }: { tasks: TaskLite[]; names: Map<string, string>; today: string; empty: string }) {
  if (!tasks.length) return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y">
      {tasks.slice(0, 6).map((t) => (
        <li key={String(t._id)} className="py-2">
          <Link href={`/tasks/${t._id}`} className="block hover:text-primary">
            <div className="truncate text-sm font-medium">{t.title}</div>
            <div className="flex gap-2 text-xs text-muted-foreground">
              <span>{t.clientId ? names.get(String(t.clientId)) : "Internal"}</span>
              {t.dueDate ? <span className={cn(t.dueDate < today && "text-destructive")}>{formatDate(t.dueDate)}</span> : null}
              {t.priority === "high" || t.priority === "urgent" ? <span className="text-warning">{label(t.priority)}</span> : null}
            </div>
          </Link>
        </li>
      ))}
      {tasks.length > 6 ? <li className="pt-2 text-xs text-muted-foreground">+{tasks.length - 6} more</li> : null}
    </ul>
  );
}

export default async function Dashboard() {
  const owner = await requireOwner();
  const [d, clients] = await Promise.all([dashboardData(owner.id), listClients(owner.id, { includeArchived: true })]);
  const names = new Map(clients.map((c) => [String(c._id), c.name]));
  const m = d.money;
  const a = d.attention;
  const attentionCount =
    a.overdueInvoices.length + a.missingCertificates.length + a.missingDocuments.length + a.obligations.length + a.unconfirmedObligations.length + (a.vatPrompt ? 1 : 0) + a.reimbursables.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Today · ${formatDate(d.today)}`}
        description="What needs your attention. Every figure links to the records behind it."
        actions={
          <>
            <Link href="/tasks/new" className={buttonVariants({ size: "sm" })}><CheckSquare /> New task</Link>
            <Link href="/invoices/new" className={buttonVariants({ size: "sm", variant: "outline" })}><FileText /> New invoice</Link>
            <Link href="/payments/received" className={buttonVariants({ size: "sm", variant: "outline" })}><Banknote /> Money received</Link>
            <Link href="/expenses/new" className={buttonVariants({ size: "sm", variant: "outline" })}><Receipt /> Add expense</Link>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Section title={`Overdue (${d.tasks.overdue.length})`} actions={<Link className="text-xs underline" href="/work?view=overdue">View</Link>} className={d.tasks.overdue.length ? "border-destructive/30" : ""}>
          <TaskList tasks={d.tasks.overdue} names={names} today={d.today} empty="Nothing overdue." />
        </Section>
        <Section title={`Due today (${d.tasks.dueToday.length})`} actions={<Link className="text-xs underline" href="/work?view=today">View</Link>}>
          <TaskList tasks={d.tasks.dueToday} names={names} today={d.today} empty="Nothing due today." />
        </Section>
        <Section title={`Next 7 days (${d.tasks.next7.length})`} actions={<Link className="text-xs underline" href="/work?view=upcoming">View</Link>}>
          <TaskList tasks={d.tasks.next7} names={names} today={d.today} empty="Clear week ahead." />
        </Section>
        <Section title={`Waiting on clients (${d.tasks.waiting.length})`} actions={<Link className="text-xs underline" href="/work?view=waiting">View</Link>}>
          <TaskList tasks={d.tasks.waiting} names={names} today={d.today} empty="No one is holding you up." />
        </Section>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-semibold">Money this month <span className="font-normal text-muted-foreground">({formatDate(m.monthFrom)} – {formatDate(m.monthTo)}, KES)</span></h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          <StatCard label="Cash received" value={<Money minor={m.cashReceivedMinor} />} href={`/payments?from=${m.monthFrom}&to=${m.monthTo}`} hint={m.withheldMonthMinor ? `+ ${formatMoney(m.withheldMonthMinor)} withheld (not cash)` : "Money that landed"} tone="good" />
          <StatCard label="Expenses paid" value={<Money minor={m.expensesPaidMinor} />} href={`/expenses?from=${m.monthFrom}&to=${m.monthTo}`} hint="Business & mixed, full amount" />
          <StatCard label="Gross billed" value={<Money minor={m.grossBilledMinor} />} href={`/invoices?from=${m.monthFrom}&to=${m.monthTo}&state=all`} hint={m.usdUnconverted ? `${m.usdUnconverted} USD invoice(s) without KES rate excluded` : "Issued invoices this month"} />
          <StatCard label="Overdue balances" value={<Money minor={m.overdueBalanceMinor} />} href="/invoices?state=overdue" hint={`${a.overdueInvoices.length} invoice(s)`} tone={m.overdueBalanceMinor ? "warn" : "default"} />
          <StatCard label="All outstanding" value={<Money minor={m.outstandingMinor} />} href="/invoices?state=open" hint={m.foreignOpenCount ? `incl. ${m.foreignOpenCount} foreign-currency` : "Issued, unpaid balance"} />
          <StatCard
            label={`Suggested tax set-aside (${d.tax.year})`}
            value={d.tax.suggestedReserveMinor === null ? <span className="text-sm font-medium text-muted-foreground">Not available</span> : <Money minor={d.tax.suggestedReserveMinor} />}
            href="/tax"
            hint={d.tax.state === "disabled" ? (d.tax.disabledReason ?? "Confirm your tax profile") : d.tax.state === "incomplete" ? `Estimate incomplete · ${d.tax.missingCount} item(s) to resolve` : `Set aside so far ${formatMoney(d.tax.setAsideMinor)}`}
            tone={d.tax.state === "complete" ? "default" : "warn"}
          />
        </div>
      </div>

      <Section title={`Attention list${attentionCount ? ` (${attentionCount})` : ""}`}>
        {attentionCount === 0 ? (
          <p className="text-sm text-muted-foreground">All clear: no overdue invoices, missing certificates or documents, or upcoming tax reminders.</p>
        ) : (
          <ul className="divide-y text-sm">
            {a.overdueInvoices.map((r) => (
              <li key={String(r.invoice._id)} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/invoices/${r.invoice._id}`} className="min-w-0 hover:text-primary">
                  <StatusBadge value="overdue" /> <span className="font-medium">{r.invoice.number}</span> · {r.clientName}
                  <span className="text-muted-foreground"> · due {formatDate(r.invoice.dueDate)} ({diffDays(d.today, r.invoice.dueDate)} days late)</span>
                </Link>
                <Money minor={r.figures.balanceMinor} currency={r.invoice.currency} className="font-medium" />
              </li>
            ))}
            {a.obligations.map((o) => (
              <li key={String(o._id)} className="flex items-center justify-between gap-3 py-2">
                <Link href="/tax/obligations" className="hover:text-primary"><StatusBadge value={o.dueDate! < d.today ? "overdue" : "upcoming"} text="Tax" /> {o.label}</Link>
                <span className={cn("text-xs", o.dueDate! < d.today ? "text-destructive" : "text-muted-foreground")}>due {formatDate(o.dueDate)}</span>
              </li>
            ))}
            {a.unconfirmedObligations.map((o) => (
              <li key={String(o._id)} className="py-2">
                <Link href="/tax/obligations" className="hover:text-primary"><StatusBadge value="needs_confirmation" text="Tax date" /> {o.label}: due date needs confirmation</Link>
              </li>
            ))}
            {a.missingCertificates.length ? (
              <li className="py-2">
                <Link href="/tax/withholding" className="hover:text-primary"><StatusBadge value="pending_certificate" text="WHT" /> {a.missingCertificates.length} payment(s) with withholding but no certificate ({[...new Set(a.missingCertificates.map((p) => p.clientName))].join(", ")})</Link>
              </li>
            ) : null}
            {a.certificatesToVerify ? (
              <li className="py-2"><Link href="/tax/withholding" className="hover:text-primary"><StatusBadge value="received" text="WHT" /> {a.certificatesToVerify} certificate(s) to verify on iTax</Link></li>
            ) : null}
            {a.missingDocuments.length ? (
              <li className="py-2">
                <Link href="/expenses?document=missing" className="hover:text-primary"><StatusBadge value="missing" text="Docs" /> {a.missingDocuments.length} business expense(s) without a receipt or eTIMS invoice</Link>
              </li>
            ) : null}
            {a.unreviewedExpenses ? (
              <li className="py-2"><Link href="/expenses?review=needs_review" className="hover:text-primary"><StatusBadge value="needs_review" text="Review" /> {a.unreviewedExpenses} expense(s) need a tax decision</Link></li>
            ) : null}
            {a.reimbursables.length ? (
              <li className="py-2"><Link href="/expenses?reimbursable=outstanding" className="hover:text-primary"><StatusBadge value="outstanding" text="Reimburse" /> {a.reimbursables.length} reimbursable expense(s) not yet billed</Link></li>
            ) : null}
            {a.vatPrompt ? (
              <li className="flex items-start gap-2 py-2">
                <AlertTriangle className="mt-0.5 size-4 text-warning" />
                <Link href="/tax/checklist" className="hover:text-primary">Invoiced revenue over the last 12 months is {formatMoney(a.vatPrompt.totalMinor)}, at or above KRA&apos;s VAT registration threshold. Review VAT applicability — it depends on whether your supplies are taxable.</Link>
              </li>
            ) : null}
          </ul>
        )}
      </Section>
    </div>
  );
}
