import crypto from "node:crypto";
import dns from "node:dns/promises";
import { and, eq } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { NextResponse } from "next/server";
import { encryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { externalMailAccounts } from "@/lib/db/schema";
import { assertSafeExternalHost, authorizeMailbox, isLocalMailDomain, isSafeExternalHost } from "@/lib/mail-client";

function formatImapError(err: unknown): string {
  const e = err as {
    authenticationFailed?: boolean;
    responseText?: string;
    code?: string;
    message?: string;
  };
  const respText = String(e?.responseText || "").trim();
  const msg = String(e?.message || "").trim();
  const code = String(e?.code || "").toUpperCase();

  if (
    e?.authenticationFailed ||
    /authentication failed|auth.*fail|invalid credentials|password|login failed|command failed/i.test(`${respText} ${msg}`)
  ) {
    const detail = respText && !/^command failed$/i.test(respText) ? ` (${respText})` : "";
    return `E-mail ou senha incorretos no servidor IMAP${detail}. Verifique a senha digitada (ou Senha de App, se usar 2FA) e o usuário de login.`;
  }
  if (code === "ETIMEDOUT" || /timeout|timed out/i.test(msg)) {
    return "Tempo limite esgotado ao conectar no servidor IMAP. Verifique o host e a porta (993 ou 143).";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return "Servidor IMAP não encontrado no DNS. Verifique o endereço do servidor informado.";
  }
  if (code === "ECONNREFUSED") {
    return "Conexão recusada pelo servidor IMAP. Verifique se a porta (993 SSL ou 143) está correta.";
  }
  if (/certificate|ssl|tls|self signed/i.test(msg)) {
    return `Erro de certificado SSL/TLS ao conectar no servidor IMAP (${msg}).`;
  }
  return respText || msg || "Erro ao conectar conta IMAP.";
}

interface ProviderInfo {
  provider: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  tip?: string;
  tipUrl?: string;
  tipLinkLabel?: string;
  detectedBy: "domain" | "mx" | "fallback";
}

const KNOWN_DOMAINS: Record<string, Omit<ProviderInfo, "detectedBy">> = {
  "gmail.com": {
    provider: "Gmail",
    imapHost: "imap.gmail.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.gmail.com",
    smtpPort: 465,
    smtpSecure: true,
    tip: "No Gmail com 2FA ativo, gere uma Senha de App em Conta Google → Segurança.",
    tipUrl: "https://myaccount.google.com/apppasswords",
    tipLinkLabel: "Abrir página de Senhas de App no Google",
  },
  "googlemail.com": {
    provider: "Gmail",
    imapHost: "imap.gmail.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.gmail.com",
    smtpPort: 465,
    smtpSecure: true,
    tip: "No Gmail com 2FA ativo, gere uma Senha de App em Conta Google → Segurança.",
    tipUrl: "https://myaccount.google.com/apppasswords",
    tipLinkLabel: "Abrir página de Senhas de App no Google",
  },
  "outlook.com": {
    provider: "Outlook / Microsoft 365",
    imapHost: "outlook.office365.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.office365.com",
    smtpPort: 587,
    smtpSecure: false,
    tip: "Certifique-se de que o acesso IMAP está ativado nas configurações da conta Microsoft.",
    tipUrl: "https://account.live.com/proofs/manage/additional",
    tipLinkLabel: "Abrir segurança da Conta Microsoft",
  },
  "hotmail.com": {
    provider: "Outlook / Hotmail",
    imapHost: "outlook.office365.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.office365.com",
    smtpPort: 587,
    smtpSecure: false,
    tip: "Certifique-se de que o acesso IMAP está ativado nas configurações da conta Microsoft.",
    tipUrl: "https://account.live.com/proofs/manage/additional",
    tipLinkLabel: "Abrir segurança da Conta Microsoft",
  },
  "live.com": {
    provider: "Outlook / Live",
    imapHost: "outlook.office365.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.office365.com",
    smtpPort: 587,
    smtpSecure: false,
    tipUrl: "https://account.live.com/proofs/manage/additional",
    tipLinkLabel: "Abrir segurança da Conta Microsoft",
  },
  "icloud.com": {
    provider: "iCloud Mail",
    imapHost: "imap.mail.me.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.mail.me.com",
    smtpPort: 587,
    smtpSecure: false,
    tip: "No iCloud, gere uma Senha Específica de App em appleid.apple.com.",
    tipUrl: "https://account.apple.com/account/manage",
    tipLinkLabel: "Gerar Senha Específica de App no iCloud",
  },
  "me.com": {
    provider: "iCloud Mail",
    imapHost: "imap.mail.me.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.mail.me.com",
    smtpPort: 587,
    smtpSecure: false,
    tip: "No iCloud, gere uma Senha Específica de App em appleid.apple.com.",
    tipUrl: "https://account.apple.com/account/manage",
    tipLinkLabel: "Gerar Senha Específica de App no iCloud",
  },
  "yahoo.com": {
    provider: "Yahoo Mail",
    imapHost: "imap.mail.yahoo.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.mail.yahoo.com",
    smtpPort: 465,
    smtpSecure: true,
    tip: "No Yahoo, utilize uma Senha de App gerada em Segurança da Conta.",
    tipUrl: "https://login.yahoo.com/myaccount/security/app-password",
    tipLinkLabel: "Gerar Senha de App no Yahoo",
  },
  "yahoo.com.br": {
    provider: "Yahoo Mail",
    imapHost: "imap.mail.yahoo.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.mail.yahoo.com",
    smtpPort: 465,
    smtpSecure: true,
    tip: "No Yahoo, utilize uma Senha de App gerada em Segurança da Conta.",
    tipUrl: "https://login.yahoo.com/myaccount/security/app-password",
    tipLinkLabel: "Gerar Senha de App no Yahoo",
  },
  "uol.com.br": {
    provider: "UOL Mail",
    imapHost: "imap.uol.com.br",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtps.uol.com.br",
    smtpPort: 465,
    smtpSecure: true,
  },
  "bol.com.br": {
    provider: "BOL Mail",
    imapHost: "imap.bol.com.br",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtps.bol.com.br",
    smtpPort: 465,
    smtpSecure: true,
  },
  "terra.com.br": {
    provider: "Terra Mail",
    imapHost: "imap.terra.com.br",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.terra.com.br",
    smtpPort: 465,
    smtpSecure: true,
  },
  "zoho.com": {
    provider: "Zoho Mail",
    imapHost: "imap.zoho.com",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "smtp.zoho.com",
    smtpPort: 465,
    smtpSecure: true,
  },
};

async function detectProvider(email: string): Promise<ProviderInfo> {
  const dom = email.split("@")[1]?.trim().toLowerCase() || "";
  if (KNOWN_DOMAINS[dom]) {
    return { ...KNOWN_DOMAINS[dom], detectedBy: "domain" };
  }
  try {
    const mx = await dns.resolveMx(dom);
    const hosts = mx.map((m) => m.exchange.toLowerCase());
    if (hosts.some((h) => h.includes("google.com") || h.includes("googlemail.com"))) {
      return {
        ...KNOWN_DOMAINS["gmail.com"],
        provider: "Google Workspace",
        detectedBy: "mx",
      };
    }
    if (hosts.some((h) => h.includes("outlook.com") || h.includes("office365.com"))) {
      return {
        ...KNOWN_DOMAINS["outlook.com"],
        provider: "Microsoft 365",
        detectedBy: "mx",
      };
    }
    if (hosts.some((h) => h.includes("zoho."))) {
      return { ...KNOWN_DOMAINS["zoho.com"], detectedBy: "mx" };
    }
  } catch {
    // MX lookup failed or timed out
  }
  return {
    provider: `Servidor ${dom}`,
    imapHost: `mail.${dom}`,
    imapPort: 993,
    imapSecure: true,
    smtpHost: `mail.${dom}`,
    smtpPort: 465,
    smtpSecure: true,
    detectedBy: "fallback",
  };
}

async function testImapConnection(opts: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}) {
  const client = new ImapFlow({
    host: opts.host,
    port: opts.port,
    secure: opts.secure,
    tls: { rejectUnauthorized: false },
    auth: { user: opts.user, pass: opts.pass },
    logger: false,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });
  await client.connect();
  try {
    const list = await client.list();
    return list.length;
  } finally {
    await client.logout().catch(() => {
      try { client.close(); } catch { /* ignore */ }
    });
  }
}

async function listForOwner(ownerEmail: string) {
  await ensureDatabase();
  const rows = await db
    .select({
      id: externalMailAccounts.id,
      label: externalMailAccounts.label,
      email: externalMailAccounts.email,
      imapHost: externalMailAccounts.imapHost,
      imapPort: externalMailAccounts.imapPort,
      smtpHost: externalMailAccounts.smtpHost,
      smtpPort: externalMailAccounts.smtpPort,
      createdAt: externalMailAccounts.createdAt,
    })
    .from(externalMailAccounts)
    .where(eq(externalMailAccounts.ownerEmail, ownerEmail));
  return rows;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const account = url.searchParams.get("account") || "";
  try {
    const access = await authorizeMailbox({ owner, domain, account });
    const accounts = await listForOwner(access.ownerEmail);
    return NextResponse.json({ accounts }, { headers: { "Cache-Control": "no-store" } });
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao listar contas externas";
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
      action: "detect" | "test" | "add";
      email?: string;
      label?: string;
      username?: string;
      password?: string;
      imapHost?: string;
      imapPort?: number;
      imapSecure?: boolean;
      smtpHost?: string;
      smtpPort?: number;
      smtpSecure?: boolean;
    };

    const access = await authorizeMailbox({ owner: body.owner, domain: body.domain, account: body.account });
    const extEmail = String(body.email || "").trim().toLowerCase();

    if (body.action === "detect") {
      if (!extEmail.includes("@") || !extEmail.split("@")[1]?.includes(".")) {
        return NextResponse.json({ ok: false, error: "Informe um e-mail válido." }, { status: 400 });
      }
      const detected = await detectProvider(extEmail);
      return NextResponse.json({ ok: true, detected });
    }

    if (!extEmail.includes("@")) {
      return NextResponse.json({ ok: false, error: "E-mail inválido." }, { status: 400 });
    }
    const imapHost = String(body.imapHost || "").trim().toLowerCase();
    const smtpHost = String(body.smtpHost || "").trim().toLowerCase();
    const imapPort = Math.min(65535, Math.max(1, Number(body.imapPort || 993) || 993));
    const smtpPort = Math.min(65535, Math.max(1, Number(body.smtpPort || 465) || 465));
    const imapSecure = body.imapSecure !== false && imapPort !== 143;
    const smtpSecure = body.smtpSecure !== undefined ? Boolean(body.smtpSecure) : smtpPort === 465;
    const username = String(body.username || extEmail).trim();
    const password = String(body.password || "");

    const extDom = extEmail.split("@")[1] || "";
    const localHosted = await isLocalMailDomain(extDom);

    if (!localHosted) {
      if (!isSafeExternalHost(imapHost) || !isSafeExternalHost(smtpHost)) {
        return NextResponse.json({ ok: false, error: "Host IMAP/SMTP inválido ou não permitido." }, { status: 400 });
      }
      await assertSafeExternalHost(imapHost);
      await assertSafeExternalHost(smtpHost);
    }
    if (!password) {
      return NextResponse.json({ ok: false, error: "Informe a senha da conta." }, { status: 400 });
    }

    const folderCount = await testImapConnection({
      host: localHosted ? "127.0.0.1" : imapHost,
      port: localHosted ? 143 : imapPort,
      secure: localHosted ? false : imapSecure,
      user: username,
      pass: password,
    });

    if (body.action === "test") {
      return NextResponse.json({
        ok: true,
        message: `Conexão IMAP validada com sucesso (${folderCount} pasta(s) encontradas)!`,
      });
    }

    await ensureDatabase();
    const id = `ext-${crypto.randomBytes(6).toString("hex")}`;
    const label = String(body.label || "").trim().slice(0, 40) || extEmail.split("@")[1] || "Externa";
    await db.insert(externalMailAccounts).values({
      id,
      ownerEmail: access.ownerEmail,
      label,
      email: extEmail,
      imapHost,
      imapPort,
      imapSecure: imapSecure ? 1 : 0,
      smtpHost,
      smtpPort,
      smtpSecure: smtpSecure ? 1 : 0,
      username,
      passwordEnc: encryptSecret(password),
      createdAt: new Date().toISOString(),
    });

    const accounts = await listForOwner(access.ownerEmail);
    return NextResponse.json({
      ok: true,
      id,
      accounts,
      message: `Conta ${extEmail} conectada com sucesso!`,
    });
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : "";
    if (raw === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    if (raw === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ ok: false, error: formatImapError(err) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const account = url.searchParams.get("account") || "";
  const extId = url.searchParams.get("extId") || "";
  try {
    const access = await authorizeMailbox({ owner, domain, account });
    if (!extId) return NextResponse.json({ ok: false, error: "ID inválido" }, { status: 400 });
    await ensureDatabase();
    await db
      .delete(externalMailAccounts)
      .where(and(eq(externalMailAccounts.id, extId), eq(externalMailAccounts.ownerEmail, access.ownerEmail)));
    const accounts = await listForOwner(access.ownerEmail);
    return NextResponse.json({ ok: true, accounts, message: "Conta externa desconectada." });
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao desconectar conta";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ ok: false, error: m }, { status: 400 });
  }
}
