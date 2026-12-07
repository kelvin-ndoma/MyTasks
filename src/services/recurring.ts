import "server-only";
import { z } from "zod";
import { addDays, addMonths, daysInMonth, isDateOnly, todayInNairobi } from "@/lib/dates";
import { CURRENCIES, lineTotal, parseMoney, sumMinor } from "@/lib/money";
import { Client, PRIORITIES, RECURRENCE_FREQUENCIES, RecurringTaskRule, Task } from "@/models/work";
import { Invoice, RecurringInvoiceRule } from "@/models/finance";
import { AppError, audit, db, isDuplicateKey, parse, toId } from "./base";
import { defaultColumnFor } from "./boards";

const MAX_PER_RULE_PER_RUN = 60;

type Freq = (typeof RECURRENCE_FREQUENCIES)[number];

/** Pure: occurrence dates of a rule from startDate up to `until` (inclusive). */
export function occurrences(
  rule: { frequency: Freq; interval: number; startDate: string; endDate?: string | null },
  until: string,
  after?: string | null,
  limit = MAX_PER_RULE_PER_RUN,
): string[] {
  const out: string[] = [];
  const startDay = Number(rule.startDate.slice(8, 10));
  for (let k = 0; out.length < limit && k < 5000; k++) {
    let d: string;
    if (rule.frequency === "weekly") d = addDays(rule.startDate, 7 * rule.interval * k);
    else if (rule.frequency === "every_n_days") d = addDays(rule.startDate, rule.interval * k);
    else d = addMonths(rule.startDate, rule.interval * k, startDay);
    if (d > until) break;
    if (rule.endDate && d > rule.endDate) break;
    if (after && d <= after) continue;
    out.push(d);
  }
  return out;
}

export const recurringTaskInput = z.object({
  title: z.string().trim().min(1, "Title is required").max(300),
  description: z.string().max(5000).optional(),
  clientId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  priority: z.enum(PRIORITIES).default("medium"),
  labels: z.string().optional(),
  frequency: z.enum(RECURRENCE_FREQUENCIES),
  interval: z.coerce.number().int().min(1).max(365).default(1),
  startDate: z.string().refine(isDateOnly, "Start date is required"),
  endDate: z
    .string()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || isDateOnly(v), "Invalid end date"),
  leadDays: z.coerce.number().int().min(0).max(60).default(7),
});

export async function createRecurringTaskRule(ownerId: string, input: unknown) {
  const d = parse(recurringTaskInput, input);
  await db();
  const clientId = d.clientId && d.clientId !== "internal" ? toId(d.clientId) : null;
  if (clientId && !(await Client.exists({ _id: clientId, ownerId }))) throw new AppError("Client not found", "not_found");
  const [r] = await RecurringTaskRule.create([
    {
      ownerId,
      ...d,
      clientId,
      projectId: d.projectId ? toId(d.projectId) : null,
      labels: (d.labels ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    },
  ]);
  await audit(ownerId, "recurring_task_rule", r._id, "create", { summary: d.title });
  return r.toObject();
}

export async function setRecurringTaskRuleActive(ownerId: string, id: string, active: boolean) {
  await db();
  const r = await RecurringTaskRule.findOneAndUpdate({ _id: toId(id), ownerId }, { $set: { active } }, { returnDocument: "after" }).lean();
  if (!r) throw new AppError("Rule not found", "not_found");
  return r;
}

/**
 * Generate due task occurrences. Safe to re-run or run concurrently: the
 * unique index (ownerId, recurrence.ruleId, recurrence.occurrenceDate)
 * rejects duplicates, which are counted as skipped.
 */
export async function generateRecurringTasks(ownerId: string, today = todayInNairobi()) {
  await db();
  const rules = await RecurringTaskRule.find({ ownerId, active: true }).lean();
  let created = 0;
  let skipped = 0;
  for (const rule of rules) {
    const latest = await Task.findOne({ ownerId, "recurrence.ruleId": rule._id })
      .sort({ "recurrence.occurrenceDate": -1 })
      .select({ "recurrence.occurrenceDate": 1 })
      .lean();
    const dates = occurrences(
      { frequency: rule.frequency as Freq, interval: rule.interval ?? 1, startDate: rule.startDate, endDate: rule.endDate },
      addDays(today, rule.leadDays ?? 7),
      latest?.recurrence?.occurrenceDate ?? null,
    );
    if (!dates.length) continue;
    const col = await defaultColumnFor(ownerId, rule.clientId ?? null, "todo");
    for (const occurrenceDate of dates) {
      try {
        await Task.create([
          {
            ownerId,
            title: rule.title,
            description: rule.description,
            clientId: rule.clientId ?? null,
            projectId: rule.projectId ?? null,
            priority: rule.priority,
            labels: rule.labels,
            dueDate: occurrenceDate,
            columnId: col._id,
            category: "todo",
            position: 1e6 + created,
            recurrence: { ruleId: rule._id, occurrenceDate },
            statusHistory: [{ fromColumnId: null, toColumnId: col._id, fromCategory: null, toCategory: "todo", at: new Date() }],
          },
        ]);
        created++;
      } catch (err) {
        if (isDuplicateKey(err)) skipped++;
        else throw err;
      }
    }
  }
  return { created, skipped };
}

// ---------------------------------------------------------------- Recurring invoice drafts

export const recurringInvoiceInput = z.object({
  clientId: z.string().min(1, "Choose a client"),
  projectId: z.string().optional().nullable(),
  name: z.string().trim().min(1, "Name is required").max(160),
  currency: z.enum(CURRENCIES),
  description: z.string().trim().min(1, "Line description is required").max(500),
  amount: z.union([z.string(), z.number()]),
  schedule: z.enum(["monthly", "twice_monthly"]).default("monthly"),
  issueDay: z.coerce.number().int().min(1).max(31).default(1),
  secondIssueDay: z
    .union([z.literal(""), z.coerce.number().int().min(1).max(31)])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  dueInDays: z.coerce.number().int().min(0).max(120).default(14),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/, "Start month is required"),
  endMonth: z
    .string()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || /^\d{4}-\d{2}$/.test(v), "Invalid end month"),
  paymentInstructions: z.string().max(2000).optional(),
});

export async function createRecurringInvoiceRule(ownerId: string, input: unknown) {
  const d = parse(recurringInvoiceInput, input);
  let unit: number;
  try {
    unit = parseMoney(d.amount);
  } catch (e) {
    throw new AppError((e as Error).message);
  }
  if (unit <= 0) throw new AppError("Amount must be greater than zero");
  let secondIssueDay: number | null = null;
  if (d.schedule === "twice_monthly") {
    if (d.secondIssueDay === null) throw new AppError("Choose the second issue day");
    if (d.secondIssueDay === d.issueDay) throw new AppError("The two issue days must be different");
    secondIssueDay = d.secondIssueDay;
  }
  const [firstDay, secondDay] = secondIssueDay === null ? [d.issueDay, null] : [Math.min(d.issueDay, secondIssueDay), Math.max(d.issueDay, secondIssueDay)];
  await db();
  if (!(await Client.exists({ _id: toId(d.clientId), ownerId }))) throw new AppError("Client not found", "not_found");
  const [r] = await RecurringInvoiceRule.create([
    {
      ownerId,
      clientId: toId(d.clientId),
      projectId: d.projectId ? toId(d.projectId) : null,
      name: d.name,
      currency: d.currency,
      lineItems: [{ description: d.description, quantity: "1", unitMinor: unit, amountMinor: lineTotal(unit, "1") }],
      issueDay: firstDay,
      secondIssueDay: secondDay,
      dueInDays: d.dueInDays,
      startMonth: d.startMonth,
      endMonth: d.endMonth,
      paymentInstructions: d.paymentInstructions,
    },
  ]);
  await audit(ownerId, "recurring_invoice_rule", r._id, "create", { summary: d.name });
  return r.toObject();
}

export async function setRecurringInvoiceRuleActive(ownerId: string, id: string, active: boolean) {
  await db();
  const r = await RecurringInvoiceRule.findOneAndUpdate({ _id: toId(id), ownerId }, { $set: { active } }, { returnDocument: "after" }).lean();
  if (!r) throw new AppError("Rule not found", "not_found");
  return r;
}

function monthsBetween(start: string, end: string): string[] {
  const out: string[] = [];
  let [y, m] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  while ((y < ey || (y === ey && m <= em)) && out.length < 120) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** Occurrences of a rule in one month: [periodKey, issueDate, label suffix]. */
export function invoiceOccurrences(period: string, issueDay: number, secondIssueDay: number | null): { key: string; issueDate: string; suffix: string }[] {
  const [y, m] = period.split("-").map(Number);
  const dim = daysInMonth(y, m);
  const at = (day: number) => `${period}-${String(Math.min(day, dim)).padStart(2, "0")}`;
  // Monthly rules keep the plain "YYYY-MM" key so existing drafts are recognised.
  if (secondIssueDay === null) return [{ key: period, issueDate: at(issueDay), suffix: period }];
  const days = [issueDay, secondIssueDay].sort((a, b) => a - b);
  return days.map((day, i) => ({ key: at(day), issueDate: at(day), suffix: `${period} (${i + 1} of 2)` }));
}

/**
 * Create invoice drafts from recurring rules. Monthly rules: one draft per
 * month up to the current Nairobi month. Twice-a-month rules: one draft per
 * issue day, created once that day arrives. Drafts wait for review; they are
 * never auto-issued. The unique index on (ownerId, recurrence.ruleId,
 * recurrence.periodKey) makes retries and concurrent runs safe.
 */
export async function generateRecurringInvoices(ownerId: string, today = todayInNairobi()) {
  await db();
  const rules = await RecurringInvoiceRule.find({ ownerId, active: true }).lean();
  const currentMonth = today.slice(0, 7);
  let created = 0;
  let skipped = 0;
  for (const rule of rules) {
    const end = rule.endMonth && rule.endMonth < currentMonth ? rule.endMonth : currentMonth;
    if (rule.startMonth > end) continue;
    const existing = new Set(
      (await Invoice.find({ ownerId, "recurrence.ruleId": rule._id }).select({ "recurrence.periodKey": 1 }).lean()).map(
        (i) => i.recurrence?.periodKey,
      ),
    );
    const occurrences = monthsBetween(rule.startMonth, end).flatMap((period) =>
      invoiceOccurrences(period, rule.issueDay ?? 1, rule.secondIssueDay ?? null).filter((o) => rule.secondIssueDay == null || o.issueDate <= today),
    );
    for (const { key, issueDate, suffix } of occurrences) {
      if (existing.has(key)) {
        skipped++;
        continue;
      }
      try {
        await Invoice.create([
          {
            ownerId,
            kind: "retainer",
            status: "draft",
            clientId: rule.clientId,
            projectId: rule.projectId ?? null,
            issueDate,
            dueDate: addDays(issueDate, rule.dueInDays ?? 14),
            currency: rule.currency,
            lineItems: rule.lineItems.map((l) => ({
              description: `${l.description} — ${suffix}`,
              quantity: l.quantity,
              unitMinor: l.unitMinor,
              amountMinor: l.amountMinor,
            })),
            totalMinor: sumMinor(rule.lineItems.map((l) => l.amountMinor)),
            paymentInstructions: rule.paymentInstructions,
            recurrence: { ruleId: rule._id, periodKey: key },
          },
        ]);
        created++;
      } catch (err) {
        if (isDuplicateKey(err)) skipped++;
        else throw err;
      }
    }
  }
  return { created, skipped };
}

/** Run all recurring generation for one owner, or every owner (cron). */
export async function runRecurringJobs(ownerId?: string, today = todayInNairobi()) {
  await db();
  const owners = ownerId
    ? [ownerId]
    : [
        ...new Set([
          ...(await RecurringTaskRule.distinct("ownerId", { active: true })),
          ...(await RecurringInvoiceRule.distinct("ownerId", { active: true })),
        ]),
      ].map(String);
  const results: Record<string, { tasks: { created: number; skipped: number }; invoices: { created: number; skipped: number } }> = {};
  for (const o of owners) {
    results[o] = {
      tasks: await generateRecurringTasks(o, today),
      invoices: await generateRecurringInvoices(o, today),
    };
  }
  return results;
}

export async function listRecurringRules(ownerId: string) {
  await db();
  const [tasks, invoices] = await Promise.all([
    RecurringTaskRule.find({ ownerId }).sort({ createdAt: -1 }).lean(),
    RecurringInvoiceRule.find({ ownerId }).sort({ createdAt: -1 }).lean(),
  ]);
  return { tasks, invoices };
}

