import { describe, expect, it } from "vitest";

import {
  APP_RETURN_URL,
  DERIV_REDIRECT_URI,
  buildAppReturnUrl,
  buildAuthorizeUrl,
  callbackParams,
  startParams,
} from "@/lib/deriv-oauth";

const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const state = "abcDEF123_-abcDEF123";

describe("Deriv login", () => {
  it("only ever sends the browser to Deriv's login with PKCE and the registered callback", () => {
    const url = new URL(buildAuthorizeUrl({ clientId: "client-1", codeChallenge: challenge, state }));
    expect(url.origin + url.pathname).toBe("https://auth.deriv.com/oauth2/auth");
    expect(url.searchParams.get("redirect_uri")).toBe(DERIV_REDIRECT_URI);
    expect(url.searchParams.get("code_challenge")).toBe(challenge);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe(state);
  });

  it("refuses a start request without a proper PKCE challenge or state", () => {
    expect(startParams.safeParse({ code_challenge: "short", state }).success).toBe(false);
    expect(startParams.safeParse({ code_challenge: challenge, state: "https://evil.example" }).success).toBe(false);
    expect(startParams.safeParse({ code_challenge: challenge, state }).success).toBe(true);
  });

  it("hands the code back to the phone app only, and never a token", () => {
    const back = buildAppReturnUrl({ clientId: "client-1", state, code: "ory_ac_x.y&z" });
    expect(back.startsWith(`${APP_RETURN_URL}?`)).toBe(true);
    const params = new URL(back).searchParams;
    expect(params.get("code")).toBe("ory_ac_x.y&z");
    expect(params.get("state")).toBe(state);
    expect(params.has("access_token")).toBe(false);
  });

  it("reports a refused login as an error and rejects a callback with a bad state", () => {
    expect(new URL(buildAppReturnUrl({ clientId: "c", state, error: "access_denied" })).searchParams.get("error")).toBe(
      "access_denied",
    );
    expect(callbackParams.safeParse({ code: "abc", state: "<script>" }).success).toBe(false);
  });
});
