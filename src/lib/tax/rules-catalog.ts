/**
 * Versioned Kenya tax rules used by Client Desk.
 *
 * Each rule was checked against official KRA pages on 2026-12-04 (see
 * docs/TAX_RULES.md). Rules are immutable once published: if the law changes,
 * add a NEW version with its own effective dates instead of editing one.
 *
 * `effectiveFrom` is the date stated by the source where one is given (bands,
 * personal relief, eTIMS). Where the source gives no start date, it is set to
 * 1 January of the earliest year of income that was verified — it marks
 * coverage, not when the law first took effect.
 *
 * Only rules with status "verified" AND the year of income listed in
 * `verifiedForYears` are used in calculations. Anything else makes the
 * estimate report a missing rule rather than guessing.
 */
export type RuleStatus = "verified" | "conflicting" | "unverified";

export type CatalogRule = {
  key: string;
  version: number;
  profileType: "ke_resident_individual" | "any";
  title: string;
  /** Year-of-income coverage, as calendar dates. */
  effectiveFrom: string;
  effectiveTo: string | null;
  verifiedForYears: number[];
  status: RuleStatus;
  params: Record<string, unknown>;
  sources: { title: string; url: string }[];
  verifiedOn: string | null;
  sourceNotes: string;
};

const KRA_INDIVIDUAL = {
  title: "KRA — Individual Income Tax",
  url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/individual-income-tax",
};
const KRA_INSTALLMENT = {
  title: "KRA — Installment Tax",
  url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/installment-tax",
};
const KRA_TOT = {
  title: "KRA — Turnover Tax (individual page)",
  url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/turnover-tax-tot",
};
const KRA_TOT_FAQ = { title: "KRA — Turnover Tax FAQ", url: "https://www.kra.go.ke/helping-tax-payers/faqs/turnover-tax-tot" };
const KRA_WHT = {
  title: "KRA — Withholding Tax",
  url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/individual-withholding-tax",
};
const KRA_VAT = {
  title: "KRA — Value Added Tax",
  url: "https://www.kra.go.ke/individual/filing-paying/types-of-taxes/value-added-tax",
};
const KRA_ETIMS = {
  title: "KRA — What is eTIMS",
  url: "https://www.kra.go.ke/business/etims-electronic-tax-invoice-management-system/learn-about-etims/what-is-etims",
};
const KRA_NOTICE_2025_RETURNS = {
  title: "KRA public notice — Filing of 2025 Income Tax Returns (08/06/2026)",
  url: "https://www.kra.go.ke/news-center/public-notices/2375-filing-of-2025-income-tax-returns",
};
const ENS_FA2026 = {
  title: "ENSafrica — Finance Act 2026 tax alert (secondary source, via Legal 500)",
  url: "https://www.legal500.com/intelligence/kenya/tax/finance-act-2026-tax-alert-on-notable-changes",
};

const KES = (shillings: number) => shillings * 100; // → minor units

export const RULES_CATALOG: CatalogRule[] = [
  {
    key: "ke.individual.rates",
    version: 1,
    profileType: "ke_resident_individual",
    title: "Resident individual income tax bands",
    effectiveFrom: "2023-07-01",
    effectiveTo: null,
    verifiedForYears: [2024, 2025, 2026],
    status: "verified",
    params: {
      // Annual bands in KES minor units; `size` null = all remaining income.
      bands: [
        { size: KES(288_000), rate: "0.10" },
        { size: KES(100_000), rate: "0.25" },
        { size: KES(5_612_000), rate: "0.30" },
        { size: KES(3_600_000), rate: "0.325" },
        { size: null, rate: "0.35" },
      ],
    },
    sources: [KRA_INDIVIDUAL, ENS_FA2026],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA page table "With effect from 1st July, 2023": first 288,000 @10%, next 100,000 @25%, next 5,612,000 @30%, next 3,600,000 @32.5%, above 9,600,000 @35%. Year 2023 is excluded because the bands changed mid-year. Finance Act 2026 commentary (secondary) reports no change to the bands.',
  },
  {
    key: "ke.individual.personal_relief",
    version: 1,
    profileType: "ke_resident_individual",
    title: "Personal relief (resident individuals)",
    effectiveFrom: "2020-04-25",
    effectiveTo: null,
    verifiedForYears: [2024, 2025, 2026],
    status: "verified",
    params: { annualMinor: KES(28_800) },
    sources: [KRA_INDIVIDUAL],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA: "Personal Relief of Kshs. 28,800 per annum (Kshs. 2,400 per month)", effective 25 April 2020; non-residents are not entitled. Applied once per year in the annual estimate. Year 2020 is excluded because the relief changed mid-year.',
  },
  {
    key: "ke.individual.installment_tax",
    version: 1,
    profileType: "ke_resident_individual",
    title: "Installment tax (non-agricultural individuals)",
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    verifiedForYears: [2024, 2025, 2026],
    status: "verified",
    params: {
      thresholdMinor: KES(40_000),
      dueDay: 20,
      dueMonths: [4, 6, 9, 12],
      sharePercent: "25",
      priorYearUpliftPercent: "110",
    },
    sources: [KRA_INSTALLMENT],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA: 25% of the tax due payable on the 20th day of the 4th, 6th, 9th and 12th months of the year of income (non-agricultural). Individuals pay installment tax only where tax not fully covered by PAYE exceeds Kshs 40,000 for the year. Not payable by persons subject to Turnover Tax. Two bases are described: prior-year tax × 110%, or a current-year estimate; expected withholding tax is netted off. Underpayment penalty: 20% of the difference. The app shows both bases for information; it does not decide which you use.',
  },
  {
    key: "ke.individual.balance_due",
    version: 1,
    profileType: "ke_resident_individual",
    title: "Balance of tax payment due date",
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    verifiedForYears: [2024, 2025, 2026],
    status: "verified",
    params: { monthsAfterYearEnd: 4, day: "last" },
    sources: [KRA_INSTALLMENT],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA installment tax page: "Balance of Tax (return balance) is to be paid by end of the 4th month after the year-end. i.e. by 30th April … for December year-end cases." For a calendar year of income this is 30 April of the following year.',
  },
  {
    key: "ke.individual.return_filing",
    version: 1,
    profileType: "ke_resident_individual",
    title: "Annual individual return filing deadline",
    effectiveFrom: "2024-01-01",
    effectiveTo: "2025-12-31",
    verifiedForYears: [2024, 2025],
    status: "verified",
    params: { month: 6, day: 30 },
    sources: [KRA_INDIVIDUAL, KRA_NOTICE_2025_RETURNS],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA: "Individual Income Tax Returns should be filed on or before 30th June of the following year." KRA notice of 08/06/2026 confirms Year of Income 2025 returns were due by 30 June 2026.',
  },
  {
    key: "ke.individual.return_filing",
    version: 2,
    profileType: "ke_resident_individual",
    title: "Annual individual return filing deadline (Finance Act 2026)",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    verifiedForYears: [],
    status: "conflicting",
    params: { candidates: [{ month: 4, day: 30 }, { month: 6, day: 30 }] },
    sources: [ENS_FA2026, KRA_INDIVIDUAL],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'UNCONFIRMED. ENSafrica\'s Finance Act 2026 alert says individuals must file "by the end of the 4th month following the close of the financial year", date of effect 1 January 2027, replacing the 6th-month deadline. The KRA individual income tax page still says 30 June. Which year of income it first applies to was not confirmed from official text. The app leaves the filing due date blank until you confirm it.',
  },
  {
    key: "ke.credits.paye",
    version: 1,
    profileType: "ke_resident_individual",
    title: "PAYE deducted from employment income credited in the annual return",
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    verifiedForYears: [2024, 2025, 2026],
    status: "verified",
    params: { creditable: true },
    sources: [KRA_INDIVIDUAL, KRA_INSTALLMENT],
    verifiedOn: "2026-12-04",
    sourceNotes:
      "KRA describes PAYE as the collection of income tax on employment income and treats installment tax as due only on tax not covered by PAYE. The estimate credits PAYE shown on payslips you record; confirm against your employer's P9 form.",
  },
  {
    key: "ke.credits.withholding",
    version: 1,
    profileType: "ke_resident_individual",
    title: "Withholding tax on resident professional/management fees credited against annual tax",
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    verifiedForYears: [2024, 2025, 2026],
    status: "verified",
    params: { creditable: true, appliedCreditStatuses: ["verified"] },
    sources: [KRA_WHT, KRA_INSTALLMENT],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA lists 5% (resident) withholding on management, professional and consultancy fees; installment tax guidance nets "expected withholding tax" off the estimated liability. The app applies only withholding backed by a certificate you marked as verified on iTax; deducted-but-uncertified and certificate-received amounts are shown separately and never applied.',
  },
  {
    key: "ke.etims.expense_support",
    version: 1,
    profileType: "any",
    title: "Expenses must be supported by valid eTIMS invoices",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    verifiedForYears: [2026],
    status: "verified",
    params: { requiredDocumentType: "etims_invoice" },
    sources: [KRA_NOTICE_2025_RETURNS, KRA_ETIMS],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA notice (08/06/2026): "From the 2026 Year of Income onwards, all declared income and expenses must be supported by valid electronic tax invoices." KRA eTIMS page lists exclusions (e.g. emoluments, imports, air tickets, interest, financial institution fees, expenses subject to final WHT, non-resident services). The app flags confirmed expenses without an eTIMS document; it does not decide exclusions for you.',
  },
  {
    key: "ke.turnover_tax",
    version: 1,
    profileType: "any",
    title: "Turnover Tax",
    effectiveFrom: "2023-07-01",
    effectiveTo: null,
    verifiedForYears: [],
    status: "conflicting",
    params: {
      excludedIncome: ["rental income", "management or professional or training fees", "income subject to final withholding tax"],
    },
    sources: [KRA_TOT, KRA_TOT_FAQ],
    verifiedOn: "2026-12-04",
    sourceNotes:
      "CONFLICTING. KRA individual page: 1.5% of gross sales from 1 July 2023, turnover above Kshs 1,000,000 and not above Kshs 25,000,000. KRA FAQ: 1%, below Kshs 50,000,000 (older). Both exclude management, professional and training fees. Applicability depends on the nature of your income, never on gross revenue alone. No Turnover Tax calculation is enabled.",
  },
  {
    key: "ke.vat.registration",
    version: 1,
    profileType: "any",
    title: "VAT registration threshold and standard rate",
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    verifiedForYears: [2024, 2025, 2026],
    status: "verified",
    params: { thresholdMinor: KES(5_000_000), standardRate: "0.16" },
    sources: [KRA_VAT],
    verifiedOn: "2026-12-04",
    sourceNotes:
      'KRA: "Any person supplying or who expects to supply taxable goods and taxable services with a value of Kshs 5 Million or more in a year is required to register for VAT." General rate 16%. The app only prompts a review when 12-month invoiced revenue reaches the threshold; whether your supplies are taxable is for you to confirm. No VAT is added to invoices.',
  },
];
