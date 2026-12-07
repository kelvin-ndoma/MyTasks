/**
 * Local development MongoDB (single-node replica set, required for transactions)
 * without installing MongoDB. Data persists in .data/mongo (gitignored).
 *   npm run db:dev     → mongodb://127.0.0.1:27027/clientdesk?replicaSet=rs0
 */
import { mkdirSync } from "node:fs";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const port = Number(process.env.DEV_MONGO_PORT ?? 27027);
const dbPath = process.env.DEV_MONGO_PATH ?? ".data/mongo";
mkdirSync(dbPath, { recursive: true });

async function main() {
const rs = await MongoMemoryReplSet.create({
  replSet: { name: "rs0", count: 1, storageEngine: "wiredTiger" },
  instanceOpts: [{ port, dbPath, storageEngine: "wiredTiger" }],
});
console.log(`MongoDB dev replica set ready: mongodb://127.0.0.1:${port}/clientdesk?replicaSet=rs0`);
const stop = async () => {
  await rs.stop({ doCleanup: false });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
