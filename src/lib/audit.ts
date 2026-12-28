import crypto from "node:crypto";
import { headers } from "next/headers";
import type { SessionContext } from "@/lib/auth";
import { db, ensureDatabase } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";

export async function recordAudit(params: {
  ctx?: SessionContext | null;
  actor?: string;
  effectiveUser?: string;
  role?: string;
  action: string;
  target?: string;
  detail?: string;
  ok?: boolean;
}) {
  try {
    await ensureDatabase();
    let ip = "";
    try {
      const h = await headers();
      ip = h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
    } catch {
      ip = "";
    }
    const actor = params.actor || params.ctx?.actor || "system";
    const effectiveUser = params.effectiveUser || params.ctx?.effective || actor;
    const role = params.role || params.ctx?.effectiveRole || "admin";
    await db.insert(auditLogs).values({
      id: `aud-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      actor,
      effectiveUser,
      role,
      action: params.action.slice(0, 60),
      target: (params.target || "-").slice(0, 120),
      detail: (params.detail || "").slice(0, 240),
      ip: ip.slice(0, 64),
      ok: params.ok === false ? 0 : 1,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // never break main action if audit write fails
  }
}
