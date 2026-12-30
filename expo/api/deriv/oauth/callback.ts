import type { ApiRequest, ApiResponse } from "../_shared";
import { clearCookie, sealSession, setCookie, transactionCookieName, sessionCookieName, cookieValue } from "../_shared";

type OAuthTransaction = { state: string; verifier: string };
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const redirectUri = process.env.DERIV_OAUTH_REDIRECT_URI;
  const clientId = process.env.DERIV_OAUTH_CLIENT_ID;
  const home = "/";
  const query = req.query ?? {};
  const code = typeof query.code === "string" ? query.code : "";
  const returnedState = typeof query.state === "string" ? query.state : "";
  const oauthError = typeof query.error === "string" ? query.error : "";
  const rawTransaction = cookieValue(req, transactionCookieName());
  clearCookie(res, transactionCookieName());
  if (oauthError) return res.redirect(302, home + "?deriv=cancelled");
  if (!code || !returnedState || !rawTransaction || !redirectUri || !clientId) {
    return res.redirect(302, home + "?deriv=invalid_callback");
  }
  try {
    const transaction = JSON.parse(rawTransaction) as OAuthTransaction;
    if (!transaction.state || transaction.state !== returnedState || !transaction.verifier) {
      return res.redirect(302, home + "?deriv=state_error");
    }
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: transaction.verifier,
      redirect_uri: redirectUri,
    });
    const tokenResponse = await fetch("https://auth.deriv.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const tokenData: unknown = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData || typeof tokenData !== "object") {
      return res.redirect(302, home + "?deriv=exchange_failed");
    }
    const data = tokenData as Record<string, unknown>;
    if (typeof data.access_token !== "string" || typeof data.expires_in !== "number" || data.expires_in <= 0) {
      return res.redirect(302, home + "?deriv=exchange_failed");
    }
    const expiresAt = Date.now() + data.expires_in * 1000;
    const encrypted = await sealSession({ accessToken: data.access_token, expiresAt });
    setCookie(res, sessionCookieName(), encrypted, data.expires_in);
    return res.redirect(302, home + "?deriv=connected");
  } catch {
    return res.redirect(302, home + "?deriv=callback_failed");
  }
}
