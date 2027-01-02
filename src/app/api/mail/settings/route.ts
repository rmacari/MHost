import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, ensureDatabase } from "@/lib/db";
import { mailboxSettings } from "@/lib/db/schema";
import { authorizeMailbox } from "@/lib/mail-client";

export interface MailFilterRule {
  id: string;
  field: "from" | "subject" | "to";
  pattern: string;
  action: "move" | "mark-read" | "star" | "read-and-move" | "discard";
  targetFolder?: string;
  enabled: boolean;
}

const execFileAsync = promisify(execFile);
const ALLOWED_RETENTION = new Set([0, 7, 15, 30, 60, 90]);
const ALLOWED_AUTO_CHECK = new Set([0, 5, 10, 30, 60]);
const TRASH_RE = /^(INBOX[./])?(trash|deleted messages|lixeira)$/i;
const SPAM_RE = /^(INBOX[./])?(spam|junk)$/i;

function normalizeRetention(v: unknown, fallback = 30): number {
  const n = Number(v);
  return ALLOWED_RETENTION.has(n) ? n : fallback;
}

function normalizeAutoCheck(v: unknown, fallback = 5): number {
  const n = Number(v);
  return ALLOWED_AUTO_CHECK.has(n) ? n : fallback;
}

function escapeSieveStr(s: string): string {
  return s.replace(/[\r\n\0]/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"').trim();
}

function parseFilterRules(raw: string | undefined): MailFilterRule[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: MailFilterRule[] = [];
    for (const r of arr) {
      if (!r || typeof r !== "object") continue;
      const field = r.field === "subject" || r.field === "to" ? r.field : "from";
      const pattern = String(r.pattern || "").replace(/[\r\n\0]/g, "").trim().slice(0, 140);
      if (!pattern) continue;
      const action =
        r.action === "mark-read" || r.action === "star" || r.action === "read-and-move" || r.action === "discard"
          ? r.action
          : "move";
      const targetFolder = String(r.targetFolder || "").replace(/[\r\n\0]/g, "").trim().slice(0, 120);
      if ((action === "move" || action === "read-and-move") && !targetFolder) continue;
      out.push({
        id: String(r.id || `rule-${out.length + 1}`).slice(0, 40),
        field,
        pattern,
        action,
        targetFolder: targetFolder || undefined,
        enabled: r.enabled !== false,
      });
    }
    return out.slice(0, 50);
  } catch {
    return [];
  }
}

async function syncDovecotSieve(owner: string, domain: string, account: string, rules: MailFilterRule[]) {
  const mailDir = `/home/${owner}/mail/${domain}/${account}`;
  if (!fs.existsSync(mailDir)) return;
  const sieveDir = path.join(mailDir, "sieve");
  const scriptPath = path.join(sieveDir, "mhost.sieve");
  const activeLink = path.join(mailDir, "dovecot.sieve");
  const activeRules = rules.filter((r) => r.enabled);

  if (activeRules.length === 0) {
    try {
      if (fs.existsSync(activeLink) && fs.lstatSync(activeLink).isSymbolicLink()) {
        const target = fs.readlinkSync(activeLink);
        if (target.includes("mhost.sieve")) fs.unlinkSync(activeLink);
      }
      if (fs.existsSync(scriptPath)) fs.unlinkSync(scriptPath);
    } catch {
      // ignore cleanup errors
    }
    return;
  }

  const lines = [
    "# Managed by MHost Mail — Dovecot Sieve rules",
    'require ["fileinto", "imap4flags", "mailbox"];',
    "",
  ];
  for (const r of activeRules) {
    const header = r.field === "subject" ? "Subject" : r.field === "to" ? "To" : "From";
    const pat = escapeSieveStr(r.pattern);
    lines.push(`if header :contains "${header}" "${pat}" {`);
    if (r.action === "mark-read") {
      lines.push('  addflag "\\\\Seen";');
    } else if (r.action === "star") {
      lines.push('  addflag "\\\\Flagged";');
    } else if (r.action === "discard") {
      lines.push("  discard;");
      lines.push("  stop;");
    } else if (r.action === "read-and-move" && r.targetFolder) {
      lines.push('  addflag "\\\\Seen";');
      lines.push(`  fileinto :create "${escapeSieveStr(r.targetFolder)}";`);
      lines.push("  stop;");
    } else if (r.action === "move" && r.targetFolder) {
      lines.push(`  fileinto :create "${escapeSieveStr(r.targetFolder)}";`);
      lines.push("  stop;");
    }
    lines.push("}", "");
  }

  fs.mkdirSync(sieveDir, { recursive: true });
  fs.writeFileSync(scriptPath, lines.join("\n"), "utf8");
  await execFileAsync("/usr/bin/sievec", ["-o", `mail_location=maildir:${mailDir}`, scriptPath], { timeout: 10000 });
  try {
    if (fs.existsSync(activeLink) || fs.lstatSync(activeLink).isSymbolicLink()) fs.unlinkSync(activeLink);
  } catch {
    // link doesn't exist
  }
  fs.symlinkSync("sieve/mhost.sieve", activeLink);
  await execFileAsync("chown", ["-R", `${owner}:mail`, sieveDir, activeLink], { timeout: 5000 }).catch(() => {});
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

const ALLOWED_COLORS = new Set(["teal", "sky", "amber", "violet", "rose", "emerald"]);

function parseAccountColors(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      const email = String(k || "").trim().toLowerCase();
      const color = String(v || "").trim().toLowerCase();
      if (email.includes("@") && ALLOWED_COLORS.has(color)) out[email] = color;
    }
    return out;
  } catch {
    return {};
  }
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
    autoCheckMinutes: row ? normalizeAutoCheck(row.autoCheckMinutes, 5) : 5,
    unifiedInbox: row ? row.unifiedInbox === 1 : false,
    unifiedDisplayStyle: row?.unifiedDisplayStyle === "color" ? "color" : "badge",
    accountColors: parseAccountColors(row?.accountColorsJson),
    trustedImageSenders: parseTrustedSenders(row?.trustedImageSendersJson),
    filterRules: parseFilterRules(row?.filterRulesJson),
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
      autoCheckMinutes?: number;
      unifiedInbox?: boolean;
      unifiedDisplayStyle?: "badge" | "color";
      accountColors?: Record<string, string>;
      trustedImageSenders?: string[];
      filterRules?: MailFilterRule[];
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
        autoCheckMinutes: existing ? normalizeAutoCheck(existing.autoCheckMinutes, 5) : 5,
        unifiedInbox: existing ? existing.unifiedInbox : 0,
        unifiedDisplayStyle: existing?.unifiedDisplayStyle === "color" ? "color" : "badge",
        accountColorsJson: existing?.accountColorsJson || "{}",
        trustedImageSendersJson: JSON.stringify(nextList),
        filterRulesJson: existing?.filterRulesJson || "[]",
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
    const rulesList = Array.isArray(body.filterRules)
      ? parseFilterRules(JSON.stringify(body.filterRules))
      : parseFilterRules(existing?.filterRulesJson);

    const colorsMap =
      body.accountColors && typeof body.accountColors === "object"
        ? parseAccountColors(JSON.stringify(body.accountColors))
        : parseAccountColors(existing?.accountColorsJson);

    const values = {
      email: access.email,
      displayName: String(body.displayName || "").trim().slice(0, 80),
      signature: String(body.signature || "").slice(0, 2000),
      blockExternalImages: body.blockExternalImages === false ? 0 : 1,
      autoMarkRead: body.autoMarkRead === false ? 0 : 1,
      readReceiptPolicy: normalizeReceiptPolicy(body.readReceiptPolicy ?? existing?.readReceiptPolicy),
      trashRetentionDays: normalizeRetention(body.trashRetentionDays ?? existing?.trashRetentionDays, 30),
      spamRetentionDays: normalizeRetention(body.spamRetentionDays ?? existing?.spamRetentionDays, 30),
      autoCheckMinutes: normalizeAutoCheck(body.autoCheckMinutes ?? existing?.autoCheckMinutes, 5),
      unifiedInbox: body.unifiedInbox !== undefined ? (body.unifiedInbox ? 1 : 0) : (existing ? existing.unifiedInbox : 0),
      unifiedDisplayStyle:
        body.unifiedDisplayStyle === "color" || body.unifiedDisplayStyle === "badge"
          ? body.unifiedDisplayStyle
          : (existing?.unifiedDisplayStyle === "color" ? "color" : "badge"),
      accountColorsJson: JSON.stringify(colorsMap),
      trustedImageSendersJson: JSON.stringify(trustedList),
      filterRulesJson: JSON.stringify(rulesList),
      updatedAt: now,
    };

    if (existing) {
      await db.update(mailboxSettings).set(values).where(eq(mailboxSettings.email, access.email));
    } else {
      await db.insert(mailboxSettings).values(values);
    }

    if (Array.isArray(body.filterRules)) {
      await syncDovecotSieve(access.owner, access.domain, access.account, rulesList);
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
