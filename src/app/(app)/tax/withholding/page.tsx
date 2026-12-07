import Link from "next/link";
import { requireOwner } from "@/lib/session";
import { listCertificates, withholdingReconciliation } from "@/services/payments";
import { listAttachments } from "@/services/attachments";
import { formOptions } from "@/lib/options";
import { formatDate, todayInNairobi } from "@/lib/dates";
import { EmptyState, Money, PageHeader, Section, StatusBadge, DownloadLink } from "@/components/app/bits";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { ActionButton } from "@/components/app/action-button";
import { MoneyField, SelectField, TextField } from "@/components/app/fields";
import { Uploader } from "@/components/app/uploader";
import { createCertificateAction, linkCertificateAction, setCertificateStatusAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Withholding" };

export default async function WithholdingPage() {
  const owner = await requireOwner();
  const [rec, certs, opts] = await Promise.all([withholdingReconciliation(owner.id), listCertificates(owner.id), formOptions(owner.id)]);
  const files = new Map((await listAttachments(owner.id, certs.flatMap((c) => (c.attachmentId ? [c.attachmentId] : [])))).map((f) => [String(f._id), f]));
  const total = (s: string) => rec.rows.filter((r) => r.creditStatus === s).reduce((a, r) => a + (r.kesMinor ?? 0), 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Withholding tax" description="Tax clients deducted is tracked separately from certificates received. Only certificates you verify on iTax count as credits — each payment's withholding is counted once." actions={<DownloadLink href="/api/exports/certificates" className={buttonVariants({ size: "sm", variant: "ghost" })}>Export certificates</DownloadLink>} />
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border bg-card p-3"><div className="text-xs text-muted-foreground">Deducted, no certificate</div><Money minor={total("pending_certificate")} className="font-semibold" /></div>
        <div className="rounded-xl border bg-card p-3"><div className="text-xs text-muted-foreground">Certificate received</div><Money minor={total("certificate_received")} className="font-semibold" /></div>
        <div className="rounded-xl border bg-card p-3"><div className="text-xs text-muted-foreground">Verified (credited)</div><Money minor={total("verified")} className="font-semibold text-success" /></div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Section title="Withholding by payment (KES)">
          {!rec.rows.length ? <EmptyState title="No withholding recorded" /> : (
            <ul className="divide-y text-sm">
              {rec.rows.map((r) => (
                <li key={String(r.payment._id)} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <Link href={`/invoices/${r.payment.invoiceId}`} className="font-medium hover:text-primary">{opts.clientName.get(String(r.payment.clientId))} · {formatDate(r.payment.date)}</Link>
                    <div className="text-xs text-muted-foreground"><Money minor={r.kesMinor} /> {r.payment.currency !== "KES" ? `(${r.payment.currency} ${(r.payment.withholdingMinor / 100).toFixed(2)})` : ""}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge value={r.creditStatus} />
                    <ActionForm action={linkCertificateAction} className="flex items-end gap-1 space-y-0">
                      <input type="hidden" name="paymentId" value={String(r.payment._id)} />
                      <select name="certificateId" defaultValue={r.certificate ? String(r.certificate._id) : ""} aria-label="Certificate" className="h-8 rounded-md border bg-background px-2 text-xs">
                        <option value="">No certificate</option>
                        {certs.filter((c) => String(c.clientId) === String(r.payment.clientId)).map((c) => <option key={String(c._id)} value={String(c._id)}>{c.certificateNumber}</option>)}
                      </select>
                      <SubmitButton size="sm" variant="outline">Link</SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Add certificate">
          <ActionForm action={createCertificateAction} resetOnSuccess>
            <SelectField label="Client" name="clientId" required options={opts.clients.map((c) => ({ value: c.id, label: c.name }))} />
            <TextField label="Certificate number" name="certificateNumber" required />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Date" name="issueDate" type="date" defaultValue={todayInNairobi()} required />
              <MoneyField label="Amount (KES)" name="amount" required />
            </div>
            <SubmitButton>Save certificate</SubmitButton>
          </ActionForm>
        </Section>
      </div>
      <Section title={`Certificates (${certs.length})`}>
        {!certs.length ? <p className="text-sm text-muted-foreground">None yet.</p> : (
          <ul className="divide-y text-sm">
            {rec.certificateChecks.map(({ certificate: c, linkedKesMinor, differenceMinor }) => (
              <li key={String(c._id)} className="flex flex-col gap-2 py-2 md:flex-row md:items-center md:justify-between">
                <div>
                  <span className="font-medium">{c.certificateNumber}</span> · {opts.clientName.get(String(c.clientId))} · {formatDate(c.issueDate)} · <Money minor={c.amountMinor} />
                  <div className="text-xs text-muted-foreground">Linked payments: <Money minor={linkedKesMinor} />{differenceMinor !== 0 ? <span className="text-warning"> · differs by <Money minor={differenceMinor} /></span> : " · matches"}{c.attachmentId && files.get(String(c.attachmentId)) ? <> · <a className="underline" href={`/api/files/${c.attachmentId}`}>file</a></> : null}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={c.status ?? "received"} text={c.status === "verified" ? "Verified on iTax" : "Received"} />
                  {c.status !== "verified" ? <ActionButton size="xs" run={setCertificateStatusAction.bind(null, String(c._id), "verified")}>Mark verified on iTax</ActionButton> : <ActionButton size="xs" variant="ghost" run={setCertificateStatusAction.bind(null, String(c._id), "received")}>Undo verify</ActionButton>}
                  {!c.attachmentId ? <Uploader kind="wht_certificate" linkedType="certificate" linkedId={String(c._id)} label="Attach" /> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
