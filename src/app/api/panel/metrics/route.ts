import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { getMetricsSnapshot, type MetricsRange } from "@/lib/panel/metrics-collector";

export async function GET(req: Request) {
  const session = await getSessionContext();
  if (!session) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  if (session.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const rawRange = searchParams.get("range") || "1h";
  const range: MetricsRange = rawRange === "24h" || rawRange === "7d" ? rawRange : "1h";

  try {
    const payload = await getMetricsSnapshot(range);
    return NextResponse.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao coletar métricas";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
