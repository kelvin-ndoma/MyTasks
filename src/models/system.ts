import { Schema } from "mongoose";
import { dateOnly, minor, model, ObjectId, ownerId } from "./common";

export const ATTACHMENT_KINDS = [
  "receipt",
  "etims_invoice",
  "wht_certificate",
  "payslip",
  "invoice_document",
  "task_file",
  "tax_document",
  "other",
] as const;

/** Metadata only. File bytes live in private object storage, never in MongoDB. */
const attachmentSchema = new Schema(
  {
    ownerId,
    storageKey: { type: String, required: true, unique: true },
    filename: { type: String, required: true, maxlength: 255 },
    contentType: { type: String, required: true },
    size: { type: Number, required: true, min: 1 },
    sha256: { type: String, required: true },
    kind: { type: String, enum: ATTACHMENT_KINDS, required: true },
    linkedType: { type: String, maxlength: 40, default: null },
    linkedId: { type: ObjectId, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
attachmentSchema.index({ ownerId: 1, linkedType: 1, linkedId: 1 });
export const Attachment = model("Attachment", attachmentSchema);

/** Append-only audit trail for financial and structural changes. */
const auditSchema = new Schema(
  {
    ownerId,
    at: { type: Date, required: true, default: () => new Date() },
    entity: { type: String, required: true },
    entityId: { type: String, required: true },
    action: { type: String, required: true },
    summary: { type: String, maxlength: 500 },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: false },
);
auditSchema.index({ ownerId: 1, entity: 1, entityId: 1, at: -1 });
auditSchema.index({ ownerId: 1, at: -1 });
export const AuditLog = model("AuditLog", auditSchema);

// ---------------------------------------------------------------- Tax

export const TAX_PROFILE_TYPES = [
  "ke_resident_individual",
  "ke_resident_individual_turnover_tax",
  "ke_company",
  "non_resident",
  "other",
] as const;

const taxProfileSchema = new Schema(
  {
    ownerId,
    year: { type: Number, required: true, min: 2020, max: 2100 },
    profileType: { type: String, enum: TAX_PROFILE_TYPES, required: true },
    /** Each statement must be explicitly confirmed by me. */
    confirmations: {
      residentInKenya: { type: Boolean, default: false },
      invoicesAsIndividual: { type: Boolean, default: false },
      notRegisteredForTurnoverTax: { type: Boolean, default: false },
      understandsEstimateOnly: { type: Boolean, default: false },
    },
    /** cash = recognise contractor income when paid; accrual = when invoiced. */
    incomeBasis: { type: String, enum: ["cash", "accrual", null], default: null },
    kraPin: { type: String, maxlength: 20 },
    status: { type: String, enum: ["draft", "confirmed"], default: "draft" },
    confirmedAt: { type: Date, default: null },
    notes: { type: String, maxlength: 2000 },
  },
  { timestamps: true },
);
taxProfileSchema.index({ ownerId: 1, year: 1 }, { unique: true });
export const TaxProfile = model("TaxProfile", taxProfileSchema);

export const RULE_STATUSES = ["verified", "conflicting", "unverified"] as const;

/**
 * Versioned, effective-dated tax rules (global, not per owner). Rows are
 * inserted from src/lib/tax/rules-catalog.ts and never mutated: a change in
 * the law becomes a new version. Saved estimates keep a snapshot.
 */
const taxRuleSchema = new Schema(
  {
    key: { type: String, required: true },
    version: { type: Number, required: true, min: 1 },
    profileType: { type: String, required: true },
    title: { type: String, required: true },
    effectiveFrom: dateOnly(),
    effectiveTo: dateOnly(false),
    /** Years of income for which the rule was checked against official sources. */
    verifiedForYears: { type: [Number], default: [] },
    status: { type: String, enum: RULE_STATUSES, required: true },
    params: { type: Schema.Types.Mixed, required: true },
    sources: [{ _id: false, title: String, url: String }],
    verifiedOn: dateOnly(false),
    sourceNotes: { type: String, required: true },
    checksum: { type: String, required: true },
  },
  { timestamps: true },
);
taxRuleSchema.index({ key: 1, version: 1 }, { unique: true });
export const TaxRule = model("TaxRule", taxRuleSchema);

const taxEstimateSchema = new Schema(
  {
    ownerId,
    year: { type: Number, required: true },
    asOf: dateOnly(),
    profileType: { type: String, required: true },
    state: { type: String, enum: ["complete", "incomplete", "disabled"], required: true },
    result: { type: Schema.Types.Mixed, required: true },
    rulesUsed: { type: Schema.Types.Mixed, required: true },
    label: { type: String, maxlength: 120 },
  },
  { timestamps: true },
);
taxEstimateSchema.index({ ownerId: 1, year: 1, createdAt: -1 });
export const TaxEstimate = model("TaxEstimate", taxEstimateSchema);

export const OBLIGATION_KINDS = ["installment", "balance_payment", "annual_filing", "vat", "turnover_tax", "other"] as const;
export const OBLIGATION_STATUSES = ["upcoming", "paid", "filed", "not_applicable", "needs_confirmation"] as const;

const taxObligationSchema = new Schema(
  {
    ownerId,
    year: { type: Number, required: true },
    kind: { type: String, enum: OBLIGATION_KINDS, required: true },
    label: { type: String, required: true, maxlength: 160 },
    /** Nairobi calendar date; null when the date still needs confirmation. */
    dueDate: dateOnly(false),
    dueDateRuleKey: { type: String, default: null },
    enabled: { type: Boolean, default: true },
    status: { type: String, enum: OBLIGATION_STATUSES, default: "upcoming" },
    reference: { type: String, maxlength: 120 },
    amountMinor: minor(false),
    completedOn: dateOnly(false),
    notes: { type: String, maxlength: 1000 },
    slot: { type: String, required: true }, // stable key, e.g. "installment-1"
  },
  { timestamps: true },
);
taxObligationSchema.index({ ownerId: 1, year: 1, slot: 1 }, { unique: true });
taxObligationSchema.index({ ownerId: 1, dueDate: 1, status: 1 });
export const TaxObligation = model("TaxObligation", taxObligationSchema);

/** Actual payments made to KRA. */
const taxPaymentSchema = new Schema(
  {
    ownerId,
    year: { type: Number, required: true },
    date: dateOnly(),
    kind: { type: String, enum: ["installment", "balance", "other"], required: true },
    amountMinor: minor(),
    reference: { type: String, required: true, maxlength: 120 },
    obligationId: { type: ObjectId, ref: "TaxObligation", default: null },
    notes: { type: String, maxlength: 1000 },
    status: { type: String, enum: ["active", "void"], default: "active" },
  },
  { timestamps: true },
);
taxPaymentSchema.index({ ownerId: 1, year: 1 });
export const TaxPayment = model("TaxPayment", taxPaymentSchema);

export const APPLICABILITY_STATUSES = ["pending", "applies", "does_not_apply"] as const;

const applicabilitySchema = new Schema(
  {
    ownerId,
    year: { type: Number, required: true },
    key: { type: String, required: true },
    status: { type: String, enum: APPLICABILITY_STATUSES, default: "pending" },
    notes: { type: String, maxlength: 2000 },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
applicabilitySchema.index({ ownerId: 1, year: 1, key: 1 }, { unique: true });
export const ApplicabilityItem = model("ApplicabilityItem", applicabilitySchema);
