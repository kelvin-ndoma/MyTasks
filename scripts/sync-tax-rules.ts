/** Load the versioned tax-rule catalog into MongoDB. Fails if a published version's content changed. */
import { withDb, fail } from "./_bootstrap";

withDb(async () => {
  const { syncTaxRules } = await import("@/services/tax");
  const r = await syncTaxRules();
  console.log("✔ Tax rules synced", r ?? "");
}).catch(fail);
