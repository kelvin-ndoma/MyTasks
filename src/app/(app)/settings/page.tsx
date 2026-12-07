import { requireOwner } from "@/lib/session";
import { env } from "@/lib/env";
import { PageHeader, Section, DownloadLink } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";
import { PasswordForm } from "./password-form";
import { schedulerState } from "@/lib/scheduler";
import { formatTimestamp } from "@/lib/dates";

export const metadata = { title: "Settings & export" };

export default async function SettingsPage() {
  const owner = await requireOwner();
  const e = env();
  const sched = schedulerState();
  return (
    <div className="space-y-4">
      <PageHeader title="Settings & export" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Account">
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Owner</dt><dd>{owner.name} · {owner.email}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Public sign-up</dt><dd>Disabled</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Time zone</dt><dd>Africa/Nairobi</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Base currency</dt><dd>KES (USD supported with saved rates)</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">File storage</dt><dd>Private folder on the server ({e.STORAGE_LOCAL_DIR})</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Recurring job</dt><dd>{sched.started ? `Built-in, hourly · last run ${sched.lastRunAt ? formatTimestamp(sched.lastRunAt) + (sched.lastOk ? "" : " (failed)") : "pending"}` : "Built-in scheduler off"}{e.CRON_SECRET ? " · external trigger enabled" : ""}</dd></div>
          </dl>
        </Section>
        <Section title="Change password">
          <PasswordForm />
        </Section>
        <Section title="Export your data">
          <p className="mb-3 text-sm text-muted-foreground">Downloads are generated on demand for your account only and are never cached.</p>
          <div className="flex flex-wrap gap-2">
            <DownloadLink href="/api/exports/all" className={buttonVariants({ size: "sm" })}>Everything (JSON)</DownloadLink>
            {["invoices", "payments", "salary", "expenses", "transfers", "certificates"].map((k) => (
              <DownloadLink key={k} href={`/api/exports/${k}`} className={buttonVariants({ size: "sm", variant: "outline" })}>{k} CSV</DownloadLink>
            ))}
          </div>
        </Section>
        <Section title="Backups" className="lg:col-span-2">
          <p className="text-sm text-muted-foreground">The JSON export is a convenience copy. For real backups follow <code>docs/BACKUP.md</code>: <code>mongodump</code> of the database plus a copy of the private file bucket (or <code>.data/uploads</code> locally), stored encrypted, and test a restore with <code>mongorestore</code>.</p>
        </Section>
      </div>
    </div>
  );
}
