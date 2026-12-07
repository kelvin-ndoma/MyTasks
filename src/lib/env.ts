import "server-only";
import { z } from "zod";

/**
 * Server environment, validated lazily so `next build` can run without
 * production secrets. Never log the returned object.
 */
const schema = z.object({
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  STORAGE_LOCAL_DIR: z.string().default(".data/uploads"),
  CRON_SECRET: z.string().min(24).optional(),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().max(50).default(10),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  // MONGO_URI is accepted as an alias for MONGODB_URI.
  const parsed = schema.safeParse({ ...process.env, MONGODB_URI: process.env.MONGODB_URI || process.env.MONGO_URI });
  if (!parsed.success) {
    // Report which variables are wrong, never their values.
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid server environment: ${names}. See the README (Configuration).`);
  }
  cached = parsed.data;
  return cached;
}

/** For tests only. */
export function resetEnvCache() {
  cached = null;
}
