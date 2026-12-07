import { withOwner, json, fileResponse } from "@/lib/api";
import { exportAllJson, exportCsv, EXPORT_KINDS, type ExportKind } from "@/services/exports";
import { isDateOnly, todayInNairobi } from "@/lib/dates";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  return withOwner(req, async (owner) => {
    const { kind } = await ctx.params;
    const url = new URL(req.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const stamp = todayInNairobi();
    if (kind === "all") {
      const data = await exportAllJson(owner.id);
      return fileResponse(JSON.stringify(data, null, 1), "application/json", `client-desk-export-${stamp}.json`);
    }
    if (!(EXPORT_KINDS as readonly string[]).includes(kind)) return json({ error: "Unknown export" }, 404);
    const csv = await exportCsv(owner.id, kind as ExportKind, from && isDateOnly(from) ? from : undefined, to && isDateOnly(to) ? to : undefined);
    return fileResponse(csv, "text/csv; charset=utf-8", `client-desk-${kind}-${stamp}.csv`);
  });
}
