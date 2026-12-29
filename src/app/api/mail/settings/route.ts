import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, ensureDatabase } from "@/lib/db";
import { mailboxSettings } from "@/lib/db/schema";
import { authorizeMailbox } from "@/lib/mail-client";

const execFileAsync = promisify(execFile);
const ALLOWED_RETENTION = new Set([0, 7, 15, 30, 60, 90]);
const TRASH_RE = /^(INBOX[./])?(trash|deleted messages|lixeira)$/i;
const SPAM_RE = /^(INBOX[./])?(spam|junk)$/i;

function normalizeRetention(v: unknown, fallback = 30): number {
  const n = Number(v);
  return ALLOWED_RETENTION.has(n) ? n : fallback;
}

async function expungeMailboxFolders(email: string, trashDays: number, spamDays: number): Promise<number> {
  if (trashDays <= 0 && spamDays <= 0) return 0;
  const { stdout } = await execFileAsync("doveadm", ["mailbox", "list", "-u", email], { timeout: 10000 });
  const folders = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  let cleanedFolders = 0;
  for (const folder of folders) {
    if (trashDays > 0 && TRASH_RE.test(folder)) {
      await execFileAsync("doveadm", ["expunge", "-u", email, "mailbox", folder, "savedbefore", `${trashDays}d`], { timeout: 15000 }).catch(() => {});
      cleanedFolders++;
    } else if (spamDays > 0 && SPAM_RE.test(folder)) {
      await execFileAsync("doveadm", ["expunge", "-u", email, "mailbox", folder, "savedbefore", `${spamDays}d`], { timeout: 15000 }).catch(() => {});
      cleanedFolders++;
    }
  }
  return cleanedFolders;
}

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
    trashRetentionDays: row ? normalizeRetention(row.trashRetentionDays, 30) : 30,
    spamRetentionDays: row ? normalizeRetention(row.spamRetentionDays, 30) : 30,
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
      action?: "trust-sender" | "untrust-sender" | "run-cleanup";
      sender?: string;
      displayName?: string;
      signature?: string;
      blockExternalImages?: boolean;
      autoMarkRead?: boolean;
      readReceiptPolicy?: "never" | "ask" | "auto";
      trashRetentionDays?: number;
      spamRetentionDays?: number;
      trustedImageSenders?: string[];
    };

    const access = await authorizeMailbox({ owner: body.owner, domain: body.domain, account: body.account });
    await ensureDatabase();

    const existing = (await db.select().from(mailboxSettings).where(eq(mailboxSettings.email, access.email)))[0];
    const now = new Date().toISOString();

    if (body.action === "run-cleanup") {
      const trashDays = body.trashRetentionDays !== undefined
        ? normalizeRetention(body.trashRetentionDays, 30)
        : (existing ? normalizeRetention(existing.trashRetentionDays, 30) : 30);
      const spamDays = body.spamRetentionDays !== undefined
        ? normalizeRetention(body.spamRetentionDays, 30)
        : (existing ? normalizeRetention(existing.spamRetentionDays, 30) : 30);
      if (trashDays <= 0 && spamDays <= 0) {
        return NextResponse.json({
          ok: true,
          message: "Limpeza ignorada: Lixeira e Spam estão configuradas como 'Nunca apagar'.",
        });
      }
      const cleaned = await expungeMailboxFolders(access.email, trashDays, spamDays);
      return NextResponse.json({
        ok: true,
        message: `Limpeza concluída em ${cleaned} pasta(s) (Lixeira: ${trashDays ? `>${trashDays}d` : "desativada"}, Spam: ${spamDays ? `>${spamDays}d` : "desativada"}).`,
      });
    }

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
        trashRetentionDays: existing ? normalizeRetention(existing.trashRetentionDays, 30) : 30,
        spamRetentionDays: existing ? normalizeRetention(existing.spamRetentionDays, 30) : 30,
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
      trashRetentionDays: normalizeRetention(body.trashRetentionDays ?? existing?.trashRetentionDays, 30),
      spamRetentionDays: normalizeRetention(body.spamRetentionDays ?? existing?.spamRetentionDays, 30),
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
