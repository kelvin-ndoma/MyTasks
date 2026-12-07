import "server-only";
import { AppError } from "@/services/base";
import { requireOwnerForRequest, UnauthorizedError, unauthorizedResponse, type Owner } from "./session";

const PRIVATE = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...PRIVATE } });
}

export function fileResponse(body: BodyInit, contentType: string, filename: string, inline = false) {
  const safe = filename.replace(/[^\w.\- ]/g, "_");
  return new Response(body, {
    headers: {
      "content-type": contentType,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${safe}"`,
      ...PRIVATE,
    },
  });
}

/** Authenticate a Route Handler request and map errors to safe responses. */
export async function withOwner(req: Request, fn: (owner: Owner) => Promise<Response>): Promise<Response> {
  try {
    const owner = await requireOwnerForRequest(req);
    return await fn(owner);
  } catch (err) {
    if (err instanceof UnauthorizedError) return unauthorizedResponse();
    if (err instanceof AppError) return json({ error: err.message }, err.code === "not_found" ? 404 : err.code === "conflict" ? 409 : 400);
    console.error("[api] unexpected error:", (err as Error)?.name ?? "Error");
    return json({ error: "Server error" }, 500);
  }
}
