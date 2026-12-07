import { timingSafeEqual } from "node:crypto";
import { json } from "@/lib/api";
import { env } from "@/lib/env";
import { connectDb } from "@/lib/db";
import { ownerFromHeaders } from "@/lib/session";
import { runRecurringJobs } from "@/services/recurring";

export const dynamic = "force-dynamic";

function bearerOk(req: Request) {
  const secret = env().CRON_SECRET;
  const got = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !got) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Idempotent recurring generation. Called by a scheduler (e.g. cron + curl
 * with `Authorization: Bearer $CRON_SECRET`) or by the signed-in owner.
 * Safe to retry: unique indexes prevent duplicate tasks and invoice drafts.
 */
async function handle(req: Request) {
  await connectDb();
  if (bearerOk(req)) {
    const results = await runRecurringJobs();
    const totals = Object.values(results).reduce(
      (a, r) => ({ created: a.created + r.tasks.created + r.invoices.created, skipped: a.skipped + r.tasks.skipped + r.invoices.skipped }),
      { created: 0, skipped: 0 },
    );
    return json({ ok: true, owners: Object.keys(results).length, ...totals });
  }
  const owner = await ownerFromHeaders(req.headers);
  if (!owner) return json({ error: "Unauthorized" }, 401);
  return json({ ok: true, result: (await runRecurringJobs(owner.id))[owner.id] ?? null });
}

export const GET = handle;
export const POST = handle;
