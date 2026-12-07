/**
 * Built-in scheduler for the recurring job (recurring tasks + retainer invoice
 * drafts). Started once per server process from src/instrumentation.ts.
 *
 * It runs shortly after start-up and then every hour. The job is idempotent
 * (unique indexes per rule + date / billing month), so frequent runs, restarts
 * and several processes never create duplicates; hourly runs simply mean new
 * occurrences appear soon after midnight Nairobi time.
 */
type SchedulerState = { started: boolean; lastRunAt: Date | null; lastOk: boolean | null; lastCreated: number; timer?: NodeJS.Timeout };

const g = globalThis as unknown as { __clientDeskScheduler?: SchedulerState };
export const schedulerState = (): SchedulerState =>
  (g.__clientDeskScheduler ??= { started: false, lastRunAt: null, lastOk: null, lastCreated: 0 });

const HOUR = 60 * 60 * 1000;
let running = false;

async function tick() {
  if (running) return;
  running = true;
  const state = schedulerState();
  try {
    const { runRecurringJobs } = await import("@/services/recurring");
    const results = await runRecurringJobs();
    const created = Object.values(results).reduce((a, r) => a + r.tasks.created + r.invoices.created, 0);
    state.lastOk = true;
    state.lastCreated = created;
    if (created) console.log(`[scheduler] recurring job created ${created} item(s)`);
  } catch (err) {
    state.lastOk = false;
    // Error name only: never log record contents or connection strings.
    console.error("[scheduler] recurring job failed:", (err as Error)?.name ?? "Error");
  } finally {
    state.lastRunAt = new Date();
    running = false;
  }
}

export function startScheduler({ firstRunDelayMs = 15_000, intervalMs = HOUR } = {}) {
  const state = schedulerState();
  if (state.started) return;
  state.started = true;
  console.log("[scheduler] recurring job scheduled (on start-up, then hourly)");
  setTimeout(tick, firstRunDelayMs).unref();
  state.timer = setInterval(tick, intervalMs);
  state.timer.unref();
}
