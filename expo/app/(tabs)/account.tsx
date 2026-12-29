import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";

const ACCOUNTS_URL = "https://api.derivws.com/trading/v1/options/accounts";

type DerivAccount = {
  account_id: string;
  account_type?: string;
  currency?: string;
};

function parseAccounts(value: unknown): DerivAccount[] {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const accounts = record?.data;
  if (!Array.isArray(accounts)) return [];
  return accounts.flatMap((candidate) => {
    if (candidate === null || typeof candidate !== "object") return [];
    const account = candidate as Record<string, unknown>;
    if (typeof account.account_id !== "string") return [];
    return [{
      account_id: account.account_id,
      account_type: typeof account.account_type === "string" ? account.account_type : undefined,
      currency: typeof account.currency === "string" ? account.currency : undefined,
    }];
  });
}

function responseMessage(value: unknown): string | null {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const errors = Array.isArray(record?.errors) ? record.errors : [];
  const first = errors[0];
  if (first === null || typeof first !== "object") return null;
  const message = (first as Record<string, unknown>).message;
  return typeof message === "string" ? message : null;
}

export default function BalanceScreen() {
  const insets = useSafeAreaInsets();
  const tabClearance = useTabBarClearance();
  const balanceSocket = useRef<WebSocket | null>(null);
  const [appId, setAppId] = useState("");
  const [token, setToken] = useState("");
  const [accounts, setAccounts] = useState<DerivAccount[]>([]);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [connectedBalance, setConnectedBalance] = useState<{ balance: string; currency: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [connected, setConnected] = useState(false);

  useEffect(() => () => {
    balanceSocket.current?.close();
    balanceSocket.current = null;
  }, []);

  const clearBalanceConnection = () => {
    balanceSocket.current?.close();
    balanceSocket.current = null;
    setConnected(false);
    setConnectedBalance(null);
  };

  const contentPadding = {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === "ios" ? 16 : insets.top + 16,
    paddingBottom: Platform.OS === "web" ? tabClearance + 24 : 32,
    width: "100%" as const,
    maxWidth: 640,
    alignSelf: "center" as const,
  };

  const request = async (path: string, method: "GET" | "POST" = "GET") => {
    const trimmedToken = token.trim();
    const trimmedAppId = appId.trim();
    if (!trimmedToken || !trimmedAppId) throw new Error("Enter both the Deriv App ID and token.");

    const response = await fetch(`${ACCOUNTS_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${trimmedToken}`,
        "Deriv-App-ID": trimmedAppId,
      },
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new Error(responseMessage(payload) ?? "Deriv could not complete that request. Check the App ID and token permissions.");
    return payload;
  };

  const fetchAccounts = async () => {
    clearBalanceConnection();
    setBusy(true);
    setNotice("Looking for Deriv accounts…");
    setAccounts([]);
    setSelectedAccount("");
    setConnectedBalance(null);
    setConnected(false);
    try {
      const payload = await request("");
      const next = parseAccounts(payload);
      setAccounts(next);
      setSelectedAccount(next[0]?.account_id ?? "");
      setNotice(next.length ? "Choose a Deriv account below." : "No Options accounts were returned.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Deriv could not find accounts right now.");
    } finally {
      setBusy(false);
    }
  };

  const connectBalance = async () => {
    if (!selectedAccount) {
      setNotice("Choose an account first.");
      return;
    }
    setBusy(true);
    setNotice("Requesting a balance-only connection…");
    setConnectedBalance(null);
    try {
      const payload = await request(`/${encodeURIComponent(selectedAccount)}/otp`, "POST");
      const record = payload !== null && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
      const data = record?.data;
      const otpUrl = data !== null && typeof data === "object" ? (data as Record<string, unknown>).url : null;
      if (typeof otpUrl !== "string") throw new Error("Deriv did not return a balance connection address.");
      balanceSocket.current?.close();
      const socket = new WebSocket(otpUrl);
      balanceSocket.current = socket;

      const balance = await new Promise<{ balance: string; currency: string }>((resolve, reject) => {
        let receivedBalance = false;
        let heartbeat: ReturnType<typeof setInterval> | null = null;
        const timeout = setTimeout(() => {
          if (receivedBalance) return;
          socket.close();
          reject(new Error("Deriv did not return a balance in time. Try again."));
        }, 15000);

        const clearInitialTimeout = () => {
          clearTimeout(timeout);
        };

        socket.onopen = () => {
          socket.send(JSON.stringify({ balance: 1, subscribe: 1 }));
          heartbeat = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ ping: 1 }));
          }, 25000);
        };
        socket.onmessage = (event) => {
          let message: Record<string, unknown> | null = null;
          try {
            const parsed: unknown = JSON.parse(String(event.data));
            message = parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
          } catch {
            return;
          }
          if (message?.error) {
            if (!receivedBalance) {
              clearInitialTimeout();
              reject(new Error("Deriv rejected the balance request. Review the token’s permissions."));
            } else {
              setConnected(false);
              setNotice("Deriv ended the balance connection. Reconnect to read it again.");
            }
            socket.close();
            return;
          }
          const value = message?.balance;
          if (value !== null && typeof value === "object") {
            const result = value as Record<string, unknown>;
            if (result.balance !== undefined && typeof result.currency === "string") {
              const next = { balance: String(result.balance), currency: result.currency };
              setConnectedBalance(next);
              if (!receivedBalance) {
                receivedBalance = true;
                clearInitialTimeout();
                resolve(next);
              }
            }
          }
        };
        socket.onerror = () => {
          if (!receivedBalance) {
            clearInitialTimeout();
            reject(new Error("Deriv’s balance connection failed. Try again."));
          } else {
            setConnected(false);
            setNotice("Deriv’s balance connection failed. Reconnect to read it again.");
          }
          socket.close();
        };
        socket.onclose = () => {
          if (heartbeat) clearInterval(heartbeat);
          if (balanceSocket.current === socket) balanceSocket.current = null;
          if (!receivedBalance) {
            clearInitialTimeout();
            reject(new Error("Deriv closed the balance connection before returning a value."));
          } else {
            setConnected(false);
            setNotice("Deriv closed the balance connection. Reconnect to read it again.");
          }
        };
      });

      setConnectedBalance(balance);
      setConnected(true);
      setNotice("Connected to Deriv. Balance updates will appear here while connected.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The balance could not be read.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () => {
    balanceSocket.current?.close();
    balanceSocket.current = null;
    setConnected(false);
    setConnectedBalance(null);
    setAccounts([]);
    setSelectedAccount("");
    setToken("");
    setNotice("Disconnected. The token has been cleared from this screen.");
  };

  const selectedLabel = accounts.find((account) => account.account_id === selectedAccount);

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
        <Text className="text-[22px] font-semibold leading-[28px] tracking-[-0.3px]">Connect account</Text>
        <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
          Optional · shows your Deriv balance, read-only
        </Text>

        <View className="mb-group mt-group rounded-card bg-card p-inset">
          <Text className="text-[17px] font-semibold leading-[22px]">A token can allow trading</Text>
          <Text className="mt-stack text-[14px] leading-[20px] text-muted-foreground">
            Deriv requires a trade-scope token to read account balances. This app requests and shows balance only; it never places trades. Use a demo token if available, keep it private, and revoke it with Deriv if you think it leaked.
          </Text>
          <Text className="mt-stack text-[14px] leading-[20px] text-muted-foreground">
            The token stays in this screen’s memory only. It is not saved to device storage or sent to COLTECH. Disconnecting clears it.
          </Text>
        </View>

        <View className="mb-group">
          <Text className="mb-stack text-[17px] font-semibold leading-[22px]">Connect Deriv</Text>
          <Text className="mb-inline text-[12px] leading-[16px] text-muted-foreground">Deriv App ID</Text>
          <Input
            accessibilityLabel="Deriv App ID"
            value={appId}
            onChangeText={(value) => {
              if (value !== appId) clearBalanceConnection();
              setAppId(value);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="number-pad"
            placeholder="Registered App ID"
            className="mb-item"
          />
          <Text className="mb-inline text-[12px] leading-[16px] text-muted-foreground">API token · trade permission</Text>
          <Input
            accessibilityLabel="Deriv API token with trade permission"
            value={token}
            onChangeText={(value) => {
              if (value !== token) clearBalanceConnection();
              setToken(value);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            textContentType="password"
            placeholder="Paste token for this session"
          />
          <Button onPress={fetchAccounts} disabled={busy || !token.trim() || !appId.trim()} className={`mt-item min-h-[52px] ${busy || !token.trim() || !appId.trim() ? "opacity-45" : ""}`}>
            {busy ? "Connecting…" : connected ? "Refresh accounts" : "Find accounts"}
          </Button>
        </View>

        {accounts.length ? (
          <View className="mb-group">
            <Text className="mb-stack text-[17px] font-semibold leading-[22px]">Choose an account</Text>
            {accounts.map((account) => {
              const label = [account.account_type, account.account_id, account.currency].filter(Boolean).join(" · ");
              const selected = account.account_id === selectedAccount;
              return (
                <Pressable
                  key={account.account_id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setSelectedAccount(account.account_id)}
                  className="min-h-[52px] flex-row items-center gap-item py-stack active:bg-secondary/60"
                >
                  <View className={`h-5 w-5 items-center justify-center rounded-full border ${selected ? "border-primary" : "border-border"}`}>
                    {selected ? <View className="h-2.5 w-2.5 rounded-full bg-primary" /> : null}
                  </View>
                  <Text className="flex-1 text-[15px] leading-[20px]">{label}</Text>
                </Pressable>
              );
            })}
            <Button
              onPress={connectBalance}
              disabled={busy || !selectedAccount}
              className={`mt-item min-h-[52px] ${busy || !selectedAccount ? "opacity-45" : ""}`}
            >
              Read account balance
            </Button>
          </View>
        ) : null}

        {connectedBalance ? (
          <View className="mb-group rounded-card bg-card p-inset">
            <Text className="text-[12px] leading-[16px] text-muted-foreground">{selectedLabel?.account_type ?? "DERIV ACCOUNT"}</Text>
            <Text accessibilityRole="text" className="mt-1 text-[34px] font-bold leading-[42px] tracking-[-1px] tabular-nums text-primary">
              {connectedBalance.balance} {connectedBalance.currency}
            </Text>
            <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
              Balance only · account {selectedAccount}
            </Text>
          </View>
        ) : null}

        {notice ? (
          <Text accessibilityRole="text" className="mb-item text-[13px] leading-[18px] text-muted-foreground">
            {notice}
          </Text>
        ) : null}

        {connected || token.length > 0 ? (
          <Button onPress={disconnect} variant="tinted" className="mb-group">
            Disconnect and clear token
          </Button>
        ) : null}

        <View className="mb-group border-t border-border/70 pt-group">
          <Text className="text-[17px] font-semibold leading-[22px]">Privacy note</Text>
          <Text className="mt-stack text-[13px] leading-[19px] text-muted-foreground">
            The market feed and balance request go directly to Deriv. No profile or token is stored by this app. Your token still has whatever permission Deriv granted it; manage or revoke it in your Deriv account.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}