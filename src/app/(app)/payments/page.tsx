import Link from "next/link";
import { FilterForm } from "@/components/app/filter-form";
import { countActive } from "@/lib/filters";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/lib/session";
import { listPayments, paymentFilter } from "@/services/payments";
import { formOptions } from "@/lib/options";
import { formatDate } from "@/lib/dates";
import { Invoice } from "@/models/finance";
import { EmptyState, Money, PageHeader, Pagination, StatusBadge, label } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";
import { selectClass } from "@/components/app/fields";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Payments" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const f = paymentFilter.parse(sp);
  const [res, opts] = await Promise.all([listPayments(owner.id, f), formOptions(owner.id)]);
  const numbers = new Map((await Invoice.find({ ownerId: owner.id, _id: { $in: res.items.map((p) => p.invoiceId) } }).select({ number: 1 }).lean()).map((i) => [String(i._id), i.number]));
  const qs = (patch: Record<string, string | number | undefined>) => `/payments?${new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString()}`;
  return (
    <div>
      <PageHeader
        title="Payments received"
        description="Cash received, withholding and fees are kept as separate amounts."
        actions={
          <>
            <a href={`/api/exports/payments${f.from || f.to ? `?from=${f.from ?? ""}&to=${f.to ?? ""}` : ""}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>Export CSV</a>
            <Link href="/payments/new" className={buttonVariants({ size: "sm", variant: "outline" })}>Against an invoice</Link>
            <Link href="/payments/received" className={buttonVariants({ size: "sm" })}>Money received</Link>
          </>
        }
      />
      <FilterForm active={countActive(sp, ["client", "from", "to", "includeReversed"])} className="grid-cols-2 gap-2 sm:grid-cols-5">
        <select name="client" defaultValue={sp.client ?? ""} className={selectClass} aria-label="Client">
          <option value="">All clients</option>
          {opts.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" name="from" defaultValue={sp.from} className={selectClass} aria-label="From" />
        <input type="date" name="to" defaultValue={sp.to} className={selectClass} aria-label="To" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="includeReversed" value="1" defaultChecked={!!sp.includeReversed} /> Show reversed</label>
        <button className={cn(buttonVariants({ variant: "outline" }), "h-9")}>Apply filters</button>
      </FilterForm>
      {res.items.length === 0 ? (
        <EmptyState title="No payments in this range" />
      ) : (
        <>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card sm:hidden">
          {res.items.map((p) => (
            <li key={String(p._id)}>
              <Link href={`/invoices/${p.invoiceId}`} className={cn("block px-3 py-3 active:bg-muted", p.status === "reversed" && "opacity-60")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{opts.clientName.get(String(p.clientId))}</div>
                    <div className="text-xs text-muted-foreground">{formatDate(p.date)} · {label(p.method)}{p.reference ? ` · ${p.reference}` : ""}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money minor={p.cashReceivedMinor} currency={p.currency} className="font-semibold" />
                    <div className="text-[11px] text-muted-foreground">cash received</div>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <span>{numbers.get(String(p.invoiceId)) ?? "—"}</span>
                  {p.withholdingMinor ? <span>· WHT <Money minor={p.withholdingMinor} currency={p.currency} /></span> : null}
                  {p.feeMinor ? <span>· fee <Money minor={p.feeMinor} currency={p.currency} /></span> : null}
                  {p.status === "reversed" ? <StatusBadge value="reversed" /> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto rounded-xl border bg-card sm:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead><TableHead>Client</TableHead><TableHead>Invoice</TableHead><TableHead>Method</TableHead>
                <TableHead className="text-right">Cash</TableHead><TableHead className="text-right">Withheld</TableHead><TableHead className="text-right">Fee</TableHead><TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {res.items.map((p) => (
                <TableRow key={String(p._id)}>
                  <TableCell>{formatDate(p.date)}</TableCell>
                  <TableCell className="max-w-36 truncate">{opts.clientName.get(String(p.clientId))}</TableCell>
                  <TableCell><Link className="hover:text-primary" href={`/invoices/${p.invoiceId}`}>{numbers.get(String(p.invoiceId)) ?? "—"}</Link></TableCell>
                  <TableCell>{label(p.method)}<div className="text-xs text-muted-foreground">{p.reference}</div></TableCell>
                  <TableCell className="text-right"><Money minor={p.cashReceivedMinor} currency={p.currency} />{p.fx ? <div className="text-[10px] text-muted-foreground">KES saved</div> : null}</TableCell>
                  <TableCell className="text-right"><Money minor={p.withholdingMinor} currency={p.currency} /></TableCell>
                  <TableCell className="text-right"><Money minor={p.feeMinor} currency={p.currency} /></TableCell>
                  <TableCell><StatusBadge value={p.status ?? "active"} /></TableCell>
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
