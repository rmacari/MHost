import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { MHostShell } from "@/components/MHostShell";
import { getSessionContext } from "@/lib/auth";
import { fetchHostingOverview } from "@/lib/panel/local-hestia";
import { filterOverviewForContext } from "@/lib/rbac";

async function PanelLoader() {
  await connection();
  const session = await getSessionContext();
  let overview = null;
  if (session) {
    const h = await headers();
    const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
    const clientIp = h.get("x-real-ip")?.trim() || forwarded || "";
    const raw = await fetchHostingOverview(clientIp);
    overview = await filterOverviewForContext(raw, session);
  }
  return <MHostShell initialUser={session?.effective ?? null} initialSession={session} initialOverview={overview} />;
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center text-sm text-slate-500">
          Carregando MHost...
        </div>
      }
    >
      <PanelLoader />
    </Suspense>
  );
}
