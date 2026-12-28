import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { deleteMigrationProfile, getMigrationProfile } from "@/lib/migrator-profiles";

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador do servidor." }, { status: 403 });
  }
  const profile = await getMigrationProfile(ctx.actor);
  return NextResponse.json({ ok: true, profile }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador do servidor." }, { status: 403 });
  }
  await deleteMigrationProfile(ctx.actor);
  await recordAudit({
    ctx,
    action: "migrator-profile-delete",
    target: "migrador",
    detail: "Conexão e chave SSH salvas removidas",
    ok: true,
  });
  return NextResponse.json({ ok: true, message: "Conexão e chave SSH salvas removidas." });
}
