import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { generateMigrationScript } from "@/lib/adapters/plesk";
import type { DatabaseItem, MailItem, SiteItem } from "@/lib/adapters/types";
import { db, ensureDatabase } from "@/lib/db";
import { migrationJobs, servers } from "@/lib/db/schema";

export async function POST(req: Request) {
  await ensureDatabase();
  const body = (await req.json()) as {
    sourceServerId: string;
    targetServerId: string;
    targetUser?: string;
    selectedDomains: SiteItem[];
    selectedDatabases: DatabaseItem[];
    selectedMails: MailItem[];
  };

  const srcRows = await db
    .select()
    .from(servers)
    .where(eq(servers.id, body.sourceServerId));
  const source = srcRows[0];

  if (!source) {
    return NextResponse.json(
      { error: "Servidor de origem não encontrado" },
      { status: 404 }
    );
  }

  const script = generateMigrationScript({
    sourceHost: source.sshHost,
    targetUser: body.targetUser?.trim() || "ricardo",
    selectedDomains: body.selectedDomains ?? [],
    selectedDatabases: body.selectedDatabases ?? [],
    selectedMails: body.selectedMails ?? [],
  });

  const jobId = `mig-${Date.now()}`;
  await db.insert(migrationJobs).values({
    id: jobId,
    sourceServerId: body.sourceServerId,
    targetServerId: body.targetServerId || "pending",
    status: "draft",
    selectedDomainsJson: JSON.stringify(
      (body.selectedDomains ?? []).map((d) => d.domain)
    ),
    scriptPreview: script,
    createdAt: new Date().toISOString(),
  });

  return NextResponse.json({ jobId, script });
}
