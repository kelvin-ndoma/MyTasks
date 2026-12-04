import { afterAll, beforeAll } from "vitest";
import mongoose from "mongoose";
import { connectForTests, disconnectDb } from "@/lib/db";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.STORAGE_DRIVER = "local";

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
