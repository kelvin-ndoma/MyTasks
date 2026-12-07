import Link from "next/link";
import { FilterForm } from "@/components/app/filter-form";
import { countActive } from "@/lib/filters";
import { requireOwner } from "@/lib/session";
import { invoiceFilter, listInvoices } from "@/services/invoices";
import { formOptions } from "@/lib/options";
import { formatDate } from "@/lib/dates";
import { EmptyState, Money, PageHeader, Pagination, StatusBadge, label } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";
import { selectClass } from "@/components/app/fields";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export const metadata = { title: "Invoices" };

const STATES = [
  ["open", "Open"],
  ["overdue", "Overdue"],
  ["draft", "Drafts"],
  ["paid", "Paid"],
  ["void", "Void"],
  ["all", "All"],
] as const;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const f = invoiceFilter.parse({ ...sp, state: sp.state ?? "open" });
  const [res, opts] = await Promise.all([listInvoices(owner.id, f), formOptions(owner.id)]);
  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
    return `/invoices?${p.toString()}`;
  };
  return (
    <div>
      <PageHeader
        title="Invoices"
        description="Payment state is derived from invoice and payment records. Gross billed, cash received and withholding are always shown separately."
        actions={
          <>
            <a href={`/api/exports/invoices${f.from || f.to ? `?from=${f.from ?? ""}&to=${f.to ?? ""}` : ""}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>Export CSV</a>
            <Link href="/invoices/new" className={buttonVariants({ size: "sm" })}>New invoice</Link>
          </>
        }
      />
      <nav className="-mx-3 mb-3 flex gap-1.5 overflow-x-auto px-3" aria-label="Invoice state">
        {STATES.map(([v, l]) => (
          <Link key={v} href={qs({ state: v, page: undefined })} className={cn("shrink-0 rounded-full border px-3 py-1 text-sm", f.state === v ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>{l}</Link>
        ))}
      </nav>
      <FilterForm active={countActive(sp, ["client", "kind", "from", "to"])} className="grid-cols-2 gap-2 sm:grid-cols-5">
        <input type="hidden" name="state" value={f.state} />
        <select name="client" defaultValue={sp.client ?? ""} className={selectClass} aria-label="Client">
          <option value="">All clients</option>
          {opts.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="kind" defaultValue={sp.kind ?? ""} className={selectClass} aria-label="Type">
          <option value="">All types</option>
          {["retainer", "milestone", "one_off", "reimbursement"].map((k) => <option key={k} value={k}>{label(k)}</option>)}
        </select>
        <input type="date" name="from" defaultValue={sp.from} className={selectClass} aria-label="Issued from" />
        <input type="date" name="to" defaultValue={sp.to} className={selectClass} aria-label="Issued to" />
        <button className={cn(buttonVariants({ variant: "outline" }), "h-9")}>Apply filters</button>
      </FilterForm>
      {res.items.length === 0 ? (
        <EmptyState title="No invoices here" action={<Link href="/invoices/new" className={buttonVariants({ size: "sm" })}>Create an invoice</Link>} />
      ) : (
        <>
        {/* Phones: one card per invoice with the figures that matter */}
        <ul className="divide-y overflow-hidden rounded-xl border bg-card sm:hidden">
          {res.items.map(({ invoice: i, figures: fg }) => (
            <li key={String(i._id)}>
              <Link href={`/invoices/${i._id}`} className="block px-3 py-3 active:bg-muted">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{opts.clientName.get(String(i.clientId))}</div>
                    <div className="text-xs text-muted-foreground">{i.number ?? "Draft"} · {label(i.kind)} · due {formatDate(i.dueDate)}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money minor={i.status === "issued" ? fg.balanceMinor : fg.totalMinor} currency={i.currency} className="font-semibold" />
                    <div className="text-[11px] text-muted-foreground">{i.status === "issued" ? "balance" : "total"}</div>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <StatusBadge value={fg.state} />
                  {fg.overdue ? <StatusBadge value="overdue" /> : null}
                  {fg.withholdingMinor ? <span className="text-[11px] text-muted-foreground">· WHT <Money minor={fg.withholdingMinor} currency={i.currency} /></span> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto rounded-xl border bg-card sm:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Client</TableHead>
                <TableHead className="hidden md:table-cell">Issued</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Cash</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Withheld</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {res.items.map(({ invoice: i, figures: fg }) => (
                <TableRow key={String(i._id)}>
                  <TableCell><Link className="font-medium hover:text-primary" href={`/invoices/${i._id}`}>{i.number ?? "Draft"}</Link><div className="text-xs text-muted-foreground">{label(i.kind)}</div></TableCell>
                  <TableCell className="max-w-40 truncate">{opts.clientName.get(String(i.clientId))}</TableCell>
                  <TableCell className="hidden md:table-cell">{formatDate(i.issueDate)}</TableCell>
                  <TableCell>{formatDate(i.dueDate)}</TableCell>
                  <TableCell className="space-x-1"><StatusBadge value={fg.state} />{fg.overdue ? <StatusBadge value="overdue" /> : null}</TableCell>
                  <TableCell className="text-right"><Money minor={fg.totalMinor} currency={i.currency} /></TableCell>
                  <TableCell className="hidden text-right lg:table-cell"><Money minor={fg.cashReceivedMinor} currency={i.currency} /></TableCell>
                  <TableCell className="hidden text-right lg:table-cell"><Money minor={fg.withholdingMinor} currency={i.currency} /></TableCell>
                  <TableCell className="text-right font-medium"><Money minor={i.status === "issued" ? fg.balanceMinor : null} currency={i.currency} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </>
      )}
      <Pagination page={res.page} pages={res.pages} href={(p) => qs({ page: p })} />
    </div>
  );
}
