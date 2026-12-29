import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { learnRspamd } from "@/lib/mail-client";
import { safeToken } from "@/lib/panel/local-hestia";

const execFileAsync = promisify(execFile);

interface MailboxRef {
  owner: string;
  domain: string;
  account: string;
  email: string;
  mailDir: string;
}

interface ScanHit {
  id: string;
  owner: string;
  domain: string;
  account: string;
  email: string;
  subdir: "new" | "cur";
  fileName: string;
  from: string;
  subject: string;
  date: string;
  score: number;
  symbols: string[];
}

function discoverMailboxes(): MailboxRef[] {
  const out: MailboxRef[] = [];
  if (!fs.existsSync("/home")) return out;
  for (const ownerEnt of fs.readdirSync("/home", { withFileTypes: true })) {
    if (!ownerEnt.isDirectory()) continue;
    const owner = ownerEnt.name;
    if (!/^[a-zA-Z0-9._-]+$/.test(owner)) continue;
    const mailRoot = path.join("/home", owner, "mail");
    if (!fs.existsSync(mailRoot)) continue;
    for (const domEnt of fs.readdirSync(mailRoot, { withFileTypes: true })) {
      if (!domEnt.isDirectory()) continue;
      const domain = domEnt.name;
      if (!domain.includes(".") || !/^[a-zA-Z0-9.-]+$/.test(domain)) continue;
      const domDir = path.join(mailRoot, domain);
      for (const accEnt of fs.readdirSync(domDir, { withFileTypes: true })) {
        if (!accEnt.isDirectory()) continue;
        const account = accEnt.name;
        if (account.startsWith(".") || !/^[a-zA-Z0-9._-]+$/.test(account)) continue;
        const mailDir = path.join(domDir, account);
        if (fs.existsSync(path.join(mailDir, "cur")) || fs.existsSync(path.join(mailDir, "new"))) {
          out.push({ owner, domain, account, email: `${account}@${domain}`, mailDir });
        }
      }
    }
  }
  out.sort((a, b) => a.email.localeCompare(b.email));
  return out;
}

function decodeMimeWords(input: string): string {
  return input.replace(/=\?([^?]+)\?([BQbq])\?([^?]+)\?=/g, (_m, _cs, enc, text) => {
    try {
      if (enc.toUpperCase() === "B") return Buffer.from(text, "base64").toString("utf8");
      const qp = text.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_x: string, h: string) =>
        String.fromCharCode(parseInt(h, 16))
      );
      return Buffer.from(qp, "latin1").toString("utf8");
    } catch {
      return text;
    }
  });
}

function readHeadersQuick(filePath: string): { from: string; subject: string } {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(16384);
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
    const raw = buf.subarray(0, bytes).toString("utf8");
    const headEnd = raw.search(/\r?\n\r?\n/);
    const head = (headEnd >= 0 ? raw.slice(0, headEnd) : raw).replace(/\r?\n[ \t]+/g, " ");
    const fromM = head.match(/^From:\s*(.+)$/im);
    const subjM = head.match(/^Subject:\s*(.+)$/im);
    const rawFrom = fromM ? decodeMimeWords(fromM[1].trim()) : "";
    const emailM = rawFrom.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
    const from = (emailM ? emailM[0] : rawFrom).toLowerCase().slice(0, 140);
    const subject = (subjM ? decodeMimeWords(subjM[1].trim()) : "(Sem assunto)").slice(0, 160);
    return { from, subject };
  } finally {
    fs.closeSync(fd);
  }
}

function scanWithRspamc(buf: Buffer): Promise<{ score: number; symbols: string[] }> {
  return new Promise((resolve) => {
    const child = spawn("rspamc", ["--json"], { stdio: ["pipe", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* ignore */ }
      resolve({ score: 0, symbols: [] });
    }, 5000);
    child.stdout.on("data", (d) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
    child.on("error", () => { clearTimeout(timer); resolve({ score: 0, symbols: [] }); });
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          score?: number;
          symbols?: Record<string, { name?: string; score?: number }>;
        };
        const score = Number(parsed.score || 0);
        const syms = Object.values(parsed.symbols || {})
          .filter((s) => Number(s.score || 0) > 0 && s.name)
          .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))
          .slice(0, 4)
          .map((s) => String(s.name));
        resolve({ score: Math.round(score * 10) / 10, symbols: syms });
      } catch {
        resolve({ score: 0, symbols: [] });
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(buf);
  });
}

function resolveMessageFile(owner: string, domain: string, account: string, subdir: string, fileName: string): { filePath: string; mailDir: string } {
  const safeOwner = safeToken(owner, "Cliente");
  const safeDomain = safeToken(domain, "Domínio");
  const safeAccount = safeToken(account, "Conta");
  const sub = subdir === "new" ? "new" : "cur";
  const baseFile = path.basename(fileName);
  if (!baseFile || baseFile !== fileName || baseFile.startsWith(".")) {
    throw new Error("Nome de mensagem inválido.");
  }
  const mailDir = `/home/${safeOwner}/mail/${safeDomain}/${safeAccount}`;
  const mailReal = fs.realpathSync(mailDir);
  const full = path.resolve(mailReal, sub, baseFile);
  if (!full.startsWith(`${mailReal}${path.sep}`)) throw new Error("Caminho fora do Maildir bloqueado.");
  if (fs.existsSync(full)) {
    const fullReal = fs.realpathSync(full);
    if (!fullReal.startsWith(`${mailReal}${path.sep}`)) throw new Error("Symlink fora do Maildir bloqueado.");
  }
  return { filePath: full, mailDir: mailReal };
}

function addToGlobalBlacklistBatch(targets: string[]) {
  if (targets.length === 0) return 0;
  const listFile = "/etc/rspamd/local.d/mhost_blacklist.map";
  const rulesFile = "/etc/rspamd/local.d/mhost-rules.json";
  fs.mkdirSync("/etc/rspamd/local.d", { recursive: true });
  const existing = new Set(
    fs.existsSync(listFile) ? fs.readFileSync(listFile, "utf8").split(/\r?\n/).filter(Boolean) : []
  );
  const rules: Array<{ type: string; target: string; createdAt: string }> = fs.existsSync(rulesFile)
    ? JSON.parse(fs.readFileSync(rulesFile, "utf8") || "[]")
    : [];
  let added = 0;
  for (const raw of targets) {
    try {
      const t = safeToken(raw.trim().toLowerCase(), "Alvo");
      if (!t || existing.has(t)) continue;
      existing.add(t);
      fs.appendFileSync(listFile, `${t}\n`, "utf8");
      if (!rules.some((r) => r.type === "block" && r.target === t)) {
        rules.unshift({ type: "block", target: t, createdAt: new Date().toISOString() });
      }
      added++;
    } catch { /* skip invalid sender */ }
  }
  if (added > 0) fs.writeFileSync(rulesFile, JSON.stringify(rules.slice(0, 300), null, 2), "utf8");
  return added;
}

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Apenas administradores." }, { status: 403 });
  }
  const mailboxes = discoverMailboxes().map((m) => ({
    owner: m.owner,
    domain: m.domain,
    account: m.account,
    email: m.email,
  }));
  return NextResponse.json({ ok: true, mailboxes }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Apenas administradores." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      action: "scan" | "bulk";
      scope?: string;
      days?: number;
      minScore?: number;
      query?: string;
      mode?: "learn-block-delete" | "learn-move-spam" | "delete" | "learn-ham";
      blockScope?: "email" | "domain";
      items?: Array<{ owner: string; domain: string; account: string; email: string; subdir: "new" | "cur"; fileName: string; from: string }>;
    };

    if (body.action === "scan") {
      const started = Date.now();
      const allMailboxes = discoverMailboxes();
      const scope = (body.scope || "all").trim().toLowerCase();
      const targets = scope === "all" ? allMailboxes : allMailboxes.filter((m) => m.email.toLowerCase() === scope);
      const days = Math.max(0, Math.min(365, Number(body.days ?? 30) || 0));
      const cutoffMs = days > 0 ? Date.now() - days * 86400_000 : 0;
      const minScore = Number.isFinite(Number(body.minScore)) ? Number(body.minScore) : 6;
      const query = (body.query || "").trim().toLowerCase();

      const candidates: Array<{ mb: MailboxRef; subdir: "new" | "cur"; fileName: string; filePath: string; mtimeMs: number; from: string; subject: string }> = [];
      for (const mb of targets) {
        const perBox: typeof candidates = [];
        for (const sub of ["new", "cur"] as const) {
          const dir = path.join(mb.mailDir, sub);
          if (!fs.existsSync(dir)) continue;
          for (const f of fs.readdirSync(dir)) {
            if (f.startsWith(".")) continue;
            const fp = path.join(dir, f);
            try {
              const st = fs.statSync(fp);
              if (!st.isFile() || st.size > 4 * 1024 * 1024) continue;
              if (cutoffMs > 0 && st.mtimeMs < cutoffMs) continue;
              perBox.push({ mb, subdir: sub, fileName: f, filePath: fp, mtimeMs: st.mtimeMs, from: "", subject: "" });
            } catch { /* ignore unreadable */ }
          }
        }
        perBox.sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const item of perBox.slice(0, 200)) {
          if (candidates.length >= 600) break;
          try {
            const h = readHeadersQuick(item.filePath);
            if (query && !h.from.includes(query) && !h.subject.toLowerCase().includes(query)) continue;
            item.from = h.from;
            item.subject = h.subject;
            candidates.push(item);
          } catch { /* ignore */ }
        }
        if (candidates.length >= 600) break;
      }

      const hits: ScanHit[] = [];
      let idx = 0;
      const workerCount = Math.min(6, Math.max(1, candidates.length));
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (idx < candidates.length) {
            const cur = candidates[idx++];
            try {
              const buf = fs.readFileSync(cur.filePath);
              const { score, symbols } = await scanWithRspamc(buf);
              if (score >= minScore || (query && minScore <= 0)) {
                hits.push({
                  id: `${cur.mb.email}:${cur.subdir}:${cur.fileName}`,
                  owner: cur.mb.owner,
                  domain: cur.mb.domain,
                  account: cur.mb.account,
                  email: cur.mb.email,
                  subdir: cur.subdir,
                  fileName: cur.fileName,
                  from: cur.from || "(Desconhecido)",
                  subject: cur.subject,
                  date: new Date(cur.mtimeMs).toISOString(),
                  score,
                  symbols,
                });
              }
            } catch { /* skip */ }
          }
        })
      );

      hits.sort((a, b) => b.score - a.score);
      return NextResponse.json({
        ok: true,
        scannedCount: candidates.length,
        mailboxCount: targets.length,
        elapsedMs: Date.now() - started,
        hits,
      });
    }

    if (body.action === "bulk") {
      const items = Array.isArray(body.items) ? body.items.slice(0, 300) : [];
      if (items.length === 0) return NextResponse.json({ ok: false, error: "Nenhuma mensagem selecionada." }, { status: 400 });
      const mode = body.mode || "learn-block-delete";
      const blockScope = body.blockScope === "domain" ? "domain" : "email";
      const localDomains = new Set(discoverMailboxes().map((m) => m.domain.toLowerCase()));

      let processed = 0;
      let learned = 0;
      const toBlock = new Set<string>();
      const touchedMailboxes = new Set<string>();

      for (const it of items) {
        try {
          const { filePath, mailDir } = resolveMessageFile(it.owner, it.domain, it.account, it.subdir, it.fileName);
          if (!fs.existsSync(filePath)) continue;

          if (mode === "learn-ham") {
            const buf = fs.readFileSync(filePath);
            const r = await learnRspamd("learn_ham", buf);
            if (r.ok) learned++;
            processed++;
            continue;
          }

          if (mode === "learn-block-delete" || mode === "learn-move-spam") {
            const buf = fs.readFileSync(filePath);
            const r = await learnRspamd("learn_spam", buf);
            if (r.ok) learned++;
          }

          if (mode === "learn-block-delete" && it.from && it.from.includes("@")) {
            const addr = it.from.trim().toLowerCase();
            const dom = addr.split("@")[1] || "";
            if (blockScope === "domain") {
              if (dom && !localDomains.has(dom)) toBlock.add(dom);
            } else if (!localDomains.has(dom)) {
              toBlock.add(addr);
            }
          }

          if (mode === "learn-move-spam") {
            const spamCur = path.join(mailDir, ".Spam", "cur");
            fs.mkdirSync(spamCur, { recursive: true });
            const dest = path.join(spamCur, path.basename(filePath));
            fs.renameSync(filePath, dest);
            await execFileAsync("chown", [`${safeToken(it.owner, "Cliente")}:mail`, dest], { timeout: 5000 }).catch(() => {});
          } else {
            fs.unlinkSync(filePath);
          }

          touchedMailboxes.add(it.email);
          processed++;
        } catch { /* continue with remaining items */ }
      }

      const blockedCount = mode === "learn-block-delete" ? addToGlobalBlacklistBatch([...toBlock]) : 0;
      if (blockedCount > 0) {
        await execFileAsync("systemctl", ["reload", "rspamd"], { timeout: 10000 }).catch(() => {});
      }
      for (const email of touchedMailboxes) {
        await execFileAsync("doveadm", ["force-resync", "-u", email, "INBOX"], { timeout: 10000 }).catch(() => {});
        if (mode === "learn-move-spam") {
          await execFileAsync("doveadm", ["force-resync", "-u", email, "Spam"], { timeout: 10000 }).catch(() => {});
        }
      }

      await recordAudit({
        ctx,
        action: "antispam-scan-bulk",
        target: `${processed} msg(s)`,
        detail: `Modo ${mode} · aprendidas: ${learned} · bloqueios: ${blockedCount}`,
        ok: true,
      });

      return NextResponse.json({
        ok: true,
        processed,
        learned,
        blockedCount,
        message:
          mode === "learn-ham"
            ? `${learned} de ${processed} mensagem(ns) aprendida(s) como legítimas (BAYES_HAM) sem mover nem apagar!`
            : mode === "learn-block-delete"
              ? `${processed} mensagem(ns) apagada(s), ${learned} aprendida(s) pelo Rspamd e ${blockedCount} novo(s) bloqueio(s) global(is)!`
              : mode === "learn-move-spam"
                ? `${processed} mensagem(ns) movida(s) para Spam e ${learned} aprendida(s) pelo Rspamd!`
                : `${processed} mensagem(ns) apagada(s) definitivamente!`,
      });
    }

    return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro no scanner" }, { status: 500 });
  }
}
