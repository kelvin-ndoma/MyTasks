import { describe, expect, it } from "vitest";
import { addMonths, isDateOnly, todayInNairobi, isoWeekKey } from "@/lib/dates";
import { occurrences } from "@/services/recurring";

describe("dates", () => {
  it("uses Africa/Nairobi (UTC+3) for today", () => {
    // 22:30 UTC on 31 Dec is already 1 Jan in Nairobi.
    expect(todayInNairobi(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
    expect(todayInNairobi(new Date("2026-12-31T20:59:00Z"))).toBe("2026-12-31");
  });

  it("validates date-only strings", () => {
    expect(isDateOnly("2026-02-29")).toBe(false);
    expect(isDateOnly("2028-02-29")).toBe(true);
    expect(isDateOnly("2026-13-01")).toBe(false);
  });

  it("clamps month arithmetic to month end", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 2, 31)).toBe("2026-03-31");
  });

  it("computes ISO weeks", () => {
    expect(isoWeekKey("2026-12-04")).toBe("2026-W49");
    expect(isoWeekKey("2027-01-01")).toBe("2026-W53");
  });

  it("generates recurrence occurrences deterministically", () => {
    expect(occurrences({ frequency: "weekly", interval: 1, startDate: "2026-12-01" }, "2026-12-20")).toEqual(["2026-12-01", "2026-12-08", "2026-12-15"]);
    expect(occurrences({ frequency: "monthly", interval: 1, startDate: "2026-01-31" }, "2026-04-30")).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(occurrences({ frequency: "every_n_days", interval: 10, startDate: "2026-12-01", endDate: "2026-12-15" }, "2027-01-30")).toEqual(["2026-12-01", "2026-12-11"]);
    expect(occurrences({ frequency: "weekly", interval: 2, startDate: "2026-12-01" }, "2026-12-31", "2026-12-15")).toEqual(["2026-12-29"]);
  });
});
