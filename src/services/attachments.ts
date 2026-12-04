import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import { env } from "@/lib/env";
import { storage } from "@/lib/storage";
import { Attachment, ATTACHMENT_KINDS } from "@/models/system";
import { Expense, Invoice, SalaryRecord, WithholdingCertificate } from "@/models/finance";
import { Task } from "@/models/work";
import { AppError, audit, db, parse, toId } from "./base";

/** Allowed file types, detected from the file's bytes (not the browser's claim). */
export const ALLOWED_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/heic": "heic",
};

export const LINK_TYPES = ["task", "expense", "invoice", "invoice_etims", "certificate", "salary"] as const;

const uploadMeta = z.object({
  kind: z.enum(ATTACHMENT_KINDS),
  linkedType: z.enum(LINK_TYPES).optional().nullable(),
  linkedId: z.string().optional().nullable(),
});

export async function sniffType(bytes: Buffer): Promise<string | null> {
  const ft = await fileTypeFromBuffer(bytes);
  if (!ft) return null;
  const mime = ft.mime === "image/heif" ? "image/heic" : ft.mime;
  return ALLOWED_TYPES[mime] ? mime : null;
}

function safeFilename(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^\w.\- ()]/g, "_").slice(0, 200) || "file";
}

async function linkTarget(
  ownerId: string,
  type: (typeof LINK_TYPES)[number],
  id: string,
  attachmentId: import("mongoose").Types.ObjectId,
) {
  const _id = toId(id);
  let res: { matchedCount: number };
  switch (type) {
    case "task":
      res = await Task.updateOne({ _id, ownerId }, { $addToSet: { attachmentIds: attachmentId } });
      break;
    case "expense":
      res = await Expense.updateOne(
        { _id, ownerId },
        { $addToSet: { attachmentIds: attachmentId }, $set: { "document.status": "attached" } },
      );
      break;
    case "invoice":
      res = await Invoice.updateOne({ _id, ownerId }, { $addToSet: { attachmentIds: attachmentId } });
      break;
    case "invoice_etims":
      res = await Invoice.updateOne({ _id, ownerId }, { $set: { "etims.attachmentId": attachmentId } });
      break;
    case "certificate":
      res = await WithholdingCertificate.updateOne({ _id, ownerId }, { $set: { attachmentId } });
      break;
    case "salary":
      res = await SalaryRecord.updateOne({ _id, ownerId }, { $set: { payslipAttachmentId: attachmentId } });
      break;
  }
  if (res.matchedCount !== 1) throw new AppError("The record to attach to was not found", "not_found");
}

export async function uploadAttachment(
  ownerId: string,
  file: { bytes: Buffer; filename: string },
  meta: unknown,
) {
  const m = parse(uploadMeta, meta);
  const maxBytes = env().MAX_UPLOAD_MB * 1024 * 1024;
  if (file.bytes.length === 0) throw new AppError("The file is empty");
  if (file.bytes.length > maxBytes) throw new AppError(`Files must be ${env().MAX_UPLOAD_MB} MB or smaller`);
  const contentType = await sniffType(file.bytes);
  if (!contentType) throw new AppError("Only PDF, PNG, JPEG, WebP or HEIC files are accepted");
  if ((m.linkedType && !m.linkedId) || (!m.linkedType && m.linkedId)) throw new AppError("Invalid link target");
  await db();
  const storageKey = `u_${ownerId.replace(/[^a-zA-Z0-9]/g, "")}/${new Date().getUTCFullYear()}/${randomUUID()}`;
  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  await storage().put(storageKey, file.bytes, contentType);
  try {
    const [a] = await Attachment.create([
      {
        ownerId,
        storageKey,
        filename: safeFilename(file.filename),
        contentType,
        size: file.bytes.length,
        sha256,
        kind: m.kind,
        linkedType: m.linkedType ?? null,
        linkedId: m.linkedId ? toId(m.linkedId) : null,
      },
    ]);
    if (m.linkedType && m.linkedId) await linkTarget(ownerId, m.linkedType, m.linkedId, a._id);
    await audit(ownerId, "attachment", a._id, "upload", { summary: `${a.kind} ${a.filename}` });
    return a.toObject();
  } catch (err) {
    await storage().delete(storageKey).catch(() => {});
    await Attachment.deleteOne({ storageKey }).catch(() => {});
    throw err;
  }
}

/** Ownership-checked lookup for downloads. Returns null when not the owner's. */
export async function getAttachmentForOwner(ownerId: string, id: string) {
  await db();
  let _id;
  try {
    _id = toId(id);
  } catch {
    return null;
  }
  return Attachment.findOne({ _id, ownerId, deletedAt: null }).lean();
}

export async function listAttachments(ownerId: string, ids: (string | import("mongoose").Types.ObjectId)[]) {
  if (!ids.length) return [];
  await db();
  return Attachment.find({ ownerId, _id: { $in: ids.map((i) => toId(String(i))) }, deletedAt: null }).lean();
}

export async function deleteAttachment(ownerId: string, id: string) {
  await db();
  const a = await Attachment.findOne({ _id: toId(id), ownerId, deletedAt: null });
  if (!a) throw new AppError("File not found", "not_found");
  a.deletedAt = new Date();
  await a.save();
  await Promise.all([
    Task.updateMany({ ownerId }, { $pull: { attachmentIds: a._id } }),
    Expense.updateMany({ ownerId }, { $pull: { attachmentIds: a._id } }),
    Invoice.updateMany({ ownerId }, { $pull: { attachmentIds: a._id } }),
  ]);
  await Expense.updateMany(
    { ownerId, attachmentIds: { $size: 0 }, "document.status": "attached", "document.reference": { $nin: [null, ""] } },
    { $set: { "document.status": "reference_only" } },
  );
  await Expense.updateMany(
    { ownerId, attachmentIds: { $size: 0 }, "document.status": "attached" },
    { $set: { "document.status": "missing" } },
  );
  await storage().delete(a.storageKey);
  await audit(ownerId, "attachment", a._id, "delete", { summary: a.filename });
}
