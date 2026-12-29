#!/usr/bin/env node
/**
 * MHost Mail — Limpeza diária automática de Lixeira (Trash) e Spam via Dovecot (doveadm expunge).
 * Executado por /etc/cron.daily/mhost-mail-cleanup
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const TRASH_RE = /^(INBOX[./])?(trash|deleted messages|lixeira)$/i;
const SPAM_RE = /^(INBOX[./])?(spam|junk)$/i;

const dbPath = path.resolve(process.env.MHOST_DB_PATH || "/opt/mhost/data/mhost.db");
if (!fs.existsSync(dbPath)) process.exit(0);

const client = createClient({ url: `file:${dbPath}` });

try {
  const res = await client.execute(
    "SELECT email, trash_retention_days, spam_retention_days FROM mailbox_settings"
  );
  for (const row of res.rows) {
    const email = String(row.email || "").trim().toLowerCase();
    const trashDays = Number(row.trash_retention_days ?? 30) || 0;
    const spamDays = Number(row.spam_retention_days ?? 30) || 0;
    if (!email || !email.includes("@") || (trashDays <= 0 && spamDays <= 0)) continue;

    let folders = [];
    try {
      const out = execFileSync("doveadm", ["mailbox", "list", "-u", email], {
        encoding: "utf8",
        timeout: 10000,
      });
      folders = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    } catch {
      continue;
    }

    for (const folder of folders) {
      try {
        if (trashDays > 0 && TRASH_RE.test(folder)) {
          execFileSync(
            "doveadm",
            ["expunge", "-u", email, "mailbox", folder, "savedbefore", `${trashDays}d`],
            { timeout: 15000 }
          );
        } else if (spamDays > 0 && SPAM_RE.test(folder)) {
          execFileSync(
            "doveadm",
            ["expunge", "-u", email, "mailbox", folder, "savedbefore", `${spamDays}d`],
            { timeout: 15000 }
          );
        }
      } catch {
        // best-effort per folder
      }
    }
  }
} catch {
  // table may not exist yet on fresh install
} finally {
  client.close();
}
