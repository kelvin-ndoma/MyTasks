import { describe, expect, it } from "vitest";
import { createClient, createProject, addMilestone, setMilestoneStatus, setClientArchived, listClients } from "@/services/clients";
import { getBoard, moveTask, addColumn, reorderColumns, setTaskCategory } from "@/services/boards";
import { createTask, listMyWork, buildWorkQuery } from "@/services/tasks";
import { createRecurringTaskRule, generateRecurringTasks, runRecurringJobs } from "@/services/recurring";
import { Task } from "@/models/work";
import { newOwner } from "./helpers";

describe("clients, boards and My Work", () => {
  it("keeps the client board and My Work in agreement after moving a task to Waiting on Client", async () => {
    const owner = newOwner();
    const burns = await createClient(owner, { name: "The Burns Brothers", currency: "KES" });
    const shelf = await createClient(owner, { name: "Shelf to Self", currency: "KES" });
    const t1 = await createTask(owner, { title: "Draft December ad copy", clientId: String(burns._id), dueDate: "2026-12-10", priority: "high" });
    await createTask(owner, { title: "Fix checkout pixel", clientId: String(burns._id), dueDate: "2026-12-06" });
    const t3 = await createTask(owner, { title: "Product photo brief", clientId: String(shelf._id) });
    await createTask(owner, { title: "Renew domain", clientId: "internal" });

    const board = await getBoard(owner, String(burns._id));
    expect(board.columns.map((c) => c.name)).toEqual(["To Do", "In Progress", "Waiting on Client", "Done"]);
    const waiting = board.columns.find((c) => c.category === "waiting")!;

    await moveTask(owner, String(t1._id), String(waiting._id), 0);

    // "Reload": fetch fresh from the database through both views.
    const reloaded = await getBoard(owner, String(burns._id));
    const inWaiting = reloaded.tasks.filter((t) => String(t.columnId) === String(waiting._id));
    expect(inWaiting.map((t) => t.title)).toEqual(["Draft December ad copy"]);

    const myWorkWaiting = await listMyWork(owner, { view: "waiting" });
    expect(myWorkWaiting.map((t) => t.title)).toEqual(["Draft December ad copy"]);
    const myWorkAll = await listMyWork(owner, { view: "all" });
    expect(myWorkAll).toHaveLength(4);
    expect(myWorkAll.find((t) => String(t._id) === String(t1._id))!.category).toBe("waiting");

    // Status history recorded
    const fresh = await Task.findById(t1._id).lean();
    expect(fresh!.statusHistory.map((h) => h.toCategory)).toEqual(["todo", "waiting"]);

    // Cross-board moves are refused
    const shelfBoard = await getBoard(owner, String(shelf._id));
    await expect(moveTask(owner, String(t3._id), String(waiting._id))).rejects.toThrow(/own client/);
    expect(shelfBoard.tasks).toHaveLength(1);

    // Filters by client
    const shelfOnly = await listMyWork(owner, { view: "all", client: String(shelf._id) });
    expect(shelfOnly.map((t) => t.title)).toEqual(["Product photo brief"]);
    const internal = await listMyWork(owner, { view: "all", client: "internal" });
    expect(internal.map((t) => t.title)).toEqual(["Renew domain"]);
  });

  it("persists card order and supports custom columns and keyboard status changes", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "Order Co" });
    const a = await createTask(owner, { title: "A", clientId: String(c._id) });
    const b = await createTask(owner, { title: "B", clientId: String(c._id) });
    const d = await createTask(owner, { title: "C", clientId: String(c._id) });
    const board = await getBoard(owner, String(c._id));
    const todo = board.columns.find((x) => x.category === "todo")!;
    await moveTask(owner, String(d._id), String(todo._id), 0);
    const after = await getBoard(owner, String(c._id));
    expect(after.tasks.filter((t) => String(t.columnId) === String(todo._id)).map((t) => t.title)).toEqual(["C", "A", "B"]);

    const review = await addColumn(owner, String(c._id), { name: "Client review", category: "waiting" });
    await moveTask(owner, String(a._id), String(review._id));
    const ids = (await getBoard(owner, String(c._id))).columns.map((x) => String(x._id));
    await reorderColumns(owner, String(c._id), [ids[0], ids[4], ids[1], ids[2], ids[3]]);
    const reordered = await getBoard(owner, String(c._id));
    expect(reordered.columns.map((x) => x.name)).toEqual(["To Do", "Client review", "In Progress", "Waiting on Client", "Done"]);
    // custom column counts as waiting in My Work
    expect((await listMyWork(owner, { view: "waiting" })).map((t) => t.title)).toEqual(["A"]);

    // Accessible menu path: set category without drag-and-drop
    const done = await setTaskCategory(owner, String(b._id), "done");
    expect(done!.category).toBe("done");
    expect(done!.completedAt).toBeTruthy();
  });

  it("builds Nairobi-based view queries", () => {
    const q = buildWorkQuery("o", { view: "overdue" }, "2026-12-05");
    expect(q.dueDate).toEqual({ $lt: "2026-12-05", $type: "string" });
    const up = buildWorkQuery("o", { view: "upcoming" }, "2026-12-05");
    expect(up.dueDate).toEqual({ $gt: "2026-12-05", $lte: "2026-12-12", $type: "string" });
  });

  it("archives clients without losing their records", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "Archive Me" });
    await createTask(owner, { title: "Old task", clientId: String(c._id) });
    await setClientArchived(owner, String(c._id), true);
    expect(await listClients(owner)).toHaveLength(0);
    expect(await listClients(owner, { includeArchived: true })).toHaveLength(1);
    expect(await Task.countDocuments({ ownerId: owner, clientId: c._id })).toBe(1);
  });

  it("enforces ownership: another owner cannot read or move tasks", async () => {
    const owner = newOwner();
    const intruder = newOwner();
    const c = await createClient(owner, { name: "Private" });
    const t = await createTask(owner, { title: "Secret", clientId: String(c._id) });
    await expect(getBoard(intruder, String(c._id))).rejects.toThrow(/not found/i);
    const board = await getBoard(owner, String(c._id));
    await expect(moveTask(intruder, String(t._id), String(board.columns[1]._id))).rejects.toThrow(/not found/i);
    expect(await listMyWork(intruder, { view: "all" })).toHaveLength(0);
  });

  it("milestone completion is tracked on the project", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "MS" });
    const p = await createProject(owner, { clientId: String(c._id), name: "Site", billingType: "milestone" });
    const withMs = await addMilestone(owner, String(p._id), { title: "Design", amount: "50000", billable: "on" });
    const ms = withMs.milestones[0];
    const done = await setMilestoneStatus(owner, String(p._id), String(ms._id), "completed");
    expect(done.milestones[0].status).toBe("completed");
  });
});

describe("recurring tasks", () => {
  it("re-running the job (or running it concurrently) creates no duplicates and keeps history", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "Weekly Co" });
    await createRecurringTaskRule(owner, {
      title: "Weekly report",
      clientId: String(c._id),
      frequency: "weekly",
      interval: 1,
      startDate: "2026-11-02",
      leadDays: 0,
    });
    const first = await generateRecurringTasks(owner, "2026-11-20");
    expect(first.created).toBe(3); // Nov 2, 9, 16
    const again = await generateRecurringTasks(owner, "2026-11-20");
    expect(again.created).toBe(0);
    // Concurrent retries
    const results = await Promise.all([
      generateRecurringTasks(owner, "2026-11-30"),
      generateRecurringTasks(owner, "2026-11-30"),
      runRecurringJobs(owner, "2026-11-30"),
    ]);
    const created = results[0].created + results[1].created + Object.values(results[2])[0].tasks.created;
    expect(created).toBe(2); // Nov 23 and 30, exactly once
    const all = await Task.find({ ownerId: owner }).sort({ dueDate: 1 }).lean();
    expect(all.map((t) => t.dueDate)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]);

    // Completing an occurrence keeps it in history; the next run doesn't recreate it.
    await setTaskCategory(owner, String(all[0]._id), "done");
    await generateRecurringTasks(owner, "2026-11-30");
    expect(await Task.countDocuments({ ownerId: owner })).toBe(5);
    expect(await Task.countDocuments({ ownerId: owner, category: "done" })).toBe(1);
  });
});
