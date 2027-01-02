import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { normalizeLocale } from "@/i18n";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { db, ensureDatabase } from "@/lib/db";
import { panelAccounts } from "@/lib/db/schema";
import { safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";
import { normalizeWebmailClient, resolveWebmailClient } from "@/lib/webmail";

const execFileAsync = promisify(execFile);
const SSO_BASE = "/var/lib/hestiamail/mhost-sso";
const SSO_DIR = `${SSO_BASE}/rc`;
const MASTER_SECRET_FILE = "/etc/mhost/webmail-master.secret";

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const rawOwner = url.searchParams.get("owner") || ctx.effective || "";
  const rawDomain = url.searchParams.get("domain") || "";
  const rawAccount = url.searchParams.get("account") || "";

  try {
    const owner = safeToken(rawOwner, "Cliente");
    const domain = safeToken(rawDomain, "Domínio");
    const account = safeToken(rawAccount, "Conta");

    if (!(await canAccessOwner(ctx, owner))) {
      return NextResponse.json({ error: "Sem permissão para acessar e-mails desta conta." }, { status: 403 });
    }

    if (!fs.existsSync(MASTER_SECRET_FILE)) {
      return NextResponse.json(
        { error: "Webmail SSO ainda não foi inicializado no servidor." },
        { status: 503 }
      );
    }

    // Confirm mailbox exists under this owner/domain
    await execFileAsync("/usr/local/hestia/bin/v-list-mail-account", [owner, domain, account, "json"], {
      timeout: 8000,
    });

    const masterSecret = fs.readFileSync(MASTER_SECRET_FILE, "utf8").trim();
    if (!masterSecret) {
      return NextResponse.json({ error: "Segredo Master do Dovecot vazio." }, { status: 503 });
    }

    const requestedClient = normalizeWebmailClient(url.searchParams.get("client"));
    const client = requestedClient || (await resolveWebmailClient(ctx.effective));
    const email = `${account}@${domain}`;

    let token = "";
    if (client === "roundcube") {
      fs.mkdirSync(SSO_DIR, { recursive: true, mode: 0o770 });
      await execFileAsync("chgrp", ["hestiamail", SSO_BASE, SSO_DIR]).catch(() => {});
      fs.chmodSync(SSO_BASE, 0o770);
      fs.chmodSync(SSO_DIR, 0o770);

      await ensureDatabase();
      const accRows = await db.select().from(panelAccounts).where(eq(panelAccounts.username, ctx.effective));
      const userLocale = normalizeLocale(accRows[0]?.locale || process.env.MHOST_DEFAULT_LANG);

      token = randomBytes(32).toString("hex");
      const tokenFile = path.join(SSO_DIR, `${token}.json`);
      const payload = JSON.stringify({
        email,
        login: `${email}*mhost_master`,
        secret: masterSecret,
        locale: userLocale,
        exp: Math.floor(Date.now() / 1000) + 30,
      });
      fs.writeFileSync(tokenFile, payload, { mode: 0o660 });
      await execFileAsync("chgrp", ["hestiamail", tokenFile]).catch(() => {});
    }

    await recordAudit({
      ctx,
      action: "webmail-sso",
      target: email,
      detail: `SSO ${client === "mhost" ? "MHost Mail" : "Roundcube"} para ${email}`,
      ok: true,
    });

    const proto = req.headers.get("x-forwarded-proto") || "https";
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
    const targetPath =
      client === "mhost"
        ? `/mail?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}`
        : `/webmail/?_mhost_sso=${token}`;
    const location = host ? `${proto}://${host}${targetPath}` : targetPath;
    return new NextResponse(null, {
      status: 302,
      headers: { Location: location, "Cache-Control": "no-store" },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao gerar sessão do Webmail." },
      { status: 400 }
    );
  }
}
