import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getMasterSecret } from "@/lib/secret";

const COOKIE_NAME = "mhost_session";

export type PanelRole = "admin" | "reseller" | "client";

export interface SessionHop {
  username: string;
  role: PanelRole;
}

export interface SessionContext {
  actor: string;
  actorRole: PanelRole;
  effective: string;
  effectiveRole: PanelRole;
  chain: SessionHop[];
  ts: number;
}

function getSecret() {
  return getMasterSecret();
}

export function getAdminCredentials() {
  return {
    user: process.env.MHOST_ADMIN_USER || "ricardo",
    pass: process.env.MHOST_ADMIN_PASS || "mhost2026",
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  if (derived.length !== hash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(derived), Buffer.from(hash));
}

function signPayload(b64: string): string {
  return crypto.createHmac("sha256", getSecret()).update(b64).digest("hex");
}

export function encodeSessionContext(ctx: SessionContext): string {
  const b64 = Buffer.from(JSON.stringify(ctx), "utf8").toString("base64url");
  return `v2.${b64}.${signPayload(b64)}`;
}

const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7; // 7 dias

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function decodeSessionContext(token: string | undefined): SessionContext | null {
  if (!token) return null;
  if (token.startsWith("v2.")) {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [, b64, sig] = parts;
    const expected = signPayload(b64);
    if (!safeEqualHex(sig, expected)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as SessionContext;
      if (!parsed || typeof parsed.ts !== "number" || !Number.isFinite(parsed.ts)) return null;
      const age = Date.now() - parsed.ts;
      if (age > SESSION_MAX_AGE_MS || age < -5 * 60 * 1000) return null;
      return parsed;
    } catch {
      return null;
    }
  }
  // Legacy v1 token compatibility
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [user, ts, sig] = parts;
  const expected = signPayload(`${user}.${ts}`);
  if (!safeEqualHex(sig, expected)) return null;
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Date.now() - tsNum > SESSION_MAX_AGE_MS) return null;
  return {
    actor: user,
    actorRole: "admin",
    effective: user,
    effectiveRole: "admin",
    chain: [{ username: user, role: "admin" }],
    ts: tsNum,
  };
}

export async function getSessionContext(): Promise<SessionContext | null> {
  const store = await cookies();
  return decodeSessionContext(store.get(COOKIE_NAME)?.value);
}

export async function getSessionUser(): Promise<string | null> {
  const ctx = await getSessionContext();
  return ctx ? ctx.effective : null;
}

export async function createSessionContextCookie(ctx: SessionContext) {
  const store = await cookies();
  store.set(COOKIE_NAME, encodeSessionContext(ctx), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function createSessionCookie(username: string, role: PanelRole = "admin") {
  await createSessionContextCookie({
    actor: username,
    actorRole: role,
    effective: username,
    effectiveRole: role,
    chain: [{ username, role }],
    ts: Date.now(),
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}
