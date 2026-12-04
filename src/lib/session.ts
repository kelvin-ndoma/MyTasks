import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { connectDb } from "./db";

export type Owner = { id: string; email: string; name: string };

export class UnauthorizedError extends Error {
  constructor() {
    super("Unauthorized");
  }
}

/** Resolve the signed-in owner from request headers, or null. */
export async function ownerFromHeaders(h: Headers): Promise<Owner | null> {
  if (!h.get("cookie")) return null;
  await connectDb();
  const session = await auth().api.getSession({ headers: h });
  if (!session?.user) return null;
  return { id: session.user.id, email: session.user.email, name: session.user.name };
}

/** For Server Components and Server Actions: redirect to /login when signed out. */
export async function requireOwner(): Promise<Owner> {
  const owner = await ownerFromHeaders(await headers());
  if (!owner) redirect("/login");
  return owner;
}

/** For Route Handlers: return the owner or throw UnauthorizedError (→ 401). */
export async function requireOwnerForRequest(req: Request): Promise<Owner> {
  const owner = await ownerFromHeaders(req.headers);
  if (!owner) throw new UnauthorizedError();
  return owner;
}

export function unauthorizedResponse() {
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
