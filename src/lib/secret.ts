import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

let cachedSecret: string | null = null;

export function getMasterSecret(): string {
  if (cachedSecret) return cachedSecret;
  const fromEnv = process.env.MHOST_SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) {
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  const dataDir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const secretFile = path.join(dataDir, ".mhost_secret");
  if (fs.existsSync(secretFile)) {
    const val = fs.readFileSync(secretFile, "utf8").trim();
    if (val.length >= 32) {
      cachedSecret = val;
      return cachedSecret;
    }
  }
  const generated = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  try { fs.chmodSync(secretFile, 0o600); } catch { /* ignore */ }
  cachedSecret = generated;
  return cachedSecret;
}
