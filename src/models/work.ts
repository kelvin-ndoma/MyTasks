import { Schema } from "mongoose";
import { currency, dateOnly, minor, model, ObjectId, ownerId } from "./common";

export const PAYMENT_TERMS_DEFAULT = 14;

const contactSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, trim: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 40 },
    role: { type: String, trim: true, maxlength: 80 },
  },
  { _id: true },
);

const clientSchema = new Schema(
  {
    ownerId,
    name: { type: String, required: true, trim: true, maxlength: 160 },
    contacts: { type: [contactSchema], default: [] },
    currency,
    paymentTermsDays: { type: Number, min: 0, max: 365, default: PAYMENT_TERMS_DEFAULT },
    kraPin: { type: String, trim: true, maxlength: 20 },
    billingAddress: { type: String, maxlength: 500 },
    notes: { type: String, maxlength: 5000 },
    archivedAt: { type: Date, default: null },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
clientSchema.index({ ownerId: 1, archivedAt: 1, name: 1 });
export const Client = model("Client", clientSchema);

export const PROJECT_STATUSES = ["planned", "active", "on_hold", "completed", "cancelled"] as const;
export const BILLING_TYPES = ["retainer", "milestone", "one_off", "hourly", "non_billable"] as const;

const milestoneSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    dueDate: dateOnly(false),
    amountMinor: minor(false),
    billable: { type: Boolean, default: true },
    status: { type: String, enum: ["pending", "completed"], default: "pending" },
    completedAt: { type: Date, default: null },
    invoiceId: { type: ObjectId, ref: "Invoice", default: null },
  },
  { _id: true, timestamps: true },
);

const projectSchema = new Schema(
  {
    ownerId,
    clientId: { type: ObjectId, ref: "Client", required: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, maxlength: 5000 },
    status: { type: String, enum: PROJECT_STATUSES, default: "active" },
    startDate: dateOnly(false),
    endDate: dateOnly(false),
    billingType: { type: String, enum: BILLING_TYPES, default: "one_off" },
    currency,
    budgetMinor: minor(false),
    milestones: { type: [milestoneSchema], default: [] },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
projectSchema.index({ ownerId: 1, clientId: 1, archivedAt: 1 });
export const Project = model("Project", projectSchema);

/** Semantic category of a board column; custom columns pick one too. */
export const STATUS_CATEGORIES = ["todo", "in_progress", "waiting", "done"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<StatusCategory, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  waiting: "Waiting on Client",
  done: "Done",
};

const boardColumnSchema = new Schema(
  {
    ownerId,
    /** null = internal board (tasks without a client). */
    clientId: { type: ObjectId, ref: "Client", default: null },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    category: { type: String, enum: STATUS_CATEGORIES, required: true },
    order: { type: Number, required: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true },
);
boardColumnSchema.index({ ownerId: 1, clientId: 1, order: 1 });
// Default columns are created at most once per board, even under concurrent requests.
boardColumnSchema.index(
  { ownerId: 1, clientId: 1, category: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);
export const BoardColumn = model("BoardColumn", boardColumnSchema);

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;

const checklistItemSchema = new Schema(
  { text: { type: String, required: true, maxlength: 300 }, done: { type: Boolean, default: false } },
  { _id: true },
);

const statusChangeSchema = new Schema(
  {
    fromColumnId: { type: ObjectId, default: null },
    toColumnId: { type: ObjectId, required: true },
    fromCategory: { type: String, default: null },
    toCategory: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const taskSchema = new Schema(
  {
    ownerId,
    clientId: { type: ObjectId, ref: "Client", default: null },
    projectId: { type: ObjectId, ref: "Project", default: null },
    milestoneId: { type: ObjectId, default: null },
    columnId: { type: ObjectId, ref: "BoardColumn", required: true },
    /** Denormalised from the column for fast cross-client filtering. */
    category: { type: String, enum: STATUS_CATEGORIES, required: true },
    position: { type: Number, required: true, default: 0 },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    description: { type: String, maxlength: 20000 },
    priority: { type: String, enum: PRIORITIES, default: "medium" },
    dueDate: dateOnly(false),
    labels: { type: [String], default: [] },
    checklist: { type: [checklistItemSchema], default: [] },
    attachmentIds: { type: [ObjectId], default: [] },
    statusHistory: { type: [statusChangeSchema], default: [] },
    completedAt: { type: Date, default: null },
    recurrence: {
      ruleId: { type: ObjectId, ref: "RecurringTaskRule", default: null },
      occurrenceDate: dateOnly(false),
    },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
taskSchema.index({ ownerId: 1, columnId: 1, position: 1 });
taskSchema.index({ ownerId: 1, category: 1, dueDate: 1 });
taskSchema.index({ ownerId: 1, clientId: 1, category: 1 });
taskSchema.index({ ownerId: 1, projectId: 1 });
// Idempotent recurrence: one task per rule per occurrence date.
taskSchema.index(
  { ownerId: 1, "recurrence.ruleId": 1, "recurrence.occurrenceDate": 1 },
  { unique: true, partialFilterExpression: { "recurrence.ruleId": { $type: "objectId" } } },
);
export const Task = model("Task", taskSchema);

export const RECURRENCE_FREQUENCIES = ["weekly", "monthly", "every_n_days"] as const;

const recurringTaskRuleSchema = new Schema(
  {
    ownerId,
    title: { type: String, required: true, trim: true, maxlength: 300 },
    description: { type: String, maxlength: 5000 },
    clientId: { type: ObjectId, ref: "Client", default: null },
    projectId: { type: ObjectId, ref: "Project", default: null },
    priority: { type: String, enum: PRIORITIES, default: "medium" },
    labels: { type: [String], default: [] },
    frequency: { type: String, enum: RECURRENCE_FREQUENCIES, required: true },
    /** every N weeks / months / days */
    interval: { type: Number, min: 1, max: 365, default: 1 },
    startDate: dateOnly(),
    endDate: dateOnly(false),
    /** Generate occurrences this many days ahead of their due date. */
    leadDays: { type: Number, min: 0, max: 60, default: 7 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
export const RecurringTaskRule = model("RecurringTaskRule", recurringTaskRuleSchema);
