import { describe, expect, it } from "vitest";
import { convertMinor, formatMoney, lineTotal, MoneyError, parseMoney, parseRate, percentOf, sumMinor } from "@/lib/money";
import { csvCell, toCsv } from "@/lib/csv";

describe("money", () => {
  it("parses decimal strings into integer minor units without float error", () => {
    expect(parseMoney("100000")).toBe(10_000_000);
    expect(parseMoney("1,234.56")).toBe(123_456);
    expect(parseMoney("0.1")).toBe(10);
    expect(parseMoney("19.99")).toBe(1999);
    expect(parseMoney("KSh 95,000.00")).toBe(9_500_000);
  });

  it("rejects more than two decimals and negatives instead of rounding", () => {
    expect(() => parseMoney("1.005")).toThrow(MoneyError);
    expect(() => parseMoney("-5")).toThrow(MoneyError);
    expect(() => parseMoney("abc")).toThrow(MoneyError);
    expect(parseMoney("-5", { allowNegative: true })).toBe(-500);
  });

  it("converts FX with ROUND_HALF_UP to the nearest minor unit", () => {
    expect(convertMinor(100_00, "129.25")).toBe(1_292_500); // $100 → KSh 12,925.00
    expect(convertMinor(1, "0.5")).toBe(1); // 0.5 → 1 (half up)
    expect(convertMinor(3, "0.5")).toBe(2); // 1.5 → 2
    expect(convertMinor(33_33, "129.123456")).toBe(430_368); // 3333 × 129.123456 = 430368.478…
    // Classic float trap: 0.1 + 0.2 style — decimal math stays exact.
    expect(convertMinor(1_005, "1.1")).toBe(1_106); // 1105.5 → 1106
  });

  it("validates exchange rates", () => {
    expect(parseRate("129.250000")).toBe("129.25");
    expect(() => parseRate("0")).toThrow();
    expect(() => parseRate("1.1234567")).toThrow();
    expect(() => parseRate("-1")).toThrow();
  });

  it("computes percentage shares with ROUND_HALF_UP", () => {
    expect(percentOf(10_000, "60")).toBe(6_000);
    expect(percentOf(333, "50")).toBe(167); // 166.5 → 167
    expect(percentOf(12_345, "33.33")).toBe(4_115); // 4114.5885 → 4115
    expect(() => percentOf(100, "101")).toThrow();
    expect(() => percentOf(100, "10.555")).toThrow();
  });

  it("multiplies quantities and sums safely", () => {
    expect(lineTotal(1_50, "3")).toBe(4_50);
    expect(lineTotal(1_000_00, "1.5")).toBe(1_500_00);
    expect(lineTotal(333, "0.333")).toBe(111); // 110.889 → 111
    expect(sumMinor([1, 2, 3])).toBe(6);
    expect(() => sumMinor([0.5])).toThrow();
  });

  it("formats for display", () => {
    expect(formatMoney(10_000_000)).toBe("KSh 100,000.00");
    expect(formatMoney(-150, "USD")).toBe("-US$ 1.50");
  });
});

describe("csv", () => {
  it("escapes quotes/commas and neutralises formulas", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-12.50")).toBe("-12.50");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(toCsv(["a"], [[null]])).toBe("a\r\n\r\n");
  });
});
