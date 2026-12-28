import crypto from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "mhost_session";

function getSecret() {
  return process.env.MHOST_SESSION_SECRET || "mhost-dev-secret-change-me";
}

export function getAdminCredentials() {
  return {
    user: process.env.MHOST_ADMIN_USER || "ricardo",
    pass: process.env.MHOST_ADMIN_PASS || "mhost2026",
  };
}

function signToken(username: string): string {
  const payload = `${username}.${Date.now()}`;
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifyToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [user, ts, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(`${user}.${ts}`)
    .digest("hex");
  if (sig.length !== expected.length) return null;
  const valid = crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  return valid ? user : null;
}

export async function getSessionUser(): Promise<string | null> {
  const store = await cookies();
  return verifyToken(store.get(COOKIE_NAME)?.value);
}

export async function createSessionCookie(username: string) {
  const store = await cookies();
  store.set(COOKIE_NAME, signToken(username), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}
