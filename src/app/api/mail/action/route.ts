import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { authorizeMailbox, findSpecialFolder, learnRspamd, withImap } from "@/lib/mail-client";
import { safeToken } from "@/lib/panel/local-hestia";

const execFileAsync = promisify(execFile);

const PROTECTED_GLOBAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.br",
  "icloud.com",
  "me.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "globo.com",
  "proton.me",
  "protonmail.com",
]);

async function addGlobalRule(targetRaw: string, type: "block" | "allow"): Promise<string> {
  const target = safeToken(targetRaw.trim().toLowerCase(), "Alvo");
  if (type === "block" && !target.includes("@") && PROTECTED_GLOBAL_DOMAINS.has(target)) {
    throw new Error(`Não é permitido bloquear o provedor inteiro "${target}" globalmente; bloqueie o remetente completo.`);
  }
  const listFile = type === "allow" ? "/etc/rspamd/local.d/mhost_whitelist.map" : "/etc/rspamd/local.d/mhost_blacklist.map";
  const rulesFile = "/etc/rspamd/local.d/mhost-rules.json";

  fs.mkdirSync("/etc/rspamd/local.d", { recursive: true });
  const existing = fs.existsSync(listFile) ? fs.readFileSync(listFile, "utf8").split(/\r?\n/).filter(Boolean) : [];
  if (!existing.includes(target)) {
    fs.appendFileSync(listFile, `${target}\n`, "utf8");
  }
  let rules: Array<{ type: string; target: string; createdAt: string }> = [];
  if (fs.existsSync(rulesFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(rulesFile, "utf8") || "[]");
      if (Array.isArray(parsed)) rules = parsed;
    } catch {
      rules = [];
    }
  }
  if (!rules.some((r) => r.type === type && r.target === target)) {
    rules.unshift({ type, target, createdAt: new Date().toISOString() });
    fs.writeFileSync(rulesFile, JSON.stringify(rules.slice(0, 300), null, 2), "utf8");
  }
  await execFileAsync("systemctl", ["reload", "rspamd"], { timeout: 10000 }).catch(() => {});
  return target;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      owner: string;
      domain: string;
      account: string;
      extId?: string;
      folder: string;
      uid?: number;
      uids?: number[];
      action: "mark-read" | "mark-unread" | "star" | "unstar" | "archive" | "delete" | "mark-spam" | "mark-ham" | "learn-ham" | "move";
      targetFolder?: string;
      blockTarget?: string;
      allowTarget?: string;
      purge?: boolean;
    };

    const access = await authorizeMailbox({ owner: body.owner, domain: body.domain, account: body.account, extId: body.extId });
    const folder = body.folder || "INBOX";
    const uidList = Array.from(
      new Set(
        (Array.isArray(body.uids) && body.uids.length > 0 ? body.uids : [body.uid])
          .map((x) => Number(x || 0))
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ).slice(0, 200);
    if (uidList.length === 0) {
      return NextResponse.json({ ok: false, error: "UID inválido." }, { status: 400 });
    }
    const uid = uidList[0];
    const uidSeq = uidList.join(",");
    const isBulk = uidList.length > 1;
    const count = uidList.length;

    let message = "Ação concluída.";

    await withImap(access, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        if (body.action === "mark-read") {
          await client.messageFlagsAdd(uidSeq, ["\\Seen"], { uid: true });
          message = isBulk ? `${count} mensagens marcadas como lidas.` : "Marcada como lida.";
        } else if (body.action === "mark-unread") {
          await client.messageFlagsRemove(uidSeq, ["\\Seen"], { uid: true });
          message = isBulk ? `${count} mensagens marcadas como não lidas.` : "Marcada como não lida.";
        } else if (body.action === "star") {
          await client.messageFlagsAdd(uidSeq, ["\\Flagged"], { uid: true });
          message = isBulk ? `${count} mensagens adicionadas aos favoritos.` : "Adicionada aos favoritos.";
        } else if (body.action === "unstar") {
          await client.messageFlagsRemove(uidSeq, ["\\Flagged"], { uid: true });
          message = isBulk ? `${count} mensagens removidas dos favoritos.` : "Removida dos favoritos.";
        } else if (body.action === "archive") {
          const arch = (await findSpecialFolder(client, "archive")) || "Archive";
          await client.mailboxCreate(arch).catch(() => {});
          await client.messageMove(uidSeq, arch, { uid: true });
          message = isBulk ? `${count} e-mails arquivados.` : "E-mail arquivado.";
        } else if (body.action === "move" && body.targetFolder) {
          await client.messageMove(uidSeq, body.targetFolder, { uid: true });
          message = isBulk ? `${count} e-mails movidos para ${body.targetFolder}.` : `Movido para ${body.targetFolder}.`;
        } else if (body.action === "delete") {
          const trash = (await findSpecialFolder(client, "trash")) || "Trash";
          if (folder.toLowerCase() === trash.toLowerCase()) {
            await client.messageDelete(uidSeq, { uid: true });
            message = isBulk ? `${count} e-mails apagados permanentemente.` : "E-mail apagado permanentemente.";
          } else {
            await client.mailboxCreate(trash).catch(() => {});
            await client.messageMove(uidSeq, trash, { uid: true });
            message = isBulk ? `${count} e-mails movidos para a Lixeira.` : "Movido para a Lixeira.";
          }
        } else if (body.action === "mark-spam") {
          if (access.isExternal || isBulk) {
            if (body.purge) {
              await client.messageDelete(uidSeq, { uid: true });
              message = isBulk ? `${count} mensagens de spam apagadas permanentemente.` : "Spam apagado permanentemente na conta externa!";
            } else {
              const junk = (await findSpecialFolder(client, "junk")) || "Spam";
              await client.mailboxCreate(junk).catch(() => {});
              await client.messageMove(uidSeq, junk, { uid: true });
              message = isBulk ? `${count} mensagens movidas para Spam.` : "Movido para Spam na conta externa.";
            }
          } else {
            const dl = await client.download(String(uid), undefined, { uid: true });
            const chunks: Buffer[] = [];
            if (dl.content) {
              for await (const c of dl.content) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
            }
            const rawBuf = Buffer.concat(chunks);

            const learned = await learnRspamd("learn_spam", rawBuf);
            const canGlobalBlock = access.ctx.effectiveRole === "admin" || access.ctx.actorRole === "admin";
            let blockNote = "";
            const willBlock = Boolean(body.blockTarget?.trim() && canGlobalBlock);
            if (willBlock && body.blockTarget) {
              const blocked = await addGlobalRule(body.blockTarget, "block");
              blockNote = ` + "${blocked}" bloqueado no global`;
            }

            if (body.purge || willBlock) {
              await client.messageDelete(String(uid), { uid: true });
              message = learned.ok
                ? `Aprendido pelo Rspamd${blockNote} + apagado permanentemente!`
                : `Apagado permanentemente${blockNote} (Rspamd: ${learned.detail}).`;
            } else {
              const junk = (await findSpecialFolder(client, "junk")) || "Spam";
              await client.mailboxCreate(junk).catch(() => {});
              await client.messageMove(String(uid), junk, { uid: true });
              message = learned.ok
                ? `Marcado como Spam/Scam e aprendido pelo Rspamd${blockNote}!`
                : `Movido para Spam${blockNote} (Rspamd: ${learned.detail}).`;
            }
          }
        } else if (body.action === "learn-ham") {
          if (access.isExternal) {
            message = "Treinamento de e-mail legítimo disponível apenas para contas locais.";
          } else {
            const dl = await client.download(String(uid), undefined, { uid: true });
            const chunks: Buffer[] = [];
            if (dl.content) {
              for await (const c of dl.content) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
            }
            const rawBuf = Buffer.concat(chunks);
            const learned = await learnRspamd("learn_ham", rawBuf);
            const canGlobalAllow = access.ctx.effectiveRole === "admin" || access.ctx.actorRole === "admin";
            let allowNote = "";
            if (body.allowTarget?.trim() && canGlobalAllow) {
              const allowed = await addGlobalRule(body.allowTarget, "allow");
              allowNote = ` + "${allowed}" liberado na Whitelist`;
            }
            message = learned.ok
              ? `Marcado como legítimo e aprendido pelo servidor${allowNote}!`
              : `Ação concluída${allowNote} (${learned.detail}).`;
          }
        } else if (body.action === "mark-ham") {
          if (access.isExternal) {
            await client.messageMove(String(uid), "INBOX", { uid: true });
            message = "Movido para a Caixa de Entrada.";
          } else {
            const dl = await client.download(String(uid), undefined, { uid: true });
            const chunks: Buffer[] = [];
            if (dl.content) {
              for await (const c of dl.content) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
            }
            const rawBuf = Buffer.concat(chunks);

            const learned = await learnRspamd("learn_ham", rawBuf);
            await client.messageMove(String(uid), "INBOX", { uid: true });
            message = learned.ok
              ? "Movido para a Caixa de Entrada e marcado como legítimo (Ham) no Rspamd!"
              : "Movido para a Caixa de Entrada.";
          }
        }
      } finally {
        lock.release();
      }
    });

    await recordAudit({
      ctx: access.ctx,
      action: `mail-${body.action}`,
      target: isBulk ? `${access.email} (${count} msgs)` : `${access.email} #${uid}`,
      detail: message.slice(0, 120),
      ok: true,
    });

    return NextResponse.json({ ok: true, message });
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro na ação de e-mail";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ ok: false, error: m }, { status: 400 });
  }
}
