import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { getDomainWebmailMode, setDomainWebmailMode } from "@/lib/panel/domain-webmail";
import { safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

const execFileAsync = promisify(execFile);
const BIN = "/usr/local/hestia/bin";

async function runH(bin: string, args: string[], timeout = 60000) {
  try {
    const { stdout, stderr } = await execFileAsync(`${BIN}/${bin}`, args, { timeout, maxBuffer: 25 * 1024 * 1024 });
    return { ok: true, out: (stdout || stderr || "").trim() };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, out: (e.stderr || e.stdout || e.message || "Erro").trim() };
  }
}

async function ownerHasDb(owner: string, dbName: string): Promise<boolean> {
  const r = await runH("v-list-databases", [owner, "json"], 15000);
  if (!r.ok || !r.out.startsWith("{")) return false;
  try {
    const obj = JSON.parse(r.out) as Record<string, unknown>;
    return Object.prototype.hasOwnProperty.call(obj, dbName);
  } catch {
    return false;
  }
}

async function domainHasFtpUser(owner: string, domain: string, ftpUser: string): Promise<boolean> {
  if (!ftpUser || !ftpUser.startsWith(`${owner}_`)) return false;
  const r = await runH("v-list-web-domain", [owner, domain, "json"], 15000);
  if (!r.ok || !r.out.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(r.out) as Record<string, { FTP_USER?: string }>;
    const users = (parsed[domain]?.FTP_USER || "").split(/[:,]/).map((s) => s.trim()).filter(Boolean);
    return users.includes(ftpUser);
  } catch {
    return false;
  }
}

async function linuxUserExists(username: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync("getent", ["passwd", username], { timeout: 5000 });
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

async function getShadowHash(username: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("getent", ["shadow", username], { timeout: 5000 });
    const line = stdout.trim().split("\n")[0] || "";
    const hash = line.split(":")[1] || "";
    if (!hash || hash === "!" || hash === "*" || hash === "!!" || hash === "!*") return null;
    return hash;
  } catch {
    return null;
  }
}

function applyShadowHash(username: string, hash: string): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    const child = spawn("chpasswd", ["-e"], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => { out += String(d); });
    child.stderr.on("data", (d) => { out += String(d); });
    child.on("error", (err) => resolve({ ok: false, out: err.message }));
    child.on("close", (code) => resolve({ ok: code === 0, out: out.trim() }));
    child.stdin.write(`${username}:${hash}\n`);
    child.stdin.end();
  });
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") || "";
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";

  try {
    const safeOwner = safeToken(owner, "Cliente");
    if (!(await canAccessOwner(ctx, safeOwner))) return NextResponse.json({ error: "Sem permissão." }, { status: 403 });

    if (kind === "webmail-mode") {
      const safeDom = safeToken(domain, "Domínio");
      return NextResponse.json({ mode: getDomainWebmailMode(safeOwner, safeDom) });
    }

    if (kind === "ftp") {
      const safeDom = safeToken(domain, "Domínio");
      const r = await runH("v-list-web-domain", [safeOwner, safeDom, "json"]);
      if (!r.ok || !r.out.startsWith("{")) return NextResponse.json({ accounts: [] });
      const parsed = JSON.parse(r.out) as Record<string, { FTP_USER?: string; FTP_PATH?: string }>;
      const info = parsed[safeDom];
      const users = (info?.FTP_USER || "").split(/[:,]/).map((s) => s.trim()).filter(Boolean);
      const paths = (info?.FTP_PATH || "").split(/[:,]/).map((s) => s.trim());
      const baseFtpDir = `/home/${safeOwner}/web/${safeDom}`;
      return NextResponse.json({
        accounts: users.map((u, i) => {
          const sub = (paths[i] || "").replace(/^\/+/, "");
          return { user: u, subpath: sub, path: sub ? `${baseFtpDir}/${sub}` : baseFtpDir };
        }),
      });
    }

    if (kind === "cron") {
      const r = await runH("v-list-cron-jobs", [safeOwner, "json"]);
      if (!r.ok || !r.out.startsWith("{")) return NextResponse.json({ jobs: [] });
      const obj = JSON.parse(r.out) as Record<string, Record<string, string>>;
      const jobs = Object.entries(obj).map(([id, j]) => ({
        id,
        schedule: `${j.MIN} ${j.HOUR} ${j.DAY} ${j.MONTH} ${j.WDAY}`,
        cmd: j.CMD || "",
        suspended: j.SUSPENDED === "yes",
      }));
      return NextResponse.json({ jobs });
    }

    if (kind === "backups") {
      const r = await runH("v-list-user-backups", [safeOwner, "json"]);
      if (!r.ok || !r.out.startsWith("{")) return NextResponse.json({ backups: [] });
      const obj = JSON.parse(r.out) as Record<string, Record<string, string>>;
      const backups = Object.entries(obj).map(([name, b]) => ({
        name,
        sizeMb: Number(b.SIZE || 0),
        date: b.DATE || "",
        time: b.TIME || "",
      }));
      return NextResponse.json({ backups });
    }

    if (kind === "db-export") {
      const dbName = safeToken(url.searchParams.get("db") || "", "Banco");
      if (!(await ownerHasDb(safeOwner, dbName))) {
        return NextResponse.json({ error: "Banco não pertence a esta conta." }, { status: 403 });
      }
      const { stdout } = await execFileAsync("mysqldump", ["--single-transaction", "--routines", "--triggers", dbName], {
        timeout: 60000,
        maxBuffer: 50 * 1024 * 1024,
      });
      return new NextResponse(stdout, {
        status: 200,
        headers: {
          "Content-Type": "application/sql; charset=utf-8",
          "Content-Disposition": `attachment; filename="${dbName}.sql"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ error: "Tipo inválido." }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Erro" }, { status: 400 });
  }
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const ctype = req.headers.get("content-type") || "";
  try {
    if (ctype.includes("multipart/form-data")) {
      const fd = await req.formData();
      const owner = safeToken(String(fd.get("owner") || ""), "Cliente");
      const dbName = safeToken(String(fd.get("dbName") || ""), "Banco");
      const file = fd.get("file");
      if (!(await canAccessOwner(ctx, owner)) || !(await ownerHasDb(owner, dbName))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para importar neste banco." }, { status: 403 });
      }
      if (!(file instanceof File) || file.size > 50 * 1024 * 1024) {
        return NextResponse.json({ ok: false, error: "Arquivo .sql inválido (máx. 50 MB)." }, { status: 400 });
      }
      const tmp = path.join(os.tmpdir(), `mhost-imp-${Date.now()}.sql`);
      fs.writeFileSync(tmp, Buffer.from(await file.arrayBuffer()), { mode: 0o600 });
      try {
        await new Promise<void>((resolve, reject) => {
          const child = spawn("mysql", [dbName], { stdio: ["pipe", "ignore", "pipe"] });
          let errOut = "";
          const timer = setTimeout(() => {
            child.kill("SIGKILL");
            reject(new Error("Tempo limite excedido ao importar SQL."));
          }, 120000);
          child.stderr.on("data", (d) => { errOut += String(d); });
          child.on("error", (e) => { clearTimeout(timer); reject(e); });
          child.on("close", (code) => {
            clearTimeout(timer);
            if (code === 0) resolve();
            else reject(new Error(errOut.trim() || `mysql saiu com código ${code}`));
          });
          const rs = fs.createReadStream(tmp);
          rs.on("error", (e) => { clearTimeout(timer); child.kill("SIGKILL"); reject(e); });
          rs.pipe(child.stdin);
        });
      } finally {
        fs.rmSync(tmp, { force: true });
      }
      await recordAudit({ ctx, action: "db-import", target: dbName, detail: file.name, ok: true });
      return NextResponse.json({ ok: true, message: `Dump ${file.name} importado em ${dbName}!` });
    }

    const body = (await req.json()) as Record<string, string>;
    const action = body.action || "";
    const owner = safeToken(body.owner || "", "Cliente");
    if (!(await canAccessOwner(ctx, owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });

    let r = { ok: false, out: "Ação desconhecida." };
    let target = owner;

    if (action === "mail-password") {
      target = `${body.account}@${body.domain}`;
      r = await runH("v-change-mail-account-password", [owner, safeToken(body.domain, "Domínio"), safeToken(body.account, "Conta"), safeToken(body.password, "Senha")]);
    } else if (action === "mail-quota") {
      target = `${body.account}@${body.domain}`;
      r = await runH("v-change-mail-account-quota", [owner, safeToken(body.domain, "Domínio"), safeToken(body.account, "Conta"), safeToken(body.quota || "unlimited", "Cota")]);
    } else if (action === "mail-forward") {
      target = `${body.account}@${body.domain}`;
      r = await runH("v-add-mail-account-forward", [owner, safeToken(body.domain, "Domínio"), safeToken(body.account, "Conta"), safeToken(body.forwardTo, "Destino")]);
    } else if (action === "mail-forward-delete") {
      target = `${body.account}@${body.domain}`;
      r = await runH("v-delete-mail-account-forward", [owner, safeToken(body.domain, "Domínio"), safeToken(body.account, "Conta"), safeToken(body.forwardTo, "Destino")]);
    } else if (action === "mail-alias-add") {
      const aliasLocal = safeToken(String(body.alias || "").split("@")[0], "Alias");
      target = `${aliasLocal}@${body.domain} -> ${body.account}@${body.domain}`;
      r = await runH("v-add-mail-account-alias", [owner, safeToken(body.domain, "Domínio"), safeToken(body.account, "Conta"), aliasLocal]);
    } else if (action === "mail-alias-delete") {
      const aliasLocal = safeToken(String(body.alias || "").split("@")[0], "Alias");
      target = `${aliasLocal}@${body.domain}`;
      r = await runH("v-delete-mail-account-alias", [owner, safeToken(body.domain, "Domínio"), safeToken(body.account, "Conta"), aliasLocal]);
    } else if (action === "webmail-mode") {
      const safeDom = safeToken(body.domain, "Domínio");
      const mode = body.mode === "roundcube" ? "roundcube" : "mhost";
      const wm = await setDomainWebmailMode(owner, safeDom, mode);
      await recordAudit({ ctx, action, target: `${safeDom} -> ${mode}`, detail: wm.message.slice(0, 140), ok: wm.ok });
      return NextResponse.json({ ok: wm.ok, mode: wm.mode, message: wm.message });
    } else if (action === "mail-delete") {
      target = `${body.account}@${body.domain}`;
      r = await runH("v-delete-mail-account", [owner, safeToken(body.domain, "Domínio"), safeToken(body.account, "Conta")]);
    } else if (action === "db-password") {
      const dbName = safeToken(body.dbName, "Banco");
      if (!(await ownerHasDb(owner, dbName))) return NextResponse.json({ ok: false, error: "Banco não pertence a esta conta." }, { status: 403 });
      target = dbName;
      r = await runH("v-change-database-password", [owner, dbName, safeToken(body.password, "Senha")]);
    } else if (action === "db-delete") {
      const dbName = safeToken(body.dbName, "Banco");
      if (!(await ownerHasDb(owner, dbName))) return NextResponse.json({ ok: false, error: "Banco não pertence a esta conta." }, { status: 403 });
      target = dbName;
      r = await runH("v-delete-database", [owner, dbName]);
    } else if (action === "ftp-add") {
      target = body.ftpUser || "";
      const args = [owner, safeToken(body.domain, "Domínio"), safeToken(body.ftpUser, "Usuário FTP"), safeToken(body.password, "Senha")];
      if (body.ftpPath?.trim()) args.push(body.ftpPath.trim().replace(/[^a-zA-Z0-9/_-]/g, ""));
      r = await runH("v-add-web-domain-ftp", args);
    } else if (action === "ftp-password") {
      const safeDom = safeToken(body.domain, "Domínio");
      const currentUser = safeToken(body.ftpUser, "Usuário FTP");
      if (!(await domainHasFtpUser(owner, safeDom, currentUser))) {
        return NextResponse.json({ ok: false, error: "Conta FTP não pertence a este domínio." }, { status: 403 });
      }
      target = currentUser;
      r = await runH("v-change-web-domain-ftp-password", [owner, safeDom, currentUser, safeToken(body.password, "Senha")]);
    } else if (action === "ftp-path") {
      const safeDom = safeToken(body.domain, "Domínio");
      const currentUser = safeToken(body.ftpUser, "Usuário FTP");
      if (!(await domainHasFtpUser(owner, safeDom, currentUser))) {
        return NextResponse.json({ ok: false, error: "Conta FTP não pertence a este domínio." }, { status: 403 });
      }
      target = currentUser;
      const cleanPath = (body.ftpPath || "").trim().replace(/[^a-zA-Z0-9/_-]/g, "").replace(/^\/+/, "");
      r = await runH("v-change-web-domain-ftp-path", [owner, safeDom, currentUser, cleanPath]);
    } else if (action === "ftp-update") {
      const safeDom = safeToken(body.domain, "Domínio");
      const currentUser = safeToken(body.ftpUser, "Usuário FTP");
      if (!(await domainHasFtpUser(owner, safeDom, currentUser))) {
        return NextResponse.json({ ok: false, error: "Conta FTP não pertence a este domínio." }, { status: 403 });
      }
      const prefix = `${owner}_`;
      const rawNew = (body.newFtpUser || "").trim();
      const newShort = (rawNew.startsWith(prefix) ? rawNew.slice(prefix.length) : rawNew).trim();
      if (!newShort || !/^[a-zA-Z0-9._-]{1,32}$/.test(newShort)) {
        return NextResponse.json({ ok: false, error: "Nome de usuário FTP inválido (use letras, números, ponto, traço ou sublinhado)." }, { status: 400 });
      }
      const newFullUser = `${prefix}${newShort}`;
      const cleanPath = (body.ftpPath || "").trim().replace(/[^a-zA-Z0-9/_-]/g, "").replace(/^\/+/, "");
      const newPass = (body.password || "").trim();
      target = newFullUser !== currentUser ? `${currentUser} -> ${newFullUser}` : currentUser;

      if (newFullUser === currentUser) {
        r = { ok: true, out: "" };
        if (typeof body.ftpPath === "string") {
          const rp = await runH("v-change-web-domain-ftp-path", [owner, safeDom, currentUser, cleanPath]);
          if (!rp.ok) r = rp;
        }
        if (r.ok && newPass) {
          const rpw = await runH("v-change-web-domain-ftp-password", [owner, safeDom, currentUser, safeToken(newPass, "Senha")]);
          if (!rpw.ok) r = rpw;
        }
      } else {
        if (await linuxUserExists(newFullUser)) {
          return NextResponse.json({ ok: false, error: `O usuário FTP "${newFullUser}" já existe no servidor.` }, { status: 409 });
        }
        let savedHash: string | null = null;
        if (!newPass) {
          savedHash = await getShadowHash(currentUser);
          if (!savedHash) {
            return NextResponse.json({ ok: false, error: "Não foi possível ler a senha atual para preservar. Informe uma nova senha para renomear o usuário." }, { status: 400 });
          }
        }
        const effectivePass = newPass ? safeToken(newPass, "Senha") : `Tmp!${crypto.randomBytes(16).toString("base64url")}`;
        const addArgs = [owner, safeDom, newShort, effectivePass];
        if (cleanPath) addArgs.push(cleanPath);
        const rAdd = await runH("v-add-web-domain-ftp", addArgs);
        if (!rAdd.ok) {
          r = rAdd;
        } else {
          let hashOk = true;
          if (savedHash) {
            const rh = await applyShadowHash(newFullUser, savedHash);
            if (!rh.ok) {
              hashOk = false;
              await runH("v-delete-web-domain-ftp", [owner, safeDom, newFullUser]);
              r = { ok: false, out: `Falha ao preservar a senha do novo usuário (${rh.out || "chpasswd"}). Conta antiga mantida intacta.` };
            }
          }
          if (hashOk) {
            const rDel = await runH("v-delete-web-domain-ftp", [owner, safeDom, currentUser]);
            r = rDel.ok ? { ok: true, out: "" } : { ok: false, out: `Novo usuário ${newFullUser} criado, mas falhou ao remover o antigo ${currentUser}: ${rDel.out}` };
          }
        }
      }
    } else if (action === "ftp-delete") {
      const safeDom = safeToken(body.domain, "Domínio");
      const currentUser = safeToken(body.ftpUser, "Usuário FTP");
      if (!(await domainHasFtpUser(owner, safeDom, currentUser))) {
        return NextResponse.json({ ok: false, error: "Conta FTP não pertence a este domínio." }, { status: 403 });
      }
      target = currentUser;
      r = await runH("v-delete-web-domain-ftp", [owner, safeDom, currentUser]);
    } else if (action === "cron-add") {
      const parts = (body.schedule || "*/5 * * * *").trim().split(/\s+/);
      if (parts.length !== 5) return NextResponse.json({ ok: false, error: "Expressão cron deve ter 5 campos (min hora dia mês sem)." }, { status: 400 });
      const cmd = (body.cmd || "").trim();
      if (!cmd || cmd.length > 300) return NextResponse.json({ ok: false, error: "Comando inválido." }, { status: 400 });
      target = cmd.slice(0, 60);
      r = await runH("v-add-cron-job", [owner, parts[0], parts[1], parts[2], parts[3], parts[4], cmd]);
    } else if (action === "cron-delete") {
      target = body.jobId || "";
      r = await runH("v-delete-cron-job", [owner, safeToken(body.jobId, "ID Cron")]);
    } else if (action === "backup-create") {
      r = await runH("v-backup-user", [owner, "no"], 180000);
    } else if (action === "backup-restore") {
      target = body.backup || "";
      r = await runH("v-restore-user", [owner, safeToken(body.backup, "Backup")], 180000);
    } else if (action === "backup-delete") {
      target = body.backup || "";
      r = await runH("v-delete-user-backup", [owner, safeToken(body.backup, "Backup")]);
    }

    await recordAudit({ ctx, action, target, detail: r.ok ? "Concluído" : r.out.slice(0, 120), ok: r.ok });
    return NextResponse.json({ ok: r.ok, message: r.ok ? "Ação concluída com sucesso!" : r.out || "Erro ao executar ação." });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro" }, { status: 400 });
  }
}
