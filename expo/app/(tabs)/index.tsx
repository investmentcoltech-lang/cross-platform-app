import { useMemo, useState } from "react";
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
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useMarketFeed } from "@/lib/market-feed";
import {
  breakEvenProbability,
  countDigits,
  expectedValue,
  ILLUSTRATIVE_DIGITS,
  parseMoney,
  sampleStats,
} from "@/lib/deriv-analysis";
import { tick } from "@/lib/haptics";
import { useThemeColors } from "@/lib/theme";

const windows = [100, 500, 1000] as const;
const stabilityWindows = [100, 250, 500, 1000] as const;

function percent(value: number, decimals = 2): string {
  return Number.isFinite(value) ? `${(value * 100).toFixed(decimals)}%` : "—";
}

function money(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${value < 0 ? "−" : "+"}$${Math.abs(value).toFixed(3)}`;
}

function AppHeading({ status, example }: { status: string; example: boolean }) {
  const colors = useThemeColors();
  const live = status === "live";
  const failed = status === "error";
  return (
    <View className="mb-group">
      <View className="flex-row items-center justify-between gap-item">
        <View className="flex-1">
          <Text className="text-[28px] font-bold leading-[34px] tracking-[-0.6px]">
            Matches
          </Text>
          <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
            Digit frequency · payout math · paper tests
          </Text>
        </View>
        <View
          accessibilityRole="text"
          accessibilityLabel={live ? "Live tick feed connected" : failed ? "Tick feed unavailable" : "Connecting to tick feed"}
          className="min-h-[36px] flex-row items-center gap-2 rounded-full bg-secondary px-3"
        >
          <View
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: failed ? colors.destructive : live ? colors.primary : colors.mutedForeground }}
          />
          <Text className="text-[12px] font-semibold">
            {live ? "LIVE" : failed ? "RETRY" : "LINKING"}
          </Text>
        </View>
      </View>
      <Text className="mt-3 text-[13px] leading-[18px] text-muted-foreground">
        {example
          ? "Illustrative readings · not a live quote. Past digit rates are not predictions; no trades are placed."
          : "Live readings · past digit rates are not predictions. This app never places trades."}
      </Text>
    </View>
  );
}

function Metric({ label, value, detail, valueClass = "text-foreground" }: {
  label: string;
  value: string;
  detail?: string;
  valueClass?: string;
}) {
  return (
    <View className="min-h-[76px] flex-1 basis-[46%] justify-center py-2">
      <Text className="text-[12px] leading-[16px] text-muted-foreground">{label}</Text>
      <Text className={`mt-1 text-[21px] font-semibold leading-[27px] tabular-nums ${valueClass}`}>
        {value}
      </Text>
      {detail ? <Text className="mt-1 text-[12px] leading-[16px] text-muted-foreground">{detail}</Text> : null}
    </View>
  );
}

export default function MatchesScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const tabClearance = useTabBarClearance();
  const {
    status,
    selectedMarket,
    selectedMarketId,
    forwardTest,
    startForwardTest,
    stopForwardTest,
  } = useMarketFeed();
  const [windowSize, setWindowSize] = useState<number>(500);
  const [selectedDigit, setSelectedDigit] = useState(5);
  const [stakeText, setStakeText] = useState("1.00");
  const [payoutText, setPayoutText] = useState("9.00");
  const [paperNotice, setPaperNotice] = useState("");

  const example = !selectedMarket || selectedMarket.digits.length === 0;
  const sourceDigits = example ? ILLUSTRATIVE_DIGITS : selectedMarket.digits;
  const observed = useMemo(() => sourceDigits.slice(-windowSize), [sourceDigits, windowSize]);
  const counts = useMemo(() => countDigits(observed), [observed]);
  const stats = useMemo(() => sampleStats(observed, selectedDigit), [observed, selectedDigit]);
  const stake = parseMoney(stakeText);
  const totalPayout = parseMoney(payoutText);
  const breakEven = breakEvenProbability(stake, totalPayout);
  const ev = Number.isFinite(breakEven)
    ? expectedValue(stats.probability, stake, totalPayout)
    : Number.NaN;
  const chartData = useMemo(
    () => counts.map((count, digit) => ({ x: `Digit ${digit}`, y: observed.length ? (count / observed.length) * 100 : 0, tick: String(digit) })),
    [counts, observed.length],
  );
  const chartCeiling = Math.min(
    100,
    Math.ceil(
      Math.max(
        20,
        ...chartData.map((point) => point.y + 4),
        Number.isFinite(breakEven) ? breakEven * 100 + 4 : 0,
      ) / 10,
    ) * 10,
  );
  const latestDigits = sourceDigits.slice(-30);
  const validQuote = Number.isFinite(breakEven);
  const canStartTest = !example && status === "live" && validQuote && !forwardTest?.running;
  const contentPadding = {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === "ios" ? 16 : insets.top + 16,
    paddingBottom: Platform.OS === "web" ? tabClearance + 24 : 32,
    width: "100%" as const,
    maxWidth: 640,
    alignSelf: "center" as const,
  };

  const assessment = !validQuote
    ? "Enter a stake above zero and a total payout greater than the stake. Check how Deriv quotes the returned stake."
    : stats.n < 100
      ? "Small sample. Do not interpret this as an edge; keep collecting observations."
      : stats.upper < breakEven
        ? "The upper end of this sample’s 95% interval is below break-even. It provides no evidence of a profitable result at this quote."
        : stats.lower > breakEven
          ? "The lower end is above break-even in this sample only. That is not proof of a persistent edge; validate on fresh ticks."
          : "The interval overlaps break-even. Evidence is inconclusive; the point estimate alone is not a signal.";

  const statRows = stabilityWindows
    .map((size) => ({ size, result: sampleStats(sourceDigits.slice(-size), selectedDigit) }))
    .filter(({ result }) => result.n > 0);

  const beginPaperTest = () => {
    const started = startForwardTest(selectedDigit, stake, totalPayout);
    setPaperNotice(started ? "Paper test started. Only ticks received from now on are counted." : "Choose a live market and a valid quote to start.");
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={contentPadding}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AppHeading status={status} example={example} />

        <View className="mb-item flex-row items-center justify-between gap-item">
          <View className="flex-1">
            <Text className="text-[12px] leading-[16px] text-muted-foreground">MARKET</Text>
            <Text className="mt-1 text-[17px] font-semibold leading-[22px]" numberOfLines={1}>
              {example ? "Choose a live synthetic market" : selectedMarket.name}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose a market"
            onPress={() => router.navigate("/markets")}
            className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control bg-secondary px-3 active:opacity-80"
          >
            <Text className="text-[13px] font-semibold text-primary">Markets</Text>
          </Pressable>
        </View>

        <View className="mb-group rounded-card bg-card p-inset">
          <View className="mb-item flex-row items-baseline justify-between gap-item">
            <Text className="text-[17px] font-semibold leading-[22px]">Digit distribution</Text>
            <Text className="text-[12px] leading-[16px] text-muted-foreground tabular-nums">
              {observed.length} ticks
            </Text>
          </View>
          <BarChart
            data={chartData}
            color={colors.primary}
            unit="%"
            unitSpoken="percent"
            label="Observed frequency"
            selectedLabel={`Digit ${selectedDigit} observed`}
            value={stats.probability * 100}
            period={`${stats.count} matches · ${stats.n} ticks`}
            format={(value) => value.toFixed(1)}
            domain={[0, chartCeiling]}
            goal={validQuote ? { value: breakEven * 100, label: "Break-even", color: colors.mutedForeground } : undefined}
            roles={(_point, index) => (index === selectedDigit ? "emphasis" : "muted")}
            onSelect={(index) => {
              setSelectedDigit(index);
              tick();
            }}
            height={170}
            ratio={0.56}
            summary="Observed past frequency only; it does not forecast the next tick. Tap a bar to compare its quote math."
            accessibilityLabel="Observed percent of ticks ending in each digit from zero to nine"
          />
          <View className="mt-item flex-row flex-wrap gap-stack">
            {windows.map((size) => (
              <Pressable
                key={size}
                accessibilityRole="button"
                accessibilityState={{ selected: windowSize === size }}
                onPress={() => {
                  setWindowSize(size);
                  tick();
                }}
                className={`min-h-[44px] min-w-[64px] items-center justify-center rounded-control px-4 active:opacity-80 ${
                  windowSize === size ? "bg-primary/15" : "bg-secondary"
                }`}
              >
                <Text className={`text-[14px] font-semibold ${windowSize === size ? "text-primary" : "text-foreground"}`}>
                  {size}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text className="mt-stack text-[12px] leading-[16px] text-muted-foreground">
            Tick window · choose a digit by touching its bar
          </Text>
          {!example && selectedMarket?.prices.length ? (
            <Text className="mt-stack text-[12px] leading-[16px] text-muted-foreground">
              Latest quote {selectedMarket.prices.at(-1)?.toFixed(selectedMarket.precision)}
            </Text>
          ) : null}
        </View>

        <View className="mb-group rounded-card bg-card px-inset py-item">
          <Text className="mb-stack text-[17px] font-semibold leading-[22px]">Quote math</Text>
          <View className="flex-row flex-wrap gap-item">
            <Metric label="Break-even" value={percent(breakEven)} detail="Stake ÷ total payout" />
            <Metric
              label="Sample EV / contract"
              value={money(ev)}
              detail="At observed frequency"
              valueClass={Number.isFinite(ev) ? (ev >= 0 ? "text-primary" : "text-destructive") : "text-foreground"}
            />
            <Metric label="95% Wilson interval" value={`${percent(stats.lower)}–${percent(stats.upper)}`} detail="Uncertainty in this sample" />
          </View>
          <Text className="mt-stack text-[12px] leading-[16px] text-muted-foreground">
            EV = (observed win rate × total payout) − stake. Historical frequency is not a forecast.
          </Text>
        </View>

        <View className="mb-group rounded-card bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold leading-[22px]">Contract setup</Text>
          <View className="flex-row gap-item">
            <View className="flex-1">
              <Text className="mb-inline text-[12px] leading-[16px] text-muted-foreground">Stake (USD)</Text>
              <Input
                accessibilityLabel="Stake in US dollars"
                value={stakeText}
                onChangeText={setStakeText}
                keyboardType="decimal-pad"
                returnKeyType="done"
                className="text-[17px] tabular-nums"
              />
            </View>
            <View className="flex-1">
              <Text className="mb-inline text-[12px] leading-[16px] text-muted-foreground">Total payout (USD)</Text>
              <Input
                accessibilityLabel="Total payout in US dollars"
                value={payoutText}
                onChangeText={setPayoutText}
                keyboardType="decimal-pad"
                returnKeyType="done"
                className="text-[17px] tabular-nums"
              />
            </View>
          </View>
          <Text className="mt-stack text-[12px] leading-[16px] text-muted-foreground">
            Enter Deriv’s quoted total return. Check whether it includes the returned stake.
          </Text>
        </View>

        <View className="mb-group rounded-card bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold leading-[22px]">Statistical assessment</Text>
          <Text className="text-[15px] leading-[21px] text-foreground">{assessment}</Text>
          <Text className="mt-stack text-[12px] leading-[16px] text-muted-foreground">
            Observed edge vs break-even: {validQuote ? `${((stats.probability - breakEven) * 100).toFixed(2)} percentage points` : "—"}
          </Text>
        </View>

        <View className="mb-group rounded-card bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold leading-[22px]">Stability checks</Text>
          {statRows.map(({ size, result }, index) => (
            <View
              key={size}
              className={`min-h-[54px] flex-row items-center justify-between gap-item py-stack ${index < statRows.length - 1 ? "border-b border-border/70" : ""}`}
            >
              <View className="flex-1">
                <Text className="text-[14px] font-medium leading-[19px]">Last {size} ticks</Text>
                <Text className="text-[12px] leading-[16px] text-muted-foreground">
                  {result.count} matches · 95% {percent(result.lower)}–{percent(result.upper)}
                </Text>
              </View>
              <Text className="text-[16px] font-semibold leading-[21px] tabular-nums">
                {percent(result.probability, 1)}
              </Text>
            </View>
          ))}
        </View>

        <View className="mb-group rounded-card bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold leading-[22px]">Forward paper test</Text>
          <Text className="text-[13px] leading-[18px] text-muted-foreground">
            Locks the current market, digit, stake and payout. Only ticks received after starting are counted.
          </Text>
          {forwardTest ? (
            <View className="mt-item rounded-control bg-secondary p-inset">
              <Text className="text-[15px] font-semibold leading-[20px]">
                {forwardTest.running ? "Test running" : "Test stopped"} · {forwardTest.marketName} · digit {forwardTest.digit}
              </Text>
              <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
                {forwardTest.wins} wins in {forwardTest.ticks} future ticks · {percent(forwardTest.ticks ? forwardTest.wins / forwardTest.ticks : 0)} observed
              </Text>
              <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
                Break-even {percent(breakEvenProbability(forwardTest.stake, forwardTest.totalPayout))} · paper result {money(forwardTest.wins * forwardTest.totalPayout - forwardTest.ticks * forwardTest.stake)}
              </Text>
              {forwardTest.ticks < 500 ? (
                <Text className="mt-1 text-[12px] leading-[16px] text-muted-foreground">Too few ticks to judge.</Text>
              ) : null}
            </View>
          ) : null}
          {paperNotice ? <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">{paperNotice}</Text> : null}
          {forwardTest?.running ? (
            <Button
              variant="tinted"
              onPress={() => {
                stopForwardTest();
                setPaperNotice("Paper test stopped. No trades were placed.");
              }}
              className="mt-item"
            >
              Stop paper test
            </Button>
          ) : (
            <Button
              onPress={beginPaperTest}
              disabled={!canStartTest}
              className={`mt-item min-h-[52px] ${canStartTest ? "" : "opacity-45"}`}
            >
              {forwardTest ? "Start a new paper test" : "Start paper test"}
            </Button>
          )}
          {example ? (
            <Text className="mt-stack text-[12px] leading-[16px] text-muted-foreground">
              A live market is required; example readings cannot start a test.
            </Text>
          ) : null}
        </View>

        <View className="mb-group">
          <Text className="mb-stack text-[17px] font-semibold leading-[22px]">
            {example ? "Illustrative digits" : "Last 30 digits"}
          </Text>
          <FlatList
            horizontal
            data={latestDigits}
            keyExtractor={(digit, index) => `${index}-${digit}`}
            renderItem={({ item, index }) => (
              <View
                accessibilityLabel={`Tick ${index + 1}, digit ${item}`}
                className={`mr-2 min-h-[36px] min-w-[34px] items-center justify-center rounded-control ${item === selectedDigit ? "bg-primary/15" : "bg-secondary"}`}
              >
                <Text className={`font-mono text-[14px] font-semibold ${item === selectedDigit ? "text-primary" : "text-foreground"}`}>
                  {item}
                </Text>
              </View>
            )}
            showsHorizontalScrollIndicator={false}
          />
          <Text className="mt-stack text-[12px] leading-[16px] text-muted-foreground">
            Oldest at left · descriptive only, not a signal
          </Text>
        </View>

        <Text className="mb-pause text-[12px] leading-[17px] text-muted-foreground">
          COLTECH Deriv Matches Lab · Research tool only. Never risk money you cannot afford to lose.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}