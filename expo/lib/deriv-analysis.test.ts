import { describe, expect, it } from "bun:test";

import {
  advanceForwardTest,
  createForwardTest,
  describeSpec,
  isValidSpec,
  isWin,
  outcomeStats,
  outcomeStreaks,
  paperResult,
  uniformProbability,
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

describe("contract outcomes", () => {
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  it("scores Matches and Differs against the chosen digit", () => {
    expect(outcomeStats(digits, { type: "matches", digit: 7 }).count).toBe(1);
    expect(outcomeStats(digits, { type: "differs", digit: 7 }).count).toBe(9);
  });

  it("scores Over and Under strictly against the barrier", () => {
    expect(outcomeStats(digits, { type: "over", digit: 4 }).count).toBe(5);
    expect(outcomeStats(digits, { type: "under", digit: 4 }).count).toBe(4);
    expect(isWin({ type: "over", digit: 4 }, 4)).toBe(false);
    expect(isWin({ type: "under", digit: 4 }, 4)).toBe(false);
  });

  it("treats zero as even", () => {
    expect(outcomeStats(digits, { type: "even", digit: 0 }).count).toBe(5);
    expect(outcomeStats(digits, { type: "odd", digit: 0 }).count).toBe(5);
    expect(isWin({ type: "even", digit: 3 }, 0)).toBe(true);
  });

  it("rejects barriers that cannot win", () => {
    expect(isValidSpec({ type: "over", digit: 9 })).toBe(false);
    expect(isValidSpec({ type: "under", digit: 0 })).toBe(false);
    expect(isValidSpec({ type: "over", digit: 0 })).toBe(true);
    expect(isValidSpec({ type: "under", digit: 9 })).toBe(true);
    expect(isValidSpec({ type: "matches", digit: 10 })).toBe(false);
    expect(isValidSpec({ type: "even", digit: Number.NaN })).toBe(true);
  });

  it("gives the uniform-digit reference share for each contract", () => {
    expect(uniformProbability({ type: "matches", digit: 3 })).toBe(0.1);
    expect(uniformProbability({ type: "differs", digit: 3 })).toBe(0.9);
    expect(uniformProbability({ type: "over", digit: 6 })).toBe(0.3);
    expect(uniformProbability({ type: "under", digit: 6 })).toBe(0.6);
    expect(uniformProbability({ type: "odd", digit: 0 })).toBe(0.5);
  });

  it("leaves unreadable ticks out of the sample instead of counting them as losses", () => {
    const stats = outcomeStats([2, Number.NaN, 12, -1, 2.5, 4], { type: "even", digit: 0 });
    expect(stats.n).toBe(2);
    expect(stats.count).toBe(2);
    expect(stats.probability).toBe(1);
  });

  it("reports an empty sample as no evidence, with the widest interval", () => {
    const stats = outcomeStats([], { type: "matches", digit: 1 });
    expect(stats).toEqual({ n: 0, count: 0, probability: 0, lower: 0, upper: 1 });
    expect(outcomeStreaks([], { type: "matches", digit: 1 })).toEqual({
      current: 0,
      currentIsWin: null,
      longestWin: 0,
      longestLoss: 0,
    });
  });

  it("keeps the interval inside 0–1 and non-degenerate at the extremes", () => {
    const [lowNone, highNone] = wilsonInterval(0, 100);
    expect(lowNone).toBe(0);
    expect(highNone).toBeGreaterThan(0);
    expect(highNone).toBeLessThan(0.05);
    const [lowAll, highAll] = wilsonInterval(100, 100);
    expect(lowAll).toBeGreaterThan(0.95);
    expect(lowAll).toBeLessThan(1);
    expect(highAll).toBeCloseTo(1, 10);
  });

  it("narrows the interval as the sample grows", () => {
    const small = wilsonInterval(10, 100);
    const large = wilsonInterval(100, 1000);
    expect(large[1] - large[0]).toBeLessThan(small[1] - small[0]);
  });

  it("finds the current run and the longest win and loss runs", () => {
    // even: W W L W W W L L
    const streaks = outcomeStreaks([2, 4, 1, 6, 8, 0, 3, 5], { type: "even", digit: 0 });
    expect(streaks).toEqual({ current: 2, currentIsWin: false, longestWin: 3, longestLoss: 2 });
    expect(outcomeStreaks([5, 5, 5], { type: "matches", digit: 5 })).toEqual({
      current: 3,
      currentIsWin: true,
      longestWin: 3,
      longestLoss: 0,
    });
  });

  it("names contracts the way they are quoted", () => {
    expect(describeSpec({ type: "over", digit: 4 })).toBe("Over 4");
    expect(describeSpec({ type: "odd", digit: 4 })).toBe("Odd");
  });
});

describe("paper forward test", () => {
  const market = { id: "R_100", name: "Volatility 100 Index" };

  it("locks the historical sample and starts with no forward ticks", () => {
    const test = createForwardTest(market, { type: "over", digit: 4 }, 1, 1.95, [5, 9, 1, 4]);
    expect(test?.baselineTicks).toBe(4);
    expect(test?.baselineWins).toBe(2);
    expect(test?.ticks).toBe(0);
    expect(test?.wins).toBe(0);
    expect(test?.running).toBe(true);
  });

  it("refuses an unusable quote or contract", () => {
    expect(createForwardTest(market, { type: "even", digit: 0 }, 1, 1, [2])).toBeNull();
    expect(createForwardTest(market, { type: "even", digit: 0 }, 0, 2, [2])).toBeNull();
    expect(createForwardTest(market, { type: "over", digit: 9 }, 1, 2, [2])).toBeNull();
  });

  it("counts only ticks received after the start, one paper contract each", () => {
    let test = createForwardTest(market, { type: "even", digit: 0 }, 1, 1.9, [1, 1, 1])!;
    for (const digit of [2, 3, 4, Number.NaN]) test = advanceForwardTest(test, digit);
    expect(test.ticks).toBe(3);
    expect(test.wins).toBe(2);
    expect(test.baselineTicks).toBe(3);
    expect(test.baselineWins).toBe(0);
    expect(paperResult(test.wins, test.ticks, test.stake, test.totalPayout)).toBeCloseTo(0.8, 10);
  });

  it("stops counting once the test is stopped", () => {
    const stopped = { ...createForwardTest(market, { type: "odd", digit: 0 }, 1, 1.9, [])!, running: false };
    expect(advanceForwardTest(stopped, 3)).toBe(stopped);
  });
});
