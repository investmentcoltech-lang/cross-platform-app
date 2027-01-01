import { createFileRoute } from "@tanstack/react-router";

import { buildAppReturnUrl, callbackParams, messagePage } from "@/lib/deriv-oauth";

// Deriv sends the browser here after login. The handler keeps nothing and exchanges nothing: it passes the
// one-time code to the phone app, which alone holds the PKCE verifier needed to turn it into a session.
export const Route = createFileRoute("/api/public/deriv/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const parsed = callbackParams.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        const clientId = process.env["DERIV_OAUTH_CLIENT_ID"]?.trim();
        if (!parsed.success || !clientId || (!parsed.data.code && !parsed.data.error)) {
          return messagePage("Login could not finish", "Go back to the app and try Log in with Deriv again.", 400);
        }
        const { state, code, error } = parsed.data;
        return new Response(null, {
          status: 302,
          headers: {
            Location: buildAppReturnUrl({
              clientId,
              state,
              ...(code ? { code } : {}),
              ...(error ? { error } : {}),
            }),
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
          },
        });
      },
    },
  },
});
