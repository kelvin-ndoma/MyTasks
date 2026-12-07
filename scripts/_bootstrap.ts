/**
 * Shared setup for CLI scripts: loads .env.local / .env, connects to MongoDB.
 * Run scripts with `tsx --conditions=react-server` so `server-only` imports resolve.
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });

export async function withDb<T>(fn: () => Promise<T>): Promise<T> {
  const { connectDb, disconnectDb } = await import("@/lib/db");
  await connectDb();
  try {
    return await fn();
  } finally {
    await disconnectDb();
  }
}

export async function ownerId(): Promise<{ id: string; email: string }> {
  const { mongoClient } = await import("@/lib/db");
  const users = await mongoClient().db().collection("user").find({}, { projection: { email: 1 } }).limit(2).toArray();
  if (users.length === 0) throw new Error("No owner account yet. Run `npm run owner:create` first.");
  if (users.length > 1) throw new Error("More than one user exists; Client Desk expects a single owner.");
  return { id: String(users[0]._id), email: String(users[0].email) };
}

export function fail(err: unknown): never {
  console.error(`✖ ${(err as Error)?.message ?? "Failed"}`);
  process.exit(1);
}
