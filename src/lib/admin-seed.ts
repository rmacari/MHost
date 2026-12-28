import { eq } from "drizzle-orm";
import { getAdminCredentials, hashPassword } from "@/lib/auth";
import { db, ensureDatabase } from "@/lib/db";
import { panelAccounts } from "@/lib/db/schema";

export async function ensureInitialAdmin() {
  await ensureDatabase();
  const admins = await db.select().from(panelAccounts).where(eq(panelAccounts.role, "admin"));
  if (admins.length > 0) return;
  const creds = getAdminCredentials();
  await db
    .insert(panelAccounts)
    .values({
      username: creds.user,
      role: "admin",
      resellerOwner: null,
      email: "",
      whatsapp: "",
      passwordHash: hashPassword(creds.pass),
      maxClients: 0,
      maxDiskMb: 0,
      status: "active",
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing();
}
