import Link from "next/link";
import { requireOwner } from "@/lib/session";
import { cashflow } from "@/services/insights";
import { endOfMonth, todayInNairobi } from "@/lib/dates";
import { Money, PageHeader, Section } from "@/components/app/bits";
import { CashflowChart } from "./chart";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export const metadata = { title: "Cash flow" };

export default async function CashflowPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const owner = await requireOwner();
  const { year: y } = await searchParams;
  const thisYear = Number(todayInNairobi().slice(0, 4));
  const year = Number(y) || thisYear;
  const cf = await cashflow(owner.id, year);
  const sum = (k: keyof (typeof cf.rows)[number]) => cf.rows.reduce((a, r) => a + (r[k] as number), 0);
  return (
    <div className="space-y-4">
      <PageHeader
        title={`Cash flow ${year}`}
        description="All amounts in KES using each record's saved conversion. Client cash excludes withholding; transfers and draws are shown separately and never counted as income or expenses."
        actions={
          <div className="flex gap-1">
            {[thisYear - 1, thisYear].map((yy) => <Link key={yy} href={`/cashflow?year=${yy}`} className={buttonVariants({ size: "sm", variant: yy === year ? "default" : "outline" })}>{yy}</Link>)}
          </div>
        }
      />
      <Section title="Does client cash cover business spending each month?">
        <CashflowChart data={cf.rows.map((r) => ({ month: r.month.slice(5), cash: r.clientCash / 100, salary: r.salaryNet / 100, expenses: r.businessExpenses / 100 }))} />
      </Section>
      <Section title="Monthly summary">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Month</TableHead><TableHead className="text-right">Client cash</TableHead><TableHead className="text-right">Salary (net)</TableHead><TableHead className="text-right">Business expenses</TableHead><TableHead className="text-right">Net business cash</TableHead><TableHead className="hidden text-right md:table-cell">Personal share</TableHead><TableHead className="hidden text-right md:table-cell">Draws</TableHead><TableHead className="hidden text-right md:table-cell">Tax set-aside</TableHead></TableRow></TableHeader>
            <TableBody>
              {cf.rows.map((r) => (
                <TableRow key={r.month}>
                  <TableCell><Link className="hover:text-primary" href={`/payments?from=${r.month}-01&to=${endOfMonth(`${r.month}-01`)}`}>{r.month}</Link></TableCell>
                  <TableCell className="text-right"><Money minor={r.clientCash} /></TableCell>
                  <TableCell className="text-right"><Money minor={r.salaryNet} /></TableCell>
                  <TableCell className="text-right"><Link href={`/expenses?from=${r.month}-01&to=${endOfMonth(`${r.month}-01`)}`}><Money minor={r.businessExpenses} /></Link></TableCell>
                  <TableCell className={cn("text-right font-medium")}><Money minor={r.netBusinessCash} /></TableCell>
                  <TableCell className="hidden text-right md:table-cell"><Money minor={r.personalExpenses} /></TableCell>
                  <TableCell className="hidden text-right md:table-cell"><Money minor={r.transfersOut} /></TableCell>
                  <TableCell className="hidden text-right md:table-cell"><Money minor={r.setAside} /></TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell>Total</TableCell>
                <TableCell className="text-right"><Money minor={sum("clientCash")} /></TableCell>
                <TableCell className="text-right"><Money minor={sum("salaryNet")} /></TableCell>
                <TableCell className="text-right"><Money minor={sum("businessExpenses")} /></TableCell>
                <TableCell className="text-right"><Money minor={sum("netBusinessCash")} /></TableCell>
                <TableCell className="hidden text-right md:table-cell"><Money minor={sum("personalExpenses")} /></TableCell>
                <TableCell className="hidden text-right md:table-cell"><Money minor={sum("transfersOut")} /></TableCell>
                <TableCell className="hidden text-right md:table-cell"><Money minor={sum("setAside")} /></TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="By client">
          <ul className="divide-y text-sm">
            {cf.byClient.map((c) => <li key={c.name} className="grid grid-cols-[1fr_auto] gap-x-3 py-1.5"><span className="truncate">{c.name}</span><Money minor={c.cashMinor} className="text-right font-medium" /><span className="text-xs text-muted-foreground">withheld <Money minor={c.withholdingMinor} /> · client expenses <Money minor={c.expensesMinor} /></span></li>)}
            {!cf.byClient.length ? <li className="py-2 text-muted-foreground">No data.</li> : null}
          </ul>
        </Section>
        <Section title="Business expenses by category">
          <ul className="divide-y text-sm">
            {cf.byCategory.map((c) => <li key={c.category} className="flex justify-between py-1.5"><Link className="hover:text-primary" href={`/expenses?category=${encodeURIComponent(c.category)}&from=${year}-01-01&to=${year}-12-31`}>{c.category}</Link><Money minor={c.minor} /></li>)}
            {!cf.byCategory.length ? <li className="py-2 text-muted-foreground">No data.</li> : null}
          </ul>
        </Section>
      </div>
    </div>
  );
}
