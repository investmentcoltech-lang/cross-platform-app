import type { ApiRequest, ApiResponse } from "./_shared";
import { derivFetch, getSession } from "./_shared";
type Account = { account_id: string; account_type?: string };
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const session = await getSession(req);
  if (!session) return res.status(401).json({ error: "Your Deriv session has expired. Connect again." });
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const accountId = typeof body.account_id === "string" ? body.account_id : "";
  if (!accountId || accountId.length > 64) return res.status(400).json({ error: "A valid account ID is required." });
  try {
    const accountsResponse = await derivFetch("/accounts", session.accessToken);
    const accountsPayload: unknown = await accountsResponse.json();
    if (!accountsResponse.ok) return res.status(accountsResponse.status).json({ error: "Could not verify the selected Deriv account." });
    const data = accountsPayload && typeof accountsPayload === "object" ? (accountsPayload as Record<string, unknown>).data : null;
    const accounts = Array.isArray(data) ? data as Account[] : [];
    const account = accounts.find((item) => item && item.account_id === accountId);
    if (!account) return res.status(403).json({ error: "That account is not available in this Deriv session." });
    const type = String(account.account_type ?? "").toLowerCase();
    if (!type.includes("demo") && !type.includes("virtual")) {
      return res.status(403).json({ error: "Real-account trading connections remain disabled. Select a demo account." });
    }
    const response = await derivFetch(`/accounts/${encodeURIComponent(accountId)}/otp`, session.accessToken, { method: "POST" });
    const payload: unknown = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: "Deriv could not create a demo trading session.", details: payload });
    const result = payload && typeof payload === "object" ? (payload as Record<string, unknown>).data : null;
    const url = result && typeof result === "object" ? (result as Record<string, unknown>).url : null;
    if (typeof url !== "string" || !url.startsWith("wss://api.derivws.com/")) {
      return res.status(502).json({ error: "Deriv returned an invalid trading connection address." });
    }
    return res.status(200).json({ url });
  } catch {
    return res.status(502).json({ error: "Could not create the Deriv demo session. Try again." });
  }
}
