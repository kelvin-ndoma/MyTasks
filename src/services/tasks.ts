import "server-only";
import { z } from "zod";
import { addDays, isDateOnly, todayInNairobi } from "@/lib/dates";
import { Client, PRIORITIES, Project, STATUS_CATEGORIES, Task, type StatusCategory } from "@/models/work";
import { withTransaction } from "@/lib/db";
import { AppError, audit, db, parse, toId } from "./base";
import { defaultColumnFor } from "./boards";

const optionalDate = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isDateOnly(v), "Use a valid date");

const labelsField = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) =>
    (Array.isArray(v) ? v : (v ?? "").split(","))
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20),
  );

export const taskInput = z.object({
  title: z.string().trim().min(1, "Task title is required").max(300),
  description: z.string().max(20000).optional(),
  clientId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  milestoneId: z.string().optional().nullable(),
  priority: z.enum(PRIORITIES).default("medium"),
  dueDate: optionalDate,
  labels: labelsField,
  category: z.enum(STATUS_CATEGORIES).optional(),
});

async function resolveLinks(ownerId: string, data: { clientId?: string | null; projectId?: string | null }) {
  const clientId = data.clientId && data.clientId !== "internal" ? toId(data.clientId) : null;
  if (clientId && !(await Client.exists({ _id: clientId, ownerId }))) throw new AppError("Client not found", "not_found");
  let projectId = data.projectId ? toId(data.projectId) : null;
  if (projectId) {
    const p = await Project.findOne({ _id: projectId, ownerId }).select({ clientId: 1 }).lean();
    if (!p) throw new AppError("Project not found", "not_found");
    if (!clientId || String(p.clientId) !== String(clientId)) {
      throw new AppError("The project belongs to a different client");
    }
    projectId = p._id;
  }
  return { clientId, projectId };
}

export async function createTask(ownerId: string, input: unknown) {
  const data = parse(taskInput, input);
  await db();
  const { clientId, projectId } = await resolveLinks(ownerId, data);
  const col = await defaultColumnFor(ownerId, clientId, data.category ?? "todo");
  const last = await Task.findOne({ ownerId, columnId: col._id }).sort({ position: -1 }).select({ position: 1 }).lean();
  const now = new Date();
  const [task] = await Task.create([
    {
      ownerId,
      title: data.title,
      description: data.description,
      clientId,
      projectId,
      milestoneId: data.milestoneId ? toId(data.milestoneId) : null,
      priority: data.priority,
      dueDate: data.dueDate,
      labels: data.labels,
      columnId: col._id,
      category: col.category,
      position: (last?.position ?? -1) + 1,
      completedAt: col.category === "done" ? now : null,
      statusHistory: [{ fromColumnId: null, toColumnId: col._id, fromCategory: null, toCategory: col.category, at: now }],
    },
  ]);
  await audit(ownerId, "task", task._id, "create", { summary: data.title });
  return task.toObject();
}

export async function updateTask(ownerId: string, taskId: string, input: unknown) {
  const data = parse(taskInput.omit({ category: true }), input);
  return withTransaction(async (session) => {
    const task = await Task.findOne({ _id: toId(taskId), ownerId }).session(session);
    if (!task) throw new AppError("Task not found", "not_found");
    const { clientId, projectId } = await resolveLinks(ownerId, data);
    const before = task.toObject();
    const clientChanged = String(clientId ?? "") !== String(task.clientId ?? "");
    if (clientChanged) {
      // Moving to another board: land in that board's column of the same category.
      const col = await defaultColumnFor(ownerId, clientId, task.category as StatusCategory, session);
      task.columnId = col._id;
      task.category = col.category;
      task.position = 1e6;
    }
    task.set({
      title: data.title,
      description: data.description,
      clientId,
      projectId,
      priority: data.priority,
      dueDate: data.dueDate,
      labels: data.labels,
    });
    await task.save({ session });
    await audit(ownerId, "task", task._id, "update", { before, after: task.toObject(), session });
    return task.toObject();
  });
}

export async function getTask(ownerId: string, taskId: string) {
  await db();
  const t = await Task.findOne({ _id: toId(taskId), ownerId }).lean();
  if (!t) throw new AppError("Task not found", "not_found");
  return t;
}

export async function setTaskArchived(ownerId: string, taskId: string, archived: boolean) {
  await db();
  const t = await Task.findOneAndUpdate(
    { _id: toId(taskId), ownerId },
    { $set: { archivedAt: archived ? new Date() : null } },
    { returnDocument: "after" },
  ).lean();
  if (!t) throw new AppError("Task not found", "not_found");
  await audit(ownerId, "task", t._id, archived ? "archive" : "unarchive");
  return t;
}

export async function addChecklistItem(ownerId: string, taskId: string, text: string) {
  const clean = parse(z.string().trim().min(1, "Checklist text is required").max(300), text);
  await db();
  const t = await Task.findOneAndUpdate(
    { _id: toId(taskId), ownerId },
    { $push: { checklist: { text: clean, done: false } } },
    { returnDocument: "after" },
  ).lean();
  if (!t) throw new AppError("Task not found", "not_found");
  return t;
}

export async function toggleChecklistItem(ownerId: string, taskId: string, itemId: string, done: boolean) {
  await db();
  const t = await Task.findOneAndUpdate(
    { _id: toId(taskId), ownerId, "checklist._id": toId(itemId) },
    { $set: { "checklist.$.done": done } },
    { returnDocument: "after" },
  ).lean();
  if (!t) throw new AppError("Checklist item not found", "not_found");
  return t;
}

export async function removeChecklistItem(ownerId: string, taskId: string, itemId: string) {
  await db();
  await Task.updateOne({ _id: toId(taskId), ownerId }, { $pull: { checklist: { _id: toId(itemId) } } });
}

// ---------------------------------------------------------------- My Work

export const PRIORITY_RANK: Record<string, number> = { low: 0, medium: 1, high: 2, urgent: 3 };

export const WORK_VIEWS = ["all", "today", "upcoming", "overdue", "waiting"] as const;
export type WorkView = (typeof WORK_VIEWS)[number];

export const workFilterSchema = z.object({
  view: z.enum(WORK_VIEWS).catch("all"),
  client: z.string().optional(), // id or "internal"
  project: z.string().optional(),
  status: z.enum(STATUS_CATEGORIES).optional().catch(undefined),
  priority: z.enum(PRIORITIES).optional().catch(undefined),
  from: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  to: z.string().optional().refine((v) => !v || isDateOnly(v)).catch(undefined),
  includeDone: z.coerce.boolean().optional(),
});
export type WorkFilter = z.infer<typeof workFilterSchema>;

export function buildWorkQuery(ownerId: string, f: WorkFilter, today = todayInNairobi()) {
  const q: Record<string, unknown> = { ownerId, archivedAt: null };
  const due: Record<string, string> = {};
  if (f.client === "internal") q.clientId = null;
  else if (f.client) q.clientId = toId(f.client);
  if (f.project) q.projectId = toId(f.project);
  if (f.priority) q.priority = f.priority;
  if (f.status) q.category = f.status;
  else if (!f.includeDone && f.view !== "all") q.category = { $ne: "done" };

  switch (f.view) {
    case "today":
      due.$eq = today;
      break;
    case "upcoming":
      due.$gt = today;
      due.$lte = addDays(today, 7);
      break;
    case "overdue":
      due.$lt = today;
      q.category = { $ne: "done" };
      break;
    case "waiting":
      q.category = "waiting";
      break;
  }
  if (f.from) due.$gte = f.from;
  if (f.to) due.$lte = f.to;
  if (Object.keys(due).length) q.dueDate = { ...due, $type: "string" };
  return q;
}

export async function listMyWork(ownerId: string, f: WorkFilter, opts: { limit?: number } = {}) {
  await db();
  const q = buildWorkQuery(ownerId, f);
  const tasks = await Task.find(q)
    .sort({ dueDate: 1, position: 1 })
    .limit(opts.limit ?? 500)
    .lean();
  // Undated tasks last; same date → higher priority first.
  return tasks.sort((a, b) => {
    if (a.dueDate !== b.dueDate) {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    return PRIORITY_RANK[b.priority ?? "medium"] - PRIORITY_RANK[a.priority ?? "medium"];
  });
}

/** Counts used by the dashboard, all in Africa/Nairobi. */
export async function taskAttentionCounts(ownerId: string, today = todayInNairobi()) {
  await db();
  const open = { ownerId, archivedAt: null, category: { $ne: "done" as const } };
  const [overdue, dueToday, next7, waiting] = await Promise.all([
    Task.find({ ...open, dueDate: { $lt: today, $type: "string" } }).sort({ dueDate: 1 }).limit(20).lean(),
    Task.find({ ...open, dueDate: today }).sort({ position: 1 }).limit(20).lean(),
    Task.find({ ...open, dueDate: { $gt: today, $lte: addDays(today, 7) } }).sort({ dueDate: 1 }).limit(20).lean(),
    Task.find({ ownerId, archivedAt: null, category: "waiting" }).sort({ dueDate: 1 }).limit(20).lean(),
  ]);
  return { overdue, dueToday, next7, waiting };
}
