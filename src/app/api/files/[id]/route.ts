import { withOwner, json, fileResponse } from "@/lib/api";
import { storage } from "@/lib/storage";
import { getAttachmentForOwner } from "@/services/attachments";

export const dynamic = "force-dynamic";

/** Authenticated download: ownership check, then a private, uncached stream from disk. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withOwner(req, async (owner) => {
    const { id } = await ctx.params;
    const a = await getAttachmentForOwner(owner.id, id);
    if (!a) return json({ error: "Not found" }, 404);
    const bytes = await storage().get(a.storageKey);
    const inline = a.contentType === "application/pdf" || a.contentType.startsWith("image/");
    return fileResponse(new Uint8Array(bytes), a.contentType, a.filename, inline);
  });
}
