import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { ImapFlow } from "imapflow";
import { getSessionContext, type SessionContext } from "@/lib/auth";
import { safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

const execFileAsync = promisify(execFile);
const MASTER_SECRET_FILE = "/etc/mhost/webmail-master.secret";

export interface MailAccess {
  ctx: SessionContext;
  owner: string;
  domain: string;
  account: string;
  email: string;
  masterLogin: string;
  masterSecret: string;
}

export async function authorizeMailbox(params: {
  owner: string;
  domain: string;
  account: string;
}): Promise<MailAccess> {
  const ctx = await getSessionContext();
  if (!ctx) throw new Error("UNAUTHENTICATED");

  const owner = safeToken(params.owner || ctx.effective, "Cliente");
  const domain = safeToken(params.domain, "Domínio");
  const account = safeToken(params.account, "Conta");

  if (!(await canAccessOwner(ctx, owner))) {
    throw new Error("FORBIDDEN");
  }

  // Verify mailbox belongs to owner/domain in Hestia
  await execFileAsync("/usr/local/hestia/bin/v-list-mail-account", [owner, domain, account, "json"], {
    timeout: 8000,
  });

  if (!fs.existsSync(MASTER_SECRET_FILE)) {
    throw new Error("Dovecot Master Secret não configurado no servidor.");
  }
  const masterSecret = fs.readFileSync(MASTER_SECRET_FILE, "utf8").trim();
  if (!masterSecret) throw new Error("Dovecot Master Secret vazio.");

  const email = `${account}@${domain}`;
  return {
    ctx,
    owner,
    domain,
    account,
    email,
    masterLogin: `${email}*mhost_master`,
    masterSecret,
  };
}

export async function withImap<T>(access: MailAccess, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = new ImapFlow({
    host: "127.0.0.1",
    port: 143,
    secure: false,
    tls: { rejectUnauthorized: false },
    auth: { user: access.masterLogin, pass: access.masterSecret },
    logger: false,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });

  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => {
      try { client.close(); } catch { /* ignore */ }
    });
  }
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
