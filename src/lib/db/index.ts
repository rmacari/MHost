import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

const dataDir = path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "mhost.db");
const client = createClient({ url: `file:${dbPath}` });

export const sqliteClient = client;
export const db = drizzle(client, { schema });

let initialized = false;
let initPromise: Promise<void> | null = null;

export async function ensureDatabase() {
  if (initialized) return;
  if (!initPromise) {
    initPromise = runEnsureDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

async function runEnsureDatabase() {
  await client.execute("PRAGMA journal_mode = WAL;");
  await client.execute("PRAGMA synchronous = NORMAL;");
  await client.execute("PRAGMA busy_timeout = 5000;");

  await client.execute(`
    CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      ssh_alias TEXT,
      ssh_host TEXT NOT NULL,
      ssh_port INTEGER NOT NULL DEFAULT 22,
      ssh_user TEXT NOT NULL DEFAULT 'root',
      ssh_identity_file TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS migration_jobs (
      id TEXT PRIMARY KEY,
      source_server_id TEXT NOT NULL,
      target_server_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      selected_domains_json TEXT NOT NULL,
      script_preview TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS cloudflare_zones (
      domain TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      zone_id TEXT NOT NULL,
      zone_name TEXT NOT NULL,
      api_token_enc TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS cloudflare_accounts (
      owner TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      api_token_enc TEXT NOT NULL,
      zones_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS panel_accounts (
      username TEXT PRIMARY KEY,
      role TEXT NOT NULL DEFAULT 'client',
      reseller_owner TEXT,
      email TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      max_clients INTEGER NOT NULL DEFAULT 0,
      max_disk_mb INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );
  `);

  try { await client.execute(`ALTER TABLE panel_accounts ADD COLUMN email TEXT NOT NULL DEFAULT '';`); } catch { /* already exists */ }
  try { await client.execute(`ALTER TABLE panel_accounts ADD COLUMN whatsapp TEXT NOT NULL DEFAULT '';`); } catch { /* already exists */ }
  try { await client.execute(`ALTER TABLE panel_accounts ADD COLUMN webmail_client TEXT NOT NULL DEFAULT '';`); } catch { /* already exists */ }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS notification_settings (
      owner TEXT PRIMARY KEY,
      browser_enabled INTEGER NOT NULL DEFAULT 1,
      email_enabled INTEGER NOT NULL DEFAULT 0,
      smtp_host TEXT NOT NULL DEFAULT '',
      smtp_port INTEGER NOT NULL DEFAULT 465,
      smtp_secure INTEGER NOT NULL DEFAULT 1,
      smtp_user TEXT NOT NULL DEFAULT '',
      smtp_pass_enc TEXT NOT NULL DEFAULT '',
      smtp_from TEXT NOT NULL DEFAULT '',
      email_to TEXT NOT NULL DEFAULT '',
      whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
      whatsapp_provider TEXT NOT NULL DEFAULT 'evolution',
      whatsapp_url TEXT NOT NULL DEFAULT '',
      whatsapp_token_enc TEXT NOT NULL DEFAULT '',
      whatsapp_phone TEXT NOT NULL DEFAULT '',
      events_json TEXT NOT NULL DEFAULT '{"loginFail":true,"security":true,"migration":true,"updates":true}',
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      effective_user TEXT NOT NULL,
      role TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      detail TEXT NOT NULL,
      ip TEXT NOT NULL,
      ok INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
  `);

  try {
    await client.execute("ALTER TABLE panel_accounts ADD COLUMN locale TEXT NOT NULL DEFAULT 'pt-BR';");
  } catch {
    // column already exists
  }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS mailbox_settings (
      email TEXT PRIMARY KEY,
      display_name TEXT NOT NULL DEFAULT '',
      signature TEXT NOT NULL DEFAULT '',
      block_external_images INTEGER NOT NULL DEFAULT 1,
      auto_mark_read INTEGER NOT NULL DEFAULT 1,
      read_receipt_policy TEXT NOT NULL DEFAULT 'never',
      trash_retention_days INTEGER NOT NULL DEFAULT 30,
      spam_retention_days INTEGER NOT NULL DEFAULT 30,
      auto_check_minutes INTEGER NOT NULL DEFAULT 5,
      unified_inbox INTEGER NOT NULL DEFAULT 0,
      unified_display_style TEXT NOT NULL DEFAULT 'badge',
      account_colors_json TEXT NOT NULL DEFAULT '{}',
      trusted_image_senders_json TEXT NOT NULL DEFAULT '[]',
      filter_rules_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
  `);

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN unified_inbox INTEGER NOT NULL DEFAULT 0;");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN auto_check_minutes INTEGER NOT NULL DEFAULT 5;");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN unified_display_style TEXT NOT NULL DEFAULT 'badge';");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN account_colors_json TEXT NOT NULL DEFAULT '{}';");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN trusted_image_senders_json TEXT NOT NULL DEFAULT '[]';");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN read_receipt_policy TEXT NOT NULL DEFAULT 'never';");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN trash_retention_days INTEGER NOT NULL DEFAULT 30;");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN spam_retention_days INTEGER NOT NULL DEFAULT 30;");
  } catch {
    // column already exists
  }

  try {
    await client.execute("ALTER TABLE mailbox_settings ADD COLUMN filter_rules_json TEXT NOT NULL DEFAULT '[]';");
  } catch {
    // column already exists
  }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS external_mail_accounts (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL,
      imap_host TEXT NOT NULL,
      imap_port INTEGER NOT NULL DEFAULT 993,
      imap_secure INTEGER NOT NULL DEFAULT 1,
      smtp_host TEXT NOT NULL,
      smtp_port INTEGER NOT NULL DEFAULT 465,
      smtp_secure INTEGER NOT NULL DEFAULT 1,
      username TEXT NOT NULL,
      password_enc TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS server_metrics (
      ts INTEGER PRIMARY KEY,
      cpu_pct REAL NOT NULL DEFAULT 0,
      ram_pct REAL NOT NULL DEFAULT 0,
      ram_used_gb REAL NOT NULL DEFAULT 0,
      disk_pct REAL NOT NULL DEFAULT 0,
      net_mbps REAL NOT NULL DEFAULT 0,
      disk_io_mbs REAL NOT NULL DEFAULT 0
    );
  `);

  const existing = await db.select().from(schema.servers);
  if (existing.length === 0) {
    await db.insert(schema.servers).values([
      {
        id: "srv-local-hestia",
        name: "Servidor Local (HestiaCP)",
        role: "hestia",
        sshAlias: null,
        sshHost: "local",
        sshPort: 22,
        sshUser: "root",
        sshIdentityFile: null,
        notes: "Servidor principal onde o MHost está instalado",
        createdAt: new Date().toISOString(),
      },
    ]);
  }

  initialized = true;
}
