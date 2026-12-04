import "server-only";
import mongoose from "mongoose";
import { MongoClient } from "mongodb";
import { env } from "./env";

/**
 * One MongoClient shared by Mongoose (app data) and Better Auth (users and
 * sessions), cached on globalThis so dev hot-reload does not leak pools.
 *
 * Financial writes that span documents use transactions, so MongoDB must run
 * as a replica set (MongoDB Atlas always does; locally use `--replSet rs0`).
 */
type Cache = { client: MongoClient | null; ready: Promise<typeof mongoose> | null };
const g = globalThis as unknown as { __clientDesk?: Cache };
const cache: Cache = (g.__clientDesk ??= { client: null, ready: null });

mongoose.set("strictQuery", true);
mongoose.set("autoIndex", process.env.NODE_ENV !== "production" || process.env.MONGO_AUTO_INDEX === "1");

export function mongoClient(): MongoClient {
  if (!cache.client) {
    cache.client = new MongoClient(env().MONGODB_URI, { appName: "client-desk" });
  }
  return cache.client;
}

export async function connectDb(): Promise<typeof mongoose> {
  if (!cache.ready) {
    const client = mongoClient();
    cache.ready = (async () => {
      await client.connect();
      // Attach Mongoose to the shared driver client (same mongodb major).
      mongoose.connection.setClient(client as unknown as Parameters<typeof mongoose.connection.setClient>[0]);
      return mongoose;
    })().catch((err) => {
      cache.ready = null;
      throw err;
    });
  }
  return cache.ready;
}

/** Test helper: connect Mongoose and the auth client to a given URI. */
export async function connectForTests(uri: string) {
  await mongoose.disconnect().catch(() => {});
  cache.client = new MongoClient(uri);
  cache.ready = null;
  process.env.MONGODB_URI = uri;
  return connectDb();
}

export async function disconnectDb() {
  await mongoose.disconnect().catch(() => {});
  await cache.client?.close().catch(() => {});
  cache.client = null;
  cache.ready = null;
}

/**
 * Run `fn` inside a MongoDB transaction. Callers pass the session to every
 * read/write so related financial records change together or not at all.
 */
export async function withTransaction<T>(fn: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  await connectDb();
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
