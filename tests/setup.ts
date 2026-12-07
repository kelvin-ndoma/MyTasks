import { afterAll, beforeAll } from "vitest";
import mongoose from "mongoose";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectForTests, disconnectDb } from "@/lib/db";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.STORAGE_LOCAL_DIR = join(tmpdir(), `clientdesk-test-${process.pid}`);
process.env.CRON_SECRET = "test-cron-secret-0123456789abcdef";

beforeAll(async () => {
  const uri = process.env.TEST_MONGODB_URI;
  if (!uri) throw new Error("TEST_MONGODB_URI missing (global setup failed)");
  await connectForTests(uri);
  await mongoose.connection.db!.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
});

afterAll(async () => {
  await disconnectDb();
});
