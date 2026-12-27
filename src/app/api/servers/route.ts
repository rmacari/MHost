import { NextResponse } from "next/server";
import { z } from "zod";
import { db, ensureDatabase } from "@/lib/db";
import { servers } from "@/lib/db/schema";

const createServerSchema = z.object({
  name: z.string().min(2),
  role: z.enum(["hestia", "plesk", "linux"]),
  sshAlias: z.string().optional().nullable(),
  sshHost: z.string().min(2),
  sshPort: z.coerce.number().int().min(1).max(65535).default(22),
  sshUser: z.string().min(1).default("root"),
  sshIdentityFile: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  await ensureDatabase();
  const list = await db.select().from(servers);
  return NextResponse.json({ servers: list });
}

export async function POST(req: Request) {
  await ensureDatabase();
  const body = await req.json();
  const parsed = createServerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Dados inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const record = {
    id: `srv-${Date.now()}`,
    ...parsed.data,
    sshAlias: parsed.data.sshAlias?.trim() || null,
    sshIdentityFile: parsed.data.sshIdentityFile?.trim() || null,
    notes: parsed.data.notes?.trim() || null,
    createdAt: new Date().toISOString(),
  };

  await db.insert(servers).values(record);
  return NextResponse.json({ server: record }, { status: 201 });
}
