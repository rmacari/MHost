import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db, ensureDatabase } from "@/lib/db";
import { getMasterSecret } from "@/lib/secret";

export interface MigrationProfilePublic {
  host: string;
  port: number;
  username: string;
  authMode: "key" | "password";
  hasSecret: boolean;
  updatedAt: string;
}

let tableReady = false;

async function ensureTable() {
  if (tableReady) return;
  await ensureDatabase();
  await db.$client.execute(`
    CREATE TABLE IF NOT EXISTS migration_profiles (
      owner TEXT PRIMARY KEY,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 22,
      username TEXT NOT NULL DEFAULT 'root',
      auth_mode TEXT NOT NULL DEFAULT 'key',
      secret_enc TEXT,
      updated_at TEXT NOT NULL
    )
  `);
  tableReady = true;
}

function deriveKey(): Buffer {
  return crypto.createHash("sha256").update(getMasterSecret() + ":mhost-migrator-v1").digest();
}

function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

function decryptSecret(payload: string): string | null {
  try {
    const [ivB64, tagB64, encB64] = payload.split(":");
    if (!ivB64 || !tagB64 || !encB64) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(encB64, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export async function getMigrationProfile(owner: string): Promise<MigrationProfilePublic | null> {
  await ensureTable();
  const res = await db.$client.execute({
    sql: "SELECT host, port, username, auth_mode, secret_enc, updated_at FROM migration_profiles WHERE owner = ? LIMIT 1",
    args: [owner],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    host: String(row.host || ""),
    port: Number(row.port || 22),
    username: String(row.username || "root"),
    authMode: String(row.auth_mode) === "password" ? "password" : "key",
    hasSecret: Boolean(row.secret_enc && String(row.secret_enc).length > 10),
    updatedAt: String(row.updated_at || ""),
  };
}

export async function getDecryptedMigrationSecret(owner: string): Promise<{ authMode: "key" | "password"; secret: string } | null> {
  await ensureTable();
  const res = await db.$client.execute({
    sql: "SELECT auth_mode, secret_enc FROM migration_profiles WHERE owner = ? LIMIT 1",
    args: [owner],
  });
  const row = res.rows[0];
  if (!row || !row.secret_enc) return null;
  const secret = decryptSecret(String(row.secret_enc));
  if (!secret) return null;
  return {
    authMode: String(row.auth_mode) === "password" ? "password" : "key",
    secret,
  };
}

export async function saveMigrationProfile(
  owner: string,
  data: { host: string; port: number; username: string; authMode: "key" | "password"; secret?: string },
): Promise<void> {
  await ensureTable();
  const now = new Date().toISOString();
  if (data.secret && data.secret.trim().length > 0) {
    const enc = encryptSecret(data.secret);
    await db.$client.execute({
      sql: `INSERT INTO migration_profiles (owner, host, port, username, auth_mode, secret_enc, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(owner) DO UPDATE SET
              host = excluded.host,
              port = excluded.port,
              username = excluded.username,
              auth_mode = excluded.auth_mode,
              secret_enc = excluded.secret_enc,
              updated_at = excluded.updated_at`,
      args: [owner, data.host, data.port, data.username, data.authMode, enc, now],
    });
  } else {
    await db.$client.execute({
      sql: `INSERT INTO migration_profiles (owner, host, port, username, auth_mode, secret_enc, updated_at)
            VALUES (?, ?, ?, ?, ?, NULL, ?)
            ON CONFLICT(owner) DO UPDATE SET
              host = excluded.host,
              port = excluded.port,
              username = excluded.username,
              auth_mode = excluded.auth_mode,
              updated_at = excluded.updated_at`,
      args: [owner, data.host, data.port, data.username, data.authMode, now],
    });
  }
}

export async function deleteMigrationProfile(owner: string): Promise<void> {
  await ensureTable();
  await db.$client.execute({
    sql: "DELETE FROM migration_profiles WHERE owner = ?",
    args: [owner],
  });
  const customKey = path.join(process.cwd(), "data", "mhost_custom_key");
  try {
    if (fs.existsSync(customKey)) fs.unlinkSync(customKey);
  } catch {
    // ignore cleanup error
  }
}
