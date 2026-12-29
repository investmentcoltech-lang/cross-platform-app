export type DigitStats = {
  n: number;
  count: number;
  probability: number;
  lower: number;
  upper: number;
};

export type MarketScanSummary = {
  ticks: number;
  hotDigit: number;
  coldDigit: number;
  evenRate: number;
  upRate: number;
};

export function digitFromQuote(quote: number, precision: number): number {
  if (!Number.isFinite(quote)) return Number.NaN;
  const places = Math.max(0, Math.min(10, Math.trunc(precision)));
  return Number(quote).toFixed(places).slice(-1).charCodeAt(0) - 48;
}

export function countDigits(digits: readonly number[]): number[] {
  const counts = Array.from({ length: 10 }, () => 0);
  for (const digit of digits) {
    if (Number.isInteger(digit) && digit >= 0 && digit <= 9) counts[digit] += 1;
  }
  return counts;
}

export function wilsonInterval(successes: number, trials: number, z = 1.96): [number, number] {
  if (trials <= 0) return [0, 1];
  const p = successes / trials;
  const z2 = z * z;
  const denominator = 1 + z2 / trials;
  const midpoint = (p + z2 / (2 * trials)) / denominator;
  const halfWidth = (z * Math.sqrt((p * (1 - p) + z2 / (4 * trials)) / trials)) / denominator;
  return [Math.max(0, midpoint - halfWidth), Math.min(1, midpoint + halfWidth)];
}

export function sampleStats(digits: readonly number[], target: number): DigitStats {
  const n = digits.length;
  const count = digits.reduce((sum, digit) => sum + (digit === target ? 1 : 0), 0);
  const [lower, upper] = wilsonInterval(count, n);
  return { n, count, probability: n > 0 ? count / n : 0, lower, upper };
}

/** Deriv's displayed total payout includes the returned stake when quoted that way. */
export function breakEvenProbability(stake: number, totalPayout: number): number {
  return Number.isFinite(stake) && Number.isFinite(totalPayout) && stake > 0 && totalPayout > stake
    ? stake / totalPayout
    : Number.NaN;
}

export function expectedValue(probability: number, stake: number, totalPayout: number): number {
  return probability * totalPayout - stake;
}

/** Accepts a decimal comma or dot, and strips common currency/grouping characters. */
export function parseMoney(value: string): number {
  const cleaned = value.trim().replace(/[$\s]/g, "");
  if (!cleaned) return Number.NaN;
  const commaOnly = cleaned.includes(",") && !cleaned.includes(".");
  const pieces = commaOnly ? cleaned.split(",") : [];
  const decimalComma = commaOnly && pieces.length === 2 && pieces[1].length !== 3;
  const normalized = decimalComma ? `${pieces[0]}.${pieces[1]}` : cleaned.replace(/,/g, "");
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 ? amount : Number.NaN;
}

export function scanMarket(digits: readonly number[], prices: readonly number[]): MarketScanSummary | null {
  if (digits.length === 0) return null;
  const counts = countDigits(digits);
  const upMoves = prices.slice(1).reduce((sum, price, index) => sum + (price > prices[index] ? 1 : 0), 0);
  const comparisons = Math.max(prices.length - 1, 0);
  return {
    ticks: digits.length,
    hotDigit: counts.indexOf(Math.max(...counts)),
    coldDigit: counts.indexOf(Math.min(...counts)),
    evenRate: digits.filter((digit) => digit % 2 === 0).length / digits.length,
    upRate: comparisons > 0 ? upMoves / comparisons : 0,
  };
}
export type ContractType = "matches" | "differs" | "over" | "under" | "even" | "odd";

/** `digit` is the target for Matches/Differs and the barrier for Over/Under; Even/Odd ignore it. */
export type ContractSpec = { type: ContractType; digit: number };

export type StreakSummary = {
  /** Length of the run the sample ends on; 0 for an empty sample. */
  current: number;
  /** Whether that run is wins, losses, or absent. */
  currentIsWin: boolean | null;
  longestWin: number;
  longestLoss: number;
};

export type ForwardTest = {
  marketId: string;
  marketName: string;
  spec: ContractSpec;
  stake: number;
  totalPayout: number;
  /** Outcomes in the historical sample at the moment the test was locked. */
  baselineTicks: number;
  baselineWins: number;
  /** Ticks received after the test started. */
  ticks: number;
  wins: number;
  running: boolean;
};

function isDigit(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 9;
}

export function usesDigit(type: ContractType): boolean {
  return type !== "even" && type !== "odd";
}

/** Over 9 and Under 0 can never win, so they are not offered. */
export function isValidSpec(spec: ContractSpec): boolean {
  if (!usesDigit(spec.type)) return true;
  if (!isDigit(spec.digit)) return false;
  if (spec.type === "over") return spec.digit <= 8;
  if (spec.type === "under") return spec.digit >= 1;
  return true;
}

export function isWin(spec: ContractSpec, digit: number): boolean {
  if (!isDigit(digit) || !isValidSpec(spec)) return false;
  switch (spec.type) {
    case "matches":
      return digit === spec.digit;
    case "differs":
      return digit !== spec.digit;
    case "over":
      return digit > spec.digit;
    case "under":
      return digit < spec.digit;
    case "even":
      return digit % 2 === 0;
    case "odd":
      return digit % 2 === 1;
  }
}

/** Win share if every last digit were equally likely: a reference line, not a forecast. */
export function uniformProbability(spec: ContractSpec): number {
  let wins = 0;
  for (let digit = 0; digit <= 9; digit += 1) wins += isWin(spec, digit) ? 1 : 0;
  return wins / 10;
}

export function describeSpec(spec: ContractSpec): string {
  const name = { matches: "Matches", differs: "Differs", over: "Over", under: "Under", even: "Even", odd: "Odd" }[spec.type];
  return usesDigit(spec.type) ? `${name} ${spec.digit}` : name;
}

/** Counts wins among the received digits; anything that is not a digit 0–9 is left out of the sample. */
export function outcomeStats(digits: readonly number[], spec: ContractSpec): DigitStats {
  let n = 0;
  let count = 0;
  for (const digit of digits) {
    if (!isDigit(digit)) continue;
    n += 1;
    if (isWin(spec, digit)) count += 1;
  }
  const [lower, upper] = wilsonInterval(count, n);
  return { n, count, probability: n > 0 ? count / n : 0, lower, upper };
}

export function outcomeStreaks(digits: readonly number[], spec: ContractSpec): StreakSummary {
  let current = 0;
  let currentIsWin: boolean | null = null;
  let longestWin = 0;
  let longestLoss = 0;
  for (const digit of digits) {
    if (!isDigit(digit)) continue;
    const win = isWin(spec, digit);
    current = win === currentIsWin ? current + 1 : 1;
    currentIsWin = win;
    if (win) longestWin = Math.max(longestWin, current);
    else longestLoss = Math.max(longestLoss, current);
  }
  return { current, currentIsWin, longestWin, longestLoss };
}

/** Locks a paper test against the historical sample; returns null when the quote or contract is unusable. */
export function createForwardTest(
  market: { id: string; name: string },
  spec: ContractSpec,
  stake: number,
  totalPayout: number,
  historical: readonly number[],
): ForwardTest | null {
  if (!isValidSpec(spec) || !Number.isFinite(breakEvenProbability(stake, totalPayout))) return null;
  const baseline = outcomeStats(historical, spec);
  return {
    marketId: market.id,
    marketName: market.name,
    spec: { ...spec },
    stake,
    totalPayout,
    baselineTicks: baseline.n,
    baselineWins: baseline.count,
    ticks: 0,
    wins: 0,
    running: true,
  };
}

/** Scores one newly received tick as one paper contract. Stopped tests and unreadable digits change nothing. */
export function advanceForwardTest(test: ForwardTest, digit: number): ForwardTest {
  if (!test.running || !isDigit(digit)) return test;
  return { ...test, ticks: test.ticks + 1, wins: test.wins + (isWin(test.spec, digit) ? 1 : 0) };
}

/** Paper profit or loss if one contract had been bought on every counted tick. */
export function paperResult(wins: number, ticks: number, stake: number, totalPayout: number): number {
  return wins * totalPayout - ticks * stake;
}
