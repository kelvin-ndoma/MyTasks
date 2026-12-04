import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { BoardColumn, CATEGORY_LABEL, Client, STATUS_CATEGORIES, Task, type StatusCategory } from "@/models/work";
import { AppError, audit, db, isDuplicateKey, parse, toId } from "./base";

export type BoardKey = string | "internal";

function boardClientId(board: BoardKey | mongoose.Types.ObjectId | null): mongoose.Types.ObjectId | null {
  if (board === null || board === "internal") return null;
  return toId(board as string);
}

/** Idempotently create the four default columns for a client (or internal) board. */
export async function ensureDefaultColumns(ownerId: string, clientId: mongoose.Types.ObjectId | null) {
  await db();
  const existing = await BoardColumn.find({ ownerId, clientId, isDefault: true }).lean();
  const have = new Set(existing.map((c) => c.category));
  const missing = STATUS_CATEGORIES.filter((c) => !have.has(c));
  if (!missing.length) return;
  const count = await BoardColumn.countDocuments({ ownerId, clientId });
  try {
    await BoardColumn.insertMany(
      missing.map((category) => ({
        ownerId,
        clientId,
        category,
        name: CATEGORY_LABEL[category],
        order: STATUS_CATEGORIES.indexOf(category) + count,
        isDefault: true,
      })),
      { ordered: false },
    );
  } catch (err) {
    // A concurrent request created them first — that's fine.
    if (!isDuplicateKey(err) && !(err as { writeErrors?: unknown[] }).writeErrors) throw err;
  }
}

export async function getBoard(ownerId: string, board: BoardKey) {
  await db();
  const clientId = boardClientId(board);
  if (clientId && !(await Client.exists({ _id: clientId, ownerId }))) {
    throw new AppError("Client not found", "not_found");
  }
  await ensureDefaultColumns(ownerId, clientId);
  const columns = await BoardColumn.find({ ownerId, clientId }).sort({ order: 1, _id: 1 }).lean();
  const tasks = await Task.find({ ownerId, clientId, archivedAt: null }).sort({ position: 1, _id: 1 }).lean();
  return { clientId, columns, tasks };
}

/** Default column for a board and category (used when creating tasks). */
export async function defaultColumnFor(
  ownerId: string,
  clientId: mongoose.Types.ObjectId | null,
  category: StatusCategory = "todo",
  session?: mongoose.ClientSession,
) {
  await ensureDefaultColumns(ownerId, clientId);
  const col = await BoardColumn.findOne({ ownerId, clientId, category })
    .sort({ isDefault: -1, order: 1 })
    .session(session ?? null)
    .lean();
  if (!col) throw new AppError("Board column missing");
  return col;
}

const columnInput = z.object({
  name: z.string().trim().min(1, "Column name is required").max(60),
  category: z.enum(STATUS_CATEGORIES),
});

export async function addColumn(ownerId: string, board: BoardKey, input: unknown) {
  const data = parse(columnInput, input);
  await db();
  const clientId = boardClientId(board);
  await ensureDefaultColumns(ownerId, clientId);
  const last = await BoardColumn.findOne({ ownerId, clientId }).sort({ order: -1 }).lean();
  const [col] = await BoardColumn.create([{ ownerId, clientId, ...data, order: (last?.order ?? 0) + 1, isDefault: false }]);
  await audit(ownerId, "board_column", col._id, "create", { summary: data.name });
  return col.toObject();
}

export async function updateColumn(ownerId: string, columnId: string, input: unknown) {
  const data = parse(columnInput, input);
  return withTransaction(async (session) => {
    const col = await BoardColumn.findOne({ _id: toId(columnId), ownerId }).session(session);
    if (!col) throw new AppError("Column not found", "not_found");
    if (col.isDefault && col.category !== data.category) {
      throw new AppError("Default columns keep their status category; rename only");
    }
    col.name = data.name;
    col.category = data.category;
    await col.save({ session });
    // Keep denormalised task categories in step.
    await Task.updateMany({ ownerId, columnId: col._id }, { $set: { category: data.category } }, { session });
    await audit(ownerId, "board_column", col._id, "update", { after: data, session });
    return col.toObject();
  });
}

export async function deleteColumn(ownerId: string, columnId: string) {
  await db();
  const col = await BoardColumn.findOne({ _id: toId(columnId), ownerId }).lean();
  if (!col) throw new AppError("Column not found", "not_found");
  if (col.isDefault) throw new AppError("Default columns cannot be deleted");
  if (await Task.exists({ ownerId, columnId: col._id, archivedAt: null })) {
    throw new AppError("Move the tasks out of this column first");
  }
  await BoardColumn.deleteOne({ _id: col._id, ownerId });
  await audit(ownerId, "board_column", col._id, "delete", { before: col });
}

export async function reorderColumns(ownerId: string, board: BoardKey, orderedIds: string[]) {
  const clientId = boardClientId(board);
  return withTransaction(async (session) => {
    const cols = await BoardColumn.find({ ownerId, clientId }).session(session).lean();
    const ids = orderedIds.map((i) => String(toId(i)));
    if (ids.length !== cols.length || !cols.every((c) => ids.includes(String(c._id)))) {
      throw new AppError("Column list is out of date — reload and try again", "conflict");
    }
    await BoardColumn.bulkWrite(
      ids.map((id, i) => ({ updateOne: { filter: { _id: toId(id), ownerId }, update: { $set: { order: i } } } })),
      { session },
    );
  });
}

/**
 * Move a task to a column at a given index. Positions in the affected
 * columns are rewritten in one transaction so the persisted order always
 * matches what the board showed.
 */
export async function moveTask(ownerId: string, taskId: string, toColumnId: string, toIndex?: number) {
  return withTransaction(async (session) => {
    const task = await Task.findOne({ _id: toId(taskId), ownerId }).session(session);
    if (!task) throw new AppError("Task not found", "not_found");
    const col = await BoardColumn.findOne({ _id: toId(toColumnId), ownerId }).session(session).lean();
    if (!col) throw new AppError("Column not found", "not_found");
    if (String(col.clientId ?? "") !== String(task.clientId ?? "")) {
      throw new AppError("A task can only move within its own client's board");
    }
    const fromColumnId = task.columnId;
    const fromCategory = task.category;
    const siblings = await Task.find({ ownerId, columnId: col._id, archivedAt: null, _id: { $ne: task._id } })
      .sort({ position: 1, _id: 1 })
      .session(session)
      .select({ _id: 1 })
      .lean();
    const idx = Math.max(0, Math.min(toIndex ?? siblings.length, siblings.length));
    const ordered = [...siblings.map((s) => s._id)];
    ordered.splice(idx, 0, task._id);
    await Task.bulkWrite(
      ordered.map((id, i) => ({ updateOne: { filter: { _id: id, ownerId }, update: { $set: { position: i } } } })),
      { session },
    );

    if (String(fromColumnId) !== String(col._id)) {
      const now = new Date();
      await Task.updateOne(
        { _id: task._id, ownerId },
        {
          $set: {
            columnId: col._id,
            category: col.category,
            completedAt: col.category === "done" ? (task.completedAt ?? now) : null,
          },
          $push: {
            statusHistory: {
              fromColumnId,
              toColumnId: col._id,
              fromCategory,
              toCategory: col.category,
              at: now,
            },
          },
        },
        { session },
      );
      // Re-pack the source column.
      const rest = await Task.find({ ownerId, columnId: fromColumnId, archivedAt: null })
        .sort({ position: 1, _id: 1 })
        .session(session)
        .select({ _id: 1 })
        .lean();
      if (rest.length) {
        await Task.bulkWrite(
          rest.map((r, i) => ({ updateOne: { filter: { _id: r._id, ownerId }, update: { $set: { position: i } } } })),
          { session },
        );
      }
      await audit(ownerId, "task", task._id, "move", {
        summary: `${fromCategory} → ${col.category} (${col.name})`,
        session,
      });
    }
    return Task.findOne({ _id: task._id, ownerId }).session(session).lean();
  });
}

/** Move to the board's column for a category (used by My Work quick status changes). */
export async function setTaskCategory(ownerId: string, taskId: string, category: StatusCategory) {
  await db();
  const task = await Task.findOne({ _id: toId(taskId), ownerId }).lean();
  if (!task) throw new AppError("Task not found", "not_found");
  const col = await defaultColumnFor(ownerId, task.clientId ?? null, category);
  return moveTask(ownerId, String(task._id), String(col._id));
}
