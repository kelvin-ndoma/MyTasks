import { requireOwner } from "@/lib/session";
import { listTransfers } from "@/services/ledger";
import { todayInNairobi, formatDate } from "@/lib/dates";
import { EmptyState, Money, PageHeader, Section, StatusBadge, label, DownloadLink } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { ActionButton } from "@/components/app/action-button";
import { CurrencyWithFx, MoneyField, SelectField, TextField } from "@/components/app/fields";
import { createTransferAction, voidTransferAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Transfers & draws" };

export default async function TransfersPage() {
  const owner = await requireOwner();
  const rows = await listTransfers(owner.id);
  const today = todayInNairobi();
  return (
    <div className="space-y-4">
      <PageHeader title="Transfers & owner draws" description="Moving money between your own accounts, taking a draw, or setting money aside for tax. None of these count as income or business expenses." actions={<DownloadLink href="/api/exports/transfers" className={buttonVariants({ size: "sm", variant: "ghost" })}>Export CSV</DownloadLink>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Section title="History">
          {!rows.length ? <EmptyState title="No transfers yet" /> : (
            <ul className="divide-y text-sm">
              {rows.map((t) => (
                <li key={String(t._id)} className={`flex items-center justify-between gap-2 py-2 ${t.status === "void" ? "opacity-50" : ""}`}>
                  <div>
                    <div className="font-medium">{label(t.type)} · <Money minor={t.amountMinor} currency={t.currency} /></div>
                    <div className="text-xs text-muted-foreground">{formatDate(t.date)} · {t.fromAccount} → {t.toAccount}{t.reference ? ` · ${t.reference}` : ""}</div>
                  </div>
                  {t.status === "active" ? <ActionButton size="xs" variant="ghost" confirm="Void this transfer?" run={voidTransferAction.bind(null, String(t._id))}>Void</ActionButton> : <StatusBadge value="void" />}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Record transfer">
          <ActionForm action={createTransferAction} resetOnSuccess>
            <SelectField label="Type" name="type" options={[{ value: "own_accounts", label: "Between my accounts" }, { value: "owner_draw", label: "Owner draw (to personal)" }, { value: "owner_contribution", label: "Owner contribution (from personal)" }, { value: "tax_set_aside", label: "Set aside for tax" }, { value: "tax_set_aside_release", label: "Release from tax set-aside" }]} />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="From" name="fromAccount" placeholder="M-Pesa" required />
              <TextField label="To" name="toAccount" placeholder="Equity savings" required />
              <TextField label="Date" name="date" type="date" defaultValue={today} required />
              <MoneyField label="Amount" name="amount" required />
              <CurrencyWithFx today={today} />
            </div>
            <TextField label="Reference" name="reference" />
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
