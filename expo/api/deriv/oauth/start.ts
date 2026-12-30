import type { ApiRequest, ApiResponse } from "../_shared";
import { setCookie, transactionCookieName } from "../_shared";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function randomString(length: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(length)));
}
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const clientId = process.env.DERIV_OAUTH_CLIENT_ID;
  const redirectUri = process.env.DERIV_OAUTH_REDIRECT_URI;
  if (!clientId || !redirectUri || !process.env.DERIV_OAUTH_SESSION_SECRET) {
    return res.status(503).json({ error: "Deriv OAuth is not configured yet. Add the Deriv OAuth app settings to the server environment." });
  }
  try {
    const verifier = randomString(64);
    const state = randomString(32);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = base64Url(new Uint8Array(digest));
    setCookie(res, transactionCookieName(), JSON.stringify({ state, verifier }), 600);
    const url = new URL("https://auth.deriv.com/oauth2/auth");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "trade",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    return res.redirect(302, url.toString());
  } catch {
    return res.status(500).json({ error: "Could not start secure Deriv sign-in." });
  }
}
