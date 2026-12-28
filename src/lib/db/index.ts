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

export const db = drizzle(client, { schema });

let initialized = false;

export async function ensureDatabase() {
  if (initialized) return;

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

  const existing = await db.select().from(schema.servers);
  if (existing.length === 0) {
    const now = new Date().toISOString();
    await db.insert(schema.servers).values([
      {
        id: "srv-plesk-pike",
        name: "Pike (Plesk atual)",
        role: "plesk",
        sshAlias: "pike-root",
        sshHost: "pike.macari.com.br",
        sshPort: 22,
        sshUser: "root",
        sshIdentityFile: "~/.ssh/macari_root",
        notes: "Servidor Plesk Obsidian de origem para inventário e migração",
        createdAt: now,
      },
      {
        id: "srv-hestia-mhost",
        name: "MHost VPS (HestiaCP)",
        role: "hestia",
        sshAlias: null,
        sshHost: "168.227.239.160",
        sshPort: 22,
        sshUser: "root",
        sshIdentityFile: "~/.ssh/macari_root",
        notes: "Novo VPS Ubuntu 24.04 LTS destino (mhost.nautilus.host) com HestiaCP",
        createdAt: now,
      },
    ]);
  }

  initialized = true;
}
