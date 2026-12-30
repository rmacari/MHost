import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { MHostLoadingSplash } from "@/components/MHostLoadingSplash";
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
    <Suspense fallback={<MHostLoadingSplash variant="panel" />}>
      <PanelLoader />
    </Suspense>
  );
}
