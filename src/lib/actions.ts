import "server-only";
import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AppError } from "@/services/base";
import { MoneyError } from "./money";
import { requireOwner, type Owner } from "./session";

export type ActionState = { ok: boolean; error?: string; message?: string; id?: string; at?: number } | null;

/**
 * Wrap a Server Action: re-verify the session, run the mutation, and turn
 * domain errors into a message for the form. Unexpected errors are logged
 * by name only — never with record contents or credentials.
 */
export async function act(
  fn: (owner: Owner) => Promise<{ message?: string; id?: string } | void>,
  revalidate: string[] = ["/"],
): Promise<ActionState> {
  const owner = await requireOwner();
  try {
    const res = (await fn(owner)) ?? {};
    for (const p of revalidate) revalidatePath(p, "layout");
    return { ok: true, message: res.message, id: res.id, at: Date.now() };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof AppError || err instanceof MoneyError) return { ok: false, error: err.message, at: Date.now() };
    console.error("[action] unexpected error:", (err as Error)?.name ?? "Error");
    return { ok: false, error: "Something went wrong. Nothing was saved — please try again.", at: Date.now() };
  }
}

/**
 * FormData → nested object. Supports `a.b`, `items[0][name]` and repeated keys
 * ending in `[]`. Empty strings are kept (schemas decide what they mean).
 */
export function formToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [rawKey, value] of fd.entries()) {
    if (rawKey.startsWith("$ACTION")) continue;
    if (typeof value !== "string") continue;
    const isArray = rawKey.endsWith("[]");
    const key = isArray ? rawKey.slice(0, -2) : rawKey;
    const parts = key.replace(/\]/g, "").split(/\[|\./);
    let node: Record<string, unknown> | unknown[] = out;
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      const nextIsIndex = !last && /^\d+$/.test(parts[i + 1]);
      const k: string | number = /^\d+$/.test(part) ? Number(part) : part;
      const container = node as Record<string | number, unknown>;
      if (last) {
        if (isArray) {
          const arr = (container[k] as unknown[]) ?? [];
          arr.push(value);
          container[k] = arr;
        } else container[k] = value;
      } else {
        if (container[k] === undefined) container[k] = nextIsIndex ? [] : {};
        node = container[k] as Record<string, unknown>;
      }
    });
  }
  // Compact sparse arrays (removed rows)
  const compact = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.filter((x) => x !== undefined).map(compact);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, compact(x)]));
    return v;
  };
  return compact(out) as Record<string, unknown>;
}

/** Drop an fx block when every field is blank. */
export function optionalFx(o: Record<string, unknown>) {
  const fx = o.fx as Record<string, string> | undefined;
  if (fx && !fx.rate && !fx.rateDate && !fx.source) delete o.fx;
  return o;
}
