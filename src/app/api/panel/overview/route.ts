import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { fetchHostingOverview } from "@/lib/panel/local-hestia";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const overview = await fetchHostingOverview();
  return NextResponse.json({ user, overview });
}
