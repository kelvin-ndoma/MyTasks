import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { addDays, isDateOnly, todayInNairobi, yearOf } from "@/lib/dates";
import { convertMinor, CURRENCIES, lineTotal, parseMoney, parseRate, sumMinor } from "@/lib/money";
import { Client, Project } from "@/models/work";
import { Counter, Expense, Invoice, INVOICE_KINDS, Payment, ETIMS_STATUSES } from "@/models/finance";
import { AppError, audit, db, isDuplicateKey, pageArgs, parse, toId } from "./base";

// ---------------------------------------------------------------- Derived state

export type PaymentState = "draft" | "void" | "unpaid" | "partially_paid" | "paid" | "overpaid";

export type InvoiceFigures = {
  totalMinor: number;
  cashReceivedMinor: number;
  withholdingMinor: number;
  feesDeductedMinor: number;
  feesOtherMinor: number;
  settledMinor: number;
  balanceMinor: number;
  state: PaymentState;
  overdue: boolean;
  paymentCount: number;
};

type PaymentLike = {
  status?: string | null;
  cashReceivedMinor: number;
  withholdingMinor: number;
  feeMinor: number;
  feeDeductedFromPayment?: boolean | null;
};

/**
 * Pure function: derive an invoice's payment state from the invoice and its
 * payment records. Reversed payments are ignored. Settlement counts cash,
 * withholding credited by the client, and fees deducted before cash landed.
 */
export function deriveInvoiceFigures(
  invoice: { status: string; totalMinor: number; dueDate: string },
  payments: PaymentLike[],
  today: string = todayInNairobi(),
): InvoiceFigures {
  const active = payments.filter((p) => (p.status ?? "active") === "active");
  const cash = sumMinor(active.map((p) => p.cashReceivedMinor));
  const wht = sumMinor(active.map((p) => p.withholdingMinor));
  const feesDeducted = sumMinor(active.filter((p) => p.feeDeductedFromPayment).map((p) => p.feeMinor));
  const feesOther = sumMinor(active.filter((p) => !p.feeDeductedFromPayment).map((p) => p.feeMinor));
  const settled = cash + wht + feesDeducted;
  const balance = invoice.totalMinor - settled;
  let state: PaymentState;
  if (invoice.status === "draft") state = "draft";
  else if (invoice.status === "void") state = "void";
  else if (balance < 0) state = "overpaid";
  else if (balance === 0) state = "paid";
  else if (settled > 0) state = "partially_paid";
  else state = "unpaid";
  const overdue = invoice.status === "issued" && balance > 0 && invoice.dueDate < today;
  return {
    totalMinor: invoice.totalMinor,
    cashReceivedMinor: cash,
    withholdingMinor: wht,
    feesDeductedMinor: feesDeducted,
    feesOtherMinor: feesOther,
    settledMinor: settled,
    balanceMinor: balance,
    state,
    overdue,
    paymentCount: active.length,
  };
}

// ---------------------------------------------------------------- Input

const fxInput = z
  .object({
    rate: z.string().min(1, "Exchange rate is required"),
    rateDate: z.string().refine(isDateOnly, "Rate date is required"),
    source: z.string().trim().min(1, "Rate source is required").max(200),
  })
  .transform((v, ctx) => {
    try {
      return { ...v, rate: parseRate(v.rate) };
    } catch (e) {
      ctx.addIssue({ code: "custom", message: (e as Error).message });
      return z.NEVER;
    }
  });
export { fxInput };

const lineInput = z.object({
  description: z.string().trim().min(1, "Line description is required").max(500),
  quantity: z.string().trim().default("1"),
  unitPrice: z.union([z.string(), z.number()]),
  expenseId: z.string().optional().nullable(),
});

export const invoiceInput = z.object({
  kind: z.enum(INVOICE_KINDS),
  clientId: z.string().min(1, "Choose a client"),
  projectId: z.string().optional().nullable(),
  issueDate: z.string().refine(isDateOnly, "Issue date is required"),
  dueDate: z.string().refine(isDateOnly, "Due date is required"),
  currency: z.enum(CURRENCIES),
  lineItems: z.array(lineInput).min(1, "Add at least one line item").max(100),
  paymentInstructions: z.string().max(2000).optional(),
  notes: z.string().max(2000).optional(),
});

function buildLines(lines: z.infer<typeof lineInput>[]) {
  return lines.map((l) => {
    let unitMinor: number;
    try {
      unitMinor = parseMoney(l.unitPrice);
    } catch (e) {
      throw new AppError(`Line "${l.description}": ${(e as Error).message}`);
    }
    let amountMinor: number;
    try {
      amountMinor = lineTotal(unitMinor, l.quantity || "1");
    } catch (e) {
      throw new AppError(`Line "${l.description}": ${(e as Error).message}`);
    }
    return {
      description: l.description,
      quantity: l.quantity || "1",
      unitMinor,
      amountMinor,
      expenseId: l.expenseId ? toId(l.expenseId) : null,
    };
  });
}

async function checkLinks(ownerId: string, clientId: string, projectId?: string | null) {
  const client = await Client.findOne({ _id: toId(clientId), ownerId }).lean();
  if (!client) throw new AppError("Client not found", "not_found");
  if (projectId) {
    const p = await Project.findOne({ _id: toId(projectId), ownerId }).lean();
    if (!p || String(p.clientId) !== String(client._id)) throw new AppError("Project does not belong to this client");
  }
  return client;
}

// ---------------------------------------------------------------- CRUD

export async function createDraftInvoice(ownerId: string, input: unknown) {
  const data = parse(invoiceInput, input);
  if (data.dueDate < data.issueDate) throw new AppError("Due date must be on or after the issue date");
  await db();
  const client = await checkLinks(ownerId, data.clientId, data.projectId);
  const lineItems = buildLines(data.lineItems);
  const [inv] = await Invoice.create([
    {
      ownerId,
      kind: data.kind,
      status: "draft",
      clientId: client._id,
      projectId: data.projectId ? toId(data.projectId) : null,
      issueDate: data.issueDate,
      dueDate: data.dueDate,
      currency: data.currency,
      lineItems,
      totalMinor: sumMinor(lineItems.map((l) => l.amountMinor)),
      paymentInstructions: data.paymentInstructions,
      notes: data.notes,
    },
  ]);
  await audit(ownerId, "invoice", inv._id, "create_draft", { after: inv.toObject() });
  return inv.toObject();
}

export async function updateDraftInvoice(ownerId: string, id: string, input: unknown) {
  const data = parse(invoiceInput, input);
  if (data.dueDate < data.issueDate) throw new AppError("Due date must be on or after the issue date");
  await db();
  await checkLinks(ownerId, data.clientId, data.projectId);
  const before = await Invoice.findOne({ _id: toId(id), ownerId }).lean();
  if (!before) throw new AppError("Invoice not found", "not_found");
  if (before.status !== "draft") throw new AppError("Only drafts can be edited. Void and re-issue instead.");
  const lineItems = buildLines(data.lineItems);
  const after = await Invoice.findOneAndUpdate(
    { _id: before._id, ownerId, status: "draft" },
    {
      $set: {
        kind: before.milestoneId ? before.kind : data.kind,
        clientId: toId(data.clientId),
        projectId: data.projectId ? toId(data.projectId) : null,
        issueDate: data.issueDate,
        dueDate: data.dueDate,
        currency: data.currency,
        lineItems,
        totalMinor: sumMinor(lineItems.map((l) => l.amountMinor)),
        paymentInstructions: data.paymentInstructions,
        notes: data.notes,
      },
    },
    { returnDocument: "after" },
  ).lean();
  if (!after) throw new AppError("Invoice changed meanwhile — reload", "conflict");
  await audit(ownerId, "invoice", before._id, "update_draft", { before, after });
  return after;
}

export async function deleteDraftInvoice(ownerId: string, id: string) {
  return withTransaction(async (session) => {
    const inv = await Invoice.findOne({ _id: toId(id), ownerId, status: "draft" }).session(session).lean();
    if (!inv) throw new AppError("Only drafts can be deleted", "invalid");
    await Invoice.deleteOne({ _id: inv._id, ownerId }, { session });
    if (inv.milestoneId) {
      await Project.updateOne(
        { ownerId, "milestones._id": inv.milestoneId, "milestones.invoiceId": inv._id },
        { $set: { "milestones.$.invoiceId": null } },
        { session },
      );
    }
    await Expense.updateMany(
      { ownerId, "reimbursement.invoiceId": inv._id },
      { $set: { "reimbursement.invoiceId": null, "reimbursement.status": "outstanding" } },
      { session },
    );
    await audit(ownerId, "invoice", inv._id, "delete_draft", { before: inv, session });
  });
}

/** Next sequential number for the year, e.g. CD-2026-0007. Atomic. */
export async function nextInvoiceNumber(ownerId: string, year: number, session: mongoose.ClientSession) {
  const c = await Counter.findOneAndUpdate(
    { _id: `${ownerId}:invoice:${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  ).lean();
  return `CD-${year}-${String(c!.seq).padStart(4, "0")}`;
}

/**
 * Issue a draft: assigns a unique number and freezes the content. For USD
 * invoices a KES conversion at issue may be saved (used for accrual reports).
 */
export async function issueInvoice(ownerId: string, id: string, input: { fx?: unknown } = {}) {
  const fx = input.fx ? parse(fxInput, input.fx) : null;
  return withTransaction(async (session) => {
    const inv = await Invoice.findOne({ _id: toId(id), ownerId }).session(session);
    if (!inv) throw new AppError("Invoice not found", "not_found");
    if (inv.status !== "draft") throw new AppError("Only drafts can be issued");
    if (inv.totalMinor <= 0) throw new AppError("Invoice total must be greater than zero");
    const number = await nextInvoiceNumber(ownerId, yearOf(inv.issueDate), session);
    inv.number = number;
    inv.status = "issued";
    inv.issuedAt = new Date();
    if (inv.currency !== "KES" && fx) {
      inv.fx = { ...fx, kesMinor: convertMinor(inv.totalMinor, fx.rate) };
    }
    await inv.save({ session });
    await audit(ownerId, "invoice", inv._id, "issue", { summary: number, session });
    return inv.toObject();
  });
}

export async function voidInvoice(ownerId: string, id: string, reason: string) {
  const why = parse(z.string().trim().min(3, "Give a reason for voiding").max(500), reason);
  return withTransaction(async (session) => {
    const inv = await Invoice.findOne({ _id: toId(id), ownerId }).session(session);
    if (!inv) throw new AppError("Invoice not found", "not_found");
    if (inv.status !== "issued") throw new AppError("Only issued invoices can be voided (delete drafts instead)");
    const active = await Payment.countDocuments({ ownerId, invoiceId: inv._id, status: "active" }).session(session);
    if (active) throw new AppError("Reverse this invoice's payments before voiding it");
    inv.status = "void";
    inv.voidedAt = new Date();
    inv.voidReason = why;
    await inv.save({ session });
    if (inv.milestoneId) {
      // Free the milestone so it can be invoiced again.
      await Project.updateOne(
        { ownerId, "milestones._id": inv.milestoneId, "milestones.invoiceId": inv._id },
        { $set: { "milestones.$.invoiceId": null } },
        { session },
      );
    }
    await Expense.updateMany(
      { ownerId, "reimbursement.invoiceId": inv._id },
      { $set: { "reimbursement.invoiceId": null, "reimbursement.status": "outstanding" } },
      { session },
    );
    await audit(ownerId, "invoice", inv._id, "void", { summary: why, session });
    return inv.toObject();
  });
}

export async function updateEtims(ownerId: string, id: string, input: unknown) {
  const data = parse(
    z.object({
      status: z.enum(ETIMS_STATUSES),
      invoiceNumber: z.string().trim().max(80).optional(),
      attachmentId: z.string().optional().nullable(),
    }),
    input,
  );
  await db();
  const inv = await Invoice.findOneAndUpdate(
    { _id: toId(id), ownerId },
    {
      $set: {
        "etims.status": data.status,
        "etims.invoiceNumber": data.invoiceNumber,
        ...(data.attachmentId ? { "etims.attachmentId": toId(data.attachmentId) } : {}),
      },
    },
    { returnDocument: "after" },
  ).lean();
  if (!inv) throw new AppError("Invoice not found", "not_found");
  await audit(ownerId, "invoice", inv._id, "etims_update", { after: data });
  return inv;
}

/**
 * Create a draft invoice from a billable milestone, preserving the link.
 * The milestone can be linked to at most one non-void invoice (unique index
 * + conditional update), so double-clicks cannot create two drafts.
 */
export async function createInvoiceFromMilestone(ownerId: string, projectId: string, milestoneId: string) {
  return withTransaction(async (session) => {
    const project = await Project.findOne({ _id: toId(projectId), ownerId }).session(session).lean();
    if (!project) throw new AppError("Project not found", "not_found");
    const ms = project.milestones.find((m) => String(m._id) === String(toId(milestoneId)));
    if (!ms) throw new AppError("Milestone not found", "not_found");
    if (!ms.billable || !ms.amountMinor) throw new AppError("This milestone is not billable or has no amount");
    if (ms.invoiceId) throw new AppError("This milestone already has an invoice", "conflict");
    const client = await Client.findOne({ _id: project.clientId, ownerId }).session(session).lean();
    if (!client) throw new AppError("Client not found", "not_found");
    const today = todayInNairobi();
    const [inv] = await Invoice.create(
      [
        {
          ownerId,
          kind: "milestone",
          status: "draft",
          clientId: client._id,
          projectId: project._id,
          milestoneId: ms._id,
          issueDate: today,
          dueDate: addDays(today, client.paymentTermsDays ?? 14),
          currency: project.currency,
          lineItems: [
            {
              description: `${project.name} — ${ms.title}`,
              quantity: "1",
              unitMinor: ms.amountMinor,
              amountMinor: ms.amountMinor,
            },
          ],
          totalMinor: ms.amountMinor,
        },
      ],
      { session },
    );
    const upd = await Project.updateOne(
      { _id: project._id, ownerId, milestones: { $elemMatch: { _id: ms._id, invoiceId: null } } },
      { $set: { "milestones.$.invoiceId": inv._id } },
      { session },
    );
    if (upd.modifiedCount !== 1) throw new AppError("This milestone already has an invoice", "conflict");
    await audit(ownerId, "invoice", inv._id, "create_from_milestone", { summary: ms.title, session });
    return inv.toObject();
  }).catch((err) => {
    if (isDuplicateKey(err)) throw new AppError("This milestone already has an invoice", "conflict");
    throw err;
  });
}

// ---------------------------------------------------------------- Queries

export async function getInvoiceWithFigures(ownerId: string, id: string) {
  await db();
  const invoice = await Invoice.findOne({ _id: toId(id), ownerId }).lean();
  if (!invoice) throw new AppError("Invoice not found", "not_found");
  const payments = await Payment.find({ ownerId, invoiceId: invoice._id }).sort({ date: 1, createdAt: 1 }).lean();
  return { invoice, payments, figures: deriveInvoiceFigures(invoice, payments) };
}

export const invoiceFilter = z.object({
  client: z.string().optional(),
  state: z.enum(["all", "draft", "open", "overdue", "paid", "void"]).catch("all"),
  kind: z.enum(INVOICE_KINDS).optional().catch(undefined),
  from: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  to: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  page: z.coerce.number().optional(),
});

/** Invoices with derived figures. State filtering happens after derivation. */
export async function listInvoices(ownerId: string, filter: z.infer<typeof invoiceFilter>) {
  await db();
  const q: Record<string, unknown> = { ownerId };
  if (filter.client) q.clientId = toId(filter.client);
  if (filter.kind) q.kind = filter.kind;
  if (filter.state === "draft") q.status = "draft";
  if (filter.state === "void") q.status = "void";
  if (["open", "overdue", "paid"].includes(filter.state)) q.status = "issued";
  if (filter.from || filter.to) {
    q.issueDate = { ...(filter.from ? { $gte: filter.from } : {}), ...(filter.to ? { $lte: filter.to } : {}) };
  }
  const invoices = await Invoice.find(q).sort({ issueDate: -1, createdAt: -1 }).limit(2000).lean();
  const payments = await Payment.find({ ownerId, invoiceId: { $in: invoices.map((i) => i._id) } }).lean();
  const byInvoice = new Map<string, typeof payments>();
  for (const p of payments) {
    const k = String(p.invoiceId);
    byInvoice.set(k, [...(byInvoice.get(k) ?? []), p]);
  }
  const today = todayInNairobi();
  let rows = invoices.map((invoice) => ({
    invoice,
    figures: deriveInvoiceFigures(invoice, byInvoice.get(String(invoice._id)) ?? [], today),
  }));
  if (filter.state === "open") rows = rows.filter((r) => r.figures.balanceMinor > 0);
  if (filter.state === "overdue") rows = rows.filter((r) => r.figures.overdue);
  if (filter.state === "paid") rows = rows.filter((r) => r.figures.balanceMinor <= 0);
  const { page, pageSize, skip } = pageArgs(filter.page);
  return {
    items: rows.slice(skip, skip + pageSize),
    total: rows.length,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(rows.length / pageSize)),
  };
}

/** All issued invoices with a balance, for the dashboard and payment form. */
export async function openInvoices(ownerId: string, today = todayInNairobi()) {
  await db();
  const invoices = await Invoice.find({ ownerId, status: "issued" }).sort({ dueDate: 1 }).lean();
  const payments = await Payment.find({ ownerId, invoiceId: { $in: invoices.map((i) => i._id) } }).lean();
  return invoices
    .map((invoice) => ({
      invoice,
      figures: deriveInvoiceFigures(
        invoice,
        payments.filter((p) => String(p.invoiceId) === String(invoice._id)),
        today,
      ),
    }))
    .filter((r) => r.figures.balanceMinor > 0);
}
