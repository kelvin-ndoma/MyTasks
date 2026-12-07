/** Create all MongoDB indexes (unique keys that guarantee idempotency). Safe to re-run. */
import { withDb, fail } from "./_bootstrap";

withDb(async () => {
  await Promise.all([import("@/models/work"), import("@/models/finance"), import("@/models/system")]);
  const mongoose = (await import("mongoose")).default;
  for (const m of Object.values(mongoose.models)) await m.createIndexes();
  console.log(`✔ Indexes ensured for ${Object.keys(mongoose.models).length} collections.`);
}).catch(fail);
