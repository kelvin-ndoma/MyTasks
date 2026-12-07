# Kenya tax rules used by Client Desk

Last checked: **4 December 2026**. The source of truth is
[`src/lib/tax/rules-catalog.ts`](../src/lib/tax/rules-catalog.ts). `npm run tax:sync`
loads the catalog into MongoDB. Each published rule version has a checksum and
cannot change: a rule change means a new version, and saved estimates record the
versions they used.

**How rules are applied.** A calculation uses a rule only when its status is
`verified` and its `verifiedForYears` includes the year of income. A missing,
unverified or conflicting rule disables that part of the estimate. The tax page
then shows what is missing and where to resolve it. Nothing falls back to a guessed value.

This is a record-keeping and estimation aid. It is not tax advice and does not
file anything on iTax. Confirm figures with KRA or a tax adviser before you file.

## Verified rules (used in calculations)

| Key / version | What it does | Years | Source |
|---|---|---|---|
| `ke.individual.rates` v1 | Annual resident bands from 1 Jul 2023: first 288,000 @ 10%, next 100,000 @ 25%, next 5,612,000 @ 30%, next 3,600,000 @ 32.5%, rest @ 35%. 2023 is excluded because the bands changed mid-year. | 2024–2026 | [KRA Individual Income Tax](https://www.kra.go.ke/individual/filing-paying/types-of-taxes/individual-income-tax); [ENSafrica FA 2026 alert](https://www.legal500.com/intelligence/kenya/tax/finance-act-2026-tax-alert-on-notable-changes) (secondary source: reports no change to the bands) |
| `ke.individual.personal_relief` v1 | Personal relief of KES 28,800 a year | 2024–2026 | [KRA Individual Income Tax](https://www.kra.go.ke/individual/filing-paying/types-of-taxes/individual-income-tax) |
| `ke.individual.installment_tax` v1 | Applies when tax not covered by PAYE exceeds KES 40,000. Four 25% installments due on the 20th of months 4, 6, 9 and 12. Shows both bases: prior year × 110% and current-year estimate. Not for Turnover Tax payers. | 2024–2026 | [KRA Installment Tax](https://www.kra.go.ke/individual/filing-paying/types-of-taxes/installment-tax) |
| `ke.individual.balance_due` v1 | Balance of tax due by the end of the 4th month after year end (30 April) | 2024–2026 | [KRA Installment Tax](https://www.kra.go.ke/individual/filing-paying/types-of-taxes/installment-tax) |
| `ke.individual.return_filing` v1 | Return filing due 30 June of the following year | 2024–2025 | [KRA Individual Income Tax](https://www.kra.go.ke/individual/filing-paying/types-of-taxes/individual-income-tax); [KRA notice: filing of 2025 returns](https://www.kra.go.ke/news-center/public-notices/2375-filing-of-2025-income-tax-returns) |
| `ke.credits.paye` v1 | Credits PAYE from recorded payslips. Check against your P9. | 2024–2026 | KRA Individual Income Tax and Installment Tax pages (the creditability basis is indirect: installment tax applies to tax "not covered by PAYE") |
| `ke.credits.withholding` v1 | Credits withholding only where a certificate is marked **verified** on iTax. Uncertified and received-but-unverified amounts are shown but never applied. Each payment counts once. | 2024–2026 | [KRA Withholding Tax](https://www.kra.go.ke/individual/filing-paying/types-of-taxes/individual-withholding-tax); KRA Installment Tax |
| `ke.etims.expense_support` v1 | Flags confirmed expenses that have no eTIMS invoice. Exclusions are yours to decide. | 2026 | [KRA notice: filing of 2025 returns](https://www.kra.go.ke/news-center/public-notices/2375-filing-of-2025-income-tax-returns); [KRA: What is eTIMS](https://www.kra.go.ke/business/etims-electronic-tax-invoice-management-system/learn-about-etims/what-is-etims) |
| `ke.vat.registration` v1 | Prompts a review when invoiced revenue over the trailing 12 months reaches KES 5,000,000 (standard rate 16%). No VAT is calculated or added to invoices. | 2024–2026 | [KRA VAT](https://www.kra.go.ke/individual/filing-paying/types-of-taxes/value-added-tax) |

## Rules left disabled (need confirmation)

| Key / version | Why it is disabled | What you need to do |
|---|---|---|
| `ke.individual.return_filing` v2 (YOI 2026+) | **Conflicting sources.** ENSafrica's Finance Act 2026 alert says the deadline becomes the end of the 4th month after year end, effective 1 Jan 2027. The KRA page still says 30 June. The first year of income affected is not confirmed from official text. | Check the gazetted Finance Act 2026 or KRA guidance, then enter the due date on **Tax → Deadlines**. The app leaves it blank until then. |
| `ke.turnover_tax` v1 | **Conflicting sources.** One KRA page says 1.5% for turnover of KES 1M–25M; the KRA FAQ says 1% below KES 50M. Both exclude management, professional and training fees. | No calculation exists. Applicability is a checklist item that depends on the nature of your income, never on revenue alone. |
| Rates for later years | Each year must be verified explicitly. | For 2027, the estimate says the rules are missing until a new catalog version lists that year. |
| SHIF / AHL / NSSF | Not verified for self-employed contractors. | These appear only as checklist items marked unverified. |

## Adding or changing a rule

1. Check the rule against current KRA guidance or the legislation for the year.
2. Add a **new version** to `rules-catalog.ts` with `verifiedOn`, its sources and `sourceNotes`. Never edit the params of a published version: `tax:sync` refuses on a checksum mismatch.
3. Add tests to `tests/tax.test.ts`, then run `npm run tax:sync`.
