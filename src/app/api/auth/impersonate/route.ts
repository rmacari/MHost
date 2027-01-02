import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { createSessionContextCookie, getSessionContext, type PanelRole } from "@/lib/auth";
import { db, ensureDatabase } from "@/lib/db";
import { panelAccounts } from "@/lib/db/schema";

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { action?: string; targetUser?: string };
  const action = body.action || "enter";

  if (action === "reset") {
    const root = ctx.chain[0] || { username: ctx.actor, role: ctx.actorRole };
    await createSessionContextCookie({
      ...ctx,
      effective: root.username,
      effectiveRole: root.role,
      chain: [root],
      ts: Date.now(),
    });
    return NextResponse.json({ ok: true });
  }

  if (action === "pop") {
    const nextChain = ctx.chain.length > 1 ? ctx.chain.slice(0, -1) : ctx.chain;
    const top = nextChain[nextChain.length - 1] || { username: ctx.actor, role: ctx.actorRole };
    await createSessionContextCookie({
      ...ctx,
      effective: top.username,
      effectiveRole: top.role,
      chain: nextChain.length > 0 ? nextChain : [top],
      ts: Date.now(),
    });
    return NextResponse.json({ ok: true });
  }

  if (action === "enter") {
    if (ctx.effectiveRole === "client") {
      return NextResponse.json({ ok: false, error: "Clientes não podem acessar outras contas." }, { status: 403 });
    }
    const targetUser = (body.targetUser || "").trim();
    if (!targetUser || !/^[a-z0-9._-]{1,40}$/i.test(targetUser)) {
      return NextResponse.json({ ok: false, error: "Conta destino inválida." }, { status: 400 });
    }

    await ensureDatabase();
    const rows = await db.select().from(panelAccounts).where(eq(panelAccounts.username, targetUser));
    const targetAcc = rows[0];
    const targetRole: PanelRole = (targetAcc?.role as PanelRole) || "client";

    if (ctx.effectiveRole === "reseller") {
      if (!targetAcc || targetAcc.role !== "client" || targetAcc.resellerOwner !== ctx.effective) {
        return NextResponse.json({ ok: false, error: "Revenda só pode acessar contas de seus próprios clientes." }, { status: 403 });
      }
    }

    if (ctx.chain.length >= 6) {
      return NextResponse.json({ ok: false, error: "Limite máximo de níveis de impersonação atingido." }, { status: 400 });
    }
    const nextChain = [...ctx.chain, { username: targetUser, role: targetRole }];
    await createSessionContextCookie({
      ...ctx,
      effective: targetUser,
      effectiveRole: targetRole,
      chain: nextChain,
      ts: Date.now(),
    });
    await recordAudit({ ctx, action: "impersonate-enter", target: targetUser, detail: `Acessou conta ${targetUser} (${targetRole})`, ok: true });
    return NextResponse.json({ ok: true, effective: targetUser, effectiveRole: targetRole });
  }

  return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
}
