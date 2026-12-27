import { describe, expect, it } from "bun:test";

import {
  breakEvenProbability,
  countDigits,
  digitFromQuote,
  expectedValue,
  parseMoney,
  sampleStats,
  scanMarket,
  wilsonInterval,
} from "./deriv-analysis";

describe("Deriv digit and quote analysis", () => {
  it("takes the last displayed decimal digit using quote precision", () => {
    expect(digitFromQuote(123.4, 1)).toBe(4);
    expect(digitFromQuote(7.821, 3)).toBe(1);
  });

  it("counts only observed decimal digits", () => {
    expect(countDigits([0, 2, 2, 9, -1, 10])).toEqual([1, 0, 2, 0, 0, 0, 0, 0, 0, 1]);
  });

  it("calculates a Wilson interval around the observed frequency", () => {
    const [lower, upper] = wilsonInterval(50, 500);
    expect(lower).toBeGreaterThan(0.07);
    expect(lower).toBeLessThan(0.1);
    expect(upper).toBeGreaterThan(0.1);
    expect(upper).toBeLessThan(0.14);
  });

  it("returns the selected digit's observed sample rate and interval", () => {
    const stats = sampleStats([4, 2, 4, 4, 9], 4);
    expect(stats.count).toBe(3);
    expect(stats.n).toBe(5);
    expect(stats.probability).toBe(0.6);
    expect(stats.lower).toBeLessThan(stats.probability);
    expect(stats.upper).toBeGreaterThan(stats.probability);
  });

  it("uses stake divided by total payout for break-even and the quoted return for EV", () => {
    expect(breakEvenProbability(1, 9)).toBeCloseTo(1 / 9, 10);
    expect(expectedValue(0.1, 1, 9)).toBeCloseTo(-0.1, 10);
    expect(Number.isNaN(breakEvenProbability(1, 1))).toBe(true);
  });

  it("accepts decimal commas and grouped amounts without losing the entry", () => {
    expect(parseMoney("$1,50")).toBe(1.5);
    expect(parseMoney("1,000.25")).toBe(1000.25);
    expect(Number.isNaN(parseMoney("0"))).toBe(true);
  });

  it("keeps scanner summaries descriptive of the received ticks", () => {
    const summary = scanMarket([2, 2, 2, 4, 4, 1, 3, 3], [1, 2, 2, 3]);
    expect(summary?.hotDigit).toBe(2);
    expect(summary?.coldDigit).toBe(0);
    expect(summary?.evenRate).toBe(0.625);
    expect(summary?.upRate).toBeCloseTo(2 / 3, 10);
  });
});