import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { fetchHostingOverview } from "@/lib/panel/local-hestia";
import { filterOverviewForContext } from "@/lib/rbac";

export async function GET() {
  const session = await getSessionContext();
  if (!session) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  const clientIp = h.get("x-real-ip")?.trim() || forwarded || "";

  try {
    const rawOverview = await fetchHostingOverview(clientIp);
    const overview = await filterOverviewForContext(rawOverview, session);
    return NextResponse.json(
      { user: session.effective, session, overview },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao coletar dados do servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
