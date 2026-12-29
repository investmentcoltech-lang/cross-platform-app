import { useMemo, useState } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useMarketFeed, type MarketSnapshot } from "@/lib/market-feed";
import { scanMarket } from "@/lib/deriv-analysis";
import { tick } from "@/lib/haptics";
import { useThemeColors } from "@/lib/theme";

const families = ["All", "Volatility", "Jump", "Boom", "Crash", "Step", "Range Break"] as const;

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function MarketRow({
  market,
  selected,
  onPress,
}: {
  market: MarketSnapshot;
  selected: boolean;
  onPress: () => void;
}) {
  const summary = scanMarket(market.digits.slice(-500), market.prices.slice(-501));
  if (!summary) return null;
  const quote = market.prices.at(-1);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${market.name}, quote ${quote?.toFixed(market.precision)}, ${summary.ticks} ticks, observed hot digit ${summary.hotDigit}, cold digit ${summary.coldDigit}, even ${percent(summary.evenRate)}, up ${percent(summary.upRate)}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      className="min-h-[76px] justify-center py-stack active:bg-secondary/60"
    >
      <View className="flex-row items-baseline justify-between gap-item">
        <Text className="flex-1 text-[16px] font-semibold leading-[21px]" numberOfLines={1}>
          {market.name}
        </Text>
        <Text className="font-mono text-[15px] font-semibold leading-[20px] tabular-nums text-primary">
          {quote?.toFixed(market.precision) ?? "—"}
        </Text>
      </View>
      <View className="mt-1 flex-row flex-wrap items-center justify-between gap-x-item gap-y-inline">
        <Text className="text-[12px] leading-[16px] text-muted-foreground">
          {market.family} · {summary.ticks} ticks
        </Text>
        <Text className="text-[12px] leading-[16px] text-muted-foreground">
          Hot {summary.hotDigit} · cold {summary.coldDigit} · even {percent(summary.evenRate)} · up {percent(summary.upRate)}
        </Text>
      </View>
    </Pressable>
  );
}

export default function MarketsScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const tabClearance = useTabBarClearance();
  const { status, markets, selectedMarketId, selectMarket, reconnect } = useMarketFeed();
  const [family, setFamily] = useState<(typeof families)[number]>("All");
  const available = useMemo(
    () => markets.filter((market) => market.digits.length > 0 && (family === "All" || market.family === family)),
    [family, markets],
  );
  const contentPadding = {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === "ios" ? 16 : insets.top + 16,
    paddingBottom: Platform.OS === "web" ? tabClearance + 24 : 24,
    width: "100%" as const,
    maxWidth: 640,
    alignSelf: "center" as const,
  };

  const header = (
    <View className="mb-item">
      <Text className="text-[22px] font-semibold leading-[28px] tracking-[-0.3px]">Markets</Text>
      <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
        {status === "live" ? "Deriv synthetic indices · live ticks" : status === "error" ? "Deriv’s public feed needs a reconnect" : "Connecting to Deriv’s public feed"}
      </Text>
      <View className="my-inset flex-row items-center justify-between gap-item border-y-hairline border-border py-stack">
        <Text className="flex-1 text-[13px] leading-[18px] text-muted-foreground">
          Hot, cold, even and up values describe past ticks only. They are not forecasts or trading signals.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={reconnect}
          className="min-h-[44px] justify-center px-stack active:opacity-70"
        >
          <Text className="text-[15px] font-semibold text-primary">Reconnect</Text>
        </Pressable>
      </View>
      <Text className="mb-stack text-[12px] leading-[16px] text-muted-foreground">MARKET FAMILY</Text>
      <View className="-mx-5">
        <FlatList
          horizontal
          data={[...families]}
          keyExtractor={(item) => item}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: family === item }}
              onPress={() => {
                setFamily(item);
                tick();
              }}
              className={`min-h-[44px] items-center justify-center rounded-control border-hairline px-4 active:opacity-70 ${family === item ? "border-primary bg-primary/15" : "border-border"}`}
            >
              <Text className={`text-[13px] font-semibold ${family === item ? "text-primary" : "text-foreground"}`}>
                {item}
              </Text>
            </Pressable>
          )}
          showsHorizontalScrollIndicator={false}
        />
      </View>
    </View>
  );

  return (
    <FlatList
      data={available}
      keyExtractor={(market) => market.id}
      renderItem={({ item }) => (
        <MarketRow
          market={item}
          selected={item.id === selectedMarketId}
          onPress={() => {
            selectMarket(item.id);
            tick();
            router.navigate("/");
          }}
        />
      )}
      ItemSeparatorComponent={() => <View className="h-hairline bg-border" />}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <View className="rounded-card bg-card p-inset">
          <Text className="text-[16px] font-semibold leading-[21px]">
            {status === "error" ? "Live tick feed unavailable" : "Waiting for market ticks"}
          </Text>
          <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
            {status === "error" ? "The scanner will fill in when Deriv’s public feed reconnects." : "Market readings appear here as Deriv sends history and new ticks."}
          </Text>
          <Button onPress={reconnect} className="mt-item self-start" variant="tinted">
            Try reconnecting
          </Button>
        </View>
      }
      contentContainerStyle={contentPadding}
      showsVerticalScrollIndicator={false}
      accessibilityRole="list"
      accessibilityLabel="Synthetic markets"
      contentInsetAdjustmentBehavior="automatic"
    />
  );
}