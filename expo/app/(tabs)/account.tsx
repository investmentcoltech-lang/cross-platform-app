import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";

type DerivAccount = { account_id: string; account_type: string; currency: string };
function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}
function parseAccounts(value: unknown): DerivAccount[] {
  const data = asRecord(value).data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((item) => {
    const row = asRecord(item);
    if (typeof row.account_id !== "string") return [];
    return [{
      account_id: row.account_id,
      account_type: typeof row.account_type === "string" ? row.account_type : "demo",
      currency: typeof row.currency === "string" ? row.currency : "USD",
    }];
  });
}
function errorMessage(value: unknown): string {
  const error = asRecord(value).error;
  return typeof error === "string" ? error : "Deriv could not complete the request.";
}

export default function BalanceScreen() {
  const insets = useSafeAreaInsets();
  const tabClearance = useTabBarClearance();
  const socket = useRef<WebSocket | null>(null);
  const [accounts, setAccounts] = useState<DerivAccount[]>([]);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [balance, setBalance] = useState<{ value: string; currency: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState("Connect your Deriv account securely with OAuth.");

  const loadAccounts = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/deriv/accounts", { credentials: "include" });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(payload));
      const all = parseAccounts(payload);
      const demo = all.filter((item) => {
        const type = item.account_type.toLowerCase();
        return type.includes("demo") || type.includes("virtual");
      });
      setAccounts(demo);
      setSelectedAccount((current) => demo.some((item) => item.account_id === current) ? current : demo[0]?.account_id ?? "");
      setNotice(demo.length ? "Deriv connected. Select a demo account to read its balance." : "No demo Options account was found.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load Deriv accounts.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let active = true;
    void fetch("/api/deriv/session", { credentials: "include" })
      .then((response) => response.json())
      .then((payload: unknown) => {
        if (active && asRecord(payload).connected === true) void loadAccounts();
      })
      .catch(() => undefined);
    return () => {
      active = false;
      socket.current?.close();
      socket.current = null;
    };
  }, []);

  const readBalance = async () => {
    if (!selectedAccount) return;
    setBusy(true);
    setBalance(null);
    setNotice("Requesting a one-time demo balance connection…");
    socket.current?.close();
    try {
      const response = await fetch("/api/deriv/otp", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: selectedAccount }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(payload));
      const url = asRecord(payload).url;
      if (typeof url !== "string" || !url.startsWith("wss://api.derivws.com/")) throw new Error("Deriv returned an invalid balance connection.");
      const ws = new WebSocket(url);
      socket.current = ws;
      const result = await new Promise<{ value: string; currency: string }>((resolve, reject) => {
        let settled = false;
        const timeout = setTimeout(() => {
          if (!settled) { ws.close(); reject(new Error("Deriv did not return a balance in time.")); }
        }, 15000);
        ws.onopen = () => ws.send(JSON.stringify({ balance: 1, subscribe: 1 }));
        ws.onmessage = (event) => {
          let message: Record<string, unknown>;
          try { message = asRecord(JSON.parse(String(event.data))); } catch { return; }
          if (message.error) {
            clearTimeout(timeout);
            if (!settled) reject(new Error("Deriv rejected the balance request."));
            ws.close();
            return;
          }
          const row = asRecord(message.balance);
          if (row.balance !== undefined && typeof row.currency === "string" && !settled) {
            settled = true;
            clearTimeout(timeout);
            resolve({ value: String(row.balance), currency: row.currency });
          }
        };
        ws.onerror = () => {
          clearTimeout(timeout);
          if (!settled) reject(new Error("Deriv balance connection failed."));
        };
        ws.onclose = () => {
          if (!settled) {
            clearTimeout(timeout);
            reject(new Error("Deriv closed before returning the balance."));
          }
        };
      });
      setBalance(result);
      setConnected(true);
      setNotice("Balance received from Deriv. This screen is read-only.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not read the balance.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    socket.current?.close();
    socket.current = null;
    setBalance(null);
    setConnected(false);
    setAccounts([]);
    setSelectedAccount("");
    await fetch("/api/deriv/session", { method: "DELETE", credentials: "include" }).catch(() => undefined);
    setNotice("Disconnected. The encrypted session cookie has been cleared.");
  };

  const padding = {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === "ios" ? 16 : insets.top + 16,
    paddingBottom: Platform.OS === "web" ? tabClearance + 24 : 32,
    width: "100%" as const,
    maxWidth: 640,
    alignSelf: "center" as const,
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView className="flex-1" contentContainerStyle={padding} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text className="text-[22px] font-semibold leading-[28px] tracking-[-0.3px]">Connect account</Text>
        <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">Secure Deriv sign-in · demo balance</Text>

        <View className="mb-group mt-group rounded-card border border-border bg-card p-inset">
          <Text className="text-[17px] font-semibold leading-[22px]">Private OAuth connection</Text>
          <Text className="mt-stack text-[14px] leading-[20px] text-muted-foreground">
            Sign in directly on Deriv. The server exchanges the authorization code and encrypts the access token in an HttpOnly cookie. The token is not exposed to this screen or saved in browser storage.
          </Text>
          {Platform.OS === "web" ? (
            <Button onPress={() => { (globalThis as typeof globalThis & { window?: { location: { assign: (url: string) => void } } }).window?.location.assign("/api/deriv/oauth/start"); }} disabled={busy || connected} className="mt-item min-h-[50px]">
              {connected ? "Deriv account connected" : "Continue with Deriv"}
            </Button>
          ) : (
            <Text className="mt-item text-[13px] leading-[19px] text-muted-foreground">Secure OAuth is currently enabled in the hosted web version.</Text>
          )}
          <Text className="mt-stack text-[12px] leading-[18px] text-muted-foreground">
            Only the trade scope is requested because Deriv requires it for account access and trading sessions. Real-money order execution remains disabled.
          </Text>
        </View>

        {accounts.length > 0 ? (
          <View className="mb-group rounded-card border border-border bg-card p-inset">
            <Text className="mb-stack text-[17px] font-semibold">Demo accounts</Text>
            {accounts.map((account) => {
              const selected = selectedAccount === account.account_id;
              return (
                <Button key={account.account_id} variant={selected ? "default" : "tinted"} className="mb-stack" onPress={() => setSelectedAccount(account.account_id)}>
                  {account.account_id + " · " + account.currency}
                </Button>
              );
            })}
            <Button onPress={readBalance} disabled={busy || !selectedAccount} className="mt-item min-h-[50px]">
              {busy ? "Please wait…" : "Read demo balance"}
            </Button>
          </View>
        ) : null}

        {balance ? (
          <View className="mb-group rounded-card bg-card p-inset">
            <Text className="text-[12px] leading-[16px] text-muted-foreground">DEMO ACCOUNT BALANCE</Text>
            <Text className="mt-1 text-[34px] font-bold leading-[42px] tracking-[-1px] tabular-nums text-primary">
              {balance.value} {balance.currency}
            </Text>
            <Text className="mt-1 text-[13px] leading-[18px] text-muted-foreground">Account {selectedAccount} · read-only</Text>
          </View>
        ) : null}

        <Text accessibilityRole="text" className="mb-item text-[13px] leading-[19px] text-muted-foreground">{notice}</Text>
        {accounts.length > 0 ? <Button onPress={disconnect} variant="tinted" className="mb-group">Disconnect Deriv</Button> : null}

        <View className="mb-group border-t border-border/70 pt-group">
          <Text className="text-[17px] font-semibold leading-[22px]">Security status</Text>
          <Text className="mt-stack text-[13px] leading-[19px] text-muted-foreground">
            OAuth state and PKCE are checked on the server. Tokens are encrypted with AES-GCM and kept in a Secure, HttpOnly, SameSite cookie. No token is logged or returned to the frontend. Real-account WebSocket sessions are blocked by the server.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
