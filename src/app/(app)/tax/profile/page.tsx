import { requireOwner } from "@/lib/session";
import { getTaxProfile } from "@/services/tax";
import { formatTimestamp, todayInNairobi } from "@/lib/dates";
import { PageHeader, Section, StatusBadge } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { ActionButton } from "@/components/app/action-button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/app/fields";
import { confirmTaxProfileAction, saveTaxProfileAction } from "@/app/actions";
import { YearNav, taxYears } from "../year-nav";

export const metadata = { title: "Tax profile" };

export default async function TaxProfilePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const owner = await requireOwner();
  const current = Number(todayInNairobi().slice(0, 4));
  const year = Number((await searchParams).year) || current;
  const p = await getTaxProfile(owner.id, year);
  const c = p?.confirmations;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title={`Tax profile · ${year}`} description="Estimates switch on only after you confirm a supported profile. Other profiles keep full ledger tracking with calculations off." actions={<YearNav year={year} base="/tax/profile" years={taxYears(current)} />} />
      <Section title="Profile" actions={p ? <StatusBadge value={p.status === "confirmed" ? "verified" : "pending"} text={p.status === "confirmed" ? `Confirmed ${formatTimestamp(p.confirmedAt)}` : "Draft — not confirmed"} /> : null}>
        <ActionForm action={saveTaxProfileAction}>
          <input type="hidden" name="year" value={year} />
          <SelectField label="How I earn this income" name="profileType" defaultValue={p?.profileType ?? "ke_resident_individual"} options={[
            { value: "ke_resident_individual", label: "Kenya-resident individual contractor (supported)" },
            { value: "ke_resident_individual_turnover_tax", label: "Resident individual filing under Turnover Tax (ledger only)" },
            { value: "ke_company", label: "I invoice through a company (ledger only)" },
            { value: "non_resident", label: "Non-resident (ledger only)" },
            { value: "other", label: "Other / not sure (ledger only)" },
          ]} />
          <SelectField label="Recognise contractor income when…" name="incomeBasis" defaultValue={p?.incomeBasis ?? ""} placeholder="Choose" options={[{ value: "cash", label: "Payment is received (cash basis)" }, { value: "accrual", label: "Invoice is issued (accrual basis)" }]} hint="Choose the basis you (or your tax adviser) use for your return." />
          <TextField label="KRA PIN (optional)" name="kraPin" defaultValue={p?.kraPin ?? ""} />
          <fieldset className="space-y-2 rounded-lg border p-3">
            <legend className="px-1 text-xs font-medium text-muted-foreground">I confirm that, for {year}…</legend>
            <CheckboxField label="I am resident in Kenya for tax purposes" name="residentInKenya" defaultChecked={!!c?.residentInKenya} />
            <CheckboxField label="I invoice clients in my own name as an individual (not through a company)" name="invoicesAsIndividual" defaultChecked={!!c?.invoicesAsIndividual} />
            <CheckboxField label="I am not filing this income under Turnover Tax" name="notRegisteredForTurnoverTax" defaultChecked={!!c?.notRegisteredForTurnoverTax} />
            <CheckboxField label="I understand this is an estimate based on my records, not a filed return or tax advice" name="understandsEstimateOnly" defaultChecked={!!c?.understandsEstimateOnly} />
          </fieldset>
          <TextAreaField label="Notes" name="notes" defaultValue={p?.notes ?? ""} rows={2} />
          <SubmitButton>Save draft</SubmitButton>
        </ActionForm>
      </Section>
      {p && p.status !== "confirmed" ? (
        <Section title="Activate estimates">
          <p className="mb-2 text-sm text-muted-foreground">Confirming switches on automated calculations for {year} using only verified rules. Saving the profile again returns it to draft.</p>
          <ActionButton run={confirmTaxProfileAction.bind(null, year)} variant="default">Confirm {year} profile</ActionButton>
        </Section>
      ) : null}
    </div>
  );
}
