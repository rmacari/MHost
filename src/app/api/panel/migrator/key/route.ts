import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { ensureMigrationPublicKey } from "@/lib/panel/migrator-key";

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador do servidor." }, { status: 403 });
  }

  const { publicKey, installCommand } = await ensureMigrationPublicKey();
  return NextResponse.json({ publicKey, installCommand });
}
