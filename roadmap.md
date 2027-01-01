# Current tasks

- Deriv login (OAuth, PKCE): server routes `/api/public/deriv/start` and `/api/public/deriv/callback` are written but unchecked (no test run, no typecheck, not published). Still to do: run `bunx vitest run`, add the "Log in with Deriv" button and phone-side PKCE + token exchange in `expo/` (expo-crypto is installed, unused), publish, confirm the callback host answers a browser, then have the user add the `DERIV_OAUTH_CLIENT_ID` secret.
- Check the Analysis screen (three modes, paper test comparison, charcoal and gold look) in the running app and on a phone; it has only passed tests, type checks and lint.
- Restyle the Account screen's panels to match the thinner, flatter Analysis layout.
