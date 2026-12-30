import type { ApiRequest, ApiResponse } from "./_shared";
import { derivFetch, getSession } from "./_shared";
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const session = await getSession(req);
  if (!session) return res.status(401).json({ error: "Your Deriv session has expired. Connect again." });
  try {
    const response = await derivFetch("/accounts", session.accessToken);
    const payload: unknown = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: "Deriv could not load your accounts.", details: payload });
    return res.status(200).json(payload);
  } catch {
    return res.status(502).json({ error: "Could not reach Deriv. Try again." });
  }
}
