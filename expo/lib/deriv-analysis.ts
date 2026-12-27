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

/** Fixed, clearly labelled demonstration readings shown only until real ticks arrive. */
export const ILLUSTRATIVE_DIGITS = (() => {
  let state = 0x51f15e;
  return Array.from({ length: 1000 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * 10);
  });
})();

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