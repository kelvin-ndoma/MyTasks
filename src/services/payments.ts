import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { isDateOnly, yearOf } from "@/lib/dates";
import { convertMinor, parseMoney, formatMoney } from "@/lib/money";
import {
  CERTIFICATE_STATUSES,
  Expense,
  Invoice,
  Payment,
  PAYMENT_METHODS,
  WithholdingCertificate,
} from "@/models/finance";
import { Client } from "@/models/work";
import { AppError, audit, db, isDuplicateKey, pageArgs, parse, toId } from "./base";
import { deriveInvoiceFigures, fxInput, nextInvoiceNumber } from "./invoices";

const money = (label: string, required = true) =>
  z.union([z.string(), z.number()]).optional().transform((v, ctx) => {
    if (v === undefined || v === "") {
      if (required) {
        ctx.addIssue({ code: "custom", message: `${label} is required` });
        return z.NEVER;
      }
      return 0;
    }
    try {
      return parseMoney(v);
    } catch (e) {
      ctx.addIssue({ code: "custom", message: `${label}: ${(e as Error).message}` });
      return z.NEVER;
    }
  });

const bool = z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean());

export const paymentInput = z.object({
  invoiceId: z.string().min(1, "Choose an invoice"),
  date: z.string().refine(isDateOnly, "Payment date is required"),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(120).optional(),
  cashReceived: money("Amount received"),
  withholding: money("Withholding", false),
  fee: money("Fee", false),
  feeDeductedFromPayment: bool.default(false),
  certificateId: z.string().optional().nullable(),
  fx: fxInput.optional().nullable(),
  notes: z.string().max(2000).optional(),
  idempotencyKey: z.string().max(80).optional().nullable(),
});
export type PaymentInput = z.input<typeof paymentInput>;

function settlementOf(d: { cashReceived: number; withholding: number; fee: number; feeDeductedFromPayment: boolean }) {
  return d.cashReceived + d.withholding + (d.feeDeductedFromPayment ? d.fee : 0);
}

async function insertPayment(
  ownerId: string,
  data: z.infer<typeof paymentInput>,
  session: mongoose.ClientSession,
  opts: { excludePaymentId?: mongoose.Types.ObjectId; correctionOfId?: mongoose.Types.ObjectId } = {},
) {
  const invoice = await Invoice.findOneAndUpdate(
    { _id: toId(data.invoiceId), ownerId },
    { $inc: { paymentRevision: 1 } }, // serialise concurrent payment writes
    { returnDocument: "after", session },
  ).lean();
  if (!invoice) throw new AppError("Invoice not found", "not_found");
  if (invoice.status !== "issued") throw new AppError("Payments can only be recorded against issued invoices");
  if (data.cashReceived + data.withholding === 0) throw new AppError("Enter the amount received or withheld");
  if (data.feeDeductedFromPayment && data.fee === 0) throw new AppError("Enter the fee amount that was deducted");
  if (invoice.currency !== "KES" && !data.fx) {
    throw new AppError(`This invoice is in ${invoice.currency}: enter the exchange rate, rate date and source`);
  }
  const existing = await Payment.find({ ownerId, invoiceId: invoice._id, status: "active" }).session(session).lean();
  const others = existing.filter((p) => String(p._id) !== String(opts.excludePaymentId ?? ""));
  const figures = deriveInvoiceFigures(invoice, others);
  const settlement = settlementOf(data);
  if (settlement > figures.balanceMinor) {
    throw new AppError(
      `This payment settles ${formatMoney(settlement, invoice.currency)} but the balance is ${formatMoney(
        figures.balanceMinor,
        invoice.currency,
      )}`,
    );
  }
  let certificateId: mongoose.Types.ObjectId | null = null;
  if (data.certificateId) {
    if (data.withholding === 0) throw new AppError("Link a certificate only to a payment with withholding");
    const cert = await WithholdingCertificate.findOne({ _id: toId(data.certificateId), ownerId }).session(session).lean();
    if (!cert) throw new AppError("Certificate not found", "not_found");
    if (String(cert.clientId) !== String(invoice.clientId)) throw new AppError("That certificate is from another client");
    certificateId = cert._id;
  }
  const [payment] = await Payment.create(
    [
      {
        ownerId,
        invoiceId: invoice._id,
        clientId: invoice.clientId,
        date: data.date,
        method: data.method,
        reference: data.reference,
        currency: invoice.currency,
        cashReceivedMinor: data.cashReceived,
        withholdingMinor: data.withholding,
        feeMinor: data.fee,
        feeDeductedFromPayment: data.feeDeductedFromPayment,
        settlementMinor: settlement,
        withholding: { certificateId },
        fx:
          invoice.currency !== "KES" && data.fx
            ? { ...data.fx, kesMinor: convertMinor(settlement, data.fx.rate) }
            : null,
        notes: data.notes,
        correctionOfId: opts.correctionOfId ?? null,
        idempotencyKey: data.idempotencyKey || null,
      },
    ],
    { session },
  );
  await syncReimbursements(ownerId, invoice._id, session);
  return { payment: payment.toObject(), invoice };
}

/** Mark reimbursable expenses on an invoice as reimbursed once it is fully settled. */
async function syncReimbursements(ownerId: string, invoiceId: mongoose.Types.ObjectId, session: mongoose.ClientSession) {
  const invoice = await Invoice.findOne({ _id: invoiceId, ownerId }).session(session).lean();
  if (!invoice) return;
  const payments = await Payment.find({ ownerId, invoiceId, status: "active" }).session(session).lean();
  const fig = deriveInvoiceFigures(invoice, payments);
  const last = payments.at(-1);
  if (fig.balanceMinor <= 0 && last) {
    await Expense.updateMany(
      { ownerId, "reimbursement.invoiceId": invoiceId },
      { $set: { "reimbursement.status": "reimbursed", "reimbursement.paymentId": last._id } },
      { session },
    );
  } else {
    await Expense.updateMany(
      { ownerId, "reimbursement.invoiceId": invoiceId, "reimbursement.status": "reimbursed" },
      { $set: { "reimbursement.status": "invoiced", "reimbursement.paymentId": null } },
      { session },
    );
  }
}

export async function recordPayment(ownerId: string, input: unknown) {
  const data = parse(paymentInput, input);
  try {
    return await withTransaction(async (session) => {
      const { payment } = await insertPayment(ownerId, data, session);
      await audit(ownerId, "payment", payment._id, "create", { after: payment, session });
      return payment;
    });
  } catch (err) {
    if (isDuplicateKey(err) && data.idempotencyKey) {
      // The same form submission arrived twice: return the first result.
      await db();
      const existing = await Payment.findOne({ ownerId, idempotencyKey: data.idempotencyKey }).lean();
      if (existing) return existing;
    }
    throw err;
  }
}

// ---------------------------------------------------------------- Money received first

export const paymentReceivedInput = z.object({
  clientId: z.string().min(1, "Choose a client"),
  date: z.string().refine(isDateOnly, "Date received is required"),
  currency: z.enum(["KES", "USD"]),
  amount: money("Amount received"),
  description: z.string().trim().min(1, "Description is required").max(500),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(120).optional(),
  fx: fxInput.optional().nullable(),
  notes: z.string().max(2000).optional(),
  idempotencyKey: z.string().max(80).optional().nullable(),
});

/**
 * For clients who pay on a schedule without a prior invoice: record the money
 * that landed and, in the same transaction, the matching invoice (numbered,
 * issued, fully settled). Nothing is saved unless both succeed. No withholding
 * or fee: the amount is exactly what reached the account.
 */
export async function recordPaymentReceived(ownerId: string, input: unknown) {
  const d = parse(paymentReceivedInput, input);
  if (d.amount <= 0) throw new AppError("Amount received must be greater than zero");
  if (d.currency !== "KES" && !d.fx) throw new AppError(`Enter the exchange rate, rate date and source for this ${d.currency} amount`);
  await db();
  const client = await Client.findOne({ _id: toId(d.clientId), ownerId }).lean();
  if (!client) throw new AppError("Client not found", "not_found");
  try {
    return await withTransaction(async (session) => {
      const number = await nextInvoiceNumber(ownerId, yearOf(d.date), session);
      const [invoice] = await Invoice.create(
        [
          {
            ownerId,
            kind: "retainer",
            status: "issued",
            number,
            clientId: client._id,
            issueDate: d.date,
            dueDate: d.date,
            currency: d.currency,
            lineItems: [{ description: d.description, quantity: "1", unitMinor: d.amount, amountMinor: d.amount }],
            totalMinor: d.amount,
            fx: d.currency !== "KES" && d.fx ? { ...d.fx, kesMinor: convertMinor(d.amount, d.fx.rate) } : null,
            notes: d.notes,
            issuedAt: new Date(),
          },
        ],
        { session },
      );
      await audit(ownerId, "invoice", invoice._id, "issue", { summary: `${number} recorded from payment received`, session });
      const { payment } = await insertPayment(
        ownerId,
        {
          invoiceId: String(invoice._id),
          date: d.date,
          method: d.method,
          reference: d.reference,
          cashReceived: d.amount,
          withholding: 0,
          fee: 0,
          feeDeductedFromPayment: false,
          certificateId: null,
          fx: d.fx ?? null,
          notes: d.notes,
          idempotencyKey: d.idempotencyKey || null,
        },
        session,
      );
      await audit(ownerId, "payment", payment._id, "create", { after: payment, session });
      return { invoice: invoice.toObject(), payment };
    });
  } catch (err) {
    if (isDuplicateKey(err) && d.idempotencyKey) {
      // Same submission twice: the first one won and the second rolled back entirely.
      const payment = await Payment.findOne({ ownerId, idempotencyKey: d.idempotencyKey }).lean();
      if (payment) return { invoice: await Invoice.findOne({ _id: payment.invoiceId, ownerId }).lean(), payment };
    }
    throw err;
  }
}

/** Reverse a payment (kept for history, excluded from all totals). */
export async function reversePayment(ownerId: string, paymentId: string, reason: string) {
  const why = parse(z.string().trim().min(3, "Give a reason").max(500), reason);
  return withTransaction(async (session) => {
    const p = await Payment.findOne({ _id: toId(paymentId), ownerId }).session(session);
    if (!p) throw new AppError("Payment not found", "not_found");
    if (p.status !== "active") throw new AppError("This payment is already reversed");
    await Invoice.updateOne({ _id: p.invoiceId, ownerId }, { $inc: { paymentRevision: 1 } }, { session });
    const before = p.toObject();
    p.status = "reversed";
    p.reversedAt = new Date();
    p.reversalReason = why;
    await p.save({ session });
    await syncReimbursements(ownerId, p.invoiceId, session);
    await audit(ownerId, "payment", p._id, "reverse", { summary: why, before, after: p.toObject(), session });
    return p.toObject();
  });
}

/**
 * Correct an erroneous payment: the original is reversed (kept, linked) and a
 * replacement is recorded, atomically. Both appear in the audit trail.
 */
export async function correctPayment(ownerId: string, paymentId: string, input: unknown, reason: string) {
  const why = parse(z.string().trim().min(3, "Give a reason for the correction").max(500), reason);
  return withTransaction(async (session) => {
    const original = await Payment.findOne({ _id: toId(paymentId), ownerId }).session(session);
    if (!original) throw new AppError("Payment not found", "not_found");
    if (original.status !== "active") throw new AppError("Only active payments can be corrected");
    const data = parse(paymentInput, { ...(input as object), invoiceId: String(original.invoiceId) });
    const before = original.toObject();
    const { payment } = await insertPayment(ownerId, data, session, {
      excludePaymentId: original._id,
      correctionOfId: original._id,
    });
    original.status = "reversed";
    original.reversedAt = new Date();
    original.reversalReason = `Corrected: ${why}`;
    original.replacedById = payment._id;
    await original.save({ session });
    await syncReimbursements(ownerId, original.invoiceId, session);
    await audit(ownerId, "payment", original._id, "correct", {
      summary: why,
      before,
      after: { replacedBy: payment },
      session,
    });
    return payment;
  });
}

export const paymentFilter = z.object({
  client: z.string().optional(),
  from: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  to: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  includeReversed: z.coerce.boolean().optional(),
  page: z.coerce.number().optional(),
});

export async function listPayments(ownerId: string, f: z.infer<typeof paymentFilter>) {
  await db();
  const q: Record<string, unknown> = { ownerId };
  if (!f.includeReversed) q.status = "active";
  if (f.client) q.clientId = toId(f.client);
  if (f.from || f.to) q.date = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lte: f.to } : {}) };
  const { page, pageSize, skip } = pageArgs(f.page);
  const [items, total] = await Promise.all([
    Payment.find(q).sort({ date: -1, createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    Payment.countDocuments(q),
  ]);
  return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

// ---------------------------------------------------------------- Withholding certificates

export const certificateInput = z.object({
  clientId: z.string().min(1, "Choose a client"),
  certificateNumber: z.string().trim().min(1, "Certificate number is required").max(80),
  issueDate: z.string().refine(isDateOnly, "Certificate date is required"),
  amount: money("Certificate amount"),
  notes: z.string().max(1000).optional(),
  attachmentId: z.string().optional().nullable(),
});

export async function createCertificate(ownerId: string, input: unknown) {
  const data = parse(certificateInput, input);
  await db();
  if (!(await Client.exists({ _id: toId(data.clientId), ownerId }))) throw new AppError("Client not found", "not_found");
  try {
    const [c] = await WithholdingCertificate.create([
      {
        ownerId,
        clientId: toId(data.clientId),
        certificateNumber: data.certificateNumber,
        issueDate: data.issueDate,
        amountMinor: data.amount,
        notes: data.notes,
        attachmentId: data.attachmentId ? toId(data.attachmentId) : null,
      },
    ]);
    await audit(ownerId, "wht_certificate", c._id, "create", { after: c.toObject() });
    return c.toObject();
  } catch (err) {
    if (isDuplicateKey(err)) throw new AppError("A certificate with this number already exists", "conflict");
    throw err;
  }
}

export async function setCertificateStatus(ownerId: string, id: string, status: (typeof CERTIFICATE_STATUSES)[number]) {
  await db();
  const c = await WithholdingCertificate.findOneAndUpdate(
    { _id: toId(id), ownerId },
    { $set: { status, verifiedAt: status === "verified" ? new Date() : null } },
    { returnDocument: "after" },
  ).lean();
  if (!c) throw new AppError("Certificate not found", "not_found");
  await audit(ownerId, "wht_certificate", c._id, `status.${status}`);
  return c;
}

/** Link a certificate to a payment's withholding. One certificate may cover several payments. */
export async function linkCertificate(ownerId: string, paymentId: string, certificateId: string | null) {
  return withTransaction(async (session) => {
    const p = await Payment.findOne({ _id: toId(paymentId), ownerId }).session(session);
    if (!p) throw new AppError("Payment not found", "not_found");
    if (p.withholdingMinor === 0) throw new AppError("This payment has no withholding");
    if (certificateId) {
      const c = await WithholdingCertificate.findOne({ _id: toId(certificateId), ownerId }).session(session).lean();
      if (!c) throw new AppError("Certificate not found", "not_found");
      if (String(c.clientId) !== String(p.clientId)) throw new AppError("That certificate is from another client");
    }
    const before = p.withholding?.certificateId ?? null;
    p.set("withholding.certificateId", certificateId ? toId(certificateId) : null);
    await p.save({ session });
    await audit(ownerId, "payment", p._id, "link_certificate", { before: { certificateId: before }, after: { certificateId }, session });
    return p.toObject();
  });
}

export async function listCertificates(ownerId: string) {
  await db();
  return WithholdingCertificate.find({ ownerId }).sort({ issueDate: -1 }).lean();
}

/**
 * Withholding reconciliation: deducted by clients vs. covered by certificates.
 * Amounts in KES (USD withholding converted with the payment's saved rate).
 */
export async function withholdingReconciliation(ownerId: string, range?: { from: string; to: string }) {
  await db();
  const q: Record<string, unknown> = { ownerId, status: "active", withholdingMinor: { $gt: 0 } };
  if (range) q.date = { $gte: range.from, $lte: range.to };
  const payments = await Payment.find(q).sort({ date: 1 }).lean();
  const certs = await WithholdingCertificate.find({ ownerId }).lean();
  const certById = new Map(certs.map((c) => [String(c._id), c]));
  const rows = payments.map((p) => {
    const kes = p.currency === "KES" ? p.withholdingMinor : p.fx ? convertMinor(p.withholdingMinor, p.fx.rate) : null;
    const cert = p.withholding?.certificateId ? certById.get(String(p.withholding.certificateId)) : undefined;
    const creditStatus: "verified" | "certificate_received" | "pending_certificate" = !cert
      ? "pending_certificate"
      : cert.status === "verified"
        ? "verified"
        : "certificate_received";
    return { payment: p, kesMinor: kes, certificate: cert ?? null, creditStatus };
  });
  // Certificates whose linked withholding does not match the certificate amount.
  const linkedTotals = new Map<string, number>();
  for (const r of rows) {
    if (r.certificate && r.kesMinor != null) {
      const k = String(r.certificate._id);
      linkedTotals.set(k, (linkedTotals.get(k) ?? 0) + r.kesMinor);
    }
  }
  const certificateChecks = certs.map((c) => ({
    certificate: c,
    linkedKesMinor: linkedTotals.get(String(c._id)) ?? 0,
    differenceMinor: c.amountMinor - (linkedTotals.get(String(c._id)) ?? 0),
  }));
  return { rows, certificateChecks };
}
