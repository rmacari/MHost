import { eq } from "drizzle-orm";
import { hashPassword, type PanelRole, type SessionContext } from "@/lib/auth";
import { db, ensureDatabase } from "@/lib/db";
import { panelAccounts } from "@/lib/db/schema";
import { runOnHost } from "@/lib/panel/local-hestia";
import type { HostingOverview } from "@/lib/panel/types";

let pkgOwnersReady = false;

async function ensurePackageOwnersTable() {
  if (pkgOwnersReady) return;
  await ensureDatabase();
  await db.$client.execute(`
    CREATE TABLE IF NOT EXISTS package_owners (
      package_name TEXT PRIMARY KEY,
      owner TEXT NOT NULL
    )
  `);
  await db.$client.execute(`
    CREATE TABLE IF NOT EXISTS default_packages (
      owner TEXT PRIMARY KEY,
      package_name TEXT NOT NULL
    )
  `);
  pkgOwnersReady = true;
}

export async function getDefaultPackage(owner: string): Promise<string | null> {
  await ensurePackageOwnersTable();
  const res = await db.$client.execute({
    sql: "SELECT package_name FROM default_packages WHERE owner = ? LIMIT 1",
    args: [owner],
  });
  return res.rows[0]?.package_name ? String(res.rows[0].package_name) : null;
}

export async function setDefaultPackage(owner: string, packageName: string): Promise<void> {
  await ensurePackageOwnersTable();
  await db.$client.execute({
    sql: `INSERT INTO default_packages (owner, package_name) VALUES (?, ?)
          ON CONFLICT(owner) DO UPDATE SET package_name = excluded.package_name`,
    args: [owner, packageName],
  });
}

export async function setPackageOwner(packageName: string, owner: string): Promise<void> {
  await ensurePackageOwnersTable();
  await db.$client.execute({
    sql: `INSERT INTO package_owners (package_name, owner) VALUES (?, ?)
          ON CONFLICT(package_name) DO UPDATE SET owner = excluded.owner`,
    args: [packageName, owner],
  });
}

export async function getPackageOwner(packageName: string): Promise<string> {
  await ensurePackageOwnersTable();
  const res = await db.$client.execute({
    sql: "SELECT owner FROM package_owners WHERE package_name = ? LIMIT 1",
    args: [packageName],
  });
  return res.rows[0]?.owner ? String(res.rows[0].owner) : "admin";
}

export async function deletePackageOwner(packageName: string): Promise<void> {
  await ensurePackageOwnersTable();
  await db.$client.execute({
    sql: "DELETE FROM package_owners WHERE package_name = ?",
    args: [packageName],
  });
}

export async function getPackageOwnersMap(): Promise<Map<string, string>> {
  await ensurePackageOwnersTable();
  const res = await db.$client.execute("SELECT package_name, owner FROM package_owners");
  const map = new Map<string, string>();
  for (const row of res.rows) {
    if (row.package_name && row.owner) map.set(String(row.package_name), String(row.owner));
  }
  return map;
}

export async function getPackagesByOwner(owner: string): Promise<string[]> {
  await ensurePackageOwnersTable();
  const res = await db.$client.execute({
    sql: "SELECT package_name FROM package_owners WHERE owner = ?",
    args: [owner],
  });
  return res.rows.map((r) => String(r.package_name || "")).filter(Boolean);
}

export async function canAccessDomain(ctx: SessionContext, domainRaw: string): Promise<boolean> {
  if (ctx.effectiveRole === "admin") return true;
  const domain = domainRaw.trim().toLowerCase();
  if (!/^[a-z0-9.-]{3,120}$/.test(domain)) return false;
  const allowed = await getAllowedOwners(ctx);
  if (!allowed || allowed.size === 0) return false;
  const checks = [...allowed].map((u) => `/usr/local/hestia/bin/v-list-web-domains '${u}' plain 2>/dev/null | awk '{print tolower($1)}'`).join(" ; ");
  const res = await runOnHost(checks, 8000);
  const owned = new Set(res.stdout.split("\n").map((s) => s.trim().toLowerCase()).filter(Boolean));
  return owned.has(domain);
}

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

export async function pruneOrphanResellerClients(reseller: string, realUsers: Set<string>): Promise<number> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(panelAccounts)
    .where(eq(panelAccounts.resellerOwner, reseller));
  let alive = 0;
  for (const r of rows) {
    if (realUsers.has(r.username)) {
      alive++;
    } else {
      await db.delete(panelAccounts).where(eq(panelAccounts.username, r.username));
    }
  }
  return alive;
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

  const pkgOwners = await getPackageOwnersMap();
  const scopeOwner = ctx.effectiveRole === "reseller" ? ctx.effective : "admin";
  const defaultPkg = await getDefaultPackage(scopeOwner);
  const enrichedPackages = overview.packages.map((p) => ({
    ...p,
    owner: pkgOwners.get(p.name) || "admin",
    isDefault: defaultPkg ? p.name === defaultPkg : p.name === "default",
  }));

  if (ctx.effectiveRole === "admin") {
    return { ...overview, clients: enrichedClients, packages: enrichedPackages };
  }

  const allowed = await getAllowedOwners(ctx);
  const has = (owner: string) => (allowed ? allowed.has(owner) : true);
  const visiblePackages =
    ctx.effectiveRole === "reseller"
      ? enrichedPackages.filter((p) => p.owner === ctx.effective)
      : [];

  return {
    ...overview,
    hostingUser: ctx.effective,
    clients: enrichedClients.filter((c) => has(c.username)),
    packages: visiblePackages,
    sites: overview.sites.filter((s) => has(s.owner)),
    mails: overview.mails.filter((m) => has(m.owner)),
    databases: overview.databases.filter((d) => has(d.owner)),
    firewallRules: [],
    fail2banBans: [],
    services: [],
    whitelistIps: [],
  };
}
