import { withOwner, json } from "@/lib/api";
import { env } from "@/lib/env";
import { uploadAttachment } from "@/services/attachments";
import { AppError } from "@/services/base";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return withOwner(req, async (owner) => {
    const max = env().MAX_UPLOAD_MB * 1024 * 1024;
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > max + 64 * 1024) throw new AppError(`Files must be ${env().MAX_UPLOAD_MB} MB or smaller`);
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) throw new AppError("Choose a file to upload");
    if (file.size > max) throw new AppError(`Files must be ${env().MAX_UPLOAD_MB} MB or smaller`);
    const a = await uploadAttachment(
      owner.id,
      { bytes: Buffer.from(await file.arrayBuffer()), filename: file.name },
      { kind: fd.get("kind"), linkedType: fd.get("linkedType") || null, linkedId: fd.get("linkedId") || null },
    );
    return json({ id: String(a._id), filename: a.filename }, 201);
  });
}
