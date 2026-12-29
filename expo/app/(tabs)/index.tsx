import { memo, useMemo, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";

import { BarChart } from "@/components/charts";
import { useTabBarClearance } from "@/components/floating-tab-bar";
import { SegmentedControl } from "@/components/native/SegmentedControl";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useMarketFeed } from "@/lib/market-feed";
import {
  breakEvenProbability,
  countDigits,
  describeSpec,
  expectedValue,
  isValidSpec,
  isWin,
  outcomeStats,
  outcomeStreaks,
  paperResult,
  parseMoney,
  uniformProbability,
  wilsonInterval,
  type ContractSpec,
  type ContractType,
} from "@/lib/deriv-analysis";
import { tick } from "@/lib/haptics";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Mode = "digit" | "barrier" | "parity";

const modeOptions: { label: string; value: Mode }[] = [
  { label: "Matches / Differs", value: "digit" },
  { label: "Over / Under", value: "barrier" },
  { label: "Even / Odd", value: "parity" },
];
const sideOptions: Record<Mode, { label: string; value: ContractType }[]> = {
  digit: [
    { label: "Matches", value: "matches" },
    { label: "Differs", value: "differs" },
  ],
  barrier: [
    { label: "Over", value: "over" },
    { label: "Under", value: "under" },
  ],
  parity: [
    { label: "Even", value: "even" },
    { label: "Odd", value: "odd" },
  ],
};
const sampleSizes = [100, 250, 500, 1000] as const;
const sampleOptions = sampleSizes.map((size) => ({ label: String(size), value: String(size) }));
const allDigits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

function percent(value: number, decimals = 2): string {
  return Number.isFinite(value) ? `${(value * 100).toFixed(decimals)}%` : "—";
}

function interval(lower: number, upper: number): string {
  return `${(lower * 100).toFixed(1)}–${(upper * 100).toFixed(1)}%`;
}

function money(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "—";
  return `${value < 0 ? "−" : "+"}$${Math.abs(value).toFixed(decimals)}`;
}

function SectionTitle({ children, detail }: { children: string; detail?: string }) {
  return (
    <View className="mb-item flex-row items-baseline justify-between gap-item">
      <Text className="flex-1 text-[13px] font-semibold uppercase leading-[18px] tracking-[0.8px] text-muted-foreground">
        {children}
      </Text>
      {detail ? (
        <Text className="text-[13px] leading-[18px] tabular-nums text-muted-foreground">{detail}</Text>
      ) : null}
    </View>
  );
}

function Row({ label, value, detail, last, valueClass }: {
  label: string;
  value: string;
  detail?: string;
  last?: boolean;
  valueClass?: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ""}`}
      className={cn("min-h-[44px] flex-row items-center justify-between gap-item py-stack", !last && "border-b-hairline border-border")}
    >
      <Text className="flex-1 text-[15px] leading-[20px] text-muted-foreground">{label}</Text>
      <View className="items-end">
        <Text className={cn("text-[15px] font-semibold leading-[20px] tabular-nums text-foreground", valueClass)}>
          {value}
        </Text>
        {detail ? (
          <Text className="text-[13px] leading-[18px] tabular-nums text-muted-foreground">{detail}</Text>
        ) : null}
      </View>
    </View>
  );
}

function StatusPill({ status }: { status: string }) {
  const colors = useThemeColors();
  const live = status === "live";
  const failed = status === "error";
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={live ? "Live tick feed connected" : failed ? "Tick feed unavailable" : "Connecting to tick feed"}
      className="min-h-[28px] flex-row items-center gap-2 rounded-control border-hairline border-border px-stack"
    >
      <View
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: failed ? colors.destructive : live ? colors.primary : colors.mutedForeground }}
      />
      <Text className="text-[13px] font-semibold leading-[18px] tracking-[0.6px]">
        {live ? "LIVE" : failed ? "OFFLINE" : "LINKING"}
      </Text>
    </View>
  );
}

/** Columns of the historical-versus-forward table share these widths. */
function CompareRow({ cells, head, last }: { cells: [string, string, string, string]; head?: boolean; last?: boolean }) {
  const tone = head ? "text-[13px] leading-[18px] text-muted-foreground" : "text-[15px] leading-[20px] tabular-nums text-foreground";
  return (
    <View className={cn("min-h-[40px] flex-row items-center gap-stack py-stack", !last && "border-b-hairline border-border")}>
      <Text className={cn(tone, "flex-[1.25]", !head && "text-muted-foreground")}>{cells[0]}</Text>
      <Text className={cn(tone, "flex-1 text-right")}>{cells[1]}</Text>
      <Text className={cn(tone, "flex-1 text-right", !head && "font-semibold")}>{cells[2]}</Text>
      <Text className={cn(tone, "flex-[1.5] text-right")}>{cells[3]}</Text>
    </View>
  );
}

const RecentSequence = memo(function RecentSequence({ digits, spec }: { digits: number[]; spec: ContractSpec }) {
  return (
    <FlatList
      horizontal
      data={digits}
      keyExtractor={(_digit, index) => String(index)}
      renderItem={({ item, index }) => {
        const win = isWin(spec, item);
        return (
          <View
            accessibilityLabel={`Tick ${index + 1}, digit ${item}, ${win ? "win" : "loss"}`}
            className={cn(
              "mr-1 min-h-[32px] min-w-[26px] items-center justify-center rounded-[4px]",
              win ? "bg-primary/15" : "bg-secondary",
            )}
          >
            <Text className={cn("text-[15px] font-semibold leading-[20px] tabular-nums", win ? "text-primary" : "text-muted-foreground")}>
              {item}
            </Text>
          </View>
        );
      }}
      showsHorizontalScrollIndicator={false}
    />
  );
});

function WaitingForTicks({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <View className="mb-group">
      <Text className="text-[15px] font-semibold leading-[20px]">
        {failed ? "Deriv’s tick feed could not be reached" : "Waiting for live ticks from Deriv"}
      </Text>
      <Text className="mt-inline text-[13px] leading-[18px] text-muted-foreground">
        {failed
          ? "No readings are shown until real ticks arrive."
          : "Readings appear once this market’s tick history has been received. Nothing is shown until then."}
      </Text>
      {failed ? (
        <Button variant="tinted" onPress={onRetry} className="mt-item self-start">
          Retry
        </Button>
      ) : (
        <View className="mt-item gap-stack" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View className="h-[44px] w-[45%] rounded-control bg-muted" />
          <View className="h-[150px] rounded-control bg-muted" />
          <View className="h-[20px] rounded-control bg-muted" />
          <View className="h-[20px] w-[70%] rounded-control bg-muted" />
        </View>
      )}
    </View>
  );
}

export default function AnalysisScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const tabClearance = useTabBarClearance();
  const { status, selectedMarket, forwardTest, startForwardTest, stopForwardTest, reconnect } = useMarketFeed();

  const [mode, setMode] = useState<Mode>("digit");
  const [sides, setSides] = useState<Record<Mode, ContractType>>({ digit: "matches", barrier: "over", parity: "even" });
  const [targetDigit, setTargetDigit] = useState(5);
  const [barrier, setBarrier] = useState(4);
  const [sampleSize, setSampleSize] = useState<number>(500);
  const [stakeText, setStakeText] = useState("1.00");
  const [payoutText, setPayoutText] = useState("");
  const [paperNotice, setPaperNotice] = useState("");

  const type = sides[mode];
  const spec = useMemo<ContractSpec>(
    () => ({ type, digit: mode === "digit" ? targetDigit : mode === "barrier" ? barrier : 0 }),
    [type, mode, targetDigit, barrier],
  );

  // Every figure below comes from ticks Deriv actually sent for this market; there is no stand-in data.
  const received = selectedMarket?.digits;
  const hasTicks = !!received && received.length > 0;
  const observed = useMemo(() => (received ? received.slice(-sampleSize) : []), [received, sampleSize]);
  const counts = useMemo(() => countDigits(observed), [observed]);
  const stats = useMemo(() => outcomeStats(observed, spec), [observed, spec]);
  const streaks = useMemo(() => outcomeStreaks(observed, spec), [observed, spec]);
  const recent = useMemo(() => observed.slice(-40), [observed]);
  const stability = useMemo(() => {
    const all = received ?? [];
    return sampleSizes
      .filter((size, index) => index === 0 || all.length >= size)
      .map((size) => ({ size, result: outcomeStats(all.slice(-size), spec) }));
  }, [received, spec]);

  const stake = parseMoney(stakeText);
  const totalPayout = parseMoney(payoutText);
  const breakEven = breakEvenProbability(stake, totalPayout);
  const validQuote = Number.isFinite(breakEven);
  const ev = validQuote ? expectedValue(stats.probability, stake, totalPayout) : Number.NaN;
  const reference = uniformProbability(spec);

  const chartData = useMemo(
    () =>
      counts.map((count, digit) => ({
        x: `Digit ${digit}`,
        y: stats.n ? (count / stats.n) * 100 : 0,
        tick: String(digit),
      })),
    [counts, stats.n],
  );
  const chartCeiling = Math.min(100, Math.ceil(Math.max(20, ...chartData.map((point) => point.y + 4)) / 10) * 10);
  const showGoal = type === "matches" && validQuote && breakEven * 100 < chartCeiling;

  const chooseSide = (next: ContractType) => {
    setSides((current) => ({ ...current, [mode]: next }));
    if (next === "over" && barrier > 8) setBarrier(8);
    if (next === "under" && barrier < 1) setBarrier(1);
    tick();
  };
  const chooseDigit = (digit: number) => {
    if (mode === "parity") return;
    if (!isValidSpec({ type, digit })) return;
    if (mode === "digit") setTargetDigit(digit);
    else setBarrier(digit);
    tick();
  };

  const sampleNote =
    stats.n < 100
      ? "Fewer than 100 ticks: the interval is too wide to read anything into."
      : stats.n < 500
        ? "A small sample. Rates this far apart routinely happen by chance."
        : "The interval is the range the true rate plausibly lies in for this sample. It says nothing about the next tick.";

  const assessment = !validQuote
    ? "Enter the stake and Deriv’s quoted total payout (stake included) to compare this sample with break-even."
    : stats.n < 100
      ? "Sample too small to compare with break-even."
      : stats.upper < breakEven
        ? "Even the top of the 95% interval is below break-even. This sample gives no support for a profitable result at this quote."
        : stats.lower > breakEven
          ? "The whole interval is above break-even in this sample only. That is not proof of a lasting edge; check it on fresh ticks below."
          : "The interval straddles break-even, so the sample is inconclusive at this quote.";

  const canStart = hasTicks && status === "live" && validQuote && isValidSpec(spec) && !forwardTest?.running;
  const beginPaperTest = () => {
    const started = startForwardTest(spec, stake, totalPayout, sampleSize);
    setPaperNotice(
      started
        ? "Paper test started. Only ticks received from now on are counted."
        : "A live market and a valid quote are needed to start.",
    );
  };

  const forward = forwardTest
    ? {
        baseline: wilsonInterval(forwardTest.baselineWins, forwardTest.baselineTicks),
        live: wilsonInterval(forwardTest.wins, forwardTest.ticks),
        breakEven: breakEvenProbability(forwardTest.stake, forwardTest.totalPayout),
        result: paperResult(forwardTest.wins, forwardTest.ticks, forwardTest.stake, forwardTest.totalPayout),
      }
    : null;

  const contentPadding = {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "ios" ? 12 : insets.top + 12,
    paddingBottom: Platform.OS === "web" ? tabClearance + 24 : 32,
    width: "100%" as const,
    maxWidth: 640,
    alignSelf: "center" as const,
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={contentPadding}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="mb-item flex-row items-center justify-between gap-item">
          <Text className="flex-1 text-[22px] font-semibold leading-[28px] tracking-[-0.3px]">Analysis</Text>
          <StatusPill status={status} />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Market: ${selectedMarket?.name ?? "none selected"}. Change market`}
          onPress={() => router.navigate("/markets")}
          className="mb-inset min-h-[52px] flex-row items-center justify-between gap-item border-y-hairline border-border py-stack active:opacity-70"
        >
          <View className="flex-1">
            <Text className="text-[15px] font-semibold leading-[20px]">
              {selectedMarket?.name ?? "No market selected"}
            </Text>
            <Text className="text-[13px] leading-[18px] tabular-nums text-muted-foreground">
              {hasTicks && selectedMarket.prices.length
                ? `Last quote ${selectedMarket.prices[selectedMarket.prices.length - 1].toFixed(selectedMarket.precision)}`
                : "Awaiting ticks"}
            </Text>
          </View>
          <Text className="text-[15px] font-semibold leading-[20px] text-primary">Change</Text>
        </Pressable>

        <View className="mb-group gap-stack">
          <SegmentedControl
            options={modeOptions}
            value={mode}
            onChange={(next) => {
              setMode(next);
              tick();
            }}
          />
          <SegmentedControl options={sideOptions[mode]} value={type} onChange={chooseSide} />
          {mode !== "parity" ? (
            <View className="mt-inline">
              <Text className="mb-stack text-[13px] leading-[18px] text-muted-foreground">
                {mode === "digit" ? "Target digit" : "Barrier"}
              </Text>
              <View className="flex-row flex-wrap gap-stack">
                {allDigits.map((digit) => {
                  const allowed = isValidSpec({ type, digit });
                  const selected = spec.digit === digit;
                  return (
                    <Pressable
                      key={digit}
                      accessibilityRole="button"
                      accessibilityLabel={`${mode === "digit" ? "Digit" : "Barrier"} ${digit}`}
                      accessibilityState={{ selected, disabled: !allowed }}
                      disabled={!allowed}
                      onPress={() => chooseDigit(digit)}
                      className={cn(
                        "min-h-[44px] min-w-[44px] grow basis-[16%] items-center justify-center rounded-control border-hairline active:opacity-70",
                        selected ? "border-primary bg-primary/15" : "border-border",
                        !allowed && "opacity-30",
                      )}
                    >
                      <Text className={cn("text-[15px] font-semibold leading-[20px] tabular-nums", selected ? "text-primary" : "text-foreground")}>
                        {digit}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>

        {!hasTicks ? (
          <WaitingForTicks failed={status === "error"} onRetry={reconnect} />
        ) : (
          <>
            <View className="mb-group">
              <Text className="text-[13px] leading-[18px] text-muted-foreground">
                {describeSpec(spec)} · observed win rate
              </Text>
              <Text
                accessibilityLabel={`${percent(stats.probability)} observed win rate`}
                className="mt-inline text-[34px] font-semibold leading-[41px] tracking-[-0.8px] tabular-nums"
              >
                {percent(stats.probability)}
              </Text>
              <Text className="text-[15px] leading-[20px] tabular-nums text-muted-foreground">
                {stats.count} of {stats.n} received ticks
              </Text>
              <View className="mt-inset">
                <SegmentedControl
                  options={sampleOptions}
                  value={String(sampleSize)}
                  onChange={(next) => {
                    setSampleSize(Number(next));
                    tick();
                  }}
                />
                <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">
                  Rolling sample, in ticks{stats.n < sampleSize ? ` · only ${stats.n} received so far` : ""}
                </Text>
              </View>
            </View>

            <View className="mb-group">
              <SectionTitle detail={`n = ${stats.n}`}>Observed counts</SectionTitle>
              <Row label="Wins" value={String(stats.count)} detail={percent(stats.probability)} />
              <Row label="Losses" value={String(stats.n - stats.count)} detail={percent(stats.n ? 1 - stats.probability : Number.NaN)} />
              <Row label="95% Wilson interval" value={interval(stats.lower, stats.upper)} detail={`${((stats.upper - stats.lower) * 100).toFixed(1)} points wide`} />
              <Row label="If all digits were equally likely" value={percent(reference, 0)} detail="Reference only" />
              <Row
                label="Current streak"
                value={streaks.currentIsWin === null ? "—" : `${streaks.current} ${streaks.currentIsWin ? "win" : "loss"}${streaks.current === 1 ? "" : streaks.currentIsWin ? "s" : "es"}`}
              />
              <Row label="Longest win streak" value={String(streaks.longestWin)} />
              <Row label="Longest loss streak" value={String(streaks.longestLoss)} last />
              <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">
                {sampleNote} A streak does not make any digit due.
              </Text>
            </View>

            <View className="mb-group">
              <SectionTitle>Digit distribution</SectionTitle>
              <BarChart
                data={chartData}
                color={colors.primary}
                unit="%"
                unitSpoken="percent"
                label="Share of ticks"
                selectedLabel={`${describeSpec(spec)} · winning digits`}
                value={stats.probability * 100}
                period={`${stats.count} of ${stats.n} ticks`}
                format={(value) => value.toFixed(1)}
                domain={[0, chartCeiling]}
                goal={showGoal ? { value: breakEven * 100, label: "Break-even", color: colors.mutedForeground } : undefined}
                roles={(_point, index) => (isWin(spec, index) ? "emphasis" : "muted")}
                describe={(point, index) => `${point.x}: ${counts[index]} ticks, ${(point.y ?? 0).toFixed(1)} percent`}
                onSelect={chooseDigit}
                height={160}
                ratio={0.56}
                summary="Share of received ticks ending in each digit. Highlighted bars are the digits that win this contract. Past shares do not forecast the next tick."
                accessibilityLabel="Observed percent of received ticks ending in each digit from zero to nine"
              />
              <View className="mt-item flex-row">
                {allDigits.map((digit) => (
                  <View key={digit} className="flex-1 items-center" accessible accessibilityLabel={`Digit ${digit}: ${counts[digit]} ticks`}>
                    <Text className={cn("text-[13px] leading-[18px] tabular-nums", isWin(spec, digit) ? "font-semibold text-primary" : "text-muted-foreground")}>
                      {counts[digit]}
                    </Text>
                  </View>
                ))}
              </View>
              <Text className="mt-inline text-[13px] leading-[18px] text-muted-foreground">
                Tick counts for digits 0–9{mode !== "parity" ? ` · touch a bar to set the ${mode === "digit" ? "digit" : "barrier"}` : ""}
              </Text>
            </View>

            <View className="mb-group">
              <SectionTitle detail="oldest → newest">{`Last ${recent.length} digits`}</SectionTitle>
              <RecentSequence digits={recent} spec={spec} />
              <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">
                Gold marks a win for {describeSpec(spec)}. Descriptive only.
              </Text>
            </View>

            <View className="mb-group">
              <SectionTitle>Sample-size uncertainty</SectionTitle>
              {stability.map(({ size, result }, index) => (
                <Row
                  key={size}
                  label={`Last ${result.n} ticks`}
                  value={percent(result.probability, 1)}
                  detail={`95% ${interval(result.lower, result.upper)}`}
                  last={index === stability.length - 1}
                />
              ))}
              <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">
                Larger samples narrow the interval. Rates that differ between rows but sit inside each other’s intervals are not a pattern.
              </Text>
            </View>
          </>
        )}

        <View className="mb-group">
          <SectionTitle>Paper forward test</SectionTitle>
          <View className="flex-row gap-item">
            <View className="flex-1">
              <Text className="mb-inline text-[13px] leading-[18px] text-muted-foreground">Stake (USD)</Text>
              <Input
                accessibilityLabel="Stake in US dollars"
                value={stakeText}
                onChangeText={setStakeText}
                keyboardType="decimal-pad"
                returnKeyType="done"
                className="text-[15px] tabular-nums"
              />
            </View>
            <View className="flex-1">
              <Text className="mb-inline text-[13px] leading-[18px] text-muted-foreground">Total payout (USD)</Text>
              <Input
                accessibilityLabel="Total payout in US dollars"
                value={payoutText}
                onChangeText={setPayoutText}
                placeholder="From Deriv’s quote"
                keyboardType="decimal-pad"
                returnKeyType="done"
                className="text-[15px] tabular-nums"
              />
            </View>
          </View>
          <View className="mt-stack">
            <Row label="Contract" value={describeSpec(spec)} detail="One tick each" />
            <Row label="Break-even win rate" value={percent(breakEven)} detail="Stake ÷ total payout" />
            <Row
              label="Sample value per contract"
              value={hasTicks ? money(ev, 3) : "—"}
              detail="At the observed rate"
              valueClass={Number.isFinite(ev) && hasTicks && ev < 0 ? "text-destructive" : undefined}
              last
            />
          </View>
          {hasTicks ? (
            <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">{assessment}</Text>
          ) : null}

          {forwardTest && forward ? (
            <View className="mt-inset rounded-card bg-card px-inset py-item">
              <Text className="text-[15px] font-semibold leading-[20px]">
                {describeSpec(forwardTest.spec)} · {forwardTest.running ? "running" : "stopped"}
              </Text>
              <Text className="mb-stack text-[13px] leading-[18px] text-muted-foreground">
                {forwardTest.marketName} · stake ${forwardTest.stake.toFixed(2)} · payout ${forwardTest.totalPayout.toFixed(2)}
              </Text>
              <CompareRow head cells={["Sample", "Ticks", "Win rate", "95% interval"]} />
              <CompareRow
                cells={[
                  "Historical",
                  String(forwardTest.baselineTicks),
                  percent(forwardTest.baselineTicks ? forwardTest.baselineWins / forwardTest.baselineTicks : Number.NaN, 1),
                  interval(forward.baseline[0], forward.baseline[1]),
                ]}
              />
              <CompareRow
                last
                cells={[
                  "Forward",
                  String(forwardTest.ticks),
                  percent(forwardTest.ticks ? forwardTest.wins / forwardTest.ticks : Number.NaN, 1),
                  forwardTest.ticks ? interval(forward.live[0], forward.live[1]) : "—",
                ]}
              />
              <View className="mt-stack border-t-hairline border-border">
                <Row label="Forward wins" value={`${forwardTest.wins} of ${forwardTest.ticks}`} />
                <Row label="Break-even win rate" value={percent(forward.breakEven)} />
                <Row
                  label="Paper result"
                  value={forwardTest.ticks ? money(forward.result) : "—"}
                  detail="No money involved"
                  valueClass={forward.result < 0 ? "text-destructive" : undefined}
                  last
                />
              </View>
              <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">
                {forwardTest.ticks < 500
                  ? "Too few forward ticks to judge. Historical is the sample at the moment the test was locked."
                  : "If the forward interval overlaps the historical one, the two samples are consistent; neither predicts later ticks."}
              </Text>
            </View>
          ) : (
            <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">
              Starting locks this market, contract, stake and payout, then scores one paper contract on every tick received afterwards and sets it beside the historical sample.
            </Text>
          )}

          {paperNotice ? (
            <Text className="mt-stack text-[13px] leading-[18px] text-foreground">{paperNotice}</Text>
          ) : null}
          {forwardTest?.running ? (
            <Button
              variant="tinted"
              onPress={() => {
                stopForwardTest();
                setPaperNotice("Paper test stopped. No trades were placed.");
              }}
              className="mt-item min-h-[52px]"
            >
              Stop paper test
            </Button>
          ) : (
            <Button
              onPress={beginPaperTest}
              disabled={!canStart}
              accessibilityState={{ disabled: !canStart }}
              className={cn("mt-item min-h-[52px]", !canStart && "opacity-40")}
            >
              {forwardTest ? "Start a new paper test" : "Start paper test"}
            </Button>
          )}
        </View>

        <Text className="mb-pause text-[13px] leading-[18px] text-muted-foreground">
          COLTECH Deriv Matches Lab is a research tool. It never places trades, and past tick statistics are not predictions. Never risk money you cannot afford to lose.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
