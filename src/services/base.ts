import "server-only";
import mongoose, { type ClientSession } from "mongoose";
import { z } from "zod";
import { connectDb } from "@/lib/db";
import { AuditLog } from "@/models/system";

/** Domain error with a message safe to show the user. */
export class AppError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "invalid" | "conflict" | "forbidden" = "invalid",
  ) {
    super(message);
  }
}

export const objectId = z
  .string()
  .regex(/^[a-f\d]{24}$/i, "Invalid id")
  .transform((v) => new mongoose.Types.ObjectId(v));

export const optionalObjectId = z
  .union([z.literal(""), z.null(), z.undefined(), objectId])
  .transform((v) => (v ? (v as mongoose.Types.ObjectId) : null));

export function toId(v: string | mongoose.Types.ObjectId): mongoose.Types.ObjectId {
  if (v instanceof mongoose.Types.ObjectId) return v;
  const r = objectId.safeParse(v);
  if (!r.success) throw new AppError("Record not found", "not_found");
  return r.data;
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const first = r.error.issues[0];
    const where = first.path.length ? `${first.path.join(".")}: ` : "";
    throw new AppError(`${where}${first.message}`, "invalid");
  }
  return r.data;
}

export async function db() {
  await connectDb();
}

/** Strip anything that should not be in the audit trail. */
function scrub(v: unknown): unknown {
  if (v == null) return v;
  const json = JSON.parse(JSON.stringify(v));
  if (json && typeof json === "object") {
    delete json.__v;
  }
  return json;
}

export async function audit(
  ownerId: string,
  entity: string,
  entityId: string | mongoose.Types.ObjectId,
  action: string,
  opts: { summary?: string; before?: unknown; after?: unknown; session?: ClientSession } = {},
) {
  await AuditLog.create(
    [
      {
        ownerId,
        entity,
        entityId: String(entityId),
        action,
        summary: opts.summary,
        before: scrub(opts.before),
        after: scrub(opts.after),
      },
    ],
    { session: opts.session },
  );
}

export function isDuplicateKey(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: number }).code === 11000;
}

/** Serialize lean Mongo docs for Client Components (ObjectId → string, Date → ISO). */
export function plain<T>(v: T): Serialized<T> {
  return JSON.parse(JSON.stringify(v)) as Serialized<T>;
}

export type Serialized<T> = T extends mongoose.Types.ObjectId
  ? string
  : T extends Date
    ? string
    : T extends Array<infer U>
      ? Serialized<U>[]
      : T extends object
        ? { [K in keyof T]: Serialized<T[K]> }
        : T;

export type Paged<T> = { items: T[]; total: number; page: number; pageSize: number; pages: number };

export function pageArgs(page?: number | string, pageSize = 25) {
  const p = Math.max(1, Number(page) || 1);
  return { page: p, pageSize, skip: (p - 1) * pageSize };
}
