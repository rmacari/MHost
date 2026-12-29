import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, ensureDatabase } from "@/lib/db";
import { mailboxSettings } from "@/lib/db/schema";
import { authorizeMailbox } from "@/lib/mail-client";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const account = url.searchParams.get("account") || "";

  try {
    const access = await authorizeMailbox({ owner, domain, account });
    await ensureDatabase();
    const row = (await db.select().from(mailboxSettings).where(eq(mailboxSettings.email, access.email)))[0];

    return NextResponse.json(
      {
        settings: {
          displayName: row?.displayName || "",
          signature: row?.signature || "",
          blockExternalImages: row ? row.blockExternalImages === 1 : true,
          autoMarkRead: row ? row.autoMarkRead === 1 : true,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao carregar configurações";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ error: m }, { status: 400 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      owner: string;
      domain: string;
      account: string;
      displayName?: string;
      signature?: string;
      blockExternalImages?: boolean;
      autoMarkRead?: boolean;
    };

    const access = await authorizeMailbox({ owner: body.owner, domain: body.domain, account: body.account });
    await ensureDatabase();

    const values = {
      email: access.email,
      displayName: String(body.displayName || "").trim().slice(0, 80),
      signature: String(body.signature || "").slice(0, 2000),
      blockExternalImages: body.blockExternalImages === false ? 0 : 1,
      autoMarkRead: body.autoMarkRead === false ? 0 : 1,
      updatedAt: new Date().toISOString(),
    };

    const existing = (await db.select().from(mailboxSettings).where(eq(mailboxSettings.email, access.email)))[0];
    if (existing) {
      await db.update(mailboxSettings).set(values).where(eq(mailboxSettings.email, access.email));
    } else {
      await db.insert(mailboxSettings).values(values);
    }

    return NextResponse.json({
      ok: true,
      message: "Configurações do MHost Mail salvas com sucesso!",
      settings: {
        displayName: values.displayName,
        signature: values.signature,
        blockExternalImages: values.blockExternalImages === 1,
        autoMarkRead: values.autoMarkRead === 1,
      },
    });
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao salvar configurações";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ ok: false, error: m }, { status: 400 });
  }
}
