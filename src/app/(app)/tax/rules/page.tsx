import { requireOwner } from "@/lib/session";
import { listTaxRules } from "@/services/tax";
import { PageHeader, StatusBadge } from "@/components/app/bits";

export const metadata = { title: "Tax rules" };

export default async function RulesPage() {
  await requireOwner();
  const rules = await listTaxRules();
  return (
    <div className="space-y-4">
      <PageHeader title="Tax rules & sources" description="Versioned, effective-dated rules. Only rules marked verified for a year are used in that year's calculations. Versions are never edited; changes are added as new versions." />
      <ul className="space-y-3">
        {rules.map((r) => (
          <li key={`${r.key}@${r.version}`} className="rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-semibold">{r.title}</div>
                <div className="text-xs text-muted-foreground">{r.key} · version {r.version} · effective {r.effectiveFrom} → {r.effectiveTo ?? "open"} · verified for {r.verifiedForYears.length ? r.verifiedForYears.join(", ") : "no years"} · checked {r.verifiedOn ?? "—"}</div>
              </div>
              <StatusBadge value={String(r.status)} />
            </div>
            <p className="mt-2 text-sm">{r.sourceNotes}</p>
            <details className="mt-2 text-xs"><summary className="cursor-pointer text-muted-foreground">Parameters</summary><pre className="mt-1 overflow-x-auto rounded bg-muted p-2">{JSON.stringify(r.params, null, 2)}</pre></details>
            <ul className="mt-2 flex flex-wrap gap-3 text-xs">{r.sources.map((s) => <li key={s.url}><a href={s.url ?? "#"} target="_blank" rel="noreferrer" className="underline">{s.title}</a></li>)}</ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
