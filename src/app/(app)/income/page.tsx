import { requireOwner } from "@/lib/session";
import { listOtherIncome } from "@/services/ledger";
import { todayInNairobi, formatDate } from "@/lib/dates";
import { EmptyState, Money, PageHeader, Section, StatusBadge } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { ActionButton } from "@/components/app/action-button";
import { CurrencyWithFx, MoneyField, TextField } from "@/components/app/fields";
import { createOtherIncomeAction, reviewOtherIncomeAction, voidOtherIncomeAction } from "@/app/actions";

export const metadata = { title: "Other income" };

export default async function IncomePage() {
  const owner = await requireOwner();
  const rows = await listOtherIncome(owner.id);
  const today = todayInNairobi();
  return (
    <div className="space-y-4">
      <PageHeader title="Other income" description="Income that is neither client invoices nor employment salary (e.g. affiliate payouts, interest, rent). You decide whether each item belongs in the tax estimate." />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Section title="Records">
          {!rows.length ? <EmptyState title="Nothing recorded" /> : (
            <ul className="divide-y text-sm">
              {rows.map((o) => (
                <li key={String(o._id)} className={`flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between ${o.status === "void" ? "opacity-50" : ""}`}>
                  <div>
                    <div className="font-medium">{o.source} · <Money minor={o.amountMinor} currency={o.currency} /></div>
                    <div className="text-xs text-muted-foreground">{formatDate(o.date)}{o.description ? ` · ${o.description}` : ""}{o.fx ? ` · KES ${(o.fx.kesMinor / 100).toFixed(2)} saved` : ""}{o.status === "void" ? " · void" : ""}</div>
                  </div>
                  {o.status === "active" ? (
                    <div className="flex flex-wrap items-center gap-1">
                      <StatusBadge value={o.taxTreatment === "included" ? "applies" : o.taxTreatment === "excluded" ? "excluded" : "needs_review"} text={o.taxTreatment === "included" ? "In estimate" : o.taxTreatment === "excluded" ? "Excluded" : "Needs review"} />
                      <ActionButton size="xs" run={reviewOtherIncomeAction.bind(null, String(o._id), "included")}>Include</ActionButton>
                      <ActionButton size="xs" run={reviewOtherIncomeAction.bind(null, String(o._id), "excluded")}>Exclude</ActionButton>
                      <ActionButton size="xs" variant="ghost" confirm="Void this record?" run={voidOtherIncomeAction.bind(null, String(o._id))}>Void</ActionButton>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Add income">
          <ActionForm action={createOtherIncomeAction} resetOnSuccess>
            <TextField label="Source" name="source" required />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Date" name="date" type="date" defaultValue={today} required />
              <MoneyField label="Amount" name="amount" required />
              <CurrencyWithFx today={today} />
            </div>
            <TextField label="Description" name="description" />
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
