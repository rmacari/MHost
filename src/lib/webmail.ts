import { eq } from "drizzle-orm";
import { db, ensureDatabase } from "@/lib/db";
import { panelAccounts } from "@/lib/db/schema";

export type WebmailClient = "mhost" | "roundcube";

export function normalizeWebmailClient(value?: string | null): WebmailClient | "" {
  const v = (value || "").trim().toLowerCase();
  if (v === "mhost" || v === "roundcube") return v;
  return "";
}

/**
 * Resolves the effective webmail client following the hierarchy:
 *   1. Account's own preference (client / reseller / admin)
 *   2. Reseller's preference (if account belongs to a reseller)
 *   3. Server admin's preference
 *   4. Global default: "cypht"
 */
export async function resolveWebmailClient(username: string): Promise<WebmailClient> {
  await ensureDatabase();
  const rows = await db.select().from(panelAccounts).where(eq(panelAccounts.username, username));
  const acc = rows[0];

  const own = normalizeWebmailClient(acc?.webmailClient);
  if (own) return own;

  if (acc?.resellerOwner) {
    const resRows = await db.select().from(panelAccounts).where(eq(panelAccounts.username, acc.resellerOwner));
    const resPref = normalizeWebmailClient(resRows[0]?.webmailClient);
    if (resPref) return resPref;
  }

  const admins = await db.select().from(panelAccounts).where(eq(panelAccounts.role, "admin"));
  for (const a of admins) {
    const admPref = normalizeWebmailClient(a.webmailClient);
    if (admPref) return admPref;
  }

  return "mhost";
}
