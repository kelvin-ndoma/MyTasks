import { describe, expect, it } from "vitest";
import { createClient } from "@/services/clients";
import { createRecurringTaskRule } from "@/services/recurring";
import { schedulerState, startScheduler } from "@/lib/scheduler";
import { Task } from "@/models/work";
import { todayInNairobi } from "@/lib/dates";
import { newOwner } from "./helpers";

describe("built-in scheduler", () => {
  it("runs the recurring job on its own and stays idempotent across ticks", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "Weekly Co" });
    await createRecurringTaskRule(owner, { title: "Weekly report", clientId: String(c._id), frequency: "weekly", interval: 1, startDate: todayInNairobi(), leadDays: 0 });

    startScheduler({ firstRunDelayMs: 10, intervalMs: 150 });
    startScheduler({ firstRunDelayMs: 10, intervalMs: 150 }); // second call is a no-op
    await new Promise((r) => setTimeout(r, 700)); // first run + several hourly-equivalent ticks

    const state = schedulerState();
    expect(state.started).toBe(true);
    expect(state.lastOk).toBe(true);
    expect(await Task.countDocuments({ ownerId: owner, "recurrence.occurrenceDate": todayInNairobi() })).toBe(1);
    clearInterval(state.timer);
  });
});
