import { withOwner, fileResponse, json } from "@/lib/api";
import { yearEndCsv, yearEndPdf, yearEndReport } from "@/services/documents";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return withOwner(req, async (owner) => {
    const url = new URL(req.url);
    const year = Number(url.searchParams.get("year"));
    if (!Number.isInteger(year) || year < 2020 || year > 2100) return json({ error: "Invalid year" }, 400);
    const report = await yearEndReport(owner.id, year);
    if (url.searchParams.get("format") === "pdf") {
      return fileResponse(new Uint8Array(await yearEndPdf(report)), "application/pdf", `client-desk-tax-workpaper-${year}.pdf`, true);
    }
    return fileResponse(yearEndCsv(report), "text/csv; charset=utf-8", `client-desk-tax-workpaper-${year}.csv`);
  });
}
