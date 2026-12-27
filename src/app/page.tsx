import { connection } from "next/server";
import { Suspense } from "react";
import { MHostConsole } from "@/components/MHostConsole";
import { db, ensureDatabase } from "@/lib/db";
import { servers } from "@/lib/db/schema";

async function ConsoleLoader() {
  await connection();
  await ensureDatabase();
  const initialServers = await db.select().from(servers);
  return <MHostConsole initialServers={initialServers} />;
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm text-[#52605B]">
          Carregando MHost...
        </div>
      }
    >
      <ConsoleLoader />
    </Suspense>
  );
}
