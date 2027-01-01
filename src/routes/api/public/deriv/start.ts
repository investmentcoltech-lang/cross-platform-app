import { createFileRoute } from "@tanstack/react-router";

import { buildAuthorizeUrl, messagePage, startParams } from "@/lib/deriv-oauth";

// Opened by the phone app in its sign-in browser. It only ever forwards to Deriv's own login page.
export const Route = createFileRoute("/api/public/deriv/start")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const parsed = startParams.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        if (!parsed.success) {
          return messagePage("Login could not start", "Go back to the app and try Log in with Deriv again.", 400);
        }
        const clientId = process.env["DERIV_OAUTH_CLIENT_ID"]?.trim();
        if (!clientId) {
          return messagePage(
            "Deriv login is not set up yet",
            "The app owner still needs to add the Deriv client ID. Close this page to return to the app.",
            503,
          );
        }
        return new Response(null, {
          status: 302,
          headers: {
            Location: buildAuthorizeUrl({
              clientId,
              codeChallenge: parsed.data.code_challenge,
              state: parsed.data.state,
            }),
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
