import "server-only";
import { toCsv } from "@/lib/csv";
import { convertMinor, minorToDecimalString as d } from "@/lib/money";
import { Expense, Invoice, OtherIncome, Payment, SalaryRecord, Transfer, WithholdingCertificate, RecurringInvoiceRule, Counter } from "@/models/finance";
import { AuditLog, Attachment, ApplicabilityItem, TaxEstimate, TaxObligation, TaxPayment, TaxProfile } from "@/models/system";
import { BoardColumn, Client, Project, RecurringTaskRule, Task } from "@/models/work";
import { db } from "./base";
import { deriveInvoiceFigures } from "./invoices";

export const EXPORT_KINDS = ["invoices", "payments", "salary", "expenses", "transfers", "certificates"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

function range(field: string, from?: string, to?: string) {
  if (!from && !to) return {};
  return { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } };
}

export async function exportCsv(ownerId: string, kind: ExportKind, from?: string, to?: string): Promise<string> {
  await db();
  const clients = new Map((await Client.find({ ownerId }).select({ name: 1 }).lean()).map((c) => [String(c._id), c.name]));
  const cn = (id: unknown) => (id ? (clients.get(String(id)) ?? "") : "");
  switch (kind) {
    case "invoices": {
      const invoices = await Invoice.find({ ownerId, ...range("issueDate", from, to) }).sort({ issueDate: 1 }).lean();
      const payments = await Payment.find({ ownerId, invoiceId: { $in: invoices.map((i) => i._id) } }).lean();
      return toCsv(
        ["number", "status", "payment_state", "overdue", "kind", "client", "issue_date", "due_date", "currency", "total", "cash_received", "withholding", "fees_deducted", "balance", "kes_total_at_issue", "fx_rate", "fx_rate_date", "fx_source", "etims_status", "etims_number", "id"],
        invoices.map((i) => {
          const f = deriveInvoiceFigures(i, payments.filter((p) => String(p.invoiceId) === String(i._id)));
          return [i.number ?? "DRAFT", i.status, f.state, f.overdue, i.kind, cn(i.clientId), i.issueDate, i.dueDate, i.currency, d(f.totalMinor), d(f.cashReceivedMinor), d(f.withholdingMinor), d(f.feesDeductedMinor), d(f.balanceMinor), i.currency === "KES" ? d(i.totalMinor) : i.fx ? d(i.fx.kesMinor) : "", i.fx?.rate, i.fx?.rateDate, i.fx?.source, i.etims?.status, i.etims?.invoiceNumber, String(i._id)];
        }),
      );
    }
    case "payments": {
      const rows = await Payment.find({ ownerId, ...range("date", from, to) }).sort({ date: 1 }).lean();
      const inv = new Map((await Invoice.find({ ownerId, _id: { $in: rows.map((r) => r.invoiceId) } }).select({ number: 1 }).lean()).map((i) => [String(i._id), i.number]));
      return toCsv(
        ["date", "status", "client", "invoice", "method", "reference", "currency", "cash_received", "withholding", "fee", "fee_deducted_from_payment", "settlement", "kes_settlement", "kes_cash_received", "kes_withholding", "fx_rate", "fx_rate_date", "fx_source", "certificate_id", "correction_of", "reversal_reason", "id"],
        rows.map((p) => [p.date, p.status, cn(p.clientId), inv.get(String(p.invoiceId)) ?? "", p.method, p.reference, p.currency, d(p.cashReceivedMinor), d(p.withholdingMinor), d(p.feeMinor), p.feeDeductedFromPayment, d(p.settlementMinor), p.currency === "KES" ? d(p.settlementMinor) : p.fx ? d(p.fx.kesMinor) : "", p.currency === "KES" ? d(p.cashReceivedMinor) : p.fx ? d(convertMinor(p.cashReceivedMinor, p.fx.rate)) : "", p.currency === "KES" ? d(p.withholdingMinor) : p.fx ? d(convertMinor(p.withholdingMinor, p.fx.rate)) : "", p.fx?.rate, p.fx?.rateDate, p.fx?.source, p.withholding?.certificateId ? String(p.withholding.certificateId) : "", p.correctionOfId ? String(p.correctionOfId) : "", p.reversalReason, String(p._id)]),
      );
    }
    case "salary": {
      const rows = await SalaryRecord.find({ ownerId, ...range("payDate", from, to) }).sort({ payDate: 1 }).lean();
      return toCsv(
        ["pay_date", "period", "status", "employer", "currency", "gross", "paye", "other_deductions", "other_deductions_detail", "net", "kes_gross", "fx_rate", "fx_rate_date", "fx_source", "id"],
        rows.map((s) => [s.payDate, s.periodMonth, s.status, s.employer, s.currency, d(s.grossMinor), d(s.payeMinor), d(s.otherDeductions.reduce((a, o) => a + o.amountMinor, 0)), s.otherDeductions.map((o) => `${o.label}: ${d(o.amountMinor)}`).join("; "), d(s.netMinor), s.currency === "KES" ? d(s.grossMinor) : s.fx ? d(s.fx.kesMinor) : "", s.fx?.rate, s.fx?.rateDate, s.fx?.source, String(s._id)]),
      );
    }
    case "expenses": {
      const rows = await Expense.find({ ownerId, ...range("date", from, to) }).sort({ date: 1 }).lean();
      return toCsv(
        ["date", "status", "vendor", "category", "payment_method", "currency", "amount", "usage", "business_percent", "business_share", "kes_amount", "kes_business_share", "fx_rate", "fx_rate_date", "fx_source", "tax_treatment", "document_type", "document_status", "document_reference", "client", "reimbursable", "reimbursement_status", "notes", "id"],
        rows.map((e) => [e.date, e.status, e.vendor, e.category, e.paymentMethod, e.currency, d(e.amountMinor), e.usage, e.businessPercent, d(e.businessShareMinor), e.currency === "KES" ? d(e.amountMinor) : e.fx ? d(e.fx.kesMinor) : "", e.currency === "KES" ? d(e.businessShareMinor) : e.fx ? d(convertMinor(e.businessShareMinor, e.fx.rate)) : "", e.fx?.rate, e.fx?.rateDate, e.fx?.source, e.taxTreatment, e.document?.type, e.document?.status, e.document?.reference, cn(e.clientId), e.reimbursable, e.reimbursement?.status, e.notes, String(e._id)]),
      );
    }
    case "transfers": {
      const rows = await Transfer.find({ ownerId, ...range("date", from, to) }).sort({ date: 1 }).lean();
      return toCsv(
        ["date", "status", "type", "from", "to", "currency", "amount", "kes_amount", "reference", "notes", "id"],
        rows.map((t) => [t.date, t.status, t.type, t.fromAccount, t.toAccount, t.currency, d(t.amountMinor), t.currency === "KES" ? d(t.amountMinor) : t.fx ? d(t.fx.kesMinor) : "", t.reference, t.notes, String(t._id)]),
      );
    }
    case "certificates": {
      const rows = await WithholdingCertificate.find({ ownerId, ...range("issueDate", from, to) }).sort({ issueDate: 1 }).lean();
      return toCsv(
        ["issue_date", "certificate_number", "client", "amount_kes", "status", "id"],
        rows.map((c) => [c.issueDate, c.certificateNumber, cn(c.clientId), d(c.amountMinor), c.status, String(c._id)]),
      );
    }
  }
}

/** Full private JSON export of the owner's records (file bytes are backed up separately). */
export async function exportAllJson(ownerId: string) {
  await db();
  const q = { ownerId };
  const [clients, projects, columns, tasks, taskRules, invoices, invoiceRules, payments, certificates, salary, expenses, transfers, otherIncome, attachments, taxProfiles, taxEstimates, taxObligations, taxPayments, applicability, audit] =
    await Promise.all([
      Client.find(q).lean(), Project.find(q).lean(), BoardColumn.find(q).lean(), Task.find(q).lean(), RecurringTaskRule.find(q).lean(),
      Invoice.find(q).lean(), RecurringInvoiceRule.find(q).lean(), Payment.find(q).lean(), WithholdingCertificate.find(q).lean(),
      SalaryRecord.find(q).lean(), Expense.find(q).lean(), Transfer.find(q).lean(), OtherIncome.find(q).lean(), Attachment.find(q).lean(),
      TaxProfile.find(q).lean(), TaxEstimate.find(q).lean(), TaxObligation.find(q).lean(), TaxPayment.find(q).lean(), ApplicabilityItem.find(q).lean(),
      AuditLog.find(q).sort({ at: 1 }).lean(),
    ]);
  const counters = await Counter.find({ _id: { $regex: `^${ownerId.replace(/[^a-zA-Z0-9]/g, "")}:` } }).lean();
  return {
    format: "client-desk-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    note: "Money values are integer minor units (cents). Attachment bytes are not included; back up object storage separately.",
    data: { clients, projects, columns, tasks, taskRules, invoices, invoiceRules, payments, certificates, salary, expenses, transfers, otherIncome, attachments, taxProfiles, taxEstimates, taxObligations, taxPayments, applicability, audit, counters },
  };
}
