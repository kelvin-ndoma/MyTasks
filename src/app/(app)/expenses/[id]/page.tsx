import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { getExpense } from "@/services/ledger";
import { listAttachments } from "@/services/attachments";
import { formOptions } from "@/lib/options";
import { formatDate, formatTimestamp, todayInNairobi } from "@/lib/dates";
import { minorToDecimalString } from "@/lib/money";
import { EXPENSE_CATEGORIES } from "@/models/finance";
import { AuditLog } from "@/models/system";
import { AppError } from "@/services/base";
import { Money, PageHeader, Section, StatusBadge, label } from "@/components/app/bits";
import { ExpenseForm } from "@/components/app/expense-form";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { SelectField, TextField } from "@/components/app/fields";
import { AttachmentList, Uploader } from "@/components/app/uploader";
import { deleteAttachmentAction, reviewExpenseAction, updateExpenseAction, voidExpenseAction } from "@/app/actions";

export default async function ExpensePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const owner = await requireOwner();
  const { id } = await params;
  const { new: isNew } = await searchParams;
  const e = await getExpense(owner.id, id).catch((err) => {
    if (err instanceof AppError) notFound();
    throw err;
  });
  const [opts, files, trail] = await Promise.all([formOptions(owner.id), listAttachments(owner.id, e.attachmentIds), AuditLog.find({ ownerId: owner.id, entityId: id }).sort({ at: -1 }).limit(20).lean()]);
  const categories = EXPENSE_CATEGORIES.includes(e.category as (typeof EXPENSE_CATEGORIES)[number]) ? EXPENSE_CATEGORIES : [e.category, ...EXPENSE_CATEGORIES];
  return (
    <div className="space-y-4">
      <PageHeader
        title={`${e.vendor} · ${formatDate(e.date)}`}
        description={<>{e.category} · <Money minor={e.amountMinor} currency={e.currency} />{e.usage === "mixed" ? <> · business share {e.businessPercent}% = <Money minor={e.businessShareMinor} currency={e.currency} /></> : null}{e.status === "void" ? " · VOID" : ""}</>}
        actions={<><StatusBadge value={e.taxTreatment ?? "needs_review"} /><StatusBadge value={e.document?.status ?? "missing"} text={`Document: ${label(e.document?.status)}`} /></>}
      />
      {isNew ? (
        <div className="flex flex-col items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">Expense saved. Attach the receipt or eTIMS invoice now?</p>
          <div className="flex gap-2"><Uploader kind="receipt" linkedType="expense" linkedId={id} label="Take photo" camera /><Uploader kind="receipt" linkedType="expense" linkedId={id} label="Choose file" /></div>
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Section title="Details">
          {e.status === "void" ? <p className="text-sm text-destructive">Voided: {e.voidReason}</p> : (
            <ExpenseForm
              action={updateExpenseAction}
              categories={categories}
              clients={opts.clients}
              today={todayInNairobi()}
              defaults={{ id, date: e.date, currency: e.currency ?? "KES", amount: minorToDecimalString(e.amountMinor), vendor: e.vendor, category: e.category, paymentMethod: e.paymentMethod, notes: e.notes ?? "", clientId: e.clientId ? String(e.clientId) : "", usage: e.usage, businessPercent: e.businessPercent ?? "100", documentType: e.document?.type ?? "none", documentReference: e.document?.reference ?? "", reimbursable: !!e.reimbursable }}
            />
          )}
          {e.fx ? <p className="mt-3 text-xs text-muted-foreground">Saved KES conversion: <Money minor={e.fx.kesMinor} /> at {e.fx.rate} ({e.fx.rateDate}, {e.fx.source}).</p> : null}
        </Section>
        <div className="space-y-4">
          <Section title="Tax review">
            <p className="mb-2 text-xs text-muted-foreground">Business-use allocation and tax treatment are separate. Only &ldquo;Allowable (confirmed)&rdquo; expenses reduce the tax estimate.</p>
            <ActionForm action={reviewExpenseAction}>
              <input type="hidden" name="id" value={id} />
              <SelectField label="Treatment" name="taxTreatment" defaultValue={e.taxTreatment ?? "needs_review"} options={[{ value: "needs_review", label: "Needs review" }, ...(e.usage !== "personal" ? [{ value: "confirmed_allowable", label: "Confirmed allowable" }] : []), { value: "excluded", label: "Excluded" }]} />
              <TextField label="Note" name="note" defaultValue={e.taxReviewNote ?? ""} placeholder="Why" />
              <SubmitButton size="sm">Save review</SubmitButton>
            </ActionForm>
            {e.taxReviewedAt ? <p className="mt-2 text-xs text-muted-foreground">Reviewed {formatTimestamp(e.taxReviewedAt)}</p> : null}
          </Section>
          <Section title="Receipts & documents" actions={<Uploader kind="receipt" linkedType="expense" linkedId={id} label="Add" camera />}>
            <AttachmentList files={files.map((f) => ({ id: String(f._id), filename: f.filename, size: f.size, kind: f.kind }))} onDelete={deleteAttachmentAction} />
          </Section>
          {e.reimbursable ? (
            <Section title="Reimbursement">
              <StatusBadge value={e.reimbursement?.status ?? "outstanding"} />
              {e.reimbursement?.invoiceId ? <Link className="ml-2 text-sm underline" href={`/invoices/${e.reimbursement.invoiceId}`}>View invoice</Link> : <Link className="ml-2 text-sm underline" href="/expenses?reimbursable=outstanding">Bill outstanding</Link>}
            </Section>
          ) : null}
          {e.status !== "void" ? (
            <Section title="Void expense">
              <ActionForm action={voidExpenseAction}>
                <input type="hidden" name="id" value={id} />
                <TextField label="Reason" name="reason" required />
                <SubmitButton size="sm" variant="destructive">Void</SubmitButton>
              </ActionForm>
            </Section>
          ) : null}
          <Section title="History">
            <ol className="space-y-1 text-xs">{trail.map((a) => <li key={String(a._id)} className="flex justify-between gap-2"><span>{a.action}{a.summary ? ` — ${a.summary}` : ""}</span><span className="text-muted-foreground">{formatTimestamp(a.at)}</span></li>)}</ol>
          </Section>
        </div>
      </div>
    </div>
  );
}
