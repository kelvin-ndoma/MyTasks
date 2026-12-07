import "server-only";
import { endOfMonth, startOfMonth, todayInNairobi } from "@/lib/dates";
import { sumMinor } from "@/lib/money";
import { Expense, Invoice, Payment, SalaryRecord, Transfer, WithholdingCertificate } from "@/models/finance";
import { Client } from "@/models/work";
import { db } from "./base";
import { openInvoices } from "./invoices";
import { kesOf } from "./ledger";
import { taskAttentionCounts } from "./tasks";
import { computeTaxEstimate, trailingRevenueKes, upcomingObligations } from "./tax";
import { RULES_CATALOG } from "@/lib/tax/rules-catalog";

/** Everything the home dashboard needs, with KES figures kept distinct. */
export async function dashboardData(ownerId: string, today = todayInNairobi()) {
  await db();
  const mFrom = startOfMonth(today);
  const mTo = endOfMonth(today);
  const year = Number(today.slice(0, 4));

  const [tasks, open, monthPayments, monthExpenses, monthInvoices, obligations, estimate, clients, revenue] = await Promise.all([
    taskAttentionCounts(ownerId, today),
    openInvoices(ownerId, today),
    Payment.find({ ownerId, status: "active", date: { $gte: mFrom, $lte: mTo } }).lean(),
    Expense.find({ ownerId, status: "active", date: { $gte: mFrom, $lte: mTo }, usage: { $ne: "personal" } }).lean(),
    Invoice.find({ ownerId, status: "issued", issueDate: { $gte: mFrom, $lte: mTo } }).lean(),
    upcomingObligations(ownerId, today),
    computeTaxEstimate(ownerId, year, today),
    Client.find({ ownerId }).select({ name: 1 }).lean(),
    trailingRevenueKes(ownerId, today),
  ]);
  const clientName = new Map(clients.map((c) => [String(c._id), c.name]));

  const kesPayment = (p: (typeof monthPayments)[number], minor: number) => (p.currency === "KES" ? minor : p.fx ? kesOf(p, minor) ?? 0 : 0);
  const cashReceivedMinor = sumMinor(monthPayments.map((p) => kesPayment(p, p.cashReceivedMinor)));
  const withheldMonthMinor = sumMinor(monthPayments.map((p) => kesPayment(p, p.withholdingMinor)));
  const expensesPaidMinor = sumMinor(monthExpenses.map((e) => kesOf(e, e.amountMinor) ?? 0));
  const grossBilledMinor = sumMinor(monthInvoices.map((i) => (i.currency === "KES" ? i.totalMinor : (i.fx?.kesMinor ?? 0))));
  const usdUnconverted = monthInvoices.filter((i) => i.currency !== "KES" && !i.fx).length;

  const overdue = open.filter((r) => r.figures.overdue);
  const balanceKes = (r: (typeof open)[number]) => (r.invoice.currency === "KES" ? r.figures.balanceMinor : r.invoice.fx ? kesOf(r.invoice, r.figures.balanceMinor) ?? 0 : 0);
  const overdueBalanceMinor = sumMinor(overdue.map(balanceKes));
  const outstandingMinor = sumMinor(open.map(balanceKes));
  const foreignOpen = open.filter((r) => r.invoice.currency !== "KES");

  // Attention list
  const [missingCerts, missingDocs, unreviewed, receivedCerts] = await Promise.all([
    Payment.find({ ownerId, status: "active", withholdingMinor: { $gt: 0 }, "withholding.certificateId": null }).sort({ date: 1 }).limit(50).lean(),
    Expense.find({ ownerId, status: "active", usage: { $ne: "personal" }, "document.status": "missing" }).sort({ date: -1 }).limit(50).lean(),
    Expense.countDocuments({ ownerId, status: "active", taxTreatment: "needs_review" }),
    WithholdingCertificate.countDocuments({ ownerId, status: "received" }),
  ]);
  const reimbursables = await Expense.find({ ownerId, status: "active", "reimbursement.status": "outstanding" }).lean();
  const vatRule = RULES_CATALOG.find((r) => r.key === "ke.vat.registration")!;
  const vatPrompt = revenue.totalMinor >= (vatRule.params.thresholdMinor as number);

  return {
    today,
    tasks,
    money: {
      cashReceivedMinor,
      withheldMonthMinor,
      expensesPaidMinor,
      grossBilledMinor,
      usdUnconverted,
      overdueBalanceMinor,
      outstandingMinor,
      foreignOpenCount: foreignOpen.length,
      monthFrom: mFrom,
      monthTo: mTo,
    },
    tax: {
      state: estimate.state,
      disabledReason: estimate.disabledReason,
      liabilityMinor: estimate.lines?.liability.amountMinor ?? null,
      balanceMinor: estimate.lines?.balance.amountMinor ?? null,
      suggestedReserveMinor: estimate.reserve.suggestedReserveMinor,
      setAsideMinor: estimate.reserve.setAsideMinor,
      taxPaidMinor: estimate.reserve.taxPaidMinor,
      missingCount: estimate.missing.length,
      year,
    },
    attention: {
      overdueInvoices: overdue.map((r) => ({ ...r, clientName: clientName.get(String(r.invoice.clientId)) ?? "" })),
      missingCertificates: missingCerts.map((p) => ({ ...p, clientName: clientName.get(String(p.clientId)) ?? "" })),
      missingDocuments: missingDocs,
      unreviewedExpenses: unreviewed,
      certificatesToVerify: receivedCerts,
      obligations: obligations.due,
      unconfirmedObligations: obligations.unconfirmed,
      reimbursables: reimbursables.map((e) => ({ ...e, clientName: clientName.get(String(e.clientId)) ?? "" })),
      vatPrompt: vatPrompt ? { totalMinor: revenue.totalMinor } : null,
    },
  };
}

/** Monthly cash-flow summary in KES for a year, plus breakdowns. Transfers are excluded from income/expenses. */
export async function cashflow(ownerId: string, year: number) {
  await db();
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const [payments, expenses, salaries, transfers, clients] = await Promise.all([
    Payment.find({ ownerId, status: "active", date: { $gte: from, $lte: to } }).lean(),
    Expense.find({ ownerId, status: "active", date: { $gte: from, $lte: to } }).lean(),
    SalaryRecord.find({ ownerId, status: "active", payDate: { $gte: from, $lte: to } }).lean(),
    Transfer.find({ ownerId, status: "active", date: { $gte: from, $lte: to } }).lean(),
    Client.find({ ownerId }).select({ name: 1 }).lean(),
  ]);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const blank = () => ({ clientCash: 0, salaryNet: 0, businessExpenses: 0, personalExpenses: 0, transfersOut: 0, setAside: 0 });
  const byMonth = Object.fromEntries(months.map((m) => [m, blank()]));
  const kesP = (p: (typeof payments)[number], minor: number) => (p.currency === "KES" ? minor : kesOf(p, minor) ?? 0);
  for (const p of payments) byMonth[p.date.slice(0, 7)].clientCash += kesP(p, p.cashReceivedMinor);
  for (const s of salaries) byMonth[s.payDate.slice(0, 7)].salaryNet += kesOf(s, s.netMinor) ?? 0;
  for (const e of expenses) {
    const m = byMonth[e.date.slice(0, 7)];
    const total = kesOf(e, e.amountMinor) ?? 0;
    const biz = kesOf(e, e.businessShareMinor) ?? 0;
    m.businessExpenses += biz;
    m.personalExpenses += total - biz;
  }
  for (const t of transfers) {
    const m = byMonth[t.date.slice(0, 7)];
    const v = kesOf(t, t.amountMinor) ?? 0;
    if (t.type === "owner_draw") m.transfersOut += v;
    if (t.type === "tax_set_aside") m.setAside += v;
    if (t.type === "tax_set_aside_release") m.setAside -= v;
  }
  const rows = months.map((m) => ({
    month: m,
    ...byMonth[m],
    netBusinessCash: byMonth[m].clientCash - byMonth[m].businessExpenses,
  }));
  const names = new Map(clients.map((c) => [String(c._id), c.name]));
  const byClient = new Map<string, { name: string; cashMinor: number; withholdingMinor: number; expensesMinor: number }>();
  const ensure = (id: string) => {
    if (!byClient.has(id)) byClient.set(id, { name: names.get(id) ?? "Internal / none", cashMinor: 0, withholdingMinor: 0, expensesMinor: 0 });
    return byClient.get(id)!;
  };
  for (const p of payments) {
    const c = ensure(String(p.clientId));
    c.cashMinor += kesP(p, p.cashReceivedMinor);
    c.withholdingMinor += kesP(p, p.withholdingMinor);
  }
  for (const e of expenses.filter((e) => e.clientId)) ensure(String(e.clientId)).expensesMinor += kesOf(e, e.businessShareMinor) ?? 0;
  const byCategory = new Map<string, number>();
  for (const e of expenses) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + (kesOf(e, e.businessShareMinor) ?? 0));
  return {
    rows,
    byClient: [...byClient.values()].sort((a, b) => b.cashMinor - a.cashMinor),
    byCategory: [...byCategory.entries()].map(([category, minor]) => ({ category, minor })).sort((a, b) => b.minor - a.minor),
    transfers: transfers.length,
  };
}
