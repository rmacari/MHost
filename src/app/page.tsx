import { connection } from "next/server";
import { Suspense } from "react";
import { MHostShell } from "@/components/MHostShell";
import { getSessionUser } from "@/lib/auth";
import { fetchHostingOverview } from "@/lib/panel/local-hestia";

async function PanelLoader() {
  await connection();
  const user = await getSessionUser();
  const overview = user ? await fetchHostingOverview() : null;
  return <MHostShell initialUser={user} initialOverview={overview} />;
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
