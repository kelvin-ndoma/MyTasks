import Link from "next/link";
import { requireOwner } from "@/lib/session";
import { openInvoices } from "@/services/invoices";
import { formOptions } from "@/lib/options";
import { formatDate } from "@/lib/dates";
import { EmptyState, Money, PageHeader, StatusBadge } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Record payment" };

export default async function NewPayment() {
  const owner = await requireOwner();
  const [open, opts] = await Promise.all([openInvoices(owner.id), formOptions(owner.id)]);
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Record a payment"
        description="Choose the invoice being paid."
        actions={<Link href="/payments/received" className={buttonVariants({ size: "sm" })}>Money received without an invoice</Link>}
      />
      {open.length === 0 ? (
        <EmptyState title="No open invoices" action={<Link href="/invoices?state=draft" className={buttonVariants({ size: "sm" })}>See drafts to issue</Link>}>Issue an invoice first, then record payments against it.</EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {open.map(({ invoice: i, figures: f }) => (
            <li key={String(i._id)}>
              <Link href={`/invoices/${i._id}#record`} className="flex items-center justify-between gap-3 p-3 hover:bg-muted">
                <div>
                  <div className="font-medium">{i.number} · {opts.clientName.get(String(i.clientId))}</div>
                  <div className="text-xs text-muted-foreground">Due {formatDate(i.dueDate)} {f.overdue ? <StatusBadge value="overdue" /> : null}</div>
                </div>
                <div className="text-right"><Money minor={f.balanceMinor} currency={i.currency} className="font-semibold" /><div className="text-xs text-muted-foreground">balance</div></div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
