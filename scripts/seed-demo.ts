/**
 * Demo data for two FICTIONAL clients — "The Burns Brothers" and "Shelf to Self".
 * Every figure, name, PIN and reference below is invented. Records are marked
 * `isDemo` (clients, invoices, payments, expenses) so they can be removed:
 *   npm run seed:demo            # add demo data (refuses if already present)
 *   npm run seed:demo -- --remove
 */
import { withDb, ownerId, fail } from "./_bootstrap";

async function remove(owner: string) {
  const { Client, Project, Task, BoardColumn, RecurringTaskRule } = await import("@/models/work");
  const { Invoice, Payment, Expense, WithholdingCertificate, RecurringInvoiceRule } = await import("@/models/finance");
  const clients = await Client.find({ ownerId: owner, isDemo: true }, { _id: 1 }).lean();
  const ids = clients.map((c) => c._id);
  const byClient = { ownerId: owner, clientId: { $in: ids } };
  const counts = await Promise.all([
    Payment.deleteMany({ ownerId: owner, $or: [{ isDemo: true }, { clientId: { $in: ids } }] }),
    Invoice.deleteMany({ ownerId: owner, $or: [{ isDemo: true }, { clientId: { $in: ids } }] }),
    Expense.deleteMany({ ownerId: owner, isDemo: true }),
    WithholdingCertificate.deleteMany(byClient),
    RecurringInvoiceRule.deleteMany(byClient),
    RecurringTaskRule.deleteMany(byClient),
    Task.deleteMany(byClient),
    Project.deleteMany(byClient),
    BoardColumn.deleteMany(byClient),
    Client.deleteMany({ ownerId: owner, isDemo: true }),
  ]);
  console.log(`✔ Removed ${counts.reduce((a, c) => a + c.deletedCount, 0)} demo records.`);
}

async function seed(owner: string) {
  const { Client } = await import("@/models/work");
  const { Invoice, Payment, Expense } = await import("@/models/finance");
  if (await Client.exists({ ownerId: owner, isDemo: true })) throw new Error("Demo data already exists. Use --remove first to re-seed.");

  const { createClient, createProject, addMilestone, setMilestoneStatus } = await import("@/services/clients");
  const { createTask } = await import("@/services/tasks");
  const { setTaskCategory } = await import("@/services/boards");
  const { createDraftInvoice, issueInvoice, createInvoiceFromMilestone } = await import("@/services/invoices");
  const { recordPayment, createCertificate, linkCertificate } = await import("@/services/payments");
  const { createExpense } = await import("@/services/ledger");
  const { createRecurringInvoiceRule, createRecurringTaskRule } = await import("@/services/recurring");
  const { todayInNairobi, addDays, startOfMonth, addMonths } = await import("@/lib/dates");

  const today = todayInNairobi();
  const d = (n: number) => addDays(today, n);

  const burns = await createClient(owner, {
    name: "The Burns Brothers",
    currency: "KES",
    paymentTermsDays: 14,
    notes: "DEMO — fictional client.",
    contacts: [{ name: "Demo Contact", email: "contact@example.com", role: "Marketing lead" }],
  });
  const shelf = await createClient(owner, {
    name: "Shelf to Self",
    currency: "USD",
    paymentTermsDays: 30,
    notes: "DEMO — fictional client billed in USD.",
  });
  await Client.updateMany({ _id: { $in: [burns._id, shelf._id] } }, { $set: { isDemo: true } });
  const B = String(burns._id);
  const S = String(shelf._id);

  // Projects & milestones
  const burnsProject = await createProject(owner, { clientId: B, name: "Festive campaign", billingType: "retainer" });
  const shelfProject = await createProject(owner, { clientId: S, name: "Storefront rebuild", billingType: "milestone" });
  let sp = await addMilestone(owner, String(shelfProject._id), { title: "Design sign-off", amount: "1200", billable: "on", dueDate: d(-10) });
  sp = await addMilestone(owner, String(shelfProject._id), { title: "Launch", amount: "1800", billable: "on", dueDate: d(20) });

  // Tasks across statuses
  const tasks = [
    { title: "Draft festive ad copy", clientId: B, projectId: String(burnsProject._id), dueDate: d(2), priority: "high" },
    { title: "Fix Meta pixel on checkout", clientId: B, dueDate: d(-1), priority: "urgent" },
    { title: "Monthly performance report", clientId: B, dueDate: d(5) },
    { title: "Awaiting product photos", clientId: S, projectId: String(shelfProject._id), dueDate: d(3), status: "waiting" },
    { title: "Build product listing template", clientId: S, projectId: String(shelfProject._id), dueDate: d(9), status: "in_progress" },
    { title: "Homepage wireframes", clientId: S, projectId: String(shelfProject._id), status: "done" },
    { title: "Renew hosting plan", clientId: "internal", dueDate: d(12), priority: "low" },
  ];
  for (const t of tasks) {
    const { status, ...input } = t;
    const created = await createTask(owner, input);
    if (status) await setTaskCategory(owner, String(created._id), status as "waiting" | "in_progress" | "done");
  }
  await createRecurringTaskRule(owner, { title: "Weekly ads check-in", clientId: B, frequency: "weekly", interval: 1, startDate: d(1), leadDays: 3 });

  // KES invoice paid with withholding (95k cash + 5k WHT)
  const inv1 = await createDraftInvoice(owner, {
    kind: "one_off",
    clientId: B,
    issueDate: d(-40),
    dueDate: d(-26),
    currency: "KES",
    lineItems: [{ description: "Campaign strategy & setup", quantity: "1", unitPrice: "100000" }],
  });
  await issueInvoice(owner, String(inv1._id));
  const pay1 = await recordPayment(owner, { invoiceId: String(inv1._id), date: d(-28), method: "bank", reference: "DEMO-FT001", cashReceived: "95000", withholding: "5000" });
  const cert = await createCertificate(owner, { clientId: B, certificateNumber: "DEMO-WHT-0001", issueDate: d(-25), amount: "5000" });
  await linkCertificate(owner, String(pay1._id), String(cert._id));

  // Overdue, partly paid KES invoice
  const inv2 = await createDraftInvoice(owner, {
    kind: "retainer",
    clientId: B,
    issueDate: d(-30),
    dueDate: d(-16),
    currency: "KES",
    lineItems: [
      { description: "Social media management", quantity: "1", unitPrice: "60000" },
      { description: "Ad spend management (hours)", quantity: "4", unitPrice: "2500" },
    ],
  });
  await issueInvoice(owner, String(inv2._id));
  await recordPayment(owner, { invoiceId: String(inv2._id), date: d(-10), method: "mpesa", reference: "DEMOMPESA1", cashReceived: "30000" });

  // USD milestone invoice with a stored KES rate (fictional)
  const ms = sp.milestones[0];
  await setMilestoneStatus(owner, String(shelfProject._id), String(ms._id), "completed");
  const inv3 = await createInvoiceFromMilestone(owner, String(shelfProject._id), String(ms._id));
  await issueInvoice(owner, String(inv3._id), { fx: { rate: "129.00", rateDate: d(-8), source: "Demo rate (fictional)" } });

  // Retainer rule for next month
  await createRecurringInvoiceRule(owner, {
    clientId: B,
    name: "Monthly retainer",
    currency: "KES",
    description: "Social media retainer",
    amount: "70000",
    issueDay: 1,
    dueInDays: 14,
    startMonth: startOfMonth(addMonths(today, 1)).slice(0, 7),
  });

  // Expenses
  const expenses = [
    { date: d(-20), amount: "4500", vendor: "Demo Telco", category: "Internet & phone", paymentMethod: "M-Pesa", usage: "mixed", businessPercent: "60" },
    { date: d(-15), amount: "12000", vendor: "Demo Cloud Host", category: "Software & subscriptions", paymentMethod: "Card", usage: "business" },
    { date: d(-5), amount: "3200", vendor: "Demo Print Shop", category: "Client costs", paymentMethod: "Cash", usage: "business", reimbursable: "on", clientId: B },
  ];
  for (const e of expenses) await createExpense(owner, e);

  const ids = [inv1._id, inv2._id, inv3._id];
  await Invoice.updateMany({ _id: { $in: ids } }, { $set: { isDemo: true } });
  await Payment.updateMany({ ownerId: owner, invoiceId: { $in: ids } }, { $set: { isDemo: true } });
  await Expense.updateMany({ ownerId: owner, vendor: /^Demo / }, { $set: { isDemo: true } });
  console.log("✔ Demo data added for The Burns Brothers and Shelf to Self (fictional).");
}

withDb(async () => {
  const owner = await ownerId();
  if (process.argv.includes("--remove")) await remove(owner.id);
  else await seed(owner.id);
}).catch(fail);
