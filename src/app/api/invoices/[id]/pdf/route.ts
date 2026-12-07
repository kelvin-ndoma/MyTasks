import { withOwner, fileResponse } from "@/lib/api";
import { invoicePdf } from "@/services/documents";
import { getInvoiceWithFigures } from "@/services/invoices";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withOwner(req, async (owner) => {
    const { id } = await ctx.params;
    const { invoice } = await getInvoiceWithFigures(owner.id, id);
    const bytes = await invoicePdf(owner.id, id, owner.name || owner.email);
    const name = invoice.status === "draft" ? `DRAFT-invoice-${id.slice(-6)}.pdf` : `${invoice.status === "void" ? "VOID-" : ""}${invoice.number}.pdf`;
    return fileResponse(new Uint8Array(bytes), "application/pdf", name, true);
  });
}
