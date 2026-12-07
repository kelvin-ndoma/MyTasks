import { describe, expect, it } from "vitest";
import { applyBands, dedupeCredits, selectRule, type RuleRecord } from "@/lib/tax/engine";
import { RULES_CATALOG } from "@/lib/tax/rules-catalog";
import { createClient } from "@/services/clients";
import { createDraftInvoice, issueInvoice } from "@/services/invoices";
import { createCertificate, linkCertificate, recordPayment, setCertificateStatus } from "@/services/payments";
import { createExpense, reviewExpenseTax, createSalary, createTransfer } from "@/services/ledger";
import {
  computeTaxEstimate,
  confirmTaxProfile,
  ensureObligations,
  recordTaxPayment,
  saveTaxEstimate,
  saveTaxProfile,
  syncTaxRules,
  updateObligation,
} from "@/services/tax";
import { TaxEstimate, TaxRule } from "@/models/system";
import { newOwner } from "./helpers";

const rules = RULES_CATALOG as unknown as RuleRecord[];
const KES = (n: number) => n * 100;

const confirmedProfile = {
  profileType: "ke_resident_individual",
  incomeBasis: "cash",
  residentInKenya: "on",
  invoicesAsIndividual: "on",
  notRegisteredForTurnoverTax: "on",
  understandsEstimateOnly: "on",
};

describe("tax engine (pure)", () => {
  it("applies the verified resident bands exactly", () => {
    const bands = selectRule(rules, "ke.individual.rates", 2026);
    expect(bands.ok).toBe(true);
    const b = (bands as { rule: RuleRecord }).rule.params.bands as { size: number | null; rate: string }[];
    expect(applyBands(KES(288_000), b).totalMinor).toBe(KES(28_800));
    expect(applyBands(KES(388_000), b).totalMinor).toBe(KES(53_800));
    // 996,400: 28,800 + 25,000 + 608,400×30% = 236,320
    expect(applyBands(KES(996_400), b).totalMinor).toBe(KES(236_320));
    // Above 9.6M: 28,800 + 25,000 + 1,683,600 + 1,170,000 + 400,000×35% = 3,047,400
    expect(applyBands(KES(10_000_000), b).totalMinor).toBe(KES(3_047_400));
    expect(applyBands(0, b).totalMinor).toBe(0);
  });

  it("selects rule versions by year and refuses unverified or conflicting years", () => {
    const f2025 = selectRule(rules, "ke.individual.return_filing", 2025);
    expect(f2025.ok && f2025.rule.version).toBe(1);
    const f2026 = selectRule(rules, "ke.individual.return_filing", 2026);
    expect(f2026.ok).toBe(false);
    expect(!f2026.ok && f2026.reason).toBe("conflicting");
    expect(!f2026.ok && f2026.rule?.version).toBe(2);
    const r2027 = selectRule(rules, "ke.individual.rates", 2027);
    expect(!r2027.ok && r2027.reason).toBe("unverified");
    // Bands changed on 1 July 2023 → no rule covers the whole of 2023.
    expect(selectRule(rules, "ke.individual.rates", 2023).ok).toBe(false);
  });

  it("never counts the same credit twice", () => {
    const res = dedupeCredits([
      { key: "a", kind: "withholding", amountMinor: 500, sourceId: "p1", label: "" },
      { key: "b", kind: "withholding", amountMinor: 500, sourceId: "p1", label: "" },
      { key: "c", kind: "paye", amountMinor: 700, sourceId: "p1", label: "" },
    ]);
    expect(res.totalMinor).toBe(1200);
    expect(res.duplicates).toHaveLength(1);
  });
});

describe("tax estimate (records)", () => {
  it("is disabled until a Kenya-resident individual profile is confirmed, with an actionable state", async () => {
    const owner = newOwner();
    const none = await computeTaxEstimate(owner, 2026, "2026-12-05");
    expect(none.state).toBe("disabled");
    expect(none.missing[0].href).toContain("/tax/profile");

    await saveTaxProfile(owner, 2026, { ...confirmedProfile, notRegisteredForTurnoverTax: "" });
    await expect(confirmTaxProfile(owner, 2026)).rejects.toThrow(/Turnover Tax/);
    expect((await computeTaxEstimate(owner, 2026, "2026-12-05")).state).toBe("disabled");

    await saveTaxProfile(owner, 2026, { profileType: "ke_company" });
    await confirmTaxProfile(owner, 2026);
    const company = await computeTaxEstimate(owner, 2026, "2026-12-05");
    expect(company.state).toBe("disabled");
    expect(company.disabledReason).toMatch(/only available/);
  });

  it("uses the correct rule versions, applies only verified withholding once, and keeps reserve figures distinct", async () => {
    const owner = newOwner();
    await syncTaxRules();
    await saveTaxProfile(owner, 2026, confirmedProfile);
    await confirmTaxProfile(owner, 2026);

    const client = await createClient(owner, { name: "The Burns Brothers" });
    const mk = async (amount: string, issue: string) => {
      const d = await createDraftInvoice(owner, { kind: "retainer", clientId: String(client._id), issueDate: issue, dueDate: issue, currency: "KES", lineItems: [{ description: "Retainer", unitPrice: amount }] });
      return issueInvoice(owner, String(d._id));
    };
    const inv1 = await mk("500000", "2026-03-01");
    const inv2 = await mk("500000", "2026-04-01");
    const p1 = await recordPayment(owner, { invoiceId: String(inv1._id), date: "2026-03-10", method: "bank", cashReceived: "475000", withholding: "25000" });
    const p2 = await recordPayment(owner, { invoiceId: String(inv2._id), date: "2026-04-10", method: "bank", cashReceived: "475000", withholding: "25000" });
    // One certificate covers both payments' withholding — must still count each payment once.
    const cert = await createCertificate(owner, { clientId: String(client._id), certificateNumber: "WHT-26-01", issueDate: "2026-04-30", amount: "50000" });
    await linkCertificate(owner, String(p1._id), String(cert._id));
    await linkCertificate(owner, String(p2._id), String(cert._id));

    const exp = await createExpense(owner, { date: "2026-05-01", amount: "6000", vendor: "Safaricom", category: "Internet & phone", paymentMethod: "M-Pesa", usage: "mixed", businessPercent: "60" });

    // Certificate received but not verified → not applied; expense pending → incomplete.
    let est = await computeTaxEstimate(owner, 2026, "2026-12-05");
    expect(est.state).toBe("incomplete");
    expect(est.lines!.contractorIncome.amountMinor).toBe(KES(1_000_000));
    expect(est.lines!.allowableExpenses.amountMinor).toBe(0);
    expect(est.lines!.withholdingVerified.amountMinor).toBe(0);
    expect(est.pendingCredits.withholdingCertificateReceived.amountMinor).toBe(KES(50_000));
    expect(est.missing.map((m) => m.key)).toEqual(expect.arrayContaining(["expense_review", "wht_verify"]));

    await reviewExpenseTax(owner, String(exp._id), "confirmed_allowable");
    await setCertificateStatus(owner, String(cert._id), "verified");
    await recordTaxPayment(owner, { year: 2026, date: "2026-06-20", kind: "installment", amount: "20000", reference: "PRN-1" });
    await createTransfer(owner, { date: "2026-06-01", type: "tax_set_aside", fromAccount: "Equity", toAccount: "Tax savings", amount: "60000" });

    est = await computeTaxEstimate(owner, 2026, "2026-12-05");
    const L = est.lines!;
    // taxable = 1,000,000 − 3,600 = 996,400 → bands 236,320 − relief 28,800 = 207,520
    expect(L.taxableIncome.amountMinor).toBe(KES(996_400));
    expect(L.grossTax.amountMinor).toBe(KES(236_320));
    expect(L.personalRelief.amountMinor).toBe(KES(28_800));
    expect(L.liability.amountMinor).toBe(KES(207_520));
    expect(L.withholdingVerified.amountMinor).toBe(KES(50_000)); // 2 × 25,000, not double-counted
    expect(L.withholdingVerified.sources).toHaveLength(2);
    expect(L.installmentsPaid.amountMinor).toBe(KES(20_000));
    expect(L.balance.amountMinor).toBe(KES(207_520 - 50_000 - 20_000));
    expect(est.duplicatesIgnored).toBe(0);
    // Distinct reserve figures
    expect(est.reserve.setAsideMinor).toBe(KES(60_000));
    expect(est.reserve.taxPaidMinor).toBe(KES(20_000));
    expect(est.reserve.suggestedReserveMinor).toBe(KES(137_520 - 60_000));
    // eTIMS rule (2026): confirmed expense without an eTIMS invoice is flagged, but not blocking.
    expect(est.missing.find((m) => m.key === "etims_support")?.blocking).toBe(false);
    expect(est.state).toBe("complete");
    expect(est.rulesUsed.map((r) => `${r.key}@${r.version}`)).toEqual(
      expect.arrayContaining(["ke.individual.rates@1", "ke.individual.personal_relief@1", "ke.credits.withholding@1"]),
    );

    // Saved estimates keep their rule snapshot.
    const saved = await saveTaxEstimate(owner, 2026, "Dec check");
    const snap = (saved.rulesUsed as { key: string; version: number; params: unknown }[]).find((r) => r.key === "ke.individual.rates")!;
    expect(snap.version).toBe(1);
    expect(snap.params).toBeTruthy();
    expect(await TaxEstimate.countDocuments({ ownerId: owner })).toBe(1);
  });

  it("credits PAYE from salary records once and reports a missing rule for an unverified year", async () => {
    const owner = newOwner();
    await saveTaxProfile(owner, 2026, confirmedProfile);
    await confirmTaxProfile(owner, 2026);
    await createSalary(owner, { employer: "Acme", periodMonth: "2026-01", payDate: "2026-01-28", gross: "100000", paye: "20000", net: "80000" });
    const est = await computeTaxEstimate(owner, 2026, "2026-12-05");
    expect(est.lines!.employmentIncome.amountMinor).toBe(KES(100_000));
    expect(est.lines!.payeCredit.amountMinor).toBe(KES(20_000));

    await saveTaxProfile(owner, 2027, confirmedProfile);
    await confirmTaxProfile(owner, 2027);
    const future = await computeTaxEstimate(owner, 2027, "2027-02-01");
    expect(future.state).toBe("incomplete");
    expect(future.lines!.liability.amountMinor).toBeNull();
    const ruleGap = future.missing.find((m) => m.key === "rule:ke.individual.rates")!;
    expect(ruleGap.blocking).toBe(true);
    expect(ruleGap.href).toBe("/tax/rules");
  });

  it("creates obligations from verified rules and leaves the unconfirmed 2026 filing date blank", async () => {
    const owner = newOwner();
    const o2026 = await ensureObligations(owner, 2026);
    const filing = o2026.find((o) => o.slot === "filing")!;
    expect(filing.dueDate).toBeNull();
    expect(filing.status).toBe("needs_confirmation");
    expect(o2026.find((o) => o.slot === "installment-1")!.dueDate).toBe("2026-04-20");
    expect(o2026.find((o) => o.slot === "installment-4")!.dueDate).toBe("2026-12-20");
    expect(o2026.find((o) => o.slot === "balance")!.dueDate).toBe("2027-04-30");
    // idempotent
    expect(await ensureObligations(owner, 2026)).toHaveLength(o2026.length);
    const o2025 = await ensureObligations(owner, 2025);
    expect(o2025.find((o) => o.slot === "filing")!.dueDate).toBe("2026-06-30");

    // Marking paid/filed requires a reference.
    await expect(updateObligation(owner, String(filing._id), { status: "filed" })).rejects.toThrow(/reference/);
    const set = await updateObligation(owner, String(filing._id), { dueDate: "2027-04-30" });
    expect(set.status).toBe("upcoming");
  });

  it("rule versions are immutable once saved", async () => {
    await syncTaxRules();
    await TaxRule.updateOne({ key: "ke.vat.registration", version: 1 }, { $set: { checksum: "tampered" } });
    await expect(syncTaxRules()).rejects.toThrow(/Publish a new version/);
    await TaxRule.deleteOne({ key: "ke.vat.registration", version: 1 });
    await syncTaxRules();
  });
});

describe("deadlines", () => {
  it("turns all four installment reminders on and off together, and lists open deadlines soonest first", async () => {
    const { setInstallmentsEnabled, openObligations } = await import("@/services/tax");
    const owner = newOwner();
    const before = await openObligations(owner, 2026);
    expect(before.some((o) => o.kind === "installment")).toBe(false); // off by default
    await setInstallmentsEnabled(owner, 2026, true);
    const after = await openObligations(owner, 2026);
    expect(after.filter((o) => o.kind === "installment").map((o) => o.dueDate)).toEqual(["2026-04-20", "2026-06-20", "2026-09-20", "2026-12-20"]);
    expect(after.at(-1)!.dueDate ?? null).toBeNull(); // unconfirmed filing date sorts last
    await setInstallmentsEnabled(owner, 2026, false);
    expect((await openObligations(owner, 2026)).some((o) => o.kind === "installment")).toBe(false);
  });
});
