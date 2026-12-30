import { describe, expect, it } from "bun:test";

import { assessAutoEntry, autoRiskStopReason } from "./auto-strategy";

describe("demo automation entry filter", () => {
  it("waits until the minimum historical sample is available", () => {
    const result = assessAutoEntry([9, 9, 9], { type: "differs", digit: 0 }, 1, 1.25, 500);
    expect(result.eligible).toBe(false);
    expect(result.reason).toContain("500");
  });

  it("requires observed historical rate and expected value to clear the quote", () => {
    const digits = Array.from({ length: 500 }, (_, index) => index % 10 === 0 ? 0 : 1);
    const result = assessAutoEntry(digits, { type: "differs", digit: 0 }, 1, 1.25, 500, 0.02);
    expect(result.eligible).toBe(true);
    expect(result.stats.probability).toBe(0.9);
    expect(result.expectedValue).toBeGreaterThan(0);
  });

  it("rejects a historical rate below the configured break-even margin", () => {
    const digits = Array.from({ length: 500 }, (_, index) => index % 2);
    const result = assessAutoEntry(digits, { type: "matches", digit: 0 }, 1, 1.25, 500, 0.02);
    expect(result.eligible).toBe(false);
  });

  it("rejects impossible barriers", () => {
    const digits = Array.from({ length: 500 }, () => 9);
    const result = assessAutoEntry(digits, { type: "over", digit: 9 }, 1, 2, 500);
    expect(result.eligible).toBe(false);
    expect(result.reason).toContain("invalid");
  });
});

describe("demo automation risk limits", () => {
  const limits = { maxTrades: 5, maxSessionLoss: 2, maxConsecutiveLosses: 2 };

  it("stops at the trade count", () => {
    expect(autoRiskStopReason({ trades: 5, netProfit: 0, consecutiveLosses: 0 }, limits)).toContain("trade limit");
  });

  it("stops when the session loss cap is reached", () => {
    expect(autoRiskStopReason({ trades: 1, netProfit: -2, consecutiveLosses: 1 }, limits)).toContain("loss limit");
  });

  it("stops after two consecutive losses", () => {
    expect(autoRiskStopReason({ trades: 2, netProfit: -0.5, consecutiveLosses: 2 }, limits)).toContain("Consecutive-loss");
  });

  it("allows a session inside all limits", () => {
    expect(autoRiskStopReason({ trades: 2, netProfit: 0.5, consecutiveLosses: 0 }, limits)).toBeNull();
  });
});
