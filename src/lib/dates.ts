/**
 * Business dates (due dates, invoice dates, payment dates) are stored as
 * date-only strings "YYYY-MM-DD" — they have no time zone. Timestamps
 * (createdAt, audit entries) are stored as UTC Date objects.
 *
 * "Today", overdue checks and recurrence are calculated in Africa/Nairobi.
 */
export const APP_TZ = "Africa/Nairobi";
export type DateOnly = string;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateOnly(v: unknown): v is DateOnly {
  if (typeof v !== "string") return false;
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** The calendar date in Nairobi for an instant (default: now). */
export function todayInNairobi(now: Date = new Date()): DateOnly {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function toUTC(d: DateOnly): Date {
  if (!isDateOnly(d)) throw new Error(`Invalid date: ${d}`);
  return new Date(`${d}T00:00:00Z`);
}

function fromUTC(d: Date): DateOnly {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: DateOnly, n: number): DateOnly {
  const t = toUTC(d);
  t.setUTCDate(t.getUTCDate() + n);
  return fromUTC(t);
}

/** Add months, clamping the day to the end of the target month (Jan 31 + 1 → Feb 28/29). */
export function addMonths(d: DateOnly, n: number, preferredDay?: number): DateOnly {
  const [y, m, day] = d.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const want = preferredDay ?? day;
  const nd = Math.min(want, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

export function compareDates(a: DateOnly, b: DateOnly): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function diffDays(a: DateOnly, b: DateOnly): number {
  return Math.round((toUTC(a).getTime() - toUTC(b).getTime()) / 86_400_000);
}

export function monthKey(d: DateOnly): string {
  return d.slice(0, 7);
}

export function startOfMonth(d: DateOnly): DateOnly {
  return `${d.slice(0, 7)}-01`;
}

export function endOfMonth(d: DateOnly): DateOnly {
  const [y, m] = d.split("-").map(Number);
  return `${d.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
}

export function yearOf(d: DateOnly): number {
  return Number(d.slice(0, 4));
}

export function formatDate(d: DateOnly | null | undefined): string {
  if (!d) return "—";
  return toUTC(d).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function formatTimestamp(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-KE", { timeZone: APP_TZ, dateStyle: "medium", timeStyle: "short" });
}

/** ISO week key "2026-W49" used for weekly recurrence period keys. */
export function isoWeekKey(d: DateOnly): string {
  const t = toUTC(d);
  const day = (t.getUTCDay() + 6) % 7; // Mon=0
  t.setUTCDate(t.getUTCDate() - day + 3); // Thursday of this week
  const firstThursday = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((t.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
