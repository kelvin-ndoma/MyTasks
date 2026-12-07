import "server-only";
import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import { Client, Project, PROJECT_STATUSES, BILLING_TYPES } from "@/models/work";
import { AppError, audit, db, parse, toId } from "./base";
import { ensureDefaultColumns } from "./boards";
import { isDateOnly } from "@/lib/dates";
import { parseMoney } from "@/lib/money";

const dateField = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isDateOnly(v), "Use a valid date");

const moneyField = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v === "") return null;
    try {
      return parseMoney(v);
    } catch (e) {
      ctx.addIssue({ code: "custom", message: (e as Error).message });
      return z.NEVER;
    }
  });

export const clientInput = z.object({
  name: z.string().trim().min(1, "Client name is required").max(160),
  currency: z.enum(CURRENCIES).default("KES"),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).default(14),
  kraPin: z.string().trim().max(20).optional(),
  billingAddress: z.string().max(500).optional(),
  notes: z.string().max(5000).optional(),
  contacts: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        email: z.union([z.literal(""), z.email()]).optional(),
        phone: z.string().trim().max(40).optional(),
        role: z.string().trim().max(80).optional(),
      }),
    )
    .max(20)
    .default([]),
});

export async function listClients(ownerId: string, opts: { includeArchived?: boolean } = {}) {
  await db();
  const filter: Record<string, unknown> = { ownerId };
  if (!opts.includeArchived) filter.archivedAt = null;
  return Client.find(filter).sort({ archivedAt: 1, name: 1 }).lean();
}

export async function getClient(ownerId: string, id: string) {
  await db();
  const client = await Client.findOne({ _id: toId(id), ownerId }).lean();
  if (!client) throw new AppError("Client not found", "not_found");
  return client;
}

export async function createClient(ownerId: string, input: unknown) {
  const data = parse(clientInput, input);
  await db();
  const [client] = await Client.create([{ ...data, ownerId }]);
  await ensureDefaultColumns(ownerId, client._id);
  await audit(ownerId, "client", client._id, "create", { summary: `Created client ${data.name}` });
  return client.toObject();
}

export async function updateClient(ownerId: string, id: string, input: unknown) {
  const data = parse(clientInput, input);
  await db();
  const before = await Client.findOne({ _id: toId(id), ownerId }).lean();
  if (!before) throw new AppError("Client not found", "not_found");
  const after = await Client.findOneAndUpdate({ _id: before._id, ownerId }, { $set: data }, { returnDocument: "after" }).lean();
  await audit(ownerId, "client", before._id, "update", { before, after });
  return after!;
}

export async function setClientArchived(ownerId: string, id: string, archived: boolean) {
  await db();
  const res = await Client.findOneAndUpdate(
    { _id: toId(id), ownerId },
    { $set: { archivedAt: archived ? new Date() : null } },
    { returnDocument: "after" },
  ).lean();
  if (!res) throw new AppError("Client not found", "not_found");
  await audit(ownerId, "client", res._id, archived ? "archive" : "unarchive");
  return res;
}

// ---------------------------------------------------------------- Projects

export const projectInput = z.object({
  clientId: z.string().min(1, "Choose a client"),
  name: z.string().trim().min(1, "Project name is required").max(200),
  description: z.string().max(5000).optional(),
  status: z.enum(PROJECT_STATUSES).default("active"),
  startDate: dateField,
  endDate: dateField,
  billingType: z.enum(BILLING_TYPES).default("one_off"),
  currency: z.enum(CURRENCIES).default("KES"),
  budget: moneyField,
});

export async function listProjects(ownerId: string, opts: { clientId?: string; includeArchived?: boolean } = {}) {
  await db();
  const filter: Record<string, unknown> = { ownerId };
  if (opts.clientId) filter.clientId = toId(opts.clientId);
  if (!opts.includeArchived) filter.archivedAt = null;
  return Project.find(filter).sort({ archivedAt: 1, status: 1, name: 1 }).lean();
}

export async function getProject(ownerId: string, id: string) {
  await db();
  const p = await Project.findOne({ _id: toId(id), ownerId }).lean();
  if (!p) throw new AppError("Project not found", "not_found");
  return p;
}

async function assertClient(ownerId: string, clientId: string) {
  const c = await Client.exists({ _id: toId(clientId), ownerId });
  if (!c) throw new AppError("Client not found", "not_found");
  return toId(clientId);
}

export async function createProject(ownerId: string, input: unknown) {
  const { budget, ...data } = parse(projectInput, input);
  await db();
  const clientId = await assertClient(ownerId, data.clientId);
  if (data.startDate && data.endDate && data.endDate < data.startDate) {
    throw new AppError("End date must be after the start date");
  }
  const [p] = await Project.create([{ ...data, clientId, budgetMinor: budget, ownerId }]);
  await audit(ownerId, "project", p._id, "create", { summary: `Created project ${data.name}` });
  return p.toObject();
}

export async function updateProject(ownerId: string, id: string, input: unknown) {
  const { budget, ...data } = parse(projectInput, input);
  await db();
  const clientId = await assertClient(ownerId, data.clientId);
  const before = await Project.findOne({ _id: toId(id), ownerId }).lean();
  if (!before) throw new AppError("Project not found", "not_found");
  const after = await Project.findOneAndUpdate(
    { _id: before._id, ownerId },
    { $set: { ...data, clientId, budgetMinor: budget } },
    { returnDocument: "after" },
  ).lean();
  await audit(ownerId, "project", before._id, "update", { before, after });
  return after!;
}

export async function setProjectArchived(ownerId: string, id: string, archived: boolean) {
  await db();
  const res = await Project.findOneAndUpdate(
    { _id: toId(id), ownerId },
    { $set: { archivedAt: archived ? new Date() : null } },
    { returnDocument: "after" },
  ).lean();
  if (!res) throw new AppError("Project not found", "not_found");
  await audit(ownerId, "project", res._id, archived ? "archive" : "unarchive");
  return res;
}

export const milestoneInput = z.object({
  title: z.string().trim().min(1, "Milestone title is required").max(200),
  dueDate: dateField,
  amount: moneyField,
  billable: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()),
});

export async function addMilestone(ownerId: string, projectId: string, input: unknown) {
  const { amount, ...data } = parse(milestoneInput, input);
  if (data.billable && !amount) throw new AppError("A billable milestone needs an amount");
  await db();
  const res = await Project.findOneAndUpdate(
    { _id: toId(projectId), ownerId },
    { $push: { milestones: { ...data, amountMinor: amount, status: "pending" } } },
    { returnDocument: "after" },
  ).lean();
  if (!res) throw new AppError("Project not found", "not_found");
  await audit(ownerId, "project", res._id, "milestone.add", { summary: data.title });
  return res;
}

/**
 * Mark a milestone complete. This never touches any linked invoice: the
 * invoice keeps its own financial state.
 */
export async function setMilestoneStatus(
  ownerId: string,
  projectId: string,
  milestoneId: string,
  status: "pending" | "completed",
) {
  await db();
  const res = await Project.findOneAndUpdate(
    { _id: toId(projectId), ownerId, "milestones._id": toId(milestoneId) },
    {
      $set: {
        "milestones.$.status": status,
        "milestones.$.completedAt": status === "completed" ? new Date() : null,
      },
    },
    { returnDocument: "after" },
  ).lean();
  if (!res) throw new AppError("Milestone not found", "not_found");
  await audit(ownerId, "project", res._id, `milestone.${status}`, { summary: milestoneId });
  return res;
}

