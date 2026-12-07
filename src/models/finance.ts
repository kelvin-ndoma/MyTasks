import { Schema } from "mongoose";
import { currency, dateOnly, fxSchema, minor, model, ObjectId, ownerId } from "./common";

const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, default: 0 } });
export const Counter = model("Counter", counterSchema);

export const INVOICE_KINDS = ["retainer", "milestone", "one_off", "reimbursement"] as const;
export const INVOICE_STATUSES = ["draft", "issued", "void"] as const;
export const ETIMS_STATUSES = ["not_recorded", "pending", "issued", "not_applicable"] as const;

const lineItemSchema = new Schema(
  {
    description: { type: String, required: true, trim: true, maxlength: 500 },
    quantity: { type: String, required: true, default: "1" }, // decimal string
    unitMinor: minor(),
    amountMinor: minor(),
    expenseId: { type: ObjectId, ref: "Expense", default: null },
  },
  { _id: true },
);

const invoiceSchema = new Schema(
  {
    ownerId,
    kind: { type: String, enum: INVOICE_KINDS, required: true },
    status: { type: String, enum: INVOICE_STATUSES, default: "draft" },
    /** Assigned atomically when the invoice is issued; drafts have none. */
    number: { type: String, default: null },
    clientId: { type: ObjectId, ref: "Client", required: true },
    projectId: { type: ObjectId, ref: "Project", default: null },
    milestoneId: { type: ObjectId, default: null },
    issueDate: dateOnly(),
    dueDate: dateOnly(),
    currency,
    lineItems: { type: [lineItemSchema], default: [] },
    totalMinor: minor(),
    paymentInstructions: { type: String, maxlength: 2000 },
    notes: { type: String, maxlength: 2000 },
    /** KES conversion at issue date (USD invoices), used for accrual reporting. */
    fx: { type: fxSchema, default: null },
    etims: {
      status: { type: String, enum: ETIMS_STATUSES, default: "not_recorded" },
      invoiceNumber: { type: String, maxlength: 80 },
      attachmentId: { type: ObjectId, ref: "Attachment", default: null },
    },
    attachmentIds: { type: [ObjectId], default: [] },
    recurrence: {
      ruleId: { type: ObjectId, ref: "RecurringInvoiceRule", default: null },
      periodKey: { type: String, default: null }, // "2026-12"
    },
    issuedAt: { type: Date, default: null },
    /** Bumped on every payment write so concurrent payments serialise (write conflict). */
    paymentRevision: { type: Number, default: 0 },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, maxlength: 500 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
invoiceSchema.index(
  { ownerId: 1, number: 1 },
  { unique: true, partialFilterExpression: { number: { $type: "string" } } },
);
invoiceSchema.index(
  { ownerId: 1, "recurrence.ruleId": 1, "recurrence.periodKey": 1 },
  { unique: true, partialFilterExpression: { "recurrence.ruleId": { $type: "objectId" } } },
);
// At most one non-void invoice per milestone.
invoiceSchema.index(
  { ownerId: 1, milestoneId: 1 },
  { unique: true, partialFilterExpression: { milestoneId: { $type: "objectId" }, status: { $in: ["draft", "issued"] } } },
);
invoiceSchema.index({ ownerId: 1, status: 1, dueDate: 1 });
invoiceSchema.index({ ownerId: 1, clientId: 1, issueDate: -1 });
export const Invoice = model("Invoice", invoiceSchema);

const recurringInvoiceRuleSchema = new Schema(
  {
    ownerId,
    clientId: { type: ObjectId, ref: "Client", required: true },
    projectId: { type: ObjectId, ref: "Project", default: null },
    name: { type: String, required: true, maxlength: 160 },
    currency,
    lineItems: { type: [lineItemSchema], default: [] },
    issueDay: { type: Number, min: 1, max: 31, default: 1 },
    /** Twice-a-month rules: the second issue day (null = monthly). */
    secondIssueDay: { type: Number, min: 1, max: 31, default: null },
    dueInDays: { type: Number, min: 0, max: 120, default: 14 },
    startMonth: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    endMonth: { type: String, default: null, match: /^\d{4}-\d{2}$/ },
    paymentInstructions: { type: String, maxlength: 2000 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
export const RecurringInvoiceRule = model("RecurringInvoiceRule", recurringInvoiceRuleSchema);

export const PAYMENT_METHODS = ["bank", "mpesa", "card", "paypal", "cash", "other"] as const;

const paymentSchema = new Schema(
  {
    ownerId,
    invoiceId: { type: ObjectId, ref: "Invoice", required: true },
    clientId: { type: ObjectId, ref: "Client", required: true },
    date: dateOnly(),
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    reference: { type: String, trim: true, maxlength: 120 },
    /** Same currency as the invoice. */
    currency,
    /** Money that actually landed in my account. */
    cashReceivedMinor: minor(),
    /** Tax withheld by the client at source (credited toward settlement). */
    withholdingMinor: minor(true),
    /** Transaction fees charged on this payment. */
    feeMinor: minor(true),
    /** true when the fee was deducted before the cash landed (client paid gross). */
    feeDeductedFromPayment: { type: Boolean, default: false },
    /** cash + withholding + (fee if deducted from the payment). Derived, stored for indexing. */
    settlementMinor: minor(),
    withholding: {
      certificateId: { type: ObjectId, ref: "WithholdingCertificate", default: null },
    },
    /** Saved KES conversion of settlementMinor for USD payments. */
    fx: { type: fxSchema, default: null },
    notes: { type: String, maxlength: 2000 },
    status: { type: String, enum: ["active", "reversed"], default: "active" },
    reversedAt: { type: Date, default: null },
    reversalReason: { type: String, maxlength: 500 },
    correctionOfId: { type: ObjectId, ref: "Payment", default: null },
    replacedById: { type: ObjectId, ref: "Payment", default: null },
    idempotencyKey: { type: String, default: null },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
paymentSchema.index({ ownerId: 1, invoiceId: 1, status: 1 });
paymentSchema.index({ ownerId: 1, date: -1 });
paymentSchema.index(
  { ownerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } },
);
export const Payment = model("Payment", paymentSchema);

export const CERTIFICATE_STATUSES = ["received", "verified"] as const;

const withholdingCertificateSchema = new Schema(
  {
    ownerId,
    clientId: { type: ObjectId, ref: "Client", required: true },
    certificateNumber: { type: String, required: true, trim: true, maxlength: 80 },
    issueDate: dateOnly(),
    /** KES amount shown on the certificate. */
    amountMinor: minor(),
    /** received = in hand; verified = confirmed on iTax by me. */
    status: { type: String, enum: CERTIFICATE_STATUSES, default: "received" },
    verifiedAt: { type: Date, default: null },
    attachmentId: { type: ObjectId, ref: "Attachment", default: null },
    notes: { type: String, maxlength: 1000 },
  },
  { timestamps: true },
);
withholdingCertificateSchema.index({ ownerId: 1, certificateNumber: 1 }, { unique: true });
export const WithholdingCertificate = model("WithholdingCertificate", withholdingCertificateSchema);

const deductionSchema = new Schema(
  { label: { type: String, required: true, maxlength: 80 }, amountMinor: minor() },
  { _id: false },
);

const salarySchema = new Schema(
  {
    ownerId,
    employer: { type: String, required: true, trim: true, maxlength: 160 },
    periodMonth: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    payDate: dateOnly(),
    currency,
    grossMinor: minor(),
    payeMinor: minor(),
    otherDeductions: { type: [deductionSchema], default: [] },
    netMinor: minor(),
    fx: { type: fxSchema, default: null },
    payslipAttachmentId: { type: ObjectId, ref: "Attachment", default: null },
    notes: { type: String, maxlength: 1000 },
    status: { type: String, enum: ["active", "reversed"], default: "active" },
    reversedAt: { type: Date, default: null },
    reversalReason: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);
salarySchema.index({ ownerId: 1, payDate: -1 });
export const SalaryRecord = model("SalaryRecord", salarySchema);

export const EXPENSE_USAGE = ["business", "personal", "mixed"] as const;
export const EXPENSE_TAX_TREATMENT = ["needs_review", "confirmed_allowable", "excluded"] as const;
export const DOCUMENT_TYPES = ["none", "receipt", "etims_invoice", "supplier_invoice", "other"] as const;
export const DOCUMENT_STATUSES = ["missing", "attached", "reference_only"] as const;
export const EXPENSE_CATEGORIES = [
  "Software & subscriptions",
  "Advertising spend",
  "Internet & phone",
  "Equipment",
  "Transport",
  "Meals",
  "Office & coworking",
  "Professional fees",
  "Bank & M-Pesa charges",
  "Training",
  "Client reimbursable",
  "Personal",
  "Other",
] as const;

const expenseSchema = new Schema(
  {
    ownerId,
    date: dateOnly(),
    currency,
    amountMinor: minor(),
    fx: { type: fxSchema, default: null },
    vendor: { type: String, required: true, trim: true, maxlength: 160 },
    category: { type: String, required: true, maxlength: 80 },
    paymentMethod: { type: String, required: true, maxlength: 40 },
    notes: { type: String, maxlength: 2000 },
    clientId: { type: ObjectId, ref: "Client", default: null },
    projectId: { type: ObjectId, ref: "Project", default: null },
    usage: { type: String, enum: EXPENSE_USAGE, required: true },
    /** Business-use percentage, decimal string 0–100 with ≤2 decimals. */
    businessPercent: { type: String, required: true, default: "100" },
    /** Derived: amount × businessPercent, in the expense currency. */
    businessShareMinor: minor(),
    /** Tax treatment is a separate, explicit review — never implied by category or receipt. */
    taxTreatment: { type: String, enum: EXPENSE_TAX_TREATMENT, default: "needs_review" },
    taxReviewedAt: { type: Date, default: null },
    taxReviewNote: { type: String, maxlength: 1000 },
    document: {
      type: { type: String, enum: DOCUMENT_TYPES, default: "none" },
      status: { type: String, enum: DOCUMENT_STATUSES, default: "missing" },
      reference: { type: String, maxlength: 120 },
    },
    attachmentIds: { type: [ObjectId], default: [] },
    reimbursable: { type: Boolean, default: false },
    reimbursement: {
      status: { type: String, enum: ["not_applicable", "outstanding", "invoiced", "reimbursed"], default: "not_applicable" },
      invoiceId: { type: ObjectId, ref: "Invoice", default: null },
      paymentId: { type: ObjectId, ref: "Payment", default: null },
    },
    status: { type: String, enum: ["active", "void"], default: "active" },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, maxlength: 500 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
expenseSchema.index({ ownerId: 1, date: -1 });
expenseSchema.index({ ownerId: 1, category: 1, date: -1 });
expenseSchema.index({ ownerId: 1, clientId: 1, date: -1 });
expenseSchema.index({ ownerId: 1, taxTreatment: 1 });
export const Expense = model("Expense", expenseSchema);

export const TRANSFER_TYPES = ["own_accounts", "owner_draw", "owner_contribution", "tax_set_aside", "tax_set_aside_release"] as const;

const transferSchema = new Schema(
  {
    ownerId,
    date: dateOnly(),
    type: { type: String, enum: TRANSFER_TYPES, required: true },
    fromAccount: { type: String, required: true, maxlength: 80 },
    toAccount: { type: String, required: true, maxlength: 80 },
    currency,
    amountMinor: minor(),
    fx: { type: fxSchema, default: null },
    reference: { type: String, maxlength: 120 },
    notes: { type: String, maxlength: 1000 },
    status: { type: String, enum: ["active", "void"], default: "active" },
    voidedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
transferSchema.index({ ownerId: 1, date: -1 });
export const Transfer = model("Transfer", transferSchema);

const otherIncomeSchema = new Schema(
  {
    ownerId,
    date: dateOnly(),
    source: { type: String, required: true, maxlength: 160 },
    description: { type: String, maxlength: 1000 },
    currency,
    amountMinor: minor(),
    fx: { type: fxSchema, default: null },
    /** Whether it belongs in the tax estimate is my explicit decision. */
    taxTreatment: { type: String, enum: ["needs_review", "included", "excluded"], default: "needs_review" },
    status: { type: String, enum: ["active", "void"], default: "active" },
  },
  { timestamps: true },
);
otherIncomeSchema.index({ ownerId: 1, date: -1 });
export const OtherIncome = model("OtherIncome", otherIncomeSchema);
