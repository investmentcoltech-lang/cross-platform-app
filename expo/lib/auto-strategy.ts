import {
  breakEvenProbability,
  expectedValue,
  outcomeStats,
  isValidSpec,
  type ContractSpec,
  type DigitStats,
} from "./deriv-analysis";

export type AutoEntryAssessment = {
  eligible: boolean;
  reason: string;
  stats: DigitStats;
  breakEven: number;
  expectedValue: number;
  requiredProbability: number;
};

/**
 * Experimental demo-only filter. It compares a historical sample with the
 * quoted break-even probability. It is not a forecast or proof of an edge.
 */
export function assessAutoEntry(
  digits: readonly number[],
  spec: ContractSpec,
  stake: number,
  totalPayout: number,
  minimumSample: number,
  minimumEdge = 0.02,
): AutoEntryAssessment {
  const stats = outcomeStats(digits, spec);
  const breakEven = breakEvenProbability(stake, totalPayout);
  const requiredProbability = breakEven + minimumEdge;
  const ev = expectedValue(stats.probability, stake, totalPayout);

  let reason = "Historical sample is not large enough.";
  let eligible = false;
  if (!isValidSpec(spec)) {
    reason = "The selected contract barrier is invalid.";
  } else if (!Number.isFinite(breakEven)) {
    reason = "The quote has no valid break-even probability.";
  } else if (stats.n < minimumSample) {
    reason = "Waiting for at least " + minimumSample + " valid historical ticks.";
  } else if (stats.probability < requiredProbability) {
    reason = "Historical win rate is below the configured break-even margin.";
  } else if (ev <= 0) {
    reason = "Historical expected value is not positive at this quote.";
  } else {
    eligible = true;
    reason = "Historical filter passed. Demo purchase may proceed.";
  }

  return {
    eligible,
    reason,
    stats,
    breakEven,
    expectedValue: ev,
    requiredProbability,
  };
}

export type AutoRiskState = {
  trades: number;
  netProfit: number;
  consecutiveLosses: number;
};

export type AutoRiskLimits = {
  maxTrades: number;
  maxSessionLoss: number;
  maxConsecutiveLosses: number;
};

export function autoRiskStopReason(
  state: AutoRiskState,
  limits: AutoRiskLimits,
): string | null {
  if (state.trades >= limits.maxTrades) return "Session trade limit reached.";
  if (state.netProfit <= -Math.abs(limits.maxSessionLoss)) return "Session loss limit reached.";
  if (state.consecutiveLosses >= limits.maxConsecutiveLosses) return "Consecutive-loss limit reached.";
  return null;
}
