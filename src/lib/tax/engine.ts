import Decimal from "decimal.js";
import type { RuleStatus } from "./rules-catalog";

export type RuleRecord = {
  _id?: unknown;
  key: string;
  version: number;
  title: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  verifiedForYears: number[];
  status: RuleStatus | string;
  params: Record<string, unknown>;
  sources: { title?: string | null; url?: string | null }[];
  verifiedOn?: string | null;
  sourceNotes: string;
};

export type RuleSelection =
  | { ok: true; rule: RuleRecord }
  | { ok: false; reason: "missing" | "unverified" | "conflicting"; rule?: RuleRecord; message: string };

/**
 * Pick the rule version that covers the WHOLE year of income. A rule that
 * changed mid-year, or that has not been verified for this year, is reported
 * instead of being used.
 */
export function selectRule(rules: RuleRecord[], key: string, year: number): RuleSelection {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const candidates = rules
    .filter((r) => r.key === key && r.effectiveFrom <= start && (!r.effectiveTo || r.effectiveTo >= end))
    .sort((a, b) => b.version - a.version);
  const rule = candidates[0];
  if (!rule) {
    return { ok: false, reason: "missing", message: `No rule "${key}" covers the whole of ${year}.` };
  }
  if (rule.status === "conflicting") {
    return { ok: false, reason: "conflicting", rule, message: `${rule.title}: official sources conflict for ${year}.` };
  }
  if (rule.status !== "verified" || !rule.verifiedForYears.includes(year)) {
    return { ok: false, reason: "unverified", rule, message: `${rule.title} has not been verified for ${year}.` };
  }
  return { ok: true, rule };
}

export type Band = { size: number | null; rate: string };
export type BandLine = { fromMinor: number; toMinor: number | null; rate: string; taxableMinor: number; taxMinor: number };

/** Progressive band calculation in integer minor units; each band rounded ROUND_HALF_UP. */
export function applyBands(taxableMinor: number, bands: Band[]): { totalMinor: number; lines: BandLine[] } {
  if (!Number.isSafeInteger(taxableMinor)) throw new Error("taxable must be integer minor units");
  let remaining = Math.max(0, taxableMinor);
  let from = 0;
  const lines: BandLine[] = [];
  for (const b of bands) {
    const inBand = b.size === null ? remaining : Math.min(remaining, b.size);
    const tax = new Decimal(inBand).times(b.rate).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    lines.push({ fromMinor: from, toMinor: b.size === null ? null : from + b.size, rate: b.rate, taxableMinor: inBand, taxMinor: tax });
    remaining -= inBand;
    if (b.size !== null) from += b.size;
  }
  return { totalMinor: lines.reduce((s, l) => s + l.taxMinor, 0), lines };
}

export type CreditItem = { key: string; kind: "paye" | "withholding" | "installment" | "tax_payment"; amountMinor: number; sourceId: string; label: string };

/**
 * Sum credits, counting each underlying record at most once (keyed by
 * kind + source record id). Returns the de-duplicated list and what was dropped.
 */
export function dedupeCredits(items: CreditItem[]) {
  const seen = new Map<string, CreditItem>();
  const duplicates: CreditItem[] = [];
  for (const it of items) {
    const k = `${it.kind}:${it.sourceId}`;
    if (seen.has(k)) duplicates.push(it);
    else seen.set(k, it);
  }
  const unique = [...seen.values()];
  return { unique, duplicates, totalMinor: unique.reduce((s, c) => s + c.amountMinor, 0) };
}

export function dueDateFor(year: number, month: number, day: number | "last"): string {
  const d = day === "last" ? new Date(Date.UTC(year, month, 0)).getUTCDate() : day;
  return `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
