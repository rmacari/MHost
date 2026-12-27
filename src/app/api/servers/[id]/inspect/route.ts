import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import {
  getHestiaInstallCommand,
  inspectHestiaServer,
  runHestiaAction,
} from "@/lib/adapters/hestia";
import { inspectPleskServer } from "@/lib/adapters/plesk";
import { db, ensureDatabase } from "@/lib/db";
import { servers } from "@/lib/db/schema";
import { probeServerMetrics } from "@/lib/ssh";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureDatabase();
  const { id } = await context.params;
  const rows = await db.select().from(servers).where(eq(servers.id, id));
  const server = rows[0];

  if (!server) {
    return NextResponse.json(
      { error: "Servidor não encontrado" },
      { status: 404 }
    );
  }

  const metrics = await probeServerMetrics(server);
  let inventory = null;

  if (metrics.online) {
    if (server.role === "plesk") {
      inventory = await inspectPleskServer(server);
    } else if (server.role === "hestia") {
      inventory = await inspectHestiaServer(server);
    }
  }

  return NextResponse.json({
    server,
    metrics,
    inventory,
    hestiaInstallCommand: getHestiaInstallCommand(
      server.sshHost,
      "admin@" + server.sshHost
    ),
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureDatabase();
  const { id } = await context.params;
  const rows = await db.select().from(servers).where(eq(servers.id, id));
  const server = rows[0];

  if (!server || server.role !== "hestia") {
    return NextResponse.json(
      { error: "Ações disponíveis apenas para servidores HestiaCP" },
      { status: 400 }
    );
  }

  const body = (await req.json()) as {
    action: "add-domain" | "add-database" | "add-mail" | "enable-ssl";
    payload: Record<string, string>;
  };

  try {
    const result = await runHestiaAction(server, body.action, body.payload);
    return NextResponse.json({
      ok: result.exitCode === 0,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Erro" },
      { status: 400 }
    );
  }
}
