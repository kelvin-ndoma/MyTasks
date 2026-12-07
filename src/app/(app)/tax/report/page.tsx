import { requireOwner } from "@/lib/session";
import { yearEndReport } from "@/services/documents";
import { todayInNairobi } from "@/lib/dates";
import { Money, PageHeader, Section, StatusBadge } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";
import { YearNav, taxYears } from "../year-nav";

export const metadata = { title: "Year-end report" };

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const owner = await requireOwner();
  const current = Number(todayInNairobi().slice(0, 4));
  const year = Number((await searchParams).year) || current;
  const r = await yearEndReport(owner.id, year);
  const L = r.estimate.lines;
  return (
    <div className="space-y-4">
      <PageHeader
        title={`Year-end report · ${year}`}
        description="A workpaper for your return or your accountant. It is not a filed return."
        actions={<><YearNav year={year} base="/tax/report" years={taxYears(current)} /><a href={`/api/tax/report?year=${year}&format=pdf`} className={buttonVariants({ size: "sm" })}>PDF</a><a href={`/api/tax/report?year=${year}&format=csv`} className={buttonVariants({ size: "sm", variant: "outline" })}>CSV</a></>}
      />
      <p className="text-sm">Estimate state: <StatusBadge value={r.estimate.state} /> {r.estimate.disabledReason}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Income by source (KES)">
          <ul className="divide-y text-sm">{r.incomeBySource.map(([n, e]) => <li key={n} className="flex justify-between py-1.5"><span>{n}<span className="block text-xs text-muted-foreground">cash <Money minor={e.cash} /> · withheld <Money minor={e.withholding} /></span></span><Money minor={e.settled} className="font-medium" /></li>)}</ul>
          {L ? <div className="mt-2 border-t pt-2 text-sm">Employment (gross): <Money minor={L.employmentIncome.amountMinor} /> · PAYE: <Money minor={L.payeCredit.amountMinor} /> · Other income included: <Money minor={L.otherIncome.amountMinor} /></div> : null}
        </Section>
        <Section title="Expenses & adjustments (KES)">
          <ul className="divide-y text-sm">{r.byCategory.map(([c, v]) => <li key={c} className="grid grid-cols-[1fr_auto] py-1.5"><span>{c}</span><Money minor={v.allowable} className="font-medium" /><span className="col-span-2 text-xs text-muted-foreground">total <Money minor={v.total} /> · business share <Money minor={v.business} /> · pending review <Money minor={v.pending} /></span></li>)}</ul>
        </Section>
        <Section title="Credits">
          {L ? (
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt>PAYE</dt><dd><Money minor={L.payeCredit.amountMinor} /></dd></div>
              <div className="flex justify-between"><dt>Withholding — verified</dt><dd><Money minor={L.withholdingVerified.amountMinor} /></dd></div>
              <div className="flex justify-between text-muted-foreground"><dt>Withholding — pending (not applied)</dt><dd><Money minor={(r.estimate.pendingCredits.withholdingCertificateReceived.amountMinor ?? 0) + (r.estimate.pendingCredits.withholdingNoCertificate.amountMinor ?? 0)} /></dd></div>
              <div className="flex justify-between"><dt>Installments paid</dt><dd><Money minor={L.installmentsPaid.amountMinor} /></dd></div>
              <div className="flex justify-between border-t pt-1 font-semibold"><dt>Estimated balance</dt><dd><Money minor={L.balance.amountMinor} /></dd></div>
            </dl>
          ) : <p className="text-sm text-muted-foreground">{r.estimate.disabledReason}</p>}
        </Section>
        <Section title="Missing documents & information">
          <ul className="space-y-1 text-sm">
            <li>{r.missingDocs.length} business expense(s) without a document</li>
            {r.estimate.missing.map((m) => <li key={m.key}>• {m.message}</li>)}
          </ul>
        </Section>
      </div>
    </div>
  );
}
