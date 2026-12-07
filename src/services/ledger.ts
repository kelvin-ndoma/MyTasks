import "server-only";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { isDateOnly } from "@/lib/dates";
import { convertMinor, CURRENCIES, parseMoney, percentOf, sumMinor } from "@/lib/money";
import {
  DOCUMENT_STATUSES,
  DOCUMENT_TYPES,
  Expense,
  EXPENSE_TAX_TREATMENT,
  EXPENSE_USAGE,
  Invoice,
  OtherIncome,
  SalaryRecord,
  Transfer,
  TRANSFER_TYPES,
} from "@/models/finance";
import { Client, Project } from "@/models/work";
import { AppError, audit, db, pageArgs, parse, toId } from "./base";
import { fxInput } from "./invoices";

const money = (label: string) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    try {
      return parseMoney(v);
    } catch (e) {
      ctx.addIssue({ code: "custom", message: `${label}: ${(e as Error).message}` });
      return z.NEVER;
    }
  });
const bool = z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean());
const date = (label: string) => z.string().refine(isDateOnly, `${label} is required`);

function fxFor(currency: string, amountMinor: number, fx: z.infer<typeof fxInput> | null | undefined) {
  if (currency === "KES") return null;
  if (!fx) throw new AppError(`Amounts in ${currency} need an exchange rate, rate date and source`);
  return { ...fx, kesMinor: convertMinor(amountMinor, fx.rate) };
}

/** KES value of a record using its saved conversion (never re-converted). */
export function kesOf(rec: { currency?: string | null; fx?: { rate: string } | null }, minor: number): number | null {
  if ((rec.currency ?? "KES") === "KES") return minor;
  if (!rec.fx) return null;
  return convertMinor(minor, rec.fx.rate);
}

// ---------------------------------------------------------------- Expenses

export const expenseInput = z.object({
  date: date("Date"),
  currency: z.enum(CURRENCIES).default("KES"),
  amount: money("Amount"),
  fx: fxInput.optional().nullable(),
  vendor: z.string().trim().min(1, "Vendor is required").max(160),
  category: z.string().trim().min(1, "Category is required").max(80),
  paymentMethod: z.string().trim().min(1, "Payment method is required").max(40),
  notes: z.string().max(2000).optional(),
  clientId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  usage: z.enum(EXPENSE_USAGE),
  businessPercent: z.string().optional(),
  documentType: z.enum(DOCUMENT_TYPES).default("none"),
  documentReference: z.string().trim().max(120).optional(),
  reimbursable: bool.default(false),
});

function usageAllocation(usage: (typeof EXPENSE_USAGE)[number], amount: number, pct?: string) {
  if (usage === "business") return { businessPercent: "100", businessShareMinor: amount };
  if (usage === "personal") return { businessPercent: "0", businessShareMinor: 0 };
  const p = (pct ?? "").trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(p) || Number(p) <= 0 || Number(p) >= 100) {
    throw new AppError("Mixed-use expenses need a business-use percentage between 0 and 100 (exclusive)");
  }
  return { businessPercent: p, businessShareMinor: percentOf(amount, p) };
}

async function checkClientProject(ownerId: string, clientId?: string | null, projectId?: string | null) {
  const c = clientId ? toId(clientId) : null;
  if (c && !(await Client.exists({ _id: c, ownerId }))) throw new AppError("Client not found", "not_found");
  const p = projectId ? toId(projectId) : null;
  if (p) {
    const proj = await Project.findOne({ _id: p, ownerId }).lean();
    if (!proj || (c && String(proj.clientId) !== String(c))) throw new AppError("Project does not match the client");
  }
  return { clientId: c, projectId: p };
}

function documentState(type: string, reference?: string, hasAttachment = false) {
  if (hasAttachment) return "attached";
  if (type !== "none" && reference) return "reference_only";
  return "missing";
}

export async function createExpense(ownerId: string, input: unknown) {
  const d = parse(expenseInput, input);
  await db();
  const links = await checkClientProject(ownerId, d.clientId, d.projectId);
  if (d.reimbursable && !links.clientId) throw new AppError("A reimbursable expense must be linked to a client");
  const alloc = usageAllocation(d.usage, d.amount, d.businessPercent);
  const [e] = await Expense.create([
    {
      ownerId,
      date: d.date,
      currency: d.currency,
      amountMinor: d.amount,
      fx: fxFor(d.currency, d.amount, d.fx),
      vendor: d.vendor,
      category: d.category,
      paymentMethod: d.paymentMethod,
      notes: d.notes,
      ...links,
      usage: d.usage,
      ...alloc,
      // Personal spending can never be deductible; everything else waits for my review.
      taxTreatment: d.usage === "personal" ? "excluded" : "needs_review",
      document: { type: d.documentType, reference: d.documentReference, status: documentState(d.documentType, d.documentReference) },
      reimbursable: d.reimbursable,
      reimbursement: { status: d.reimbursable ? "outstanding" : "not_applicable" },
    },
  ]);
  await audit(ownerId, "expense", e._id, "create", { after: e.toObject() });
  return e.toObject();
}

export async function updateExpense(ownerId: string, id: string, input: unknown) {
  const d = parse(expenseInput, input);
  return withTransaction(async (session) => {
    const e = await Expense.findOne({ _id: toId(id), ownerId }).session(session);
    if (!e) throw new AppError("Expense not found", "not_found");
    if (e.status === "void") throw new AppError("Void expenses cannot be edited");
    const links = await checkClientProject(ownerId, d.clientId, d.projectId);
    const before = e.toObject();
    const alloc = usageAllocation(d.usage, d.amount, d.businessPercent);
    const amountChanged = e.amountMinor !== d.amount || e.currency !== d.currency || e.usage !== d.usage || e.businessPercent !== alloc.businessPercent;
    // A saved conversion is kept as-is unless a new rate is entered. If only the
    // amount changed, the saved rate is reused for the new amount.
    let fx: ReturnType<typeof fxFor> | typeof e.fx;
    if (d.currency === "KES") fx = null;
    else if (d.fx) fx = fxFor(d.currency, d.amount, d.fx);
    else if (e.fx && e.currency === d.currency && e.amountMinor === d.amount) fx = e.fx;
    else if (e.fx && e.currency === d.currency) fx = fxFor(d.currency, d.amount, { rate: e.fx.rate, rateDate: e.fx.rateDate, source: e.fx.source });
    else fx = fxFor(d.currency, d.amount, null);
    e.set({
      date: d.date,
      currency: d.currency,
      amountMinor: d.amount,
      fx,
      vendor: d.vendor,
      category: d.category,
      paymentMethod: d.paymentMethod,
      notes: d.notes,
      ...links,
      usage: d.usage,
      ...alloc,
      "document.type": d.documentType,
      "document.reference": d.documentReference,
      "document.status": documentState(d.documentType, d.documentReference, e.attachmentIds.length > 0),
      reimbursable: d.reimbursable,
    });
    if (d.usage === "personal") e.taxTreatment = "excluded";
    else if (amountChanged && e.taxTreatment === "confirmed_allowable") {
      // A changed allocation must be reviewed again.
      e.taxTreatment = "needs_review";
      e.taxReviewedAt = null;
    }
    if (!d.reimbursable) e.set("reimbursement", { status: "not_applicable", invoiceId: null, paymentId: null });
    else if (e.reimbursement?.status === "not_applicable") e.set("reimbursement.status", "outstanding");
    await e.save({ session });
    await audit(ownerId, "expense", e._id, "update", { before, after: e.toObject(), session });
    return e.toObject();
  });
}

export async function reviewExpenseTax(
  ownerId: string,
  id: string,
  treatment: (typeof EXPENSE_TAX_TREATMENT)[number],
  note?: string,
) {
  const t = parse(z.enum(EXPENSE_TAX_TREATMENT), treatment);
  await db();
  const e = await Expense.findOne({ _id: toId(id), ownerId });
  if (!e) throw new AppError("Expense not found", "not_found");
  if (e.usage === "personal" && t === "confirmed_allowable") throw new AppError("Personal expenses cannot be allowable");
  const before = { taxTreatment: e.taxTreatment };
  e.taxTreatment = t;
  e.taxReviewedAt = t === "needs_review" ? null : new Date();
  e.taxReviewNote = note?.slice(0, 1000);
  await e.save();
  await audit(ownerId, "expense", e._id, "tax_review", { before, after: { taxTreatment: t, note } });
  return e.toObject();
}

export async function voidExpense(ownerId: string, id: string, reason: string) {
  const why = parse(z.string().trim().min(3, "Give a reason").max(500), reason);
  await db();
  const e = await Expense.findOneAndUpdate(
    { _id: toId(id), ownerId, status: "active" },
    { $set: { status: "void", voidedAt: new Date(), voidReason: why } },
    { returnDocument: "after" },
  ).lean();
  if (!e) throw new AppError("Expense not found or already void", "not_found");
  await audit(ownerId, "expense", e._id, "void", { summary: why });
  return e;
}

export const expenseFilter = z.object({
  from: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  to: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  category: z.string().optional(),
  client: z.string().optional(),
  review: z.enum(EXPENSE_TAX_TREATMENT).optional().catch(undefined),
  document: z.enum(DOCUMENT_STATUSES).optional().catch(undefined),
  reimbursable: z.enum(["outstanding", "invoiced", "reimbursed"]).optional().catch(undefined),
  page: z.coerce.number().optional(),
});

export async function listExpenses(ownerId: string, f: z.infer<typeof expenseFilter>) {
  await db();
  const q: Record<string, unknown> = { ownerId, status: "active" };
  if (f.from || f.to) q.date = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lte: f.to } : {}) };
  if (f.category) q.category = f.category;
  if (f.client) q.clientId = toId(f.client);
  if (f.review) q.taxTreatment = f.review;
  if (f.document) q["document.status"] = f.document;
  if (f.reimbursable) q["reimbursement.status"] = f.reimbursable;
  const { page, pageSize, skip } = pageArgs(f.page);
  const [items, total, all] = await Promise.all([
    Expense.find(q).sort({ date: -1, createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    Expense.countDocuments(q),
    Expense.find(q).select({ currency: 1, amountMinor: 1, businessShareMinor: 1, fx: 1 }).lean(),
  ]);
  const totals = {
    kesMinor: sumMinor(all.map((e) => kesOf(e, e.amountMinor) ?? 0)),
    businessKesMinor: sumMinor(all.map((e) => kesOf(e, e.businessShareMinor) ?? 0)),
  };
  return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), totals };
}

export async function getExpense(ownerId: string, id: string) {
  await db();
  const e = await Expense.findOne({ _id: toId(id), ownerId }).lean();
  if (!e) throw new AppError("Expense not found", "not_found");
  return e;
}

/**
 * Bill outstanding reimbursable expenses to a client as a draft invoice.
 * Each expense is linked to the invoice; payment later marks them reimbursed.
 */
export async function invoiceReimbursables(ownerId: string, clientId: string, expenseIds: string[], dueDate: string, issueDate: string) {
  if (!expenseIds.length) throw new AppError("Choose at least one expense");
  return withTransaction(async (session) => {
    const client = await Client.findOne({ _id: toId(clientId), ownerId }).session(session).lean();
    if (!client) throw new AppError("Client not found", "not_found");
    const ids = expenseIds.map(toId);
    const expenses = await Expense.find({
      _id: { $in: ids },
      ownerId,
      clientId: client._id,
      reimbursable: true,
      status: "active",
      "reimbursement.status": "outstanding",
    })
      .session(session)
      .lean();
    if (expenses.length !== ids.length) throw new AppError("Some expenses are not outstanding reimbursables for this client", "conflict");
    const currencies = new Set(expenses.map((e) => e.currency));
    if (currencies.size !== 1) throw new AppError("Invoice expenses of one currency at a time");
    const currency = expenses[0].currency;
    const lineItems = expenses.map((e) => ({
      description: `Reimbursable: ${e.vendor} (${e.date})`,
      quantity: "1",
      unitMinor: e.amountMinor,
      amountMinor: e.amountMinor,
      expenseId: e._id,
    }));
    const [inv] = await Invoice.create(
      [
        {
          ownerId,
          kind: "reimbursement",
          status: "draft",
          clientId: client._id,
          issueDate,
          dueDate,
          currency,
          lineItems,
          totalMinor: sumMinor(lineItems.map((l) => l.amountMinor)),
        },
      ],
      { session },
    );
    await Expense.updateMany(
      { _id: { $in: ids }, ownerId },
      { $set: { "reimbursement.status": "invoiced", "reimbursement.invoiceId": inv._id } },
      { session },
    );
    await audit(ownerId, "invoice", inv._id, "create_reimbursement", { summary: `${ids.length} expenses`, session });
    return inv.toObject();
  });
}

// ---------------------------------------------------------------- Salary

export const salaryInput = z.object({
  employer: z.string().trim().min(1, "Employer is required").max(160),
  periodMonth: z.string().regex(/^\d{4}-\d{2}$/, "Pay period month is required"),
  payDate: date("Pay date"),
  currency: z.enum(CURRENCIES).default("KES"),
  gross: money("Gross salary"),
  paye: money("PAYE"),
  otherDeductions: z.array(z.object({ label: z.string().trim().min(1).max(80), amount: money("Deduction") })).max(20).default([]),
  net: money("Net pay"),
  fx: fxInput.optional().nullable(),
  notes: z.string().max(1000).optional(),
});

/** Net must equal gross − PAYE − other deductions (as on the payslip). */
export function salaryCheck(gross: number, paye: number, others: number[], net: number) {
  const expected = gross - paye - sumMinor(others);
  return { expectedNetMinor: expected, differenceMinor: net - expected };
}

export async function createSalary(ownerId: string, input: unknown) {
  const d = parse(salaryInput, input);
  const chk = salaryCheck(d.gross, d.paye, d.otherDeductions.map((o) => o.amount), d.net);
  if (chk.differenceMinor !== 0) {
    throw new AppError("Net pay must equal gross minus PAYE and the other deductions — check the payslip figures");
  }
  await db();
  const [s] = await SalaryRecord.create([
    {
      ownerId,
      employer: d.employer,
      periodMonth: d.periodMonth,
      payDate: d.payDate,
      currency: d.currency,
      grossMinor: d.gross,
      payeMinor: d.paye,
      otherDeductions: d.otherDeductions.map((o) => ({ label: o.label, amountMinor: o.amount })),
      netMinor: d.net,
      fx: fxFor(d.currency, d.gross, d.fx),
      notes: d.notes,
    },
  ]);
  await audit(ownerId, "salary", s._id, "create", { after: s.toObject() });
  return s.toObject();
}

export async function reverseSalary(ownerId: string, id: string, reason: string) {
  const why = parse(z.string().trim().min(3, "Give a reason").max(500), reason);
  await db();
  const s = await SalaryRecord.findOneAndUpdate(
    { _id: toId(id), ownerId, status: "active" },
    { $set: { status: "reversed", reversedAt: new Date(), reversalReason: why } },
    { returnDocument: "after" },
  ).lean();
  if (!s) throw new AppError("Salary record not found", "not_found");
  await audit(ownerId, "salary", s._id, "reverse", { summary: why });
  return s;
}

export async function listSalary(ownerId: string, year?: number) {
  await db();
  const q: Record<string, unknown> = { ownerId };
  if (year) q.payDate = { $gte: `${year}-01-01`, $lte: `${year}-12-31` };
  return SalaryRecord.find(q).sort({ payDate: -1 }).lean();
}

// ---------------------------------------------------------------- Transfers & owner draws

export const transferInput = z.object({
  date: date("Date"),
  type: z.enum(TRANSFER_TYPES),
  fromAccount: z.string().trim().min(1, "From account is required").max(80),
  toAccount: z.string().trim().min(1, "To account is required").max(80),
  currency: z.enum(CURRENCIES).default("KES"),
  amount: money("Amount"),
  fx: fxInput.optional().nullable(),
  reference: z.string().trim().max(120).optional(),
  notes: z.string().max(1000).optional(),
});

/** Transfers never count as income or business expenses. */
export async function createTransfer(ownerId: string, input: unknown) {
  const d = parse(transferInput, input);
  if (d.type === "own_accounts" && d.fromAccount === d.toAccount) throw new AppError("Choose two different accounts");
  await db();
  const [t] = await Transfer.create([
    {
      ownerId,
      date: d.date,
      type: d.type,
      fromAccount: d.fromAccount,
      toAccount: d.toAccount,
      currency: d.currency,
      amountMinor: d.amount,
      fx: fxFor(d.currency, d.amount, d.fx),
      reference: d.reference,
      notes: d.notes,
    },
  ]);
  await audit(ownerId, "transfer", t._id, "create", { after: t.toObject() });
  return t.toObject();
}

export async function voidTransfer(ownerId: string, id: string) {
  await db();
  const t = await Transfer.findOneAndUpdate(
    { _id: toId(id), ownerId, status: "active" },
    { $set: { status: "void", voidedAt: new Date() } },
    { returnDocument: "after" },
  ).lean();
  if (!t) throw new AppError("Transfer not found", "not_found");
  await audit(ownerId, "transfer", t._id, "void");
  return t;
}

export async function listTransfers(ownerId: string) {
  await db();
  return Transfer.find({ ownerId }).sort({ date: -1 }).limit(500).lean();
}

/** Net money set aside for tax (set-asides minus releases), KES. */
export async function taxSetAsideBalance(ownerId: string, year?: number) {
  await db();
  const q: Record<string, unknown> = { ownerId, status: "active", type: { $in: ["tax_set_aside", "tax_set_aside_release"] } };
  if (year) q.date = { $gte: `${year}-01-01`, $lte: `${year}-12-31` };
  const rows = await Transfer.find(q).lean();
  return sumMinor(rows.map((t) => (t.type === "tax_set_aside" ? 1 : -1) * (kesOf(t, t.amountMinor) ?? 0)));
}

// ---------------------------------------------------------------- Other income

export const otherIncomeInput = z.object({
  date: date("Date"),
  source: z.string().trim().min(1, "Source is required").max(160),
  description: z.string().max(1000).optional(),
  currency: z.enum(CURRENCIES).default("KES"),
  amount: money("Amount"),
  fx: fxInput.optional().nullable(),
});

export async function createOtherIncome(ownerId: string, input: unknown) {
  const d = parse(otherIncomeInput, input);
  await db();
  const [o] = await OtherIncome.create([
    { ownerId, ...d, amountMinor: d.amount, fx: fxFor(d.currency, d.amount, d.fx), taxTreatment: "needs_review" },
  ]);
  await audit(ownerId, "other_income", o._id, "create", { after: o.toObject() });
  return o.toObject();
}

export async function reviewOtherIncome(ownerId: string, id: string, treatment: "needs_review" | "included" | "excluded") {
  const t = parse(z.enum(["needs_review", "included", "excluded"]), treatment);
  await db();
  const o = await OtherIncome.findOneAndUpdate({ _id: toId(id), ownerId }, { $set: { taxTreatment: t } }, { returnDocument: "after" }).lean();
  if (!o) throw new AppError("Record not found", "not_found");
  await audit(ownerId, "other_income", o._id, "tax_review", { after: { taxTreatment: t } });
  return o;
}

export async function voidOtherIncome(ownerId: string, id: string) {
  await db();
  const o = await OtherIncome.findOneAndUpdate({ _id: toId(id), ownerId, status: "active" }, { $set: { status: "void" } }, { returnDocument: "after" }).lean();
  if (!o) throw new AppError("Record not found", "not_found");
  await audit(ownerId, "other_income", o._id, "void");
  return o;
}

export async function listOtherIncome(ownerId: string) {
  await db();
  return OtherIncome.find({ ownerId }).sort({ date: -1 }).limit(500).lean();
}

/**
 * Explicit, audited correction of a saved FX conversion (the only way a
 * historical KES equivalent changes).
 */
export async function correctFx(
  ownerId: string,
  entity: "payment" | "expense" | "salary" | "transfer" | "other_income" | "invoice",
  id: string,
  input: unknown,
  reason: string,
) {
  const fx = parse(fxInput, input);
  const why = parse(z.string().trim().min(3, "Give a reason for the correction").max(500), reason);
  const { Payment } = await import("@/models/finance");
  const models = { payment: Payment, expense: Expense, salary: SalaryRecord, transfer: Transfer, other_income: OtherIncome, invoice: Invoice } as const;
  const amountField = { payment: "settlementMinor", expense: "amountMinor", salary: "grossMinor", transfer: "amountMinor", other_income: "amountMinor", invoice: "totalMinor" } as const;
  await db();
  const M = models[entity] as unknown as typeof Expense;
  const doc = await M.findOne({ _id: toId(id), ownerId });
  if (!doc) throw new AppError("Record not found", "not_found");
  if (doc.currency === "KES") throw new AppError("KES records have no conversion");
  const before = doc.fx ? { ...doc.toObject().fx } : null;
  const amount = (doc as unknown as Record<string, number>)[amountField[entity]];
  doc.fx = { ...fx, kesMinor: convertMinor(amount, fx.rate) };
  await doc.save();
  await audit(ownerId, entity, doc._id, "fx_correction", { summary: why, before, after: doc.fx });
  return doc.toObject();
}
