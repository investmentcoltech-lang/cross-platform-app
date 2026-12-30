import type { ApiRequest, ApiResponse } from "./_shared";
import { clearCookie, getSession, sessionCookieName } from "./_shared";
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET" && req.method !== "DELETE") return res.status(405).json({ error: "Method not allowed" });
  if (req.method === "DELETE") {
    clearCookie(res, sessionCookieName());
    return res.status(200).json({ connected: false });
  }
  const session = await getSession(req);
  if (!session) {
    clearCookie(res, sessionCookieName());
    return res.status(200).json({ connected: false });
  }
  return res.status(200).json({ connected: true, expiresAt: session.expiresAt });
}
