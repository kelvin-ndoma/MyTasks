import Link from "next/link";
import { FilterForm } from "@/components/app/filter-form";
import { countActive } from "@/lib/filters";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/lib/session";
import { expenseFilter, listExpenses } from "@/services/ledger";
import { formOptions } from "@/lib/options";
import { addDays, formatDate, todayInNairobi } from "@/lib/dates";
import { EXPENSE_CATEGORIES } from "@/models/finance";
import { EmptyState, Money, PageHeader, Pagination, Section, StatusBadge } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { TextField, selectClass } from "@/components/app/fields";
import { invoiceReimbursablesAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const f = expenseFilter.parse(sp);
  const [res, opts] = await Promise.all([listExpenses(owner.id, f), formOptions(owner.id)]);
  const today = todayInNairobi();
  const qs = (patch: Record<string, string | number | undefined>) => `/expenses?${new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString()}`;
  const outstandingView = f.reimbursable === "outstanding";
  return (
    <div className="space-y-4">
      <PageHeader
        title="Expenses"
        description="Business share and tax treatment are tracked separately. Personal spending is excluded automatically."
        actions={
          <>
            <a href={`/api/exports/expenses${f.from || f.to ? `?from=${f.from ?? ""}&to=${f.to ?? ""}` : ""}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>Export CSV</a>
            <Link href="/expenses/new" className={buttonVariants({ size: "sm" })}>Add expense</Link>
          </>
        }
      />
      <FilterForm active={countActive(sp, ["from", "to", "category", "client", "review", "document", "reimbursable"])} className="grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        <input type="date" name="from" defaultValue={sp.from} className={selectClass} aria-label="From" />
        <input type="date" name="to" defaultValue={sp.to} className={selectClass} aria-label="To" />
        <select name="category" defaultValue={sp.category ?? ""} className={selectClass} aria-label="Category"><option value="">All categories</option>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        <select name="client" defaultValue={sp.client ?? ""} className={selectClass} aria-label="Client"><option value="">All clients</option>{opts.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select name="review" defaultValue={sp.review ?? ""} className={selectClass} aria-label="Tax review"><option value="">Any tax status</option><option value="needs_review">Needs review</option><option value="confirmed_allowable">Allowable</option><option value="excluded">Excluded</option></select>
        <select name="document" defaultValue={sp.document ?? ""} className={selectClass} aria-label="Document"><option value="">Any document</option><option value="missing">Missing</option><option value="attached">Attached</option><option value="reference_only">Reference only</option></select>
        <select name="reimbursable" defaultValue={sp.reimbursable ?? ""} className={selectClass} aria-label="Reimbursable"><option value="">Reimbursable: any</option><option value="outstanding">Outstanding</option><option value="invoiced">Invoiced</option><option value="reimbursed">Reimbursed</option></select>
        <button className={cn(buttonVariants({ variant: "outline" }), "h-9")}>Apply filters</button>
      </FilterForm>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span>Total (KES): <Money minor={res.totals.kesMinor} className="font-semibold" /></span>
        <span>Business share (KES): <Money minor={res.totals.businessKesMinor} className="font-semibold" /></span>
        <span className="text-muted-foreground">{res.total} record(s)</span>
      </div>
      {res.items.length === 0 ? (
        <EmptyState title="No expenses match" action={<Link href="/expenses/new" className={buttonVariants({ size: "sm" })}>Add expense</Link>} />
      ) : (
        <>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card sm:hidden">
          {res.items.map((e) => (
            <li key={String(e._id)}>
              <Link href={`/expenses/${e._id}`} className="block px-3 py-3 active:bg-muted">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{e.vendor}</div>
                    <div className="truncate text-xs text-muted-foreground">{formatDate(e.date)} · {e.category}{e.clientId ? ` · ${opts.clientName.get(String(e.clientId))}` : ""}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money minor={e.amountMinor} currency={e.currency} className="font-semibold" />
                    {e.usage === "mixed" ? <div className="text-[11px] text-muted-foreground">{e.businessPercent}% business</div> : null}
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <StatusBadge value={e.taxTreatment ?? "needs_review"} />
                  <StatusBadge value={e.document?.status ?? "missing"} />
                  {e.reimbursable ? <span className="text-[11px] text-muted-foreground">· reimbursable ({e.reimbursement?.status})</span> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto rounded-xl border bg-card sm:block">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Vendor</TableHead><TableHead className="hidden md:table-cell">Category</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Business</TableHead><TableHead>Tax</TableHead><TableHead>Document</TableHead></TableRow></TableHeader>
            <TableBody>
              {res.items.map((e) => (
                <TableRow key={String(e._id)}>
                  <TableCell>{formatDate(e.date)}</TableCell>
                  <TableCell><Link href={`/expenses/${e._id}`} className="font-medium hover:text-primary">{e.vendor}</Link>{e.clientId ? <div className="text-xs text-muted-foreground">{opts.clientName.get(String(e.clientId))}{e.reimbursable ? ` · reimbursable (${e.reimbursement?.status})` : ""}</div> : null}</TableCell>
                  <TableCell className="hidden md:table-cell">{e.category}</TableCell>
                  <TableCell className="text-right"><Money minor={e.amountMinor} currency={e.currency} /></TableCell>
                  <TableCell className="text-right"><Money minor={e.businessShareMinor} currency={e.currency} />{e.usage === "mixed" ? <div className="text-[10px] text-muted-foreground">{e.businessPercent}%</div> : null}</TableCell>
                  <TableCell><StatusBadge value={e.taxTreatment ?? "needs_review"} /></TableCell>
                  <TableCell><StatusBadge value={e.document?.status ?? "missing"} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </>
      )}
      <Pagination page={res.page} pages={res.pages} href={(p) => qs({ page: p })} />
      {outstandingView && res.items.length ? (
        <Section title="Bill outstanding reimbursables">
          {opts.clients.filter((c) => res.items.some((e) => String(e.clientId) === c.id)).map((c) => (
            <ActionForm key={c.id} action={invoiceReimbursablesAction} className="mb-3 rounded-lg border p-3">
              <input type="hidden" name="clientId" value={c.id} />
              <p className="text-sm font-medium">{c.name}</p>
              <ul className="space-y-1 text-sm">
                {res.items.filter((e) => String(e.clientId) === c.id).map((e) => (
                  <li key={String(e._id)}><label className="flex items-center gap-2"><input type="checkbox" name="expenseIds" value={String(e._id)} defaultChecked /> {e.vendor} · {formatDate(e.date)} · <Money minor={e.amountMinor} currency={e.currency} /></label></li>
                ))}
              </ul>
              <div className="grid gap-2 sm:grid-cols-3 sm:items-end">
                <TextField label="Issue date" name="issueDate" type="date" defaultValue={today} />
                <TextField label="Due date" name="dueDate" type="date" defaultValue={addDays(today, c.terms)} />
                <SubmitButton size="sm">Create draft invoice</SubmitButton>
              </div>
            </ActionForm>
          ))}
        </Section>
      ) : null}
    </div>
  );
}
