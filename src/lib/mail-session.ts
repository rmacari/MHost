import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getMasterSecret } from "@/lib/secret";

export const MAIL_COOKIE_NAME = "mhost_mail_session";

export interface MailSession {
  owner: string;
  domain: string;
  account: string;
  email: string;
  exp: number;
}

function signPayload(b64: string): string {
  return crypto
    .createHmac("sha256", `${getMasterSecret()}:mhost-mail`)
    .update(b64)
    .digest("hex");
}

export function encodeMailSession(session: MailSession): string {
  const b64 = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  return `m1.${b64}.${signPayload(b64)}`;
}

export function decodeMailSession(raw?: string): MailSession | null {
  if (!raw || !raw.startsWith("m1.")) return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;
  const [, b64, sig] = parts;
  const expected = signPayload(b64);
  const bufSig = Buffer.from(sig, "utf8");
  const bufExp = Buffer.from(expected, "utf8");
  if (bufSig.length !== bufExp.length) return null;
  if (!crypto.timingSafeEqual(bufSig, bufExp)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as MailSession;
    if (!parsed.owner || !parsed.domain || !parsed.account || !parsed.email || !parsed.exp) return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getMailSession(): Promise<MailSession | null> {
  const store = await cookies();
  return decodeMailSession(store.get(MAIL_COOKIE_NAME)?.value);
}
