import { execFile } from "node:child_process";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { promisify } from "node:util";
import { and, eq } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { getSessionContext, type SessionContext } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { externalMailAccounts } from "@/lib/db/schema";
import { getMailSession } from "@/lib/mail-session";
import { safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

const execFileAsync = promisify(execFile);
const MASTER_SECRET_FILE = "/etc/mhost/webmail-master.secret";

export interface MailAccess {
  ctx: SessionContext;
  owner: string;
  domain: string;
  account: string;
  ownerEmail: string;
  email: string;
  isExternal: boolean;
  extId?: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  masterLogin: string;
  masterSecret: string;
}

export function isSafeExternalHost(raw: string): boolean {
  const host = raw.trim().toLowerCase();
  if (!host || host.length > 180 || !/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return false;
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return false;
  }
  return true;
}

function isPrivateIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^::ffff:/, "");
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === "::1" || clean === "::") return true;
    if (/^(fc|fd|fe[89ab])/.test(clean)) return true;
    return false;
  }
  return true;
}

export async function isLocalMailDomain(domainRaw: string): Promise<boolean> {
  const dom = domainRaw.trim().toLowerCase();
  if (!/^[a-z0-9.-]{3,120}$/.test(dom) || !dom.includes(".")) return false;
  try {
    const { stdout } = await execFileAsync(
      "/usr/local/hestia/bin/v-search-domain-owner",
      [dom, "mail"],
      { timeout: 5000 },
    );
    return Boolean(stdout.trim());
  } catch {
    return false;
  }
}

export async function assertSafeExternalHost(raw: string): Promise<void> {
  if (!isSafeExternalHost(raw)) {
    throw new Error("Host IMAP/SMTP inválido ou não permitido.");
  }
  const host = raw.trim().toLowerCase();
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Endereço IP privado/local não permitido.");
    return;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Não foi possível resolver DNS para ${host}.`);
  }
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error(`Host ${host} resolve para endereço interno/privado não permitido.`);
  }
}

export async function authorizeMailbox(params: {
  owner: string;
  domain: string;
  account: string;
  extId?: string | null;
}): Promise<MailAccess> {
  const panelCtx = await getSessionContext();
  let ctx: SessionContext;
  let owner: string;
  let domain: string;
  let account: string;

  if (panelCtx) {
    ctx = panelCtx;
    owner = safeToken(params.owner || ctx.effective, "Cliente");
    domain = safeToken(params.domain, "Domínio");
    account = safeToken(params.account, "Conta");

    if (!(await canAccessOwner(ctx, owner))) {
      throw new Error("FORBIDDEN");
    }
  } else {
    const mailSession = await getMailSession();
    if (!mailSession) throw new Error("UNAUTHENTICATED");

    owner = safeToken(params.owner || mailSession.owner, "Cliente");
    domain = safeToken(params.domain || mailSession.domain, "Domínio");
    account = safeToken(params.account || mailSession.account, "Conta");

    // Strict isolation: standalone mail session can ONLY access its own authenticated mailbox
    if (
      owner !== mailSession.owner ||
      domain.toLowerCase() !== mailSession.domain.toLowerCase() ||
      account.toLowerCase() !== mailSession.account.toLowerCase()
    ) {
      throw new Error("FORBIDDEN");
    }

    ctx = {
      actor: mailSession.email,
      actorRole: "client",
      effective: mailSession.owner,
      effectiveRole: "client",
      chain: [{ username: mailSession.email, role: "client" }],
      ts: Date.now(),
    };
  }

  // Verify primary mailbox belongs to owner/domain in Hestia
  await execFileAsync("/usr/local/hestia/bin/v-list-mail-account", [owner, domain, account, "json"], {
    timeout: 8000,
  });

  const primaryEmail = `${account}@${domain}`;
  const extId = (params.extId || "").trim();

  if (extId) {
    await ensureDatabase();
    const ext = (
      await db
        .select()
        .from(externalMailAccounts)
        .where(and(eq(externalMailAccounts.id, extId), eq(externalMailAccounts.ownerEmail, primaryEmail)))
    )[0];
    if (!ext) throw new Error("Conta externa não encontrada.");
    const extDom = ext.email.split("@")[1] || "";
    const localHosted = await isLocalMailDomain(extDom);
    if (!localHosted) {
      await assertSafeExternalHost(ext.imapHost);
      await assertSafeExternalHost(ext.smtpHost);
    }
    const pass = decryptSecret(ext.passwordEnc);
    return {
      ctx,
      owner,
      domain,
      account,
      ownerEmail: primaryEmail,
      email: ext.email,
      isExternal: true,
      extId: ext.id,
      imapHost: localHosted ? "127.0.0.1" : ext.imapHost,
      imapPort: localHosted ? 143 : ext.imapPort,
      imapSecure: localHosted ? false : ext.imapSecure === 1,
      smtpHost: localHosted ? "127.0.0.1" : ext.smtpHost,
      smtpPort: localHosted ? 587 : ext.smtpPort,
      smtpSecure: localHosted ? false : ext.smtpSecure === 1,
      masterLogin: ext.username || ext.email,
      masterSecret: pass,
    };
  }

  if (!fs.existsSync(MASTER_SECRET_FILE)) {
    throw new Error("Dovecot Master Secret não configurado no servidor.");
  }
  const masterSecret = fs.readFileSync(MASTER_SECRET_FILE, "utf8").trim();
  if (!masterSecret) throw new Error("Dovecot Master Secret vazio.");

  return {
    ctx,
    owner,
    domain,
    account,
    ownerEmail: primaryEmail,
    email: primaryEmail,
    isExternal: false,
    imapHost: "127.0.0.1",
    imapPort: 143,
    imapSecure: false,
    smtpHost: os.hostname() || "127.0.0.1",
    smtpPort: 465,
    smtpSecure: true,
    masterLogin: `${primaryEmail}*mhost_master`,
    masterSecret,
  };
}

interface PoolEntry {
  client: ImapFlow | null;
  queue: Promise<unknown>;
  timer: NodeJS.Timeout | null;
}

const IDLE_TTL_MS = 90_000;

function getImapPool(): Map<string, PoolEntry> {
  const g = globalThis as unknown as { __mhostImapPool?: Map<string, PoolEntry> };
  if (!g.__mhostImapPool) g.__mhostImapPool = new Map();
  return g.__mhostImapPool;
}

function poolKey(access: MailAccess): string {
  const credHash = crypto
    .createHash("sha256")
    .update(`${access.imapHost}:${access.imapPort}:${access.masterLogin}:${access.masterSecret}`)
    .digest("hex")
    .slice(0, 12);
  return `${access.ownerEmail}:${access.extId || "local"}:${credHash}`;
}

function destroyClient(client: ImapFlow | null) {
  if (!client) return;
  try {
    client.logout().catch(() => {
      try { client.close(); } catch { /* ignore */ }
    });
  } catch {
    try { client.close(); } catch { /* ignore */ }
  }
}

async function createConnectedClient(access: MailAccess): Promise<ImapFlow> {
  const client = new ImapFlow({
    host: access.imapHost,
    port: access.imapPort,
    secure: access.imapSecure,
    tls: { rejectUnauthorized: false },
    auth: { user: access.masterLogin, pass: access.masterSecret },
    logger: false,
    connectionTimeout: access.isExternal ? 15000 : 10000,
    greetingTimeout: access.isExternal ? 15000 : 10000,
    socketTimeout: 25000,
  });
  client.on("error", () => { /* handled on next use */ });
  await client.connect();
  return client;
}

export async function withImap<T>(access: MailAccess, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const pool = getImapPool();
  const key = poolKey(access);
  let entry = pool.get(key);
  if (!entry) {
    entry = { client: null, queue: Promise.resolve(), timer: null };
    pool.set(key, entry);
  }

  const runTask = async (): Promise<T> => {
    if (entry!.timer) {
      clearTimeout(entry!.timer);
      entry!.timer = null;
    }

    const execute = async (): Promise<T> => {
      if (!entry!.client || !entry!.client.usable) {
        destroyClient(entry!.client);
        entry!.client = await createConnectedClient(access);
      }
      return await fn(entry!.client);
    };

    try {
      return await execute();
    } catch (err) {
      // Single transparent retry with a fresh socket if the cached connection dropped
      destroyClient(entry!.client);
      entry!.client = null;
      const msg = err instanceof Error ? err.message : "";
      const isConnErr = /closed|not available|timeout|ECONNRESET|EPIPE|socket|connection/i.test(msg);
      if (!isConnErr) throw err;
      entry!.client = await createConnectedClient(access);
      return await fn(entry!.client);
    } finally {
      entry!.timer = setTimeout(() => {
        destroyClient(entry!.client);
        entry!.client = null;
        pool.delete(key);
      }, IDLE_TTL_MS);
      if (typeof entry!.timer.unref === "function") entry!.timer.unref();
    }
  };

  const resultPromise = entry.queue.then(runTask, runTask);
  entry.queue = resultPromise.then(
    () => undefined,
    () => undefined
  );
  return resultPromise;
}

export async function findSpecialFolder(
  client: ImapFlow,
  kind: "junk" | "trash" | "sent" | "drafts" | "archive"
): Promise<string | null> {
  const list = await client.list();
  const specialUseMap: Record<typeof kind, string> = {
    junk: "\\Junk",
    trash: "\\Trash",
    sent: "\\Sent",
    drafts: "\\Drafts",
    archive: "\\Archive",
  };
  const byAttr = list.find((f) => f.specialUse === specialUseMap[kind]);
  if (byAttr) return byAttr.path;

  const patterns: Record<typeof kind, RegExp> = {
    junk: /^(INBOX\.)?(spam|junk|lixo eletrônico)$/i,
    trash: /^(INBOX\.)?(trash|deleted( messages| items)?|lixeira)$/i,
    sent: /^(INBOX\.)?(sent( messages| items)?|enviados)$/i,
    drafts: /^(INBOX\.)?(drafts?|rascunhos?)$/i,
    archive: /^(INBOX\.)?(archive|arquivo)$/i,
  };
  const byName = list.find((f) => patterns[kind].test(f.path) || patterns[kind].test(f.name));
  return byName?.path || null;
}

export async function learnRspamd(mode: "learn_spam" | "learn_ham", rawMessage: Buffer): Promise<{ ok: boolean; detail: string }> {
  return new Promise((resolve) => {
    const child = execFile("rspamc", [mode], { timeout: 15000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, detail: (stderr || stdout || err.message).trim().slice(0, 160) });
      } else {
        resolve({ ok: true, detail: (stdout || "Aprendido pelo Rspamd").trim().slice(0, 160) });
      }
    });
    if (child.stdin) {
      child.stdin.write(rawMessage);
      child.stdin.end();
    }
  });
}
