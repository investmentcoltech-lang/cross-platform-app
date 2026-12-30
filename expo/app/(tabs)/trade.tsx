import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useTabBarClearance } from "@/components/floating-tab-bar";
import { useMarketFeed } from "@/lib/market-feed";
import { assessAutoEntry, autoRiskStopReason } from "@/lib/auto-strategy";
import type { ContractSpec, ContractType } from "@/lib/deriv-analysis";

const API = "https://api.derivws.com/trading/v1/options";
type Mode = "demo" | "real";
type Contract = "DIGITMATCH" | "DIGITDIFF" | "DIGITOVER" | "DIGITUNDER" | "DIGITEVEN" | "DIGITODD";
type Account = { account_id: string; account_type: string; currency: string };
type Quote = { id: string; askPrice: number; payout: number; spot?: number; longcode?: string };
type Message = Record<string, any>;

function asRecord(value: unknown): Message {
  return value !== null && typeof value === "object" ? value as Message : {};
}
function getError(value: unknown): string {
  const message = asRecord(value);
  const error = asRecord(message.error);
  return typeof error.message === "string" ? error.message : "Deriv could not complete the request.";
}
function isMode(account: Account, mode: Mode): boolean {
  const type = account.account_type.toLowerCase();
  return mode === "demo" ? type.includes("demo") || type.includes("virtual") : type.includes("real");
}

export default function TradeScreen() {
  const insets = useSafeAreaInsets();
  const tabClearance = useTabBarClearance();
  const { selectedMarket, status: feedStatus } = useMarketFeed();
  const socket = useRef<WebSocket | null>(null);
  const requestId = useRef(0);
  const pending = useRef(new Map<number, { resolve: (value: Message) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>());
  const [appId, setAppId] = useState("");
  const [token, setToken] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");
  const [mode, setMode] = useState<Mode>("demo");
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Demo mode is selected. Connect a Deriv account to begin.");
  const [currency, setCurrency] = useState("USD");
  const [stake, setStake] = useState("0.35");
  const [duration, setDuration] = useState("1");
  const [contract, setContract] = useState<Contract>("DIGITDIFF");
  const [digit, setDigit] = useState("6");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [lastTrade, setLastTrade] = useState("");
  const [tradeCount, setTradeCount] = useState(0);
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoStatus, setAutoStatus] = useState("Automation is off. Demo account only.");
  const [autoTradeCount, setAutoTradeCount] = useState(0);
  const [autoPnl, setAutoPnl] = useState(0);
  const [autoConsecutiveLosses, setAutoConsecutiveLosses] = useState(0);
  const [autoMaxTrades, setAutoMaxTrades] = useState("5");
  const [autoMaxLoss, setAutoMaxLoss] = useState("2");
  const autoBusy = useRef(false);
  const lastAutoTickAt = useRef<number | null>(null);
  const lastAutoAttemptAt = useRef(0);
  const autoOpenContracts = useRef(new Set<string>());

  const filteredAccounts = useMemo(() => accounts.filter((account) => isMode(account, mode)), [accounts, mode]);
  const market = selectedMarket;
  const isDigitContract = contract !== "DIGITEVEN" && contract !== "DIGITODD";
  const amount = Number(stake);
  const ticks = Number(duration);
  const canQuote = connected && !!market && Number.isFinite(amount) && amount > 0 && amount <= 1 && Number.isInteger(ticks) && ticks >= 1 && ticks <= 10 && (!isDigitContract || /^[0-9]$/.test(digit));
  const canBuy = mode === "demo" && !autoEnabled && !!quote && canQuote && tradeCount < 10;

  const rejectPending = (error: Error) => {
    for (const entry of pending.current.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.current.clear();
  };

  const send = (payload: Message): Promise<Message> => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Trading connection is not open."));
    const id = ++requestId.current;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.current.delete(id);
        reject(new Error("Deriv did not respond in time. Please try again."));
      }, 12000);
      pending.current.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...payload, req_id: id }));
    });
  };

  const disconnect = () => {
    rejectPending(new Error("Trading connection closed."));
    socket.current?.close();
    socket.current = null;
    setConnected(false);
    setAutoEnabled(false);
    setAutoStatus("Automation stopped because the trading connection closed.");
    autoOpenContracts.current.clear();
    setQuote(null);
    setLastTrade("");
  };

  useEffect(() => () => {
    rejectPending(new Error("Screen closed."));
    socket.current?.close();
    socket.current = null;
  }, []);

  useEffect(() => {
    if (!autoEnabled) return;
    if (mode !== "demo") {
      setAutoEnabled(false);
      setAutoStatus("Automation is restricted to demo accounts.");
      return;
    }
    if (!connected || feedStatus !== "live" || !market || !market.lastReceivedAt) return;
    const tickAt = market.lastReceivedAt;
    if (lastAutoTickAt.current === tickAt) return;
    lastAutoTickAt.current = tickAt;
    if (Date.now() - tickAt > 10000) {
      setAutoStatus("Waiting for a fresh live market tick.");
      return;
    }

    const riskReason = autoRiskStopReason(
      { trades: autoTradeCount, netProfit: autoPnl, consecutiveLosses: autoConsecutiveLosses },
      {
        maxTrades: Math.max(1, Math.min(20, Math.trunc(Number(autoMaxTrades)) || 5)),
        maxSessionLoss: Math.max(0.1, Number(autoMaxLoss) || 2),
        maxConsecutiveLosses: 2,
      },
    );
    if (riskReason) {
      setAutoEnabled(false);
      setAutoStatus(riskReason + " Automation stopped.");
      return;
    }
    if (autoBusy.current || autoOpenContracts.current.size > 0) return;
    if (Date.now() - lastAutoAttemptAt.current < 30000) return;
    if (market.digits.length < 500) {
      setAutoStatus("Collecting at least 500 live/history ticks before evaluating entries.");
      return;
    }

    const typeMap: Record<Contract, ContractType> = {
      DIGITMATCH: "matches",
      DIGITDIFF: "differs",
      DIGITOVER: "over",
      DIGITUNDER: "under",
      DIGITEVEN: "even",
      DIGITODD: "odd",
    };
    const spec: ContractSpec = { type: typeMap[contract], digit: Number(digit) };
    const amountNow = Number(stake);
    const durationNow = Number(duration);
    if (!Number.isFinite(amountNow) || amountNow <= 0 || amountNow > 1 || !Number.isInteger(durationNow) || durationNow < 1 || durationNow > 10) {
      setAutoStatus("Check the stake and duration in the order ticket.");
      return;
    }

    autoBusy.current = true;
    lastAutoAttemptAt.current = Date.now();
    setAutoStatus("Evaluating the latest quote against the 500-tick historical sample…");
    void (async () => {
      try {
        const request: Message = {
          proposal: 1,
          amount: amountNow,
          basis: "stake",
          contract_type: contract,
          currency,
          duration: durationNow,
          duration_unit: "t",
          underlying_symbol: market.id,
        };
        if (contract !== "DIGITEVEN" && contract !== "DIGITODD") request.barrier = digit;
        const proposalResponse = await send(request);
        const proposal = asRecord(proposalResponse.proposal);
        if (typeof proposal.id !== "string") throw new Error("Deriv did not return an automation quote.");
        const askPrice = Number(proposal.ask_price);
        const payout = Number(proposal.payout);
        const assessment = assessAutoEntry(market.digits.slice(-500), spec, amountNow, payout, 500, 0.02);
        setAutoStatus(
          assessment.reason + " Historical win rate " +
          (assessment.stats.probability * 100).toFixed(1) + "%; break-even " +
          (assessment.breakEven * 100).toFixed(1) + "%."
        );
        if (!assessment.eligible || !Number.isFinite(askPrice) || !Number.isFinite(payout)) return;

        const buyResponse = await send({ buy: proposal.id, price: askPrice });
        const buy = asRecord(buyResponse.buy);
        if (!buy.contract_id) throw new Error("Deriv did not confirm the automated demo purchase.");
        const contractId = String(buy.contract_id);
        autoOpenContracts.current.add(contractId);
        setAutoTradeCount((count) => count + 1);
        setAutoStatus("Demo contract " + contractId + " purchased. Waiting for settlement.");
        await send({ proposal_open_contract: 1, contract_id: Number(buy.contract_id), subscribe: 1 });
      } catch (error) {
        setAutoStatus(error instanceof Error ? error.message : "Automation request failed.");
      } finally {
        autoBusy.current = false;
      }
    })();
  }, [autoEnabled, mode, connected, feedStatus, market, contract, digit, stake, duration, currency, autoTradeCount, autoPnl, autoConsecutiveLosses, autoMaxTrades, autoMaxLoss]);

  const getAccounts = async () => {
    if (!appId.trim() || !token.trim()) {
      setNotice("Enter your Deriv App ID and API token.");
      return;
    }
    setBusy(true);
    setNotice("Loading your Deriv accounts…");
    disconnect();
    try {
      const response = await fetch(API + "/accounts", {
        headers: { Authorization: "Bearer " + token.trim(), "Deriv-App-ID": appId.trim() },
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(getError(payload));
      const data = asRecord(payload).data;
      const parsed = Array.isArray(data) ? data.flatMap((item) => {
        const row = asRecord(item);
        if (typeof row.account_id !== "string") return [];
        return [{
          account_id: row.account_id,
          account_type: typeof row.account_type === "string" ? row.account_type : "",
          currency: typeof row.currency === "string" ? row.currency : "USD",
        }];
      }) : [];
      setAccounts(parsed);
      const first = parsed.find((item) => isMode(item, "demo"));
      setAccountId(first?.account_id ?? "");
      setNotice(parsed.length ? "Accounts loaded. Demo is selected by default." : "No Options accounts were returned.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load accounts.");
    } finally {
      setBusy(false);
    }
  };

  const connectAccount = async () => {
    const selected = filteredAccounts.find((item) => item.account_id === accountId);
    if (!selected) {
      setNotice("Choose an account for the selected mode.");
      return;
    }
    if (mode === "real") {
      setNotice("Real-account execution is disabled in this preview until secure server-side OAuth is configured and reviewed.");
      return;
    }
    setBusy(true);
    setNotice("Requesting a secure Deriv trading session…");
    disconnect();
    try {
      const response = await fetch(API + "/accounts/" + encodeURIComponent(accountId) + "/otp", {
        method: "POST",
        headers: { Authorization: "Bearer " + token.trim(), "Deriv-App-ID": appId.trim() },
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(getError(payload));
      const url = asRecord(asRecord(payload).data).url;
      if (typeof url !== "string" || !url.startsWith("wss://api.derivws.com/")) throw new Error("Deriv did not return a valid trading session URL.");
      const ws = new WebSocket(url);
      socket.current = ws;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Deriv connection timed out.")), 12000);
        ws.onopen = () => { clearTimeout(timer); resolve(); };
        ws.onerror = () => { clearTimeout(timer); reject(new Error("Could not connect to Deriv trading."));
        };
        ws.onclose = () => {
          setConnected(false);
          rejectPending(new Error("Deriv closed the trading connection."));
        };
        ws.onmessage = (event) => {
          let message: Message;
          try { message = asRecord(JSON.parse(String(event.data))); } catch { return; }
          const id = Number(message.req_id);
          const waiting = pending.current.get(id);
          if (waiting) {
            clearTimeout(waiting.timer);
            pending.current.delete(id);
            if (message.error) waiting.reject(new Error(getError(message)));
            else waiting.resolve(message);
          }
          const open = asRecord(message.proposal_open_contract);
          if (open.contract_id) {
            const status = String(open.status ?? "open").toUpperCase();
            const profit = Number(open.profit);
            setLastTrade("Contract " + open.contract_id + " · " + status + (Number.isFinite(profit) ? " · P/L " + profit.toFixed(2) : ""));
            const contractId = String(open.contract_id);
            const settled = open.is_sold === 1 || open.is_sold === true || ["WON", "LOST", "SOLD"].includes(status);
            if (autoOpenContracts.current.has(contractId) && settled) {
              autoOpenContracts.current.delete(contractId);
              if (Number.isFinite(profit)) {
                setAutoPnl((value) => value + profit);
                setAutoConsecutiveLosses((value) => profit < 0 ? value + 1 : 0);
                setAutoStatus("Demo contract settled. Result: " + profit.toFixed(2) + " " + currency + ".");
              }
            }
          }
        };
      });
      socket.current = ws;
      const balanceResponse = await send({ balance: 1 });
      const balance = asRecord(balanceResponse.balance);
      if (typeof balance.currency === "string") setCurrency(balance.currency);
      setConnected(true);
      setNotice("Connected to " + mode.toUpperCase() + " account " + accountId + ". Balance: " + String(balance.balance ?? "available") + " " + String(balance.currency ?? selected.currency) + ".");
    } catch (error) {
      disconnect();
      setNotice(error instanceof Error ? error.message : "Could not connect to Deriv.");
    } finally {
      setBusy(false);
    }
  };

  const requestQuote = async () => {
    if (!canQuote || !market) return;
    setBusy(true);
    setQuote(null);
    setNotice("Requesting the latest Deriv price…");
    try {
      const request: Message = {
        proposal: 1,
        amount,
        basis: "stake",
        contract_type: contract,
        currency,
        duration: ticks,
        duration_unit: "t",
        underlying_symbol: market.id,
      };
      if (isDigitContract) request.barrier = digit;
      const response = await send(request);
      const proposal = asRecord(response.proposal);
      if (typeof proposal.id !== "string") throw new Error("Deriv did not return a valid price proposal.");
      const next = {
        id: proposal.id,
        askPrice: Number(proposal.ask_price),
        payout: Number(proposal.payout),
        spot: Number(proposal.spot),
        longcode: typeof proposal.longcode === "string" ? proposal.longcode : undefined,
      };
      if (!Number.isFinite(next.askPrice) || !Number.isFinite(next.payout)) throw new Error("The quote returned by Deriv was incomplete.");
      setQuote(next);
      setNotice("Quote received. Review the price and payout before purchasing.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not get a quote.");
    } finally {
      setBusy(false);
    }
  };

  const buyContract = async () => {
    if (!canBuy || !quote) return;
    if (mode === "real") {
      setNotice("Real-account purchases are disabled until secure server-side OAuth is configured and reviewed.");
      return;
    }
    setBusy(true);
    setNotice("Submitting the purchase to Deriv…");
    try {
      const response = await send({ buy: quote.id, price: quote.askPrice });
      const buy = asRecord(response.buy);
      const id = buy.contract_id;
      if (!id) throw new Error("Deriv did not confirm a contract purchase.");
      setTradeCount((count) => count + 1);
      setLastTrade("Purchased contract " + String(id) + " · " + mode.toUpperCase());
      setNotice("Purchase confirmed by Deriv. Monitoring contract status.");
      void send({ proposal_open_contract: 1, contract_id: Number(id), subscribe: 1 }).catch(() => undefined);
      setQuote(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The purchase was not confirmed.");
    } finally {
      setBusy(false);
    }
  };

  const padding = {
    paddingHorizontal: 18,
    paddingTop: Platform.OS === "ios" ? 12 : insets.top + 12,
    paddingBottom: Platform.OS === "web" ? tabClearance + 28 : 36,
    width: "100%" as const,
    maxWidth: 640,
    alignSelf: "center" as const,
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={padding} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View className="mb-group flex-row items-center justify-between">
          <View>
            <Text className="text-[23px] font-semibold leading-[30px]">Trade</Text>
            <Text className="text-[13px] text-muted-foreground">Manual execution · Deriv Options</Text>
          </View>
          <View className="rounded-full border border-border px-3 py-2">
            <Text className="text-[12px] font-semibold">{connected ? "CONNECTED" : "OFFLINE"}</Text>
          </View>
        </View>

        <View className="mb-group rounded-card border border-border bg-card p-inset">
          <Text className="mb-stack text-[13px] font-semibold uppercase tracking-[1px] text-muted-foreground">Account mode</Text>
          <View className="flex-row gap-2">
            <Button variant={mode === "demo" ? "default" : "tinted"} className="flex-1" onPress={() => { setAutoEnabled(false); setMode("demo"); setQuote(null); setAccountId(accounts.find((item) => isMode(item, "demo"))?.account_id ?? ""); disconnect(); }}>DEMO</Button>
            <Button variant={mode === "real" ? "default" : "tinted"} className="flex-1" onPress={() => { setAutoEnabled(false); setMode("real"); setQuote(null); setAccountId(accounts.find((item) => isMode(item, "real"))?.account_id ?? ""); disconnect(); }}>REAL</Button>
          </View>
          {mode === "real" ? (
            <Text className="mt-item text-[13px] leading-[19px] text-muted-foreground">Real-account execution is intentionally locked in this preview. We will enable it only after secure OAuth and server-side credential handling are configured and tested.</Text>
          ) : null}
        </View>

        <View className="mb-group rounded-card border border-border bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold">Connect Deriv</Text>
          <Text className="mb-inline text-[12px] text-muted-foreground">Deriv App ID</Text>
          <Input value={appId} onChangeText={setAppId} keyboardType="number-pad" placeholder="Registered App ID" autoCapitalize="none" className="mb-item" />
          <Text className="mb-inline text-[12px] text-muted-foreground">Personal API token</Text>
          <Input value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" placeholder="Token with trade permission" />
          <Button onPress={getAccounts} disabled={busy || !appId.trim() || !token.trim()} className="mt-item">{busy ? "Please wait…" : "Load accounts"}</Button>
          {accounts.length > 0 ? (
            <View className="mt-item">
              <Text className="mb-stack text-[12px] text-muted-foreground">AVAILABLE {mode.toUpperCase()} ACCOUNTS</Text>
              {filteredAccounts.map((item) => (
                <Button key={item.account_id} variant={accountId === item.account_id ? "default" : "tinted"} className="mb-stack" onPress={() => { setAccountId(item.account_id); setQuote(null); }}>{item.account_id} · {item.currency}</Button>
              ))}
              {filteredAccounts.length === 0 ? <Text className="text-[13px] text-muted-foreground">No {mode} account was returned for this token.</Text> : null}
            </View>
          ) : null}
          <Button onPress={connected ? disconnect : connectAccount} disabled={busy || !accountId || mode === "real"} variant={connected ? "tinted" : "default"} className="mt-item">
            {connected ? "Disconnect account" : "Connect selected account"}
          </Button>
          <Text className="mt-stack text-[12px] leading-[18px] text-muted-foreground">Use a demo-only token in this preview. The token is held in screen memory and not saved to device storage. Never paste a real-account token here.</Text>
        </View>

        <View className="mb-group rounded-card border border-border bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold">Order ticket</Text>
          <Text className="mb-inline text-[12px] text-muted-foreground">Market</Text>
          <Text className="mb-item text-[15px] font-semibold">{market ? market.name + " · " + market.id : "Select a market in the Markets tab"}</Text>
          <Text className="mb-inline text-[12px] text-muted-foreground">Contract</Text>
          <View className="mb-item flex-row flex-wrap gap-2">
            {([
              ["DIGITMATCH", "Matches"], ["DIGITDIFF", "Differs"], ["DIGITOVER", "Over"],
              ["DIGITUNDER", "Under"], ["DIGITEVEN", "Even"], ["DIGITODD", "Odd"],
            ] as [Contract, string][]).map(([value, label]) => (
              <Button key={value} variant={contract === value ? "default" : "tinted"} onPress={() => { setContract(value); setQuote(null); }}>{label}</Button>
            ))}
          </View>
          {isDigitContract ? (
            <>
              <Text className="mb-inline text-[12px] text-muted-foreground">Target digit / barrier</Text>
              <Input value={digit} onChangeText={(value) => { setDigit(value.replace(/[^0-9]/g, "").slice(0, 1)); setQuote(null); }} keyboardType="number-pad" placeholder="0–9" className="mb-item" />
            </>
          ) : null}
          <Text className="mb-inline text-[12px] text-muted-foreground">Stake (maximum $1 per contract in this first release)</Text>
          <Input value={stake} onChangeText={(value) => { setStake(value); setQuote(null); }} keyboardType="decimal-pad" className="mb-item" />
          <Text className="mb-inline text-[12px] text-muted-foreground">Duration in ticks (1–10)</Text>
          <Input value={duration} onChangeText={(value) => { setDuration(value.replace(/[^0-9]/g, "").slice(0, 2)); setQuote(null); }} keyboardType="number-pad" className="mb-item" />
          <Button onPress={requestQuote} disabled={!canQuote || busy}>{busy ? "Working…" : "Get live quote"}</Button>
          {quote ? (
            <View className="mt-item rounded-control border border-border p-inset">
              <Text className="text-[12px] uppercase text-muted-foreground">Live Deriv quote</Text>
              <Text className="mt-1 text-[24px] font-semibold">{quote.askPrice.toFixed(2)} {currency}</Text>
              <Text className="text-[13px] text-muted-foreground">Potential payout: {quote.payout.toFixed(2)} {currency}</Text>
              {quote.longcode ? <Text className="mt-stack text-[12px] leading-[18px] text-muted-foreground">{quote.longcode}</Text> : null}
              <Button onPress={buyContract} disabled={!canBuy || busy} className="mt-item">{mode === "real" ? "Confirm REAL purchase" : "Confirm DEMO purchase"}</Button>
              {mode === "real" ? <Text className="mt-stack text-[12px] leading-[18px] text-muted-foreground">Real-money orders are disabled in this preview.</Text> : null}
            </View>
          ) : null}
          <Text className="mt-stack text-[12px] leading-[18px] text-muted-foreground">Trade controls are manual only in this phase. No strategy runs automatically. The first release caps stake at 1 account-currency unit and 10 purchases per session.</Text>
        </View>

        <View className="mb-group rounded-card border border-border bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold">Automated demo</Text>
          <Text className="mb-stack text-[12px] leading-[18px] text-muted-foreground">Experimental automation. Uses the selected market and contract above. It requests a fresh quote and only enters when the last 500 ticks clear the configured historical filter. This is not a prediction and does not establish a real trading edge.</Text>
          <View className="mb-item flex-row gap-2">
            <View className="flex-1">
              <Text className="mb-inline text-[12px] text-muted-foreground">Max trades / session</Text>
              <Input value={autoMaxTrades} onChangeText={(value) => setAutoMaxTrades(value.replace(/[^0-9]/g, "").slice(0, 2))} keyboardType="number-pad" />
            </View>
            <View className="flex-1">
              <Text className="mb-inline text-[12px] text-muted-foreground">Max session loss ({currency})</Text>
              <Input value={autoMaxLoss} onChangeText={(value) => setAutoMaxLoss(value.replace(/[^0-9.]/g, "").slice(0, 7))} keyboardType="decimal-pad" />
            </View>
          </View>
          <View className="mb-item flex-row items-center justify-between">
            <Text className="text-[13px] text-muted-foreground">Session trades</Text>
            <Text className="text-[14px] font-semibold">{autoTradeCount} / {Math.max(1, Math.min(20, Math.trunc(Number(autoMaxTrades)) || 5))}</Text>
          </View>
          <View className="mb-item flex-row items-center justify-between">
            <Text className="text-[13px] text-muted-foreground">Demo net result</Text>
            <Text className="text-[14px] font-semibold">{autoPnl.toFixed(2)} {currency}</Text>
          </View>
          <View className="mb-item flex-row items-center justify-between">
            <Text className="text-[13px] text-muted-foreground">Consecutive losses</Text>
            <Text className="text-[14px] font-semibold">{autoConsecutiveLosses} / 2</Text>
          </View>
          <Text className="mb-item text-[13px] leading-[19px]">{autoStatus}</Text>
          {mode !== "demo" ? (
            <Text className="text-[12px] leading-[18px] text-muted-foreground">Switch to Demo to use automation. Real-account automation is unavailable.</Text>
          ) : (
            <View className="flex-row gap-2">
              <Button className="flex-1" disabled={!connected || !market || autoEnabled || autoTradeCount >= Math.max(1, Math.min(20, Math.trunc(Number(autoMaxTrades)) || 5))} onPress={() => {
                if (Number(autoMaxLoss) <= 0 || !Number.isFinite(Number(autoMaxLoss))) {
                  setAutoStatus("Enter a session loss limit greater than zero.");
                  return;
                }
                setAutoEnabled(true);
                setAutoStatus("Automation armed. Waiting for the next eligible market tick.");
              }}>Start automation</Button>
              <Button variant="tinted" className="flex-1" disabled={!autoEnabled} onPress={() => {
                setAutoEnabled(false);
                setAutoStatus("Automation stopped by you. Any open demo contract will continue to settle.");
              }}>Stop</Button>
            </View>
          )}
          <Button variant="tinted" className="mt-item" onPress={() => {
            setAutoEnabled(false);
            setAutoStatus("Emergency stop activated. No new automated demo purchases will be sent.");
          }}>Emergency stop</Button>
          <Text className="mt-stack text-[11px] leading-[17px] text-muted-foreground">Hard limits: maximum stake 1 account unit, one open automated contract at a time, 30-second cooldown, 2 consecutive losses, and a session trade/loss cap. Automation is demo-only.</Text>
        </View>

        <View className="mb-group rounded-card border border-border bg-card p-inset">
          <Text className="mb-stack text-[17px] font-semibold">Session status</Text>
          <Text className="text-[14px] leading-[20px]">{notice}</Text>
          <Text className="mt-stack text-[13px] text-muted-foreground">Purchases this session: {tradeCount} / 10</Text>
          {lastTrade ? <Text className="mt-stack text-[13px] font-semibold">{lastTrade}</Text> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
