import { Buffer } from "node:buffer";
import { webcrypto } from "node:crypto";
export type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};
export type ApiResponse = {
  setHeader(name: string, value: string | string[]): void;
  status(code: number): ApiResponse;
  json(value: unknown): void;
  end(): void;
  redirect(code: number, url: string): void;
};

const SESSION_COOKIE = "deriv_session";
const TX_COOKIE = "deriv_oauth_tx";
const API_BASE = "https://api.derivws.com/trading/v1/options";

export function header(req: ApiRequest, name: string): string {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}
export function cookieValue(req: ApiRequest, name: string): string | null {
  const raw = header(req, "cookie");
  for (const item of raw.split(";")) {
    const index = item.indexOf("=");
    if (index < 0) continue;
    if (item.slice(0, index).trim() === name) return decodeURIComponent(item.slice(index + 1).trim());
  }
  return null;
}
export function setCookie(res: ApiResponse, name: string, value: string, maxAge: number): void {
  const cookie = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}`;
  res.setHeader("Set-Cookie", cookie);
}
export function clearCookie(res: ApiResponse, name: string): void {
  setCookie(res, name, "", 0);
}
export function setSessionAndClearTransaction(res: ApiResponse, encrypted: string, maxAge: number): void {
  const tx = `${TX_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  const session = `${SESSION_COOKIE}=${encodeURIComponent(encrypted)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}`;
  res.setHeader("Set-Cookie", [tx, session]);
}
export function sessionCookieName(): string { return SESSION_COOKIE; }
export function transactionCookieName(): string { return TX_COOKIE; }

function toBase64Url(bytes: Uint8Array): string { return Buffer.from(bytes).toString("base64url"); }
function fromBase64Url(value: string): Uint8Array { return new Uint8Array(Buffer.from(value, "base64url")); }
async function encryptionKey(): Promise<any> {
  const secret = process.env.DERIV_OAUTH_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("DERIV_OAUTH_SESSION_SECRET must contain at least 32 characters.");
  const digest = await webcrypto.subtle.digest("SHA-256", Buffer.from(secret));
  return webcrypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
export async function sealSession(value: { accessToken: string; expiresAt: number }): Promise<string> {
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey();
  const encrypted = await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, Buffer.from(JSON.stringify(value)));
  const combined = new Uint8Array(iv.length + encrypted.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(encrypted), iv.length);
  return toBase64Url(combined);
}
export async function openSession(value: string): Promise<{ accessToken: string; expiresAt: number } | null> {
  try {
    const combined = fromBase64Url(value);
    if (combined.length < 30) return null;
    const iv = combined.slice(0, 12);
    const encrypted = combined.slice(12);
    const key = await encryptionKey();
    const plain = await webcrypto.subtle.decrypt({ name: "AES-GCM", iv }, key, encrypted);
    const parsed: unknown = JSON.parse(Buffer.from(plain).toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const session = parsed as Record<string, unknown>;
    if (typeof session.accessToken !== "string" || typeof session.expiresAt !== "number") return null;
    if (session.expiresAt <= Date.now() + 30_000) return null;
    return { accessToken: session.accessToken, expiresAt: session.expiresAt };
  } catch {
    return null;
  }
}
export async function getSession(req: ApiRequest) {
  const value = cookieValue(req, SESSION_COOKIE);
  return value ? openSession(value) : null;
}
export async function derivFetch(path: string, accessToken: string, init: RequestInit = {}) {
  return fetch(API_BASE + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}
export function sendMethodNotAllowed(res: ApiResponse) {
  res.setHeader("Allow", "GET, POST");
  res.status(405).json({ error: "Method not allowed" });
}
