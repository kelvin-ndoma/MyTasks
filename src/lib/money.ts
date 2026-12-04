import Decimal from "decimal.js";

/**
 * Money is stored as integer MINOR UNITS (cents) together with an explicit
 * currency. Floating-point arithmetic is never used on money.
 *
 * Rounding rules (tested in tests/money.test.ts):
 *  - Parsing user input: at most 2 decimal places are accepted; more is an error,
 *    never silently rounded.
 *  - FX conversion: minorKES = round(minorForeign × rate) with ROUND_HALF_UP
 *    (ties away from zero) to the nearest minor unit. The rate is a decimal
 *    string with up to 6 decimal places, stored exactly as entered.
 *  - Percentages (business-use share): round(minor × percent / 100) with
 *    ROUND_HALF_UP to the nearest minor unit.
 *  - Tax bands: computed in minor units with Decimal and rounded ROUND_HALF_UP
 *    per band to the nearest minor unit.
 */
export const CURRENCIES = ["KES", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const BASE_CURRENCY: Currency = "KES";

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export class MoneyError extends Error {}

export function assertMinor(n: number, label = "amount"): number {
  if (!Number.isSafeInteger(n)) throw new MoneyError(`${label} must be an integer number of minor units`);
  return n;
}

/** Parse "1,234.50" → 123450. Rejects more than 2 decimals and non-numbers. */
export function parseMoney(input: string | number, { allowNegative = false } = {}): number {
  const raw = String(input).trim().replace(/[,\s]/g, "").replace(/^(KES|KSh|Ksh|USD|\$)/i, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) {
    throw new MoneyError(`"${String(input)}" is not a valid amount (use up to 2 decimal places)`);
  }
  const minor = new D(raw).times(100);
  if (!minor.isInteger()) throw new MoneyError("Too many decimal places");
  const n = minor.toNumber();
  if (!allowNegative && n < 0) throw new MoneyError("Amount cannot be negative");
  return assertMinor(n);
}

/** Validates a rate like "129.25" or "0.007752". Returns the canonical string. */
export function parseRate(input: string): string {
  const raw = String(input).trim();
  if (!/^\d+(\.\d{1,6})?$/.test(raw)) throw new MoneyError("Exchange rate must be a positive number with up to 6 decimals");
  const r = new D(raw);
  if (r.lte(0)) throw new MoneyError("Exchange rate must be greater than zero");
  return r.toFixed();
}

/** Convert foreign minor units to KES minor units using an exact decimal rate. */
export function convertMinor(minor: number, rate: string): number {
  assertMinor(minor);
  return new D(minor).times(new D(parseRate(rate))).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** Share of an amount; percent may have up to 2 decimals (e.g. "62.5"). */
export function percentOf(minor: number, percent: string | number): number {
  assertMinor(minor);
  const p = new D(String(percent));
  if (p.lt(0) || p.gt(100)) throw new MoneyError("Percentage must be between 0 and 100");
  if (p.decimalPlaces() > 2) throw new MoneyError("Percentage allows at most 2 decimals");
  return new D(minor).times(p).div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function sumMinor(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total = assertMinor(total + assertMinor(v), "sum");
  return total;
}

/** Multiply a unit price (minor) by a quantity with up to 3 decimals. */
export function lineTotal(unitMinor: number, quantity: string | number): number {
  assertMinor(unitMinor);
  const q = new D(String(quantity));
  if (q.lte(0)) throw new MoneyError("Quantity must be greater than zero");
  if (q.decimalPlaces() > 3) throw new MoneyError("Quantity allows at most 3 decimals");
  return new D(unitMinor).times(q).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** Format minor units for display only. */
export function formatMoney(minor: number, currency: Currency | string = "KES", opts: { compact?: boolean } = {}): string {
  const major = new D(minor).div(100);
  const sign = major.isNegative() ? "-" : "";
  const abs = major.abs();
  const symbol = currency === "KES" ? "KSh" : currency === "USD" ? "US$" : currency;
  if (opts.compact && abs.gte(1_000_000)) {
    return `${sign}${symbol} ${abs.div(1_000_000).toDecimalPlaces(2).toString()}M`;
  }
  const [whole, frac] = abs.toFixed(2).split(".");
  return `${sign}${symbol} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`;
}

/** Minor → plain decimal string ("1234.50") for CSV/inputs. */
export function minorToDecimalString(minor: number): string {
  return new D(minor).div(100).toFixed(2);
}

/** Apply a decimal rate (e.g. 0.30) to a minor amount, ROUND_HALF_UP. */
export function applyRate(minor: number, rate: string): number {
  return new D(minor).times(new D(rate)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export { D as Dec };
