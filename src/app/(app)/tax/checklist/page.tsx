import { ChevronDown } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { getApplicability } from "@/services/tax";
import { todayInNairobi } from "@/lib/dates";
import { PageHeader, StatusBadge } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { SelectField, TextField } from "@/components/app/fields";
import { setApplicabilityAction } from "@/app/actions";
import { YearNav, taxYears } from "../year-nav";

export const metadata = { title: "Tax checklist" };

const STATUS_TEXT: Record<string, string> = { pending: "To confirm", applies: "Applies", does_not_apply: "Doesn't apply" };

export default async function ChecklistPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const owner = await requireOwner();
  const current = Number(todayInNairobi().slice(0, 4));
  const year = Number((await searchParams).year) || current;
  const items = await getApplicability(owner.id, year);
  const done = items.filter((c) => c.status !== "pending").length;
  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`Checklist · ${year}`}
        description="Taxes and rules that may or may not apply to you. Nothing is assumed: open an item, read the guidance, and record your answer."
        actions={<YearNav year={year} base="/tax/checklist" years={taxYears(current)} />}
      />
      <div className="mb-3 flex items-center gap-3 text-sm">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
        </div>
        <span className="shrink-0 text-muted-foreground tabular">{done} of {items.length} answered</span>
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {items.map((c) => (
          <li key={c.key}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 font-medium">{c.title}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <StatusBadge value={c.status} text={STATUS_TEXT[c.status] ?? c.status} />
                  <ChevronDown className="size-4 text-muted-foreground transition group-open:rotate-180" />
                </span>
              </summary>
              <div className="space-y-3 px-4 pb-4">
                <p className="text-sm text-muted-foreground">{c.guidance}</p>
                {c.sources.length ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {c.sources.map((s) => (
                      <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="underline">{s.title}</a>
                    ))}
                  </div>
                ) : null}
                <ActionForm action={setApplicabilityAction} className="grid items-end gap-3 space-y-0 rounded-lg bg-muted/40 p-3 sm:grid-cols-[12rem_1fr_auto]">
                  <input type="hidden" name="year" value={year} />
                  <input type="hidden" name="key" value={c.key} />
                  <SelectField
                    label="My answer"
                    name="status"
                    defaultValue={c.status}
                    options={[
                      { value: "pending", label: "Not sure yet" },
                      { value: "applies", label: "Applies to me" },
                      { value: "does_not_apply", label: "Doesn't apply" },
                    ]}
                  />
                  <TextField label="Why (optional)" name="notes" defaultValue={c.notes} placeholder="e.g. confirmed with my tax adviser" />
                  <SubmitButton size="sm">Save</SubmitButton>
                </ActionForm>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
