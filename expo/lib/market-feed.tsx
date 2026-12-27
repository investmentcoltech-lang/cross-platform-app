import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";

import { digitFromQuote } from "./deriv-analysis";

const PUBLIC_TICK_SOCKET = "wss://api.derivws.com/trading/v1/options/ws/public";
const HISTORY_LIMIT = 1500;

export type FeedStatus = "connecting" | "live" | "reconnecting" | "error";

export type MarketSnapshot = {
  id: string;
  name: string;
  family: string;
  precision: number;
  prices: number[];
  digits: number[];
  lastReceivedAt: number | null;
};

export type ForwardTest = {
  marketId: string;
  marketName: string;
  digit: number;
  stake: number;
  totalPayout: number;
  ticks: number;
  wins: number;
  running: boolean;
};

type MarketFeedValue = {
  status: FeedStatus;
  markets: MarketSnapshot[];
  selectedMarketId: string | null;
  selectedMarket: MarketSnapshot | null;
  forwardTest: ForwardTest | null;
  selectMarket: (id: string) => void;
  startForwardTest: (digit: number, stake: number, totalPayout: number) => boolean;
  stopForwardTest: () => void;
  reconnect: () => void;
};

const MarketFeedContext = createContext<MarketFeedValue | null>(null);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function marketFamily(name: string): string {
  const normalized = name.toLowerCase();
  if (normalized.includes("volatility")) return "Volatility";
  if (normalized.includes("jump")) return "Jump";
  if (normalized.includes("boom")) return "Boom";
  if (normalized.includes("crash")) return "Crash";
  if (normalized.includes("step")) return "Step";
  if (normalized.includes("range break")) return "Range Break";
  return "Synthetic";
}

function marketFromSymbol(symbol: Record<string, unknown>): MarketSnapshot | null {
  const id = asString(symbol.underlying_symbol, asString(symbol.symbol));
  if (!id) return null;
  const name = asString(
    symbol.underlying_symbol_name,
    asString(symbol.display_name, id),
  );
  return {
    id,
    name,
    family: marketFamily(name),
    precision: asNumber(symbol.pip_size, 2),
    prices: [],
    digits: [],
    lastReceivedAt: null,
  };
}

export function MarketFeedProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<FeedStatus>("connecting");
  const [markets, setMarkets] = useState<MarketSnapshot[]>([]);
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [forwardTest, setForwardTest] = useState<ForwardTest | null>(null);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const marketsRef = useRef(new Map<string, MarketSnapshot>());
  const aliasesRef = useRef(new Map<string, string>());
  const selectedRef = useRef<string | null>(null);
  const statusRef = useRef<FeedStatus>("connecting");
  const forwardRef = useRef<ForwardTest | null>(null);

  const setFeedStatus = useCallback((next: FeedStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    const subscriptionTimers: ReturnType<typeof setTimeout>[] = [];

    const send = (payload: Record<string, unknown>) => {
      if (socket?.readyState === 1) socket.send(JSON.stringify(payload));
    };

    const receive = (raw: unknown) => {
      let payload: Record<string, unknown> | null = null;
      try {
        payload = asRecord(JSON.parse(String(raw)) as unknown);
      } catch {
        return;
      }
      if (!payload) return;

      if (payload.error) {
        setFeedStatus("error");
        return;
      }

      const messageType = asString(payload.msg_type);
      if (messageType === "active_symbols") {
        const symbols = Array.isArray(payload.active_symbols) ? payload.active_symbols : [];
        const synthetic = symbols
          .map(asRecord)
          .filter((symbol): symbol is Record<string, unknown> => symbol !== null)
          .filter((symbol) => symbol.market === "synthetic_index")
          .map(marketFromSymbol)
          .filter((market): market is MarketSnapshot => market !== null);

        synthetic.forEach((market, index) => {
          const previous = marketsRef.current.get(market.id);
          marketsRef.current.set(market.id, {
            ...market,
            prices: previous?.prices ?? [],
            digits: previous?.digits ?? [],
            lastReceivedAt: previous?.lastReceivedAt ?? null,
          });
          aliasesRef.current.set(market.id, market.id);
          subscriptionTimers.push(
            setTimeout(() => {
              send({
                ticks_history: market.id,
                end: "latest",
                count: 1000,
                style: "ticks",
                subscribe: 1,
              });
            }, index * 450),
          );
        });

        const first = synthetic[0];
        if (!selectedRef.current && first) {
          selectedRef.current = first.id;
          setSelectedMarketId(first.id);
        }
        return;
      }

      if (messageType === "history") {
        const request = asRecord(payload.echo_req);
        const id = asString(request?.ticks_history);
        const market = marketsRef.current.get(id);
        const history = asRecord(payload.history);
        if (!market || !history || !Array.isArray(history.prices)) return;
        const prices = history.prices.map(Number).filter(Number.isFinite).slice(-HISTORY_LIMIT);
        const precision = asNumber(payload.pip_size, market.precision);
        const digits = prices.map((price) => digitFromQuote(price, precision));
        marketsRef.current.set(id, {
          ...market,
          precision,
          prices,
          digits,
          lastReceivedAt: Date.now(),
        });
        return;
      }

      if (messageType === "tick") {
        const tick = asRecord(payload.tick);
        if (!tick) return;
        const sourceSymbol = asString(tick.symbol, asString(tick.underlying_symbol));
        const id = aliasesRef.current.get(sourceSymbol) ?? sourceSymbol;
        const market = marketsRef.current.get(id);
        const price = Number(tick.quote);
        if (!market || !Number.isFinite(price)) return;

        const precision = asNumber(tick.pip_size, market.precision);
        const digit = digitFromQuote(price, precision);
        const updated: MarketSnapshot = {
          ...market,
          precision,
          prices: [...market.prices.slice(-(HISTORY_LIMIT - 1)), price],
          digits: [...market.digits.slice(-(HISTORY_LIMIT - 1)), digit],
          lastReceivedAt: Date.now(),
        };
        marketsRef.current.set(id, updated);

        const running = forwardRef.current;
        if (running?.running && running.marketId === id) {
          const next = {
            ...running,
            ticks: running.ticks + 1,
            wins: running.wins + (digit === running.digit ? 1 : 0),
          };
          forwardRef.current = next;
          setForwardTest(next);
        }
      }
    };

    const connect = () => {
      if (!active) return;
      setFeedStatus(connectionAttempt === 0 ? "connecting" : "reconnecting");
      try {
        socket = new WebSocket(PUBLIC_TICK_SOCKET);
      } catch {
        setFeedStatus("error");
        retryTimer = setTimeout(connect, 3500);
        return;
      }

      socket.onopen = () => {
        if (!active) return;
        setFeedStatus("live");
        send({ active_symbols: "brief" });
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => send({ ping: 1 }), 25000);
      };
      socket.onmessage = (event) => receive(event.data);
      socket.onerror = () => setFeedStatus("error");
      socket.onclose = () => {
        if (!active) return;
        if (pingTimer) clearInterval(pingTimer);
        setFeedStatus("reconnecting");
        retryTimer = setTimeout(connect, 3500);
      };
    };

    const publishTimer = setInterval(() => {
      if (!active) return;
      setMarkets(
        [...marketsRef.current.values()].sort((left, right) => left.name.localeCompare(right.name)),
      );
    }, 1000);

    connect();
    return () => {
      active = false;
      clearInterval(publishTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (retryTimer) clearTimeout(retryTimer);
      subscriptionTimers.forEach(clearTimeout);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, [connectionAttempt, setFeedStatus]);

  const selectMarket = useCallback((id: string) => {
    selectedRef.current = id;
    setSelectedMarketId(id);
  }, []);

  const startForwardTest = useCallback(
    (digit: number, stake: number, totalPayout: number) => {
      const selectedId = selectedRef.current;
      const market = selectedId ? marketsRef.current.get(selectedId) : undefined;
      if (
        statusRef.current !== "live" ||
        !market ||
        market.digits.length === 0 ||
        !Number.isInteger(digit) ||
        digit < 0 ||
        digit > 9 ||
        !(stake > 0 && totalPayout > stake)
      ) {
        return false;
      }
      const next: ForwardTest = {
        marketId: market.id,
        marketName: market.name,
        digit,
        stake,
        totalPayout,
        ticks: 0,
        wins: 0,
        running: true,
      };
      forwardRef.current = next;
      setForwardTest(next);
      return true;
    },
    [],
  );

  const stopForwardTest = useCallback(() => {
    const current = forwardRef.current;
    if (!current) return;
    const stopped = { ...current, running: false };
    forwardRef.current = stopped;
    setForwardTest(stopped);
  }, []);

  const reconnect = useCallback(() => setConnectionAttempt((attempt) => attempt + 1), []);
  const selectedMarket = markets.find((market) => market.id === selectedMarketId) ?? null;

  const value = useMemo<MarketFeedValue>(
    () => ({
      status,
      markets,
      selectedMarketId,
      selectedMarket,
      forwardTest,
      selectMarket,
      startForwardTest,
      stopForwardTest,
      reconnect,
    }),
    [
      status,
      markets,
      selectedMarketId,
      selectedMarket,
      forwardTest,
      selectMarket,
      startForwardTest,
      stopForwardTest,
      reconnect,
    ],
  );

  return <MarketFeedContext.Provider value={value}>{children}</MarketFeedContext.Provider>;
}

export function useMarketFeed(): MarketFeedValue {
  const value = useContext(MarketFeedContext);
  if (!value) throw new Error("MarketFeedProvider is missing from the app tree");
  return value;
}