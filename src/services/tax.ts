import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { todayInNairobi } from "@/lib/dates";
import { convertMinor, parseMoney, sumMinor } from "@/lib/money";
import { RULES_CATALOG } from "@/lib/tax/rules-catalog";
import { applyBands, dedupeCredits, dueDateFor, selectRule, type Band, type CreditItem, type RuleRecord } from "@/lib/tax/engine";
import {
  ApplicabilityItem,
  APPLICABILITY_STATUSES,
  OBLIGATION_STATUSES,
  TAX_PROFILE_TYPES,
  TaxEstimate,
  TaxObligation,
  TaxPayment,
  TaxProfile,
  TaxRule,
} from "@/models/system";
import { Expense, Invoice, OtherIncome, Payment, SalaryRecord, WithholdingCertificate } from "@/models/finance";
import { Client } from "@/models/work";
import { AppError, audit, db, parse, toId } from "./base";
import { kesOf, taxSetAsideBalance } from "./ledger";

// ---------------------------------------------------------------- Rules

function checksum(r: (typeof RULES_CATALOG)[number]) {
  return createHash("sha256")
    .update(JSON.stringify([r.key, r.version, r.effectiveFrom, r.effectiveTo, r.status, r.verifiedForYears, r.params]))
    .digest("hex");
}

/**
 * Insert catalog rules that are not in the database yet. Existing versions
 * are immutable: if the catalog changed a published version, fail loudly.
 */
export async function syncTaxRules() {
  await db();
  let inserted = 0;
  for (const r of RULES_CATALOG) {
    const sum = checksum(r);
    const existing = await TaxRule.findOne({ key: r.key, version: r.version }).lean();
    if (existing) {
      if (existing.checksum !== sum) {
        throw new Error(`Tax rule ${r.key} v${r.version} differs from the saved version. Publish a new version instead of editing.`);
      }
      continue;
    }
    await TaxRule.create({ ...r, checksum: sum });
    inserted++;
  }
  return { inserted };
}

export async function listTaxRules(): Promise<RuleRecord[]> {
  await db();
  let rules = await TaxRule.find({}).sort({ key: 1, version: -1 }).lean();
  if (!rules.length) {
    await syncTaxRules();
    rules = await TaxRule.find({}).sort({ key: 1, version: -1 }).lean();
  }
  return rules as unknown as RuleRecord[];
}

// ---------------------------------------------------------------- Profile

const bool = z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean());

export const taxProfileInput = z.object({
  profileType: z.enum(TAX_PROFILE_TYPES),
  incomeBasis: z.enum(["cash", "accrual"]).optional().nullable(),
  kraPin: z.string().trim().max(20).optional(),
  residentInKenya: bool.default(false),
  invoicesAsIndividual: bool.default(false),
  notRegisteredForTurnoverTax: bool.default(false),
  understandsEstimateOnly: bool.default(false),
  notes: z.string().max(2000).optional(),
});

export async function getTaxProfile(ownerId: string, year: number) {
  await db();
  return TaxProfile.findOne({ ownerId, year }).lean();
}

/** Save the profile as a draft. Any change un-confirms it. */
export async function saveTaxProfile(ownerId: string, year: number, input: unknown) {
  const d = parse(taxProfileInput, input);
  await db();
  const before = await TaxProfile.findOne({ ownerId, year }).lean();
  const after = await TaxProfile.findOneAndUpdate(
    { ownerId, year },
    {
      $set: {
        profileType: d.profileType,
        incomeBasis: d.incomeBasis ?? null,
        kraPin: d.kraPin,
        notes: d.notes,
        confirmations: {
          residentInKenya: d.residentInKenya,
          invoicesAsIndividual: d.invoicesAsIndividual,
          notRegisteredForTurnoverTax: d.notRegisteredForTurnoverTax,
          understandsEstimateOnly: d.understandsEstimateOnly,
        },
        status: "draft",
        confirmedAt: null,
      },
    },
    { upsert: true, returnDocument: "after" },
  ).lean();
  await audit(ownerId, "tax_profile", String(after!._id), "save", { before, after });
  return after!;
}

/** Confirmation needed before automated estimates switch on. */
export async function confirmTaxProfile(ownerId: string, year: number) {
  await db();
  const p = await TaxProfile.findOne({ ownerId, year });
  if (!p) throw new AppError("Save your tax profile first");
  if (p.profileType === "ke_resident_individual") {
    const c = p.confirmations!;
    const missing = [
      !c.residentInKenya && "Kenya residence",
      !c.invoicesAsIndividual && "invoicing as an individual",
      !c.notRegisteredForTurnoverTax && "not filing under Turnover Tax",
      !c.understandsEstimateOnly && "estimate-only acknowledgement",
    ].filter(Boolean);
    if (missing.length) throw new AppError(`Confirm: ${missing.join(", ")}`);
    if (!p.incomeBasis) throw new AppError("Choose how contractor income is recognised (cash or accrual)");
  }
  p.status = "confirmed";
  p.confirmedAt = new Date();
  await p.save();
  await audit(ownerId, "tax_profile", p._id, "confirm", { summary: `${p.profileType} ${year}` });
  return p.toObject();
}

// ---------------------------------------------------------------- Estimate

export type SourceRef = { type: string; id: string; label: string; amountMinor: number; href?: string };
export type EstimateLine = { key: string; label: string; amountMinor: number | null; sources: SourceRef[]; ruleKeys?: string[]; note?: string };
export type MissingItem = { key: string; message: string; href: string; count?: number; blocking: boolean };

export type EstimateResult = {
  year: number;
  asOf: string;
  state: "complete" | "incomplete" | "disabled";
  disabledReason?: string;
  profileType: string | null;
  incomeBasis: string | null;
  lines: {
    contractorIncome: EstimateLine;
    otherIncome: EstimateLine;
    employmentIncome: EstimateLine;
    grossIncome: EstimateLine;
    allowableExpenses: EstimateLine;
    taxableIncome: EstimateLine;
    grossTax: EstimateLine;
    personalRelief: EstimateLine;
    liability: EstimateLine;
    payeCredit: EstimateLine;
    withholdingVerified: EstimateLine;
    installmentsPaid: EstimateLine;
    otherTaxPayments: EstimateLine;
    totalCredits: EstimateLine;
    balance: EstimateLine;
  } | null;
  bandLines: ReturnType<typeof applyBands>["lines"];
  /** Not applied to the balance — shown for transparency. */
  pendingCredits: { withholdingCertificateReceived: EstimateLine; withholdingNoCertificate: EstimateLine };
  installment: null | {
    thresholdMinor: number;
    currentYearBasisEachMinor: number;
    priorYearBasisEachMinor: number | null;
    note: string;
  };
  reserve: { setAsideMinor: number; taxPaidMinor: number; suggestedReserveMinor: number | null };
  missing: MissingItem[];
  warnings: string[];
  rulesUsed: { key: string; version: number; title: string; status: string; verifiedOn: string | null; sources: { title?: string | null; url?: string | null }[] }[];
  duplicatesIgnored: number;
};

const emptyLine = (key: string, label: string): EstimateLine => ({ key, label, amountMinor: 0, sources: [] });

export async function computeTaxEstimate(ownerId: string, year: number, asOf = todayInNairobi()): Promise<EstimateResult> {
  await db();
  const from = `${year}-01-01`;
  const to = asOf < `${year}-12-31` ? asOf : `${year}-12-31`;
  const profile = await TaxProfile.findOne({ ownerId, year }).lean();
  const rules = await listTaxRules();
  const missing: MissingItem[] = [];
  const warnings: string[] = [];
  const setAsideMinor = await taxSetAsideBalance(ownerId, year);
  const taxPayments = await TaxPayment.find({ ownerId, year, status: "active" }).lean();
  const taxPaidMinor = sumMinor(taxPayments.map((t) => t.amountMinor));

  const base: EstimateResult = {
    year,
    asOf: to,
    state: "disabled",
    profileType: profile?.profileType ?? null,
    incomeBasis: profile?.incomeBasis ?? null,
    lines: null,
    bandLines: [],
    pendingCredits: {
      withholdingCertificateReceived: emptyLine("wht_received", "Withholding — certificate received, not yet verified"),
      withholdingNoCertificate: emptyLine("wht_pending", "Withholding deducted — no certificate yet"),
    },
    installment: null,
    reserve: { setAsideMinor, taxPaidMinor, suggestedReserveMinor: null },
    missing,
    warnings,
    rulesUsed: [],
    duplicatesIgnored: 0,
  };

  if (!profile) {
    missing.push({ key: "profile", message: `Set up and confirm your ${year} tax profile to enable estimates.`, href: `/tax/profile?year=${year}`, blocking: true });
    return { ...base, disabledReason: "No tax profile for this year." };
  }
  if (profile.profileType !== "ke_resident_individual") {
    return {
      ...base,
      disabledReason:
        "Automated estimates are only available for a confirmed Kenya-resident individual profile. Your income, expenses and credits are still tracked in the ledger and year-end report.",
    };
  }
  if (profile.status !== "confirmed") {
    missing.push({ key: "profile", message: `Confirm your ${year} tax profile to enable estimates.`, href: `/tax/profile?year=${year}`, blocking: true });
    return { ...base, disabledReason: "Tax profile not confirmed." };
  }

  // Rules
  const needed = ["ke.individual.rates", "ke.individual.personal_relief", "ke.credits.paye", "ke.credits.withholding"] as const;
  const sel = Object.fromEntries(needed.map((k) => [k, selectRule(rules, k, year)])) as Record<(typeof needed)[number], ReturnType<typeof selectRule>>;
  for (const k of needed) {
    const s = sel[k];
    if (s.ok) {
      base.rulesUsed.push({ key: s.rule.key, version: s.rule.version, title: s.rule.title, status: String(s.rule.status), verifiedOn: s.rule.verifiedOn ?? null, sources: s.rule.sources });
    } else {
      missing.push({ key: `rule:${k}`, message: `${s.message} The calculation stays disabled until a verified rule version is added.`, href: "/tax/rules", blocking: true });
    }
  }
  const installmentSel = selectRule(rules, "ke.individual.installment_tax", year);
  const etimsSel = selectRule(rules, "ke.etims.expense_support", year);
  if (etimsSel.ok) base.rulesUsed.push({ key: etimsSel.rule.key, version: etimsSel.rule.version, title: etimsSel.rule.title, status: String(etimsSel.rule.status), verifiedOn: etimsSel.rule.verifiedOn ?? null, sources: etimsSel.rule.sources });

  // --- Contractor income
  const contractorSources: SourceRef[] = [];
  const clients = new Map((await Client.find({ ownerId }).select({ name: 1 }).lean()).map((c) => [String(c._id), c.name]));
  if (profile.incomeBasis === "cash") {
    const payments = await Payment.find({ ownerId, status: "active", date: { $gte: from, $lte: to } }).lean();
    for (const p of payments) {
      const kes = kesOf(p, p.settlementMinor);
      if (kes === null) {
        missing.push({ key: `fx:payment:${p._id}`, message: `A ${p.currency} payment on ${p.date} has no saved KES conversion.`, href: `/invoices/${p.invoiceId}`, blocking: true });
        continue;
      }
      contractorSources.push({ type: "payment", id: String(p._id), label: `${clients.get(String(p.clientId)) ?? "Client"} · ${p.date}`, amountMinor: kes, href: `/invoices/${p.invoiceId}` });
    }
  } else {
    const invoices = await Invoice.find({ ownerId, status: "issued", issueDate: { $gte: from, $lte: to } }).lean();
    for (const i of invoices) {
      const kes = i.currency === "KES" ? i.totalMinor : (i.fx?.kesMinor ?? null);
      if (kes === null) {
        missing.push({ key: `fx:invoice:${i._id}`, message: `${i.currency} invoice ${i.number} has no saved KES conversion at issue (needed on the accrual basis).`, href: `/invoices/${i._id}`, blocking: true });
        continue;
      }
      contractorSources.push({ type: "invoice", id: String(i._id), label: `${i.number} · ${clients.get(String(i.clientId)) ?? ""}`, amountMinor: kes, href: `/invoices/${i._id}` });
    }
  }
  const contractorIncome: EstimateLine = {
    key: "contractor",
    label: `Contractor income (${profile.incomeBasis === "cash" ? "received, incl. withholding" : "invoiced"})`,
    amountMinor: sumMinor(contractorSources.map((s) => s.amountMinor)),
    sources: contractorSources,
  };

  // --- Other income
  const others = await OtherIncome.find({ ownerId, status: "active", date: { $gte: from, $lte: to } }).lean();
  const otherSources: SourceRef[] = [];
  const otherReview = others.filter((o) => o.taxTreatment === "needs_review");
  if (otherReview.length) missing.push({ key: "other_income_review", message: `${otherReview.length} other-income record(s) need a tax decision.`, href: "/income", count: otherReview.length, blocking: true });
  for (const o of others.filter((o) => o.taxTreatment === "included")) {
    const kes = kesOf(o, o.amountMinor);
    if (kes === null) continue;
    otherSources.push({ type: "other_income", id: String(o._id), label: `${o.source} · ${o.date}`, amountMinor: kes, href: "/income" });
  }
  const otherIncome: EstimateLine = { key: "other", label: "Other income included", amountMinor: sumMinor(otherSources.map((s) => s.amountMinor)), sources: otherSources };

  // --- Employment
  const salaries = await SalaryRecord.find({ ownerId, status: "active", payDate: { $gte: from, $lte: to } }).lean();
  const salarySources: SourceRef[] = [];
  const payeItems: CreditItem[] = [];
  for (const s of salaries) {
    const gross = kesOf(s, s.grossMinor);
    const paye = kesOf(s, s.payeMinor);
    if (gross === null || paye === null) {
      missing.push({ key: `fx:salary:${s._id}`, message: `Salary for ${s.periodMonth} has no KES conversion.`, href: "/salary", blocking: true });
      continue;
    }
    salarySources.push({ type: "salary", id: String(s._id), label: `${s.employer} · ${s.periodMonth}`, amountMinor: gross, href: "/salary" });
    if (paye > 0) payeItems.push({ key: `paye:${s._id}`, kind: "paye", amountMinor: paye, sourceId: String(s._id), label: `${s.employer} · ${s.periodMonth}` });
  }
  const employmentIncome: EstimateLine = { key: "employment", label: "Employment income (gross salary)", amountMinor: sumMinor(salarySources.map((s) => s.amountMinor)), sources: salarySources };

  // --- Expenses
  const expenses = await Expense.find({ ownerId, status: "active", date: { $gte: from, $lte: to }, usage: { $ne: "personal" } }).lean();
  const expSources: SourceRef[] = [];
  const toReview = expenses.filter((e) => e.taxTreatment === "needs_review");
  if (toReview.length) missing.push({ key: "expense_review", message: `${toReview.length} expense(s) still need a tax review; they are not deducted.`, href: "/expenses?review=needs_review", count: toReview.length, blocking: true });
  let noEtims = 0;
  for (const e of expenses.filter((e) => e.taxTreatment === "confirmed_allowable")) {
    const kes = kesOf(e, e.businessShareMinor);
    if (kes === null) continue;
    if (etimsSel.ok && e.document?.type !== "etims_invoice") noEtims++;
    expSources.push({ type: "expense", id: String(e._id), label: `${e.vendor} · ${e.date}${e.usage === "mixed" ? ` (${e.businessPercent}% business)` : ""}`, amountMinor: kes, href: `/expenses/${e._id}` });
  }
  if (noEtims) {
    missing.push({ key: "etims_support", message: `${noEtims} confirmed expense(s) have no eTIMS invoice recorded. From the 2026 year of income KRA requires valid electronic tax invoices for declared expenses (subject to listed exclusions).`, href: "/expenses?review=confirmed_allowable", count: noEtims, blocking: false });
  }
  const allowableExpenses: EstimateLine = { key: "expenses", label: "Confirmed allowable business expenses (business share)", amountMinor: sumMinor(expSources.map((s) => s.amountMinor)), sources: expSources };

  // --- Withholding credits
  const whtPayments = await Payment.find({ ownerId, status: "active", withholdingMinor: { $gt: 0 }, date: { $gte: from, $lte: to } }).lean();
  const certs = new Map((await WithholdingCertificate.find({ ownerId }).lean()).map((c) => [String(c._id), c]));
  const verifiedItems: CreditItem[] = [];
  const receivedSources: SourceRef[] = [];
  const pendingSources: SourceRef[] = [];
  for (const p of whtPayments) {
    const kes = p.currency === "KES" ? p.withholdingMinor : p.fx ? convertMinor(p.withholdingMinor, p.fx.rate) : null;
    if (kes === null) continue;
    const cert = p.withholding?.certificateId ? certs.get(String(p.withholding.certificateId)) : undefined;
    const ref = { type: "payment", id: String(p._id), label: `${clients.get(String(p.clientId)) ?? ""} · ${p.date}${cert ? ` · cert ${cert.certificateNumber}` : ""}`, amountMinor: kes, href: `/invoices/${p.invoiceId}` };
    if (cert?.status === "verified") verifiedItems.push({ key: `wht:${p._id}`, kind: "withholding", amountMinor: kes, sourceId: String(p._id), label: ref.label });
    else if (cert) receivedSources.push(ref);
    else pendingSources.push(ref);
  }
  if (pendingSources.length) missing.push({ key: "wht_certificates", message: `${pendingSources.length} payment(s) had tax withheld but no certificate is linked. These credits are not applied.`, href: "/tax/withholding", count: pendingSources.length, blocking: false });
  if (receivedSources.length) missing.push({ key: "wht_verify", message: `${receivedSources.length} withholding credit(s) have a certificate that is not yet verified on iTax. They are not applied.`, href: "/tax/withholding", count: receivedSources.length, blocking: false });
  base.pendingCredits.withholdingCertificateReceived.amountMinor = sumMinor(receivedSources.map((s) => s.amountMinor));
  base.pendingCredits.withholdingCertificateReceived.sources = receivedSources;
  base.pendingCredits.withholdingNoCertificate.amountMinor = sumMinor(pendingSources.map((s) => s.amountMinor));
  base.pendingCredits.withholdingNoCertificate.sources = pendingSources;

  // --- Tax payments
  const instItems: CreditItem[] = taxPayments.filter((t) => t.kind === "installment").map((t) => ({ key: `inst:${t._id}`, kind: "installment", amountMinor: t.amountMinor, sourceId: String(t._id), label: `${t.date} · ${t.reference}` }));
  const otherPayItems: CreditItem[] = taxPayments.filter((t) => t.kind !== "installment").map((t) => ({ key: `taxpay:${t._id}`, kind: "tax_payment", amountMinor: t.amountMinor, sourceId: String(t._id), label: `${t.date} · ${t.reference}` }));

  if (!profile.incomeBasis) missing.push({ key: "income_basis", message: "Choose cash or accrual income recognition in the tax profile.", href: `/tax/profile?year=${year}`, blocking: true });

  const ratesOk = sel["ke.individual.rates"].ok && sel["ke.individual.personal_relief"].ok;
  const gross = sumMinor([contractorIncome.amountMinor ?? 0, otherIncome.amountMinor ?? 0, employmentIncome.amountMinor ?? 0]);
  const taxable = Math.max(0, gross - (allowableExpenses.amountMinor ?? 0));

  let grossTaxMinor: number | null = null;
  let reliefMinor: number | null = null;
  let liabilityMinor: number | null = null;
  if (ratesOk) {
    const rates = (sel["ke.individual.rates"] as { rule: RuleRecord }).rule;
    const relief = (sel["ke.individual.personal_relief"] as { rule: RuleRecord }).rule;
    const bands = applyBands(taxable, rates.params.bands as Band[]);
    base.bandLines = bands.lines;
    grossTaxMinor = bands.totalMinor;
    reliefMinor = Math.min(grossTaxMinor, relief.params.annualMinor as number);
    liabilityMinor = grossTaxMinor - reliefMinor;
  }

  const creditInputs: CreditItem[] = [
    ...(sel["ke.credits.paye"].ok ? payeItems : []),
    ...(sel["ke.credits.withholding"].ok ? verifiedItems : []),
    ...instItems,
    ...otherPayItems,
  ];
  const credits = dedupeCredits(creditInputs);
  base.duplicatesIgnored = credits.duplicates.length;
  const sumKind = (k: CreditItem["kind"]) => sumMinor(credits.unique.filter((c) => c.kind === k).map((c) => c.amountMinor));
  const refs = (k: CreditItem["kind"], type: string, href: string): SourceRef[] =>
    credits.unique.filter((c) => c.kind === k).map((c) => ({ type, id: c.sourceId, label: c.label, amountMinor: c.amountMinor, href }));

  const balanceMinor = liabilityMinor === null ? null : liabilityMinor - credits.totalMinor;

  const lines: NonNullable<EstimateResult["lines"]> = {
    contractorIncome,
    otherIncome,
    employmentIncome,
    grossIncome: { key: "gross", label: "Gross income", amountMinor: gross, sources: [] },
    allowableExpenses,
    taxableIncome: { key: "taxable", label: "Estimated taxable income", amountMinor: taxable, sources: [] },
    grossTax: { key: "gross_tax", label: "Tax on taxable income (bands)", amountMinor: grossTaxMinor, sources: [], ruleKeys: ["ke.individual.rates"] },
    personalRelief: { key: "relief", label: "Less personal relief", amountMinor: reliefMinor, sources: [], ruleKeys: ["ke.individual.personal_relief"] },
    liability: { key: "liability", label: "Estimated liability", amountMinor: liabilityMinor, sources: [] },
    payeCredit: { key: "paye", label: "PAYE deducted", amountMinor: sumKind("paye"), sources: refs("paye", "salary", "/salary"), ruleKeys: ["ke.credits.paye"] },
    withholdingVerified: { key: "wht", label: "Withholding tax (verified certificates)", amountMinor: sumKind("withholding"), sources: refs("withholding", "payment", "/tax/withholding"), ruleKeys: ["ke.credits.withholding"] },
    installmentsPaid: { key: "installments", label: "Installment tax paid", amountMinor: sumKind("installment"), sources: refs("installment", "tax_payment", "/tax"), },
    otherTaxPayments: { key: "tax_payments", label: "Other tax payments for this year", amountMinor: sumKind("tax_payment"), sources: refs("tax_payment", "tax_payment", "/tax") },
    totalCredits: { key: "credits", label: "Total credits applied", amountMinor: credits.totalMinor, sources: [] },
    balance: { key: "balance", label: "Estimated balance (positive = payable)", amountMinor: balanceMinor, sources: [] },
  };

  if (installmentSel.ok && liabilityMinor !== null) {
    const p = installmentSel.rule.params as { thresholdMinor: number; sharePercent: string };
    base.rulesUsed.push({ key: installmentSel.rule.key, version: installmentSel.rule.version, title: installmentSel.rule.title, status: String(installmentSel.rule.status), verifiedOn: installmentSel.rule.verifiedOn ?? null, sources: installmentSel.rule.sources });
    const notCoveredByPaye = Math.max(0, liabilityMinor - sumKind("paye"));
    const expectedWht = sumKind("withholding") + base.pendingCredits.withholdingCertificateReceived.amountMinor! + base.pendingCredits.withholdingNoCertificate.amountMinor!;
    const currentNet = Math.max(0, notCoveredByPaye - expectedWht);
    const prior = await TaxEstimate.findOne({ ownerId, year: year - 1 }).sort({ createdAt: -1 }).lean();
    const priorLiability = (prior?.result as EstimateResult | undefined)?.lines?.liability?.amountMinor ?? null;
    base.installment = {
      thresholdMinor: p.thresholdMinor,
      currentYearBasisEachMinor: Math.round((currentNet * 25) / 100),
      priorYearBasisEachMinor: priorLiability === null ? null : Math.round((priorLiability * 110 * 25) / 10000),
      note:
        notCoveredByPaye <= p.thresholdMinor
          ? "Estimated tax not covered by PAYE is at or below KSh 40,000 so far this year — installment tax would not apply on these figures."
          : "Estimated tax not covered by PAYE exceeds KSh 40,000 — review installment tax. Figures use year-to-date records, not a full-year projection.",
    };
  }

  const blocking = missing.filter((m) => m.blocking);
  base.reserve.suggestedReserveMinor = balanceMinor === null ? null : Math.max(0, balanceMinor - setAsideMinor);
  return {
    ...base,
    state: liabilityMinor === null ? "incomplete" : blocking.length ? "incomplete" : "complete",
    lines,
  };
}

/** Save a snapshot (inputs + rule versions) so later rule changes never alter it. */
export async function saveTaxEstimate(ownerId: string, year: number, label?: string) {
  const result = await computeTaxEstimate(ownerId, year);
  const rules = await listTaxRules();
  const used = result.rulesUsed.map((u) => rules.find((r) => r.key === u.key && r.version === u.version));
  const [e] = await TaxEstimate.create([
    {
      ownerId,
      year,
      asOf: result.asOf,
      profileType: result.profileType ?? "none",
      state: result.state,
      result,
      rulesUsed: used,
      label,
    },
  ]);
  await audit(ownerId, "tax_estimate", e._id, "save", { summary: `${year} ${result.state}` });
  return e.toObject();
}

export async function listSavedEstimates(ownerId: string, year: number) {
  await db();
  return TaxEstimate.find({ ownerId, year }).sort({ createdAt: -1 }).limit(20).lean();
}

// ---------------------------------------------------------------- Obligations & reminders

/** Create this year's obligations from verified rules. Idempotent (unique slot). */
export async function ensureObligations(ownerId: string, year: number) {
  await db();
  const rules = await listTaxRules();
  const inst = selectRule(rules, "ke.individual.installment_tax", year);
  const bal = selectRule(rules, "ke.individual.balance_due", year);
  const filing = selectRule(rules, "ke.individual.return_filing", year);
  const defs: { slot: string; kind: string; label: string; dueDate: string | null; ruleKey: string | null; status: string; enabled: boolean; notes?: string }[] = [];
  if (inst.ok) {
    const p = inst.rule.params as { dueDay: number; dueMonths: number[] };
    p.dueMonths.forEach((m, i) =>
      defs.push({ slot: `installment-${i + 1}`, kind: "installment", label: `Installment tax ${i + 1} of 4 (${year})`, dueDate: dueDateFor(year, m, p.dueDay), ruleKey: inst.rule.key, status: "upcoming", enabled: false, notes: "Enable if installment tax applies to you." }),
    );
  }
  defs.push(
    bal.ok
      ? { slot: "balance", kind: "balance_payment", label: `Pay balance of tax for ${year}`, dueDate: dueDateFor(year + 1, 4, "last"), ruleKey: bal.rule.key, status: "upcoming", enabled: true }
      : { slot: "balance", kind: "balance_payment", label: `Pay balance of tax for ${year}`, dueDate: null, ruleKey: null, status: "needs_confirmation", enabled: true, notes: bal.message },
  );
  if (filing.ok) {
    const p = filing.rule.params as { month: number; day: number };
    defs.push({ slot: "filing", kind: "annual_filing", label: `File ${year} income tax return`, dueDate: dueDateFor(year + 1, p.month, p.day), ruleKey: filing.rule.key, status: "upcoming", enabled: true });
  } else {
    defs.push({ slot: "filing", kind: "annual_filing", label: `File ${year} income tax return`, dueDate: null, ruleKey: null, status: "needs_confirmation", enabled: true, notes: `${filing.message} Set the due date once confirmed with KRA.` });
  }
  for (const d of defs) {
    await TaxObligation.updateOne(
      { ownerId, year, slot: d.slot },
      { $setOnInsert: { ownerId, year, slot: d.slot, kind: d.kind, label: d.label, dueDate: d.dueDate, dueDateRuleKey: d.ruleKey, status: d.status, enabled: d.enabled, notes: d.notes } },
      { upsert: true },
    );
  }
  return TaxObligation.find({ ownerId, year }).sort({ dueDate: 1, slot: 1 }).lean();
}

export const obligationUpdate = z.object({
  enabled: bool.optional(),
  status: z.enum(OBLIGATION_STATUSES).optional(),
  dueDate: z.string().optional().nullable(),
  reference: z.string().trim().max(120).optional(),
  completedOn: z.string().optional().nullable(),
  notes: z.string().max(1000).optional(),
});

export async function updateObligation(ownerId: string, id: string, input: unknown) {
  const d = parse(obligationUpdate, input);
  await db();
  const o = await TaxObligation.findOne({ _id: toId(id), ownerId });
  if (!o) throw new AppError("Obligation not found", "not_found");
  const before = o.toObject();
  if (d.enabled !== undefined) o.enabled = d.enabled;
  if (d.dueDate !== undefined) {
    o.dueDate = d.dueDate || null;
    if (d.dueDate && o.status === "needs_confirmation") o.status = "upcoming";
  }
  if (d.status) {
    if ((d.status === "paid" || d.status === "filed") && !(d.reference || o.reference)) {
      throw new AppError("Add the payment (PRN) or filing acknowledgement reference");
    }
    o.status = d.status;
  }
  if (d.reference !== undefined) o.reference = d.reference;
  if (d.completedOn !== undefined) o.completedOn = d.completedOn || null;
  if (d.notes !== undefined) o.notes = d.notes;
  await o.save();
  await audit(ownerId, "tax_obligation", o._id, "update", { before, after: o.toObject() });
  return o.toObject();
}

/** Enabled obligations due within `days` (or overdue), Nairobi dates. */
/** Turn all four installment reminders for a year on or off together. */
export async function setInstallmentsEnabled(ownerId: string, year: number, enabled: boolean) {
  await ensureObligations(ownerId, year);
  const r = await TaxObligation.updateMany({ ownerId, year, kind: "installment" }, { $set: { enabled } });
  await audit(ownerId, "tax_obligation", `${year}:installments`, enabled ? "enable" : "disable", { summary: `Installment reminders ${enabled ? "on" : "off"} for ${year}` });
  return r.modifiedCount;
}

/** Open deadlines for a year (enabled, not yet paid/filed), soonest first; unconfirmed dates last. */
export async function openObligations(ownerId: string, year: number) {
  await ensureObligations(ownerId, year);
  const rows = await TaxObligation.find({ ownerId, year, enabled: true, status: { $in: ["upcoming", "needs_confirmation"] } }).lean();
  return rows.sort((a, b) => (a.dueDate ?? "9999") < (b.dueDate ?? "9999") ? -1 : 1);
}

export async function upcomingObligations(ownerId: string, today = todayInNairobi(), days = 30) {
  await db();
  const until = new Date(`${today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + days);
  const limit = until.toISOString().slice(0, 10);
  const due = await TaxObligation.find({ ownerId, enabled: true, status: "upcoming", dueDate: { $lte: limit, $type: "string" } })
    .sort({ dueDate: 1 })
    .lean();
  const unconfirmed = await TaxObligation.find({ ownerId, enabled: true, status: "needs_confirmation" }).lean();
  return { due, unconfirmed };
}

export const taxPaymentInput = z.object({
  year: z.coerce.number().int().min(2020).max(2100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Payment date is required"),
  kind: z.enum(["installment", "balance", "other"]),
  amount: z.union([z.string(), z.number()]),
  reference: z.string().trim().min(1, "Payment reference (PRN) is required").max(120),
  obligationId: z.string().optional().nullable(),
  notes: z.string().max(1000).optional(),
});

export async function recordTaxPayment(ownerId: string, input: unknown) {
  const d = parse(taxPaymentInput, input);
  let amountMinor: number;
  try {
    amountMinor = parseMoney(d.amount);
  } catch (e) {
    throw new AppError((e as Error).message);
  }
  await db();
  let obligationId = null;
  if (d.obligationId) {
    const o = await TaxObligation.findOne({ _id: toId(d.obligationId), ownerId });
    if (!o) throw new AppError("Obligation not found", "not_found");
    obligationId = o._id;
    o.status = "paid";
    o.reference = d.reference;
    o.completedOn = d.date;
    o.amountMinor = amountMinor;
    await o.save();
  }
  const [t] = await TaxPayment.create([{ ownerId, year: d.year, date: d.date, kind: d.kind, amountMinor, reference: d.reference, obligationId, notes: d.notes }]);
  await audit(ownerId, "tax_payment", t._id, "create", { after: t.toObject() });
  return t.toObject();
}

export async function voidTaxPayment(ownerId: string, id: string) {
  await db();
  const t = await TaxPayment.findOneAndUpdate({ _id: toId(id), ownerId, status: "active" }, { $set: { status: "void" } }, { returnDocument: "after" }).lean();
  if (!t) throw new AppError("Tax payment not found", "not_found");
  await audit(ownerId, "tax_payment", t._id, "void");
  return t;
}

export async function listTaxPayments(ownerId: string, year: number) {
  await db();
  return TaxPayment.find({ ownerId, year }).sort({ date: -1 }).lean();
}

// ---------------------------------------------------------------- Applicability checklist

export const APPLICABILITY_ITEMS: { key: string; title: string; guidance: string; sources: { title: string; url: string }[] }[] = [
  {
    key: "turnover_tax",
    title: "Turnover Tax (ToT)",
    guidance:
      "KRA excludes management, professional and training fees from ToT, and KRA's own pages disagree on the current rate and ceiling. Whether ToT applies depends on what your income is — never on gross revenue alone. Confirm with KRA or a tax adviser.",
    sources: [
      { title: "KRA — Turnover Tax", url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/turnover-tax-tot" },
      { title: "KRA — ToT FAQ", url: "https://www.kra.go.ke/helping-tax-payers/faqs/turnover-tax-tot" },
    ],
  },
  {
    key: "vat",
    title: "VAT registration",
    guidance:
      "Registration is required when taxable supplies reach Kshs 5 million or more in a year. Whether your services are taxable supplies, and whether exports of services apply, needs confirmation. The app does not add VAT to invoices.",
    sources: [{ title: "KRA — VAT", url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/value-added-tax" }],
  },
  {
    key: "etims_issuing",
    title: "eTIMS — issuing invoices",
    guidance:
      'KRA: "All persons engaged in business are required to on-board eTIMS and issue electronic tax invoices." Where the seller\'s turnover is ≤ Kshs 5 million the buyer may issue on the seller\'s behalf (buyer-initiated invoicing). Record the official eTIMS invoice number on each invoice.',
    sources: [{ title: "KRA — What is eTIMS", url: "https://www.kra.go.ke/business/etims-electronic-tax-invoice-management-system/learn-about-etims/what-is-etims" }],
  },
  {
    key: "etims_expenses",
    title: "eTIMS — supporting expenses",
    guidance:
      "From the 2026 year of income, declared expenses must be supported by valid electronic tax invoices (with listed exclusions). Attach or reference the eTIMS invoice on each expense you plan to claim.",
    sources: [{ title: "KRA notice — Filing of 2025 returns", url: "https://www.kra.go.ke/news-center/public-notices/2375-filing-of-2025-income-tax-returns" }],
  },
  {
    key: "installment_tax",
    title: "Installment tax",
    guidance:
      "Payable by individuals whose tax not fully covered by PAYE exceeds Kshs 40,000 for the year; not payable by Turnover Tax payers. Enable the four installment reminders on the Tax page if this applies.",
    sources: [{ title: "KRA — Installment Tax", url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/installment-tax" }],
  },
  {
    key: "withholding_certificates",
    title: "Withholding tax certificates",
    guidance:
      "Clients that deduct withholding tax should give you a certificate. Verify each one on iTax before it counts as a credit in the estimate.",
    sources: [{ title: "KRA — Withholding Tax", url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/individual-withholding-tax" }],
  },
  {
    key: "statutory_contributions",
    title: "SHIF, Housing Levy and NSSF for self-employed income",
    guidance:
      "Not verified by this app. How these apply to self-employed or contractor income (and any tax deductibility) was not confirmed from official sources during the build. Leave pending until you confirm with the relevant authority.",
    sources: [],
  },
];

export async function getApplicability(ownerId: string, year: number) {
  await db();
  const saved = await ApplicabilityItem.find({ ownerId, year }).lean();
  return APPLICABILITY_ITEMS.map((def) => {
    const s = saved.find((x) => x.key === def.key);
    return { ...def, status: s?.status ?? "pending", notes: s?.notes ?? "", reviewedAt: s?.reviewedAt ?? null };
  });
}

export async function setApplicability(ownerId: string, year: number, key: string, status: string, notes?: string) {
  if (!APPLICABILITY_ITEMS.some((i) => i.key === key)) throw new AppError("Unknown checklist item");
  const st = parse(z.enum(APPLICABILITY_STATUSES), status);
  await db();
  await ApplicabilityItem.updateOne(
    { ownerId, year, key },
    { $set: { status: st, notes: notes?.slice(0, 2000), reviewedAt: st === "pending" ? null : new Date() } },
    { upsert: true },
  );
  await audit(ownerId, "applicability", `${year}:${key}`, "set", { after: { status: st, notes } });
}

/** 12-month invoiced revenue (KES) — only used to prompt a VAT review. */
export async function trailingRevenueKes(ownerId: string, today = todayInNairobi()) {
  await db();
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  const from = d.toISOString().slice(0, 10);
  const inv = await Invoice.find({ ownerId, status: "issued", issueDate: { $gt: from, $lte: today } }).lean();
  let unconverted = 0;
  const total = sumMinor(
    inv.map((i) => {
      if (i.currency === "KES") return i.totalMinor;
      if (i.fx) return i.fx.kesMinor;
      unconverted++;
      return 0;
    }),
  );
  return { totalMinor: total, unconverted };
}
