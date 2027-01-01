import { z } from "zod";

// Deriv's OAuth 2.0 (PKCE) login page. The phone app is a public client: it holds no client secret.
export const DERIV_AUTHORIZE_URL = "https://auth.deriv.com/oauth2/auth";

// The address registered with Deriv as the redirect URL. It must match character for character, so it is
// fixed here instead of being read from the incoming request.
export const DERIV_REDIRECT_URI =
  "https://project--96edceb0-abdc-4e2d-9639-f7db02a09613.lovable.app/api/public/deriv/callback";

// Deriv requires the trade scope to read a balance; the app itself never places a trade.
export const DERIV_SCOPE = "trade";

// The only place the callback ever sends a browser: the phone app's Account screen.
export const APP_RETURN_URL = "p96edceb0abdc4e2d9639f7db02a09613://account";

const urlSafe = (min: number, max: number) => z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${min},${max}}$`));

// An S256 challenge is always 43 base64url characters.
export const startParams = z.object({ code_challenge: urlSafe(43, 43), state: urlSafe(16, 128) });

export const callbackParams = z.object({
  state: urlSafe(16, 128),
  code: z.string().min(1).max(2048).optional(),
  error: z
    .string()
    .regex(/^[a-z_]{1,64}$/)
    .optional(),
});

export function buildAuthorizeUrl(input: { clientId: string; codeChallenge: string; state: string }): string {
  const url = new URL(DERIV_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", DERIV_REDIRECT_URI);
  url.searchParams.set("scope", DERIV_SCOPE);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/** The link that hands Deriv's answer back to the phone app. The client ID is public; no token is ever in it. */
export function buildAppReturnUrl(input: { clientId: string; state: string; code?: string; error?: string }): string {
  const params = new URLSearchParams({ state: input.state });
  if (input.code) {
    params.set("code", input.code);
    params.set("client_id", input.clientId);
    params.set("redirect_uri", DERIV_REDIRECT_URI);
  } else {
    params.set("error", input.error ?? "login_failed");
  }
  return `${APP_RETURN_URL}?${params.toString()}`;
}

export function messagePage(title: string, body: string, status: number): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="margin:0;background:#0d0d0e;color:#eceae5;font:16px/1.5 system-ui,sans-serif"><main style="max-width:28rem;margin:0 auto;padding:3rem 1.25rem"><h1 style="font-size:1.25rem;margin:0 0 .5rem">${title}</h1><p style="margin:0;color:#a5a29a">${body}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
