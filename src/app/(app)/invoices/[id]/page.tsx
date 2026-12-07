import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireOwner } from "@/lib/session";
import { getInvoiceWithFigures } from "@/services/invoices";
import { listCertificates } from "@/services/payments";
import { listAttachments } from "@/services/attachments";
import { formOptions } from "@/lib/options";
import { formatDate, formatTimestamp, todayInNairobi } from "@/lib/dates";
import { convertMinor, minorToDecimalString } from "@/lib/money";
import { AuditLog } from "@/models/system";
import { AppError } from "@/services/base";
import { Money, PageHeader, Section, StatusBadge, label } from "@/components/app/bits";
import { InvoiceForm } from "@/components/app/invoice-form";
import { PaymentForm } from "@/components/app/payment-form";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { ActionButton } from "@/components/app/action-button";
import { SelectField, TextField } from "@/components/app/fields";
import { AttachmentList, Uploader } from "@/components/app/uploader";
import { correctPaymentAction, deleteAttachmentAction, deleteDraftAction, issueInvoiceAction, linkCertificateAction, recordPaymentAction, reversePaymentAction, updateEtimsAction, updateInvoiceAction, voidInvoiceAction, correctFxAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  const { id } = await params;
  const data = await getInvoiceWithFigures(owner.id, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const { invoice: inv, payments, figures: f } = data;
  const [opts, certs, files, trail] = await Promise.all([
    formOptions(owner.id),
    listCertificates(owner.id),
    listAttachments(owner.id, [...inv.attachmentIds, ...(inv.etims?.attachmentId ? [inv.etims.attachmentId] : [])]),
    AuditLog.find({ ownerId: owner.id, $or: [{ entityId: id }, { entityId: { $in: payments.map((p) => String(p._id)) } }] }).sort({ at: -1 }).limit(30).lean(),
  ]);
  const today = todayInNairobi();
  const clientCerts = certs.filter((c) => String(c.clientId) === String(inv.clientId)).map((c) => ({ id: String(c._id), label: `${c.certificateNumber} · ${c.issueDate} · KSh ${minorToDecimalString(c.amountMinor)} (${c.status})` }));
  const certById = new Map(certs.map((c) => [String(c._id), c]));
  const cur = inv.currency;
  return (
    <div className="space-y-4">
      <PageHeader
        title={inv.number ? `Invoice ${inv.number}` : "Draft invoice"}
        description={
          <>
            <Link className="underline" href={`/clients/${inv.clientId}`}>{opts.clientName.get(String(inv.clientId))}</Link> · {label(inv.kind)} · issued {formatDate(inv.issueDate)} · due {formatDate(inv.dueDate)}
            {inv.projectId ? <> · <Link className="underline" href={`/projects/${inv.projectId}`}>project</Link></> : null}
            {inv.milestoneId ? " · from milestone" : ""}
            {inv.recurrence?.periodKey ? ` · retainer period ${inv.recurrence.periodKey}` : ""}
          </>
        }
        actions={
          <>
            <StatusBadge value={f.state} className="h-7 px-2.5 text-sm" />
            {f.overdue ? <StatusBadge value="overdue" className="h-7 px-2.5 text-sm" /> : null}
            <a href={`/api/invoices/${id}/pdf`} className={buttonVariants({ size: "sm", variant: "outline" })}><Download /> PDF</a>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ["Invoice total", f.totalMinor],
          ["Cash received", f.cashReceivedMinor],
          ["Withholding credited", f.withholdingMinor],
          ["Fees (deducted · other)", null],
          ["Remaining balance", inv.status === "issued" ? f.balanceMinor : null],
        ].map(([l, v]) => (
          <div key={String(l)} className="rounded-xl border bg-card p-3">
            <div className="text-xs text-muted-foreground">{l}</div>
            <div className="mt-1 font-semibold">
              {l === "Fees (deducted · other)" ? <><Money minor={f.feesDeductedMinor} currency={cur} /> · <Money minor={f.feesOtherMinor} currency={cur} className="text-muted-foreground" /></> : <Money minor={v as number | null} currency={cur} />}
            </div>
          </div>
        ))}
      </div>
      {inv.fx ? <p className="text-xs text-muted-foreground">KES equivalent at issue: <Money minor={inv.fx.kesMinor} /> (rate {inv.fx.rate} on {inv.fx.rateDate}, {inv.fx.source}). Each payment keeps its own saved rate.</p> : null}

      {inv.status === "draft" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Section title="Edit draft">
            <InvoiceForm
              action={updateInvoiceAction}
              clients={opts.clients}
              projects={opts.projects}
              today={today}
              lockedKind={!!inv.milestoneId}
              defaults={{ id, kind: inv.kind, clientId: String(inv.clientId), projectId: inv.projectId ? String(inv.projectId) : "", issueDate: inv.issueDate, dueDate: inv.dueDate, currency: cur, paymentInstructions: inv.paymentInstructions ?? "", notes: inv.notes ?? "", lines: inv.lineItems.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: minorToDecimalString(l.unitMinor) })) }}
            />
          </Section>
          <div className="space-y-4">
            <Section title="Issue invoice">
              <ActionForm action={issueInvoiceAction}>
                <input type="hidden" name="id" value={id} />
                <p className="text-sm text-muted-foreground">Assigns the next number and locks this invoice. Completing work never changes its financial state.</p>
                {cur !== "KES" ? (
                  <div className="grid gap-2 rounded-lg border border-dashed p-2">
                    <p className="text-xs text-muted-foreground">Optional: save a KES conversion at issue (used for accrual-basis reports).</p>
                    <TextField label={`KES per 1 ${cur}`} name="fx.rate" inputMode="decimal" />
                    <TextField label="Rate date" name="fx.rateDate" type="date" defaultValue={inv.issueDate} />
                    <TextField label="Rate source" name="fx.source" />
                  </div>
                ) : null}
                <SubmitButton className="w-full">Issue {cur} invoice</SubmitButton>
              </ActionForm>
            </Section>
            <ActionButton run={deleteDraftAction.bind(null, id)} confirm="Delete this draft? This cannot be undone." variant="ghost" className="text-destructive">Delete draft</ActionButton>
          </div>
        </div>
      ) : (
        <Section title="Line items">
          <ul className="divide-y text-sm">
            {inv.lineItems.map((l) => (
              <li key={String(l._id)} className="flex justify-between gap-2 py-1.5">
                <span>{l.description} {l.quantity !== "1" ? <span className="text-muted-foreground">× {l.quantity}</span> : null}</span>
                <Money minor={l.amountMinor} currency={cur} />
              </li>
            ))}
          </ul>
          {inv.status === "void" ? <p className="mt-2 text-sm text-destructive">Voided {formatTimestamp(inv.voidedAt)}: {inv.voidReason}</p> : null}
        </Section>
      )}

      {inv.status === "issued" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <Section title="Record a payment">
            {f.balanceMinor > 0 ? (
              <PaymentForm action={recordPaymentAction} invoiceId={id} currency={cur} balance={minorToDecimalString(f.balanceMinor)} today={today} certificates={clientCerts} />
            ) : (
              <p className="text-sm text-muted-foreground">Fully settled. To change a payment, use Correct or Reverse below.</p>
            )}
          </Section>
          <div className="space-y-4">
            <Section title="eTIMS">
              <ActionForm action={updateEtimsAction}>
                <input type="hidden" name="id" value={id} />
                <SelectField label="Official eTIMS invoice" name="status" defaultValue={inv.etims?.status ?? "not_recorded"} options={[{ value: "not_recorded", label: "Not recorded" }, { value: "pending", label: "To be issued" }, { value: "issued", label: "Issued via eTIMS" }, { value: "not_applicable", label: "Not applicable" }]} />
                <TextField label="eTIMS invoice number" name="invoiceNumber" defaultValue={inv.etims?.invoiceNumber ?? ""} />
                <SubmitButton size="sm" variant="outline">Save</SubmitButton>
              </ActionForm>
              <div className="mt-3 flex items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Attach the eTIMS PDF</span><Uploader kind="etims_invoice" linkedType="invoice_etims" linkedId={id} label="Upload" /></div>
              <p className="mt-2 text-xs text-muted-foreground">The PDF from Client Desk is labelled as a commercial invoice, not an eTIMS tax invoice.</p>
            </Section>
            <Section title="Void invoice">
              <ActionForm action={voidInvoiceAction}>
                <input type="hidden" name="id" value={id} />
                <TextField label="Reason" name="reason" required />
                <SubmitButton size="sm" variant="destructive">Void</SubmitButton>
              </ActionForm>
            </Section>
          </div>
        </div>
      ) : null}

      <Section title={`Payments (${payments.length})`}>
        {payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Method / ref</TableHead>
                  <TableHead className="text-right">Cash</TableHead>
                  <TableHead className="text-right">Withheld</TableHead>
                  <TableHead className="text-right">Fee</TableHead>
                  <TableHead>Certificate</TableHead>
                  {cur !== "KES" ? <TableHead>KES (saved)</TableHead> : null}
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => {
                  const cert = p.withholding?.certificateId ? certById.get(String(p.withholding.certificateId)) : null;
                  return (
                    <TableRow key={String(p._id)} className={p.status === "reversed" ? "opacity-60" : ""}>
                      <TableCell>{formatDate(p.date)}</TableCell>
                      <TableCell>{label(p.method)}<div className="text-xs text-muted-foreground">{p.reference}</div></TableCell>
                      <TableCell className="text-right"><Money minor={p.cashReceivedMinor} currency={cur} /></TableCell>
                      <TableCell className="text-right"><Money minor={p.withholdingMinor} currency={cur} /></TableCell>
                      <TableCell className="text-right"><Money minor={p.feeMinor} currency={cur} />{p.feeMinor ? <div className="text-[10px] text-muted-foreground">{p.feeDeductedFromPayment ? "deducted" : "separate"}</div> : null}</TableCell>
                      <TableCell>
                        {p.withholdingMinor > 0 ? (
                          cert ? <StatusBadge value={cert.status} text={`${cert.certificateNumber}`} /> : <StatusBadge value="pending_certificate" />
                        ) : "—"}
                      </TableCell>
                      {cur !== "KES" ? <TableCell className="text-xs">{p.fx ? <><Money minor={p.fx.kesMinor} /><div className="text-muted-foreground">@ {p.fx.rate} · {p.fx.rateDate} · {p.fx.source}</div><div>cash ≈ <Money minor={convertMinor(p.cashReceivedMinor, p.fx.rate)} /></div></> : "—"}</TableCell> : null}
                      <TableCell>
                        <StatusBadge value={p.status ?? "active"} />
                        {p.correctionOfId ? <div className="text-[10px] text-muted-foreground">correction</div> : null}
                        {p.reversalReason ? <div className="max-w-40 text-[10px] text-muted-foreground">{p.reversalReason}</div> : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {payments.filter((p) => p.status === "active").map((p) => (
          <details key={String(p._id)} className="mt-2 rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer">Correct, reverse or link a certificate — payment of {formatDate(p.date)} ({p.reference || label(p.method)})</summary>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Correct (keeps the original as reversed)</h3>
                <PaymentForm
                  action={correctPaymentAction}
                  invoiceId={id}
                  currency={cur}
                  balance={minorToDecimalString(f.balanceMinor + p.settlementMinor)}
                  today={today}
                  certificates={clientCerts}
                  correction={{ paymentId: String(p._id) }}
                  defaults={{ date: p.date, method: p.method, reference: p.reference ?? "", cashReceived: minorToDecimalString(p.cashReceivedMinor), withholding: minorToDecimalString(p.withholdingMinor), fee: minorToDecimalString(p.feeMinor), feeDeductedFromPayment: !!p.feeDeductedFromPayment, fx: p.fx ? { rate: p.fx.rate, rateDate: p.fx.rateDate, source: p.fx.source } : null }}
                />
              </div>
              <div className="space-y-4">
                {p.withholdingMinor > 0 ? (
                  <ActionForm action={linkCertificateAction}>
                    <h3 className="text-xs font-semibold uppercase text-muted-foreground">Withholding certificate</h3>
                    <input type="hidden" name="paymentId" value={String(p._id)} />
                    <SelectField label="Certificate" name="certificateId" defaultValue={p.withholding?.certificateId ? String(p.withholding.certificateId) : ""} placeholder="None yet" options={clientCerts.map((c) => ({ value: c.id, label: c.label }))} />
                    <SubmitButton size="sm" variant="outline">Save link</SubmitButton>
                    <p className="text-xs text-muted-foreground">Add new certificates on the <Link className="underline" href="/tax/withholding">Withholding</Link> page.</p>
                  </ActionForm>
                ) : null}
                {cur !== "KES" && p.fx ? (
                  <ActionForm action={correctFxAction}>
                    <h3 className="text-xs font-semibold uppercase text-muted-foreground">Correct saved conversion (audited)</h3>
                    <input type="hidden" name="entity" value="payment" />
                    <input type="hidden" name="id" value={String(p._id)} />
                    <TextField label="KES per 1 unit" name="fx.rate" defaultValue={p.fx.rate} required />
                    <TextField label="Rate date" name="fx.rateDate" type="date" defaultValue={p.fx.rateDate} required />
                    <TextField label="Source" name="fx.source" defaultValue={p.fx.source} required />
                    <TextField label="Reason" name="reason" required />
                    <SubmitButton size="sm" variant="outline">Correct conversion</SubmitButton>
                  </ActionForm>
                ) : null}
                <ActionForm action={reversePaymentAction}>
                  <h3 className="text-xs font-semibold uppercase text-muted-foreground">Reverse payment</h3>
                  <input type="hidden" name="paymentId" value={String(p._id)} />
                  <TextField label="Reason" name="reason" required placeholder="e.g. bounced, recorded twice" />
                  <SubmitButton size="sm" variant="destructive">Reverse</SubmitButton>
                </ActionForm>
              </div>
            </div>
          </details>
        ))}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Documents" actions={<Uploader kind="invoice_document" linkedType="invoice" linkedId={id} label="Attach" />}>
          <AttachmentList files={files.map((x) => ({ id: String(x._id), filename: x.filename, size: x.size, kind: x.kind }))} onDelete={deleteAttachmentAction} />
        </Section>
        <Section title="Audit trail">
          <ol className="space-y-1 text-xs">
            {trail.map((a) => (
              <li key={String(a._id)} className="flex justify-between gap-2">
                <span><span className="font-medium">{a.entity}.{a.action}</span>{a.summary ? ` — ${a.summary}` : ""}</span>
                <span className="shrink-0 text-muted-foreground">{formatTimestamp(a.at)}</span>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </div>
  );
}
