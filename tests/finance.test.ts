import { describe, expect, it } from "vitest";
import { createClient, createProject, addMilestone, setMilestoneStatus } from "@/services/clients";
import {
  createDraftInvoice,
  createInvoiceFromMilestone,
  deriveInvoiceFigures,
  getInvoiceWithFigures,
  issueInvoice,
  voidInvoice,
} from "@/services/invoices";
import { correctPayment, createCertificate, linkCertificate, recordPayment, reversePayment } from "@/services/payments";
import { createExpense, reviewExpenseTax, createSalary, createTransfer, invoiceReimbursables, correctFx, listExpenses } from "@/services/ledger";
import { createRecurringInvoiceRule, generateRecurringInvoices } from "@/services/recurring";
import { cashflow } from "@/services/insights";
import { createTask } from "@/services/tasks";
import { setTaskCategory } from "@/services/boards";
import { Invoice, Payment, Expense } from "@/models/finance";
import { AuditLog } from "@/models/system";
import { newOwner } from "./helpers";

async function issuedInvoice(owner: string, amount = "100000", currency: "KES" | "USD" = "KES") {
  const client = await createClient(owner, { name: "The Burns Brothers", currency });
  const draft = await createDraftInvoice(owner, {
    kind: "one_off",
    clientId: String(client._id),
    issueDate: "2026-11-01",
    dueDate: "2026-11-15",
    currency,
    lineItems: [{ description: "Campaign management", quantity: "1", unitPrice: amount }],
  });
  const inv = await issueInvoice(owner, String(draft._id));
  return { client, inv };
}

describe("invoices and payments", () => {
  it("milestone → draft invoice keeps the link; completing work leaves the issued invoice unpaid", async () => {
    const owner = newOwner();
    const client = await createClient(owner, { name: "Shelf to Self", paymentTermsDays: 14 });
    const project = await createProject(owner, { clientId: String(client._id), name: "Store relaunch", billingType: "milestone" });
    const p2 = await addMilestone(owner, String(project._id), { title: "Launch campaign", amount: "150000", billable: "on" });
    const ms = p2.milestones[0];
    const task = await createTask(owner, { title: "Launch ads", clientId: String(client._id), projectId: String(project._id) });

    await setMilestoneStatus(owner, String(project._id), String(ms._id), "completed");
    const draft = await createInvoiceFromMilestone(owner, String(project._id), String(ms._id));
    expect(draft.status).toBe("draft");
    expect(String(draft.milestoneId)).toBe(String(ms._id));
    expect(String(draft.projectId)).toBe(String(project._id));
    expect(draft.totalMinor).toBe(15_000_000);
    // second click refused (no duplicate drafts)
    await expect(createInvoiceFromMilestone(owner, String(project._id), String(ms._id))).rejects.toThrow(/already has an invoice/);

    const issued = await issueInvoice(owner, String(draft._id));
    expect(issued.number).toMatch(/^CD-2026-\d{4}$/);

    // Completing more work must not change the invoice's financial state.
    await setTaskCategory(owner, String(task._id), "done");
    await setMilestoneStatus(owner, String(project._id), String(ms._id), "completed");
    const { figures } = await getInvoiceWithFigures(owner, String(draft._id));
    expect(figures.state).toBe("unpaid");
    expect(figures.balanceMinor).toBe(15_000_000);
  });

  it("KSh 95,000 cash + KSh 5,000 withheld settles a KSh 100,000 invoice with figures kept distinct", async () => {
    const owner = newOwner();
    const { inv } = await issuedInvoice(owner);
    await recordPayment(owner, { invoiceId: String(inv._id), date: "2026-11-20", method: "bank", reference: "FT123", cashReceived: "95000", withholding: "5000" });
    const { figures } = await getInvoiceWithFigures(owner, String(inv._id));
    expect(figures.totalMinor).toBe(10_000_000);
    expect(figures.cashReceivedMinor).toBe(9_500_000);
    expect(figures.withholdingMinor).toBe(500_000);
    expect(figures.balanceMinor).toBe(0);
    expect(figures.state).toBe("paid");
    // cannot overpay
    await expect(recordPayment(owner, { invoiceId: String(inv._id), date: "2026-11-21", method: "mpesa", cashReceived: "1" })).rejects.toThrow(/balance/);
  });

  it("settles with multiple payments where only one carries withholding, then corrects an entry with an audit trail", async () => {
    const owner = newOwner();
    const { inv } = await issuedInvoice(owner);
    const id = String(inv._id);
    const p1 = await recordPayment(owner, { invoiceId: id, date: "2026-11-05", method: "mpesa", reference: "QK1", cashReceived: "30000" });
    let f = (await getInvoiceWithFigures(owner, id)).figures;
    expect(f.state).toBe("partially_paid");
    expect(f.balanceMinor).toBe(7_000_000);

    // Erroneous entry: 40,000 typed as 4,000 — then corrected.
    const wrong = await recordPayment(owner, { invoiceId: id, date: "2026-11-10", method: "bank", reference: "FT9", cashReceived: "4000" });
    const fixed = await correctPayment(owner, String(wrong._id), { date: "2026-11-10", method: "bank", reference: "FT9", cashReceived: "40000" }, "Typo in amount");
    expect(fixed.correctionOfId).toBeTruthy();
    const original = await Payment.findById(wrong._id).lean();
    expect(original!.status).toBe("reversed");
    expect(String(original!.replacedById)).toBe(String(fixed._id));
    const trail = await AuditLog.find({ ownerId: owner, entityId: String(wrong._id) }).sort({ at: 1, _id: 1 }).lean();
    expect(trail.map((a) => a.action)).toEqual(["create", "correct"]);

    // Final payment: KSh 25,000 cash + 5,000 withheld; fee 50 deducted on M-Pesa.
    await recordPayment(owner, { invoiceId: id, date: "2026-11-25", method: "mpesa", reference: "QK3", cashReceived: "24950", withholding: "5000", fee: "50", feeDeductedFromPayment: "on" });
    const res = await getInvoiceWithFigures(owner, id);
    f = res.figures;
    expect(f.cashReceivedMinor).toBe(3_000_000 + 4_000_000 + 2_495_000);
    expect(f.withholdingMinor).toBe(500_000);
    expect(f.feesDeductedMinor).toBe(5_000);
    expect(f.balanceMinor).toBe(0);
    expect(f.state).toBe("paid");
    expect(res.payments.filter((p) => p.status === "active")).toHaveLength(3);

    // Reversing a payment re-opens the balance.
    await reversePayment(owner, String(p1._id), "Bounced");
    f = (await getInvoiceWithFigures(owner, id)).figures;
    expect(f.balanceMinor).toBe(3_000_000);
    expect(f.state).toBe("partially_paid");
  });

  it("derives overdue from Nairobi today", () => {
    const f = deriveInvoiceFigures({ status: "issued", totalMinor: 100, dueDate: "2026-12-04" }, [], "2026-12-05");
    expect(f.overdue).toBe(true);
    expect(deriveInvoiceFigures({ status: "issued", totalMinor: 100, dueDate: "2026-12-05" }, [], "2026-12-05").overdue).toBe(false);
    expect(deriveInvoiceFigures({ status: "draft", totalMinor: 100, dueDate: "2026-01-01" }, [], "2026-12-05").state).toBe("draft");
  });

  it("issues unique sequential numbers even under concurrency", async () => {
    const owner = newOwner();
    const client = await createClient(owner, { name: "Seq" });
    const drafts = await Promise.all(
      Array.from({ length: 5 }, () =>
        createDraftInvoice(owner, { kind: "one_off", clientId: String(client._id), issueDate: "2026-12-01", dueDate: "2026-12-10", currency: "KES", lineItems: [{ description: "x", unitPrice: "10" }] }),
      ),
    );
    const issued = await Promise.all(drafts.map((d) => issueInvoice(owner, String(d._id)).catch(async () => issueInvoice(owner, String(d._id)))));
    const numbers = issued.map((i) => i.number).sort();
    expect(new Set(numbers).size).toBe(5);
    expect(numbers[0]).toBe("CD-2026-0001");
  });

  it("voiding requires reversing payments first and keeps the record", async () => {
    const owner = newOwner();
    const { inv } = await issuedInvoice(owner, "1000");
    const p = await recordPayment(owner, { invoiceId: String(inv._id), date: "2026-11-02", method: "bank", cashReceived: "500" });
    await expect(voidInvoice(owner, String(inv._id), "Wrong client")).rejects.toThrow(/Reverse/);
    await reversePayment(owner, String(p._id), "Refunded");
    const v = await voidInvoice(owner, String(inv._id), "Wrong client");
    expect(v.status).toBe("void");
    expect(await Invoice.countDocuments({ ownerId: owner })).toBe(1);
  });

  it("USD payments keep the original currency and the saved KES conversion stable", async () => {
    const owner = newOwner();
    const { inv } = await issuedInvoice(owner, "1000", "USD");
    await expect(recordPayment(owner, { invoiceId: String(inv._id), date: "2026-11-20", method: "bank", cashReceived: "400" })).rejects.toThrow(/exchange rate/);
    const p = await recordPayment(owner, {
      invoiceId: String(inv._id),
      date: "2026-11-20",
      method: "bank",
      cashReceived: "400",
      fx: { rate: "129.25", rateDate: "2026-11-20", source: "CBK indicative rate" },
    });
    expect(p.currency).toBe("USD");
    expect(p.cashReceivedMinor).toBe(40_000);
    expect(p.fx!.kesMinor).toBe(5_170_000);

    // A later payment at a different rate must not change the first one.
    await recordPayment(owner, { invoiceId: String(inv._id), date: "2026-11-28", method: "bank", cashReceived: "600", fx: { rate: "131.10", rateDate: "2026-11-28", source: "Bank statement" } });
    const again = await Payment.findById(p._id).lean();
    expect(again!.fx!.rate).toBe("129.25");
    expect(again!.fx!.kesMinor).toBe(5_170_000);
    const { figures } = await getInvoiceWithFigures(owner, String(inv._id));
    expect(figures.balanceMinor).toBe(0);

    // Only an explicit, audited correction changes it.
    const corrected = await correctFx(owner, "payment", String(p._id), { rate: "129.30", rateDate: "2026-11-20", source: "Bank advice" }, "Bank applied a different rate");
    expect(corrected.fx!.kesMinor).toBe(5_172_000);
    expect(await AuditLog.countDocuments({ ownerId: owner, entityId: String(p._id), action: "fx_correction" })).toBe(1);
  });

  it("recurring invoice drafts: one per billing period, never duplicated on retry", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "Retainer Co" });
    await createRecurringInvoiceRule(owner, { clientId: String(c._id), name: "Monthly retainer", currency: "KES", description: "Social media retainer", amount: "80000", issueDay: 1, dueInDays: 14, startMonth: "2026-10" });
    const r1 = await generateRecurringInvoices(owner, "2026-12-05");
    expect(r1.created).toBe(3);
    const r2 = await Promise.all([generateRecurringInvoices(owner, "2026-12-05"), generateRecurringInvoices(owner, "2026-12-05")]);
    expect(r2[0].created + r2[1].created).toBe(0);
    const drafts = await Invoice.find({ ownerId: owner }).sort({ issueDate: 1 }).lean();
    expect(drafts.map((d) => d.recurrence?.periodKey)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(drafts.every((d) => d.status === "draft" && d.kind === "retainer")).toBe(true);
  });

  it("twice-a-month contract (2nd and 15th): a USD draft appears on each issue day, never duplicated", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "US Contract Co", currency: "USD" });
    const rule = await createRecurringInvoiceRule(owner, {
      clientId: String(c._id), name: "Contract", currency: "USD", description: "Contract services",
      amount: "1500", schedule: "twice_monthly", issueDay: "15", secondIssueDay: "2", dueInDays: 0, startMonth: "2026-11",
    });
    expect([rule.issueDay, rule.secondIssueDay]).toEqual([2, 15]); // stored in order

    // On 1 Dec: both November drafts exist, nothing for December yet.
    expect((await generateRecurringInvoices(owner, "2026-12-01")).created).toBe(2);
    // On the 2nd the first December draft appears; on the 14th nothing new; on the 15th the second.
    expect((await generateRecurringInvoices(owner, "2026-12-02")).created).toBe(1);
    expect((await generateRecurringInvoices(owner, "2026-12-14")).created).toBe(0);
    const [a, b] = await Promise.all([generateRecurringInvoices(owner, "2026-12-15"), generateRecurringInvoices(owner, "2026-12-15")]);
    expect(a.created + b.created).toBe(1);

    const drafts = await Invoice.find({ ownerId: owner }).sort({ issueDate: 1 }).lean();
    expect(drafts.map((d) => d.issueDate)).toEqual(["2026-11-02", "2026-11-15", "2026-12-02", "2026-12-15"]);
    expect(drafts.every((d) => d.currency === "USD" && d.totalMinor === 150_000 && d.status === "draft")).toBe(true);
    expect(drafts[3].lineItems[0].description).toBe("Contract services — 2026-12 (2 of 2)");

    await expect(
      createRecurringInvoiceRule(owner, { clientId: String(c._id), name: "Bad", currency: "USD", description: "x", amount: "1", schedule: "twice_monthly", issueDay: "2", secondIssueDay: "2", startMonth: "2026-11" }),
    ).rejects.toThrow(/different/);
  });

  it("twice-a-month days are clamped to short months", async () => {
    const { invoiceOccurrences } = await import("@/services/recurring");
    expect(invoiceOccurrences("2027-02", 15, 31).map((o) => o.issueDate)).toEqual(["2027-02-15", "2027-02-28"]);
    expect(invoiceOccurrences("2027-02", 1, null)).toEqual([{ key: "2027-02", issueDate: "2027-02-01", suffix: "2027-02" }]);
  });
});

describe("expenses, salary and transfers", () => {
  it("mixed-use expense: business share calculated, tax treatment stays pending until reviewed", async () => {
    const owner = newOwner();
    const e = await createExpense(owner, { date: "2026-11-15", amount: "6000", vendor: "Safaricom", category: "Internet & phone", paymentMethod: "M-Pesa", usage: "mixed", businessPercent: "60", documentType: "receipt" });
    expect(e.businessShareMinor).toBe(360_000);
    expect(e.taxTreatment).toBe("needs_review");
    expect(e.document!.status).toBe("missing");

    // An uploaded/recorded eTIMS document alone does not approve the deduction.
    const withDoc = await createExpense(owner, { date: "2026-11-16", amount: "2500", vendor: "Canva", category: "Software & subscriptions", paymentMethod: "Card", usage: "business", documentType: "etims_invoice", documentReference: "KRA-ETIMS-001" });
    expect(withDoc.taxTreatment).toBe("needs_review");
    expect(withDoc.document!.status).toBe("reference_only");

    const reviewed = await reviewExpenseTax(owner, String(e._id), "confirmed_allowable", "Work share of phone bill");
    expect(reviewed.taxTreatment).toBe("confirmed_allowable");
    expect(reviewed.businessShareMinor).toBe(360_000);

    const personal = await createExpense(owner, { date: "2026-11-16", amount: "1000", vendor: "Java House", category: "Personal", paymentMethod: "Card", usage: "personal" });
    expect(personal.taxTreatment).toBe("excluded");
    await expect(reviewExpenseTax(owner, String(personal._id), "confirmed_allowable")).rejects.toThrow();
    await expect(createExpense(owner, { date: "2026-11-16", amount: "1000", vendor: "X", category: "Other", paymentMethod: "Card", usage: "mixed", businessPercent: "100" })).rejects.toThrow(/percentage/);

    const list = await listExpenses(owner, { review: "needs_review" });
    expect(list.items.map((x) => x.vendor)).toEqual(["Canva"]);
  });

  it("reimbursable expenses link to an invoice and are marked reimbursed when paid", async () => {
    const owner = newOwner();
    const c = await createClient(owner, { name: "Reimb" });
    const e = await createExpense(owner, { date: "2026-11-10", amount: "12000", vendor: "Meta Ads", category: "Advertising spend", paymentMethod: "Card", usage: "business", clientId: String(c._id), reimbursable: "on" });
    expect(e.reimbursement!.status).toBe("outstanding");
    const inv = await invoiceReimbursables(owner, String(c._id), [String(e._id)], "2026-11-30", "2026-11-15");
    expect((await Expense.findById(e._id).lean())!.reimbursement!.status).toBe("invoiced");
    await issueInvoice(owner, String(inv._id));
    await recordPayment(owner, { invoiceId: String(inv._id), date: "2026-11-20", method: "bank", cashReceived: "12000" });
    const after = await Expense.findById(e._id).lean();
    expect(after!.reimbursement!.status).toBe("reimbursed");
  });

  it("salary requires consistent payslip figures; transfers never count as income or expenses", async () => {
    const owner = newOwner();
    await expect(createSalary(owner, { employer: "Acme Ltd", periodMonth: "2026-11", payDate: "2026-11-28", gross: "120000", paye: "25000", otherDeductions: [{ label: "SHIF", amount: "3300" }], net: "90000" })).rejects.toThrow(/Net pay/);
    const s = await createSalary(owner, { employer: "Acme Ltd", periodMonth: "2026-11", payDate: "2026-11-28", gross: "120000", paye: "25000", otherDeductions: [{ label: "SHIF", amount: "3300" }], net: "91700" });
    expect(s.netMinor).toBe(9_170_000);
    await createTransfer(owner, { date: "2026-11-29", type: "own_accounts", fromAccount: "M-Pesa", toAccount: "Equity Bank", amount: "50000" });
    await createTransfer(owner, { date: "2026-11-29", type: "owner_draw", fromAccount: "Equity Bank", toAccount: "Personal", amount: "20000" });
    const cf = await cashflow(owner, 2026);
    const nov = cf.rows.find((r) => r.month === "2026-11")!;
    expect(nov.clientCash).toBe(0);
    expect(nov.businessExpenses).toBe(0);
    expect(nov.salaryNet).toBe(9_170_000);
    expect(nov.transfersOut).toBe(2_000_000);
  });
});

describe("withholding certificates", () => {
  it("links one certificate to a payment and refuses certificates from other clients", async () => {
    const owner = newOwner();
    const { client, inv } = await issuedInvoice(owner);
    const other = await createClient(owner, { name: "Other" });
    const p = await recordPayment(owner, { invoiceId: String(inv._id), date: "2026-11-20", method: "bank", cashReceived: "95000", withholding: "5000" });
    const cert = await createCertificate(owner, { clientId: String(client._id), certificateNumber: "WHT-0001", issueDate: "2026-11-30", amount: "5000" });
    const wrong = await createCertificate(owner, { clientId: String(other._id), certificateNumber: "WHT-0002", issueDate: "2026-11-30", amount: "5000" });
    await expect(createCertificate(owner, { clientId: String(client._id), certificateNumber: "WHT-0001", issueDate: "2026-11-30", amount: "1" })).rejects.toThrow(/already exists/);
    await expect(linkCertificate(owner, String(p._id), String(wrong._id))).rejects.toThrow(/another client/);
    const linked = await linkCertificate(owner, String(p._id), String(cert._id));
    expect(String(linked.withholding!.certificateId)).toBe(String(cert._id));
  });
});

describe("money received without a prior invoice", () => {
  it("records a USD payment and its paid invoice together, with no withholding, idempotently", async () => {
    const { recordPaymentReceived } = await import("@/services/payments");
    const owner = newOwner();
    const c = await createClient(owner, { name: "US Contract Co", currency: "USD" });
    const input = {
      clientId: String(c._id), date: "2026-12-02", currency: "USD", amount: "1500", description: "Contract services",
      method: "bank", reference: "WIRE-1", fx: { rate: "129.10", rateDate: "2026-12-02", source: "Bank statement" }, idempotencyKey: "k-1",
    };
    const r = await recordPaymentReceived(owner, input);
    expect(r.invoice!.status).toBe("issued");
    expect(r.invoice!.number).toMatch(/^CD-2026-\d{4}$/);
    expect(r.payment.withholdingMinor).toBe(0);
    expect(r.payment.fx!.kesMinor).toBe(19_365_000); // 1,500 × 129.10
    const { figures } = await getInvoiceWithFigures(owner, String(r.invoice!._id));
    expect(figures.state).toBe("paid");
    expect(figures.cashReceivedMinor).toBe(150_000);

    // Double submit: same key → same records, nothing new
    const again = await recordPaymentReceived(owner, input);
    expect(String(again.payment._id)).toBe(String(r.payment._id));
    expect(await Invoice.countDocuments({ ownerId: owner })).toBe(1);
    expect(await Payment.countDocuments({ ownerId: owner })).toBe(1);
  });

  it("saves nothing when the input is incomplete", async () => {
    const { recordPaymentReceived } = await import("@/services/payments");
    const owner = newOwner();
    const c = await createClient(owner, { name: "US Contract Co", currency: "USD" });
    await expect(recordPaymentReceived(owner, { clientId: String(c._id), date: "2026-12-15", currency: "USD", amount: "1500", description: "x", method: "bank" })).rejects.toThrow(/exchange rate/);
    await expect(recordPaymentReceived(newOwner(), { clientId: String(c._id), date: "2026-12-15", currency: "KES", amount: "1500", description: "x", method: "bank" })).rejects.toThrow(/not found/i);
    expect(await Invoice.countDocuments({ ownerId: owner })).toBe(0);
  });
});
