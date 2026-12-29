import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, ensureDatabase } from "@/lib/db";
import { mailboxSettings } from "@/lib/db/schema";
import { authorizeMailbox } from "@/lib/mail-client";

function normalizeReceiptPolicy(v: unknown): "never" | "ask" | "auto" {
  return v === "ask" || v === "auto" ? v : "never";
}

function parseTrustedSenders(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((s) => String(s || "").trim().toLowerCase())
          .filter((s) => s.includes("@") && s.length <= 160)
      )
    )
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 200);
  } catch {
    return [];
  }
}

function serializeSettings(row?: typeof mailboxSettings.$inferSelect) {
  return {
    displayName: row?.displayName || "",
    signature: row?.signature || "",
    blockExternalImages: row ? row.blockExternalImages === 1 : true,
    autoMarkRead: row ? row.autoMarkRead === 1 : true,
    readReceiptPolicy: normalizeReceiptPolicy(row?.readReceiptPolicy),
    trustedImageSenders: parseTrustedSenders(row?.trustedImageSendersJson),
  };
}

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
      { settings: serializeSettings(row) },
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
      action?: "trust-sender" | "untrust-sender";
      sender?: string;
      displayName?: string;
      signature?: string;
      blockExternalImages?: boolean;
      autoMarkRead?: boolean;
      readReceiptPolicy?: "never" | "ask" | "auto";
      trustedImageSenders?: string[];
    };

    const access = await authorizeMailbox({ owner: body.owner, domain: body.domain, account: body.account });
    await ensureDatabase();

    const existing = (await db.select().from(mailboxSettings).where(eq(mailboxSettings.email, access.email)))[0];
    const now = new Date().toISOString();

    if (body.action === "trust-sender" || body.action === "untrust-sender") {
      const sender = String(body.sender || "").trim().toLowerCase();
      if (!sender.includes("@") || sender.length > 160) {
        return NextResponse.json({ ok: false, error: "Remetente inválido." }, { status: 400 });
      }
      const current = parseTrustedSenders(existing?.trustedImageSendersJson);
      const nextList =
        body.action === "trust-sender"
          ? Array.from(new Set([...current, sender])).slice(0, 200)
          : current.filter((s) => s !== sender);

      const values = {
        email: access.email,
        displayName: existing?.displayName || "",
        signature: existing?.signature || "",
        blockExternalImages: existing ? existing.blockExternalImages : 1,
        autoMarkRead: existing ? existing.autoMarkRead : 1,
        readReceiptPolicy: normalizeReceiptPolicy(existing?.readReceiptPolicy),
        trustedImageSendersJson: JSON.stringify(nextList),
        updatedAt: now,
      };
      if (existing) {
        await db.update(mailboxSettings).set(values).where(eq(mailboxSettings.email, access.email));
      } else {
        await db.insert(mailboxSettings).values(values);
      }

      return NextResponse.json({
        ok: true,
        message:
          body.action === "trust-sender"
            ? `Imagens de ${sender} serão sempre exibidas automaticamente.`
            : `${sender} removido da lista de remetentes confiáveis.`,
        settings: serializeSettings(values),
      });
    }

    const trustedList = Array.isArray(body.trustedImageSenders)
      ? parseTrustedSenders(JSON.stringify(body.trustedImageSenders))
      : parseTrustedSenders(existing?.trustedImageSendersJson);

    const values = {
      email: access.email,
      displayName: String(body.displayName || "").trim().slice(0, 80),
      signature: String(body.signature || "").slice(0, 2000),
      blockExternalImages: body.blockExternalImages === false ? 0 : 1,
      autoMarkRead: body.autoMarkRead === false ? 0 : 1,
      readReceiptPolicy: normalizeReceiptPolicy(body.readReceiptPolicy ?? existing?.readReceiptPolicy),
      trustedImageSendersJson: JSON.stringify(trustedList),
      updatedAt: now,
    };

    if (existing) {
      await db.update(mailboxSettings).set(values).where(eq(mailboxSettings.email, access.email));
    } else {
      await db.insert(mailboxSettings).values(values);
    }

    return NextResponse.json({
      ok: true,
      message: "Configurações do MHost Mail salvas com sucesso!",
      settings: serializeSettings(values),
    });
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao salvar configurações";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ ok: false, error: m }, { status: 400 });
  }
}
