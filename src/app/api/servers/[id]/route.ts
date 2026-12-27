import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, ensureDatabase } from "@/lib/db";
import { servers } from "@/lib/db/schema";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureDatabase();
  const { id } = await context.params;
  await db.delete(servers).where(eq(servers.id, id));
  return NextResponse.json({ ok: true });
}
