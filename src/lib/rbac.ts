import { eq } from "drizzle-orm";
import { hashPassword, type PanelRole, type SessionContext } from "@/lib/auth";
import { db, ensureDatabase } from "@/lib/db";
import { panelAccounts } from "@/lib/db/schema";
import type { HostingOverview } from "@/lib/panel/types";

export async function getAllowedOwners(ctx: SessionContext): Promise<Set<string> | null> {
  if (ctx.effectiveRole === "admin") return null;
  if (ctx.effectiveRole === "client") return new Set([ctx.effective]);

  await ensureDatabase();
  const rows = await db
    .select()
    .from(panelAccounts)
    .where(eq(panelAccounts.resellerOwner, ctx.effective));
  return new Set([ctx.effective, ...rows.map((r) => r.username)]);
}

export async function canAccessOwner(ctx: SessionContext, owner: string): Promise<boolean> {
  const allowed = await getAllowedOwners(ctx);
  if (allowed === null) return true;
  return allowed.has(owner);
}

export async function countResellerClients(reseller: string): Promise<number> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(panelAccounts)
    .where(eq(panelAccounts.resellerOwner, reseller));
  return rows.length;
}

export async function deletePanelAccount(username: string): Promise<void> {
  await ensureDatabase();
  await db.delete(panelAccounts).where(eq(panelAccounts.username, username));
}

export async function setPanelAccountRole(username: string, role: "client" | "reseller"): Promise<void> {
  await ensureDatabase();
  const existing = await db
    .select()
    .from(panelAccounts)
    .where(eq(panelAccounts.username, username));
  if (existing[0]) {
    await db
      .update(panelAccounts)
      .set({
        role,
        resellerOwner: role === "reseller" ? null : existing[0].resellerOwner,
        maxClients: role === "reseller" ? Math.max(existing[0].maxClients || 0, 50) : 0,
      })
      .where(eq(panelAccounts.username, username));
  } else {
    await db.insert(panelAccounts).values({
      username,
      role,
      resellerOwner: null,
      passwordHash: hashPassword(Math.random().toString(36) + Date.now().toString(36)),
      maxClients: role === "reseller" ? 50 : 0,
      maxDiskMb: 0,
      status: "active",
      createdAt: new Date().toISOString(),
    });
  }
}

export async function registerPanelAccount(params: {
  username: string;
  password: string;
  role: PanelRole;
  resellerOwner: string | null;
}) {
  await ensureDatabase();
  const existing = await db
    .select()
    .from(panelAccounts)
    .where(eq(panelAccounts.username, params.username));
  const passwordHash = hashPassword(params.password);
  if (existing[0]) {
    await db
      .update(panelAccounts)
      .set({
        role: params.role,
        resellerOwner: params.resellerOwner,
        passwordHash,
        status: "active",
      })
      .where(eq(panelAccounts.username, params.username));
  } else {
    await db.insert(panelAccounts).values({
      username: params.username,
      role: params.role,
      resellerOwner: params.resellerOwner,
      passwordHash,
      maxClients: params.role === "reseller" ? 50 : 0,
      maxDiskMb: 0,
      status: "active",
      createdAt: new Date().toISOString(),
    });
  }
}

export async function filterOverviewForContext(
  overview: HostingOverview,
  ctx: SessionContext,
): Promise<HostingOverview> {
  await ensureDatabase();
  const allAccounts = await db.select().from(panelAccounts);
  const accMap = new Map(allAccounts.map((a) => [a.username, a]));

  const enrichedClients = overview.clients.map((c) => {
    const acc = accMap.get(c.username);
    return {
      ...c,
      role: (acc?.role as PanelRole) || "client",
      resellerOwner: acc?.resellerOwner ?? null,
    };
  });

  if (ctx.effectiveRole === "admin") {
    return { ...overview, clients: enrichedClients };
  }

  const allowed = await getAllowedOwners(ctx);
  const has = (owner: string) => (allowed ? allowed.has(owner) : true);

  return {
    ...overview,
    hostingUser: ctx.effective,
    clients: enrichedClients.filter((c) => has(c.username)),
    sites: overview.sites.filter((s) => has(s.owner)),
    mails: overview.mails.filter((m) => has(m.owner)),
    databases: overview.databases.filter((d) => has(d.owner)),
    firewallRules: [],
    fail2banBans: [],
    services: [],
    whitelistIps: [],
  };
}
