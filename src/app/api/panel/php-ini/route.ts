import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

const execFileAsync = promisify(execFile);

const DEFAULTS = {
  memory_limit: "256M",
  upload_max_filesize: "64M",
  post_max_size: "64M",
  max_execution_time: "120",
  max_input_time: "120",
  max_input_vars: "3000",
  display_errors: "Off",
  "date.timezone": "America/Sao_Paulo",
};

const MANAGED_KEYS = new Set(Object.keys(DEFAULTS));
const BLOCKED_DIRECTIVES = new Set([
  "disable_functions",
  "disable_classes",
  "open_basedir",
  "auto_prepend_file",
  "auto_append_file",
  "extension",
  "zend_extension",
  "extension_dir",
  "allow_url_include",
  "sendmail_path",
  "error_log",
  "include_path",
]);

function getIniPath(owner: string, domain: string) {
  const safeOwner = safeToken(owner, "Cliente");
  const safeDom = safeToken(domain, "Domínio").toLowerCase();
  if (!/^[a-zA-Z0-9._-]{1,32}$/.test(safeOwner) || !/^[a-z0-9.-]{3,120}$/.test(safeDom) || safeDom.includes("..")) {
    throw new Error("Cliente ou domínio inválido.");
  }
  const dir = `/home/${safeOwner}/web/${safeDom}/public_html`;
  if (!fs.existsSync(dir)) throw new Error("Diretório public_html do domínio não encontrado.");
  const filePath = path.join(dir, ".user.ini");
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) {
      throw new Error("Arquivo .user.ini é um link simbólico e não pode ser alterado.");
    }
  } catch (err) {
    const code = typeof err === "object" && err && "code" in err ? String((err as { code?: unknown }).code) : "";
    if (code !== "ENOENT") throw err;
  }
  return { safeOwner, safeDom, filePath };
}

function parseIni(raw: string) {
  const values: Record<string, string> = { ...DEFAULTS };
  const extras: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(";") || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (MANAGED_KEYS.has(key)) values[key] = val;
    else extras.push(`${key} = ${val}`);
  }
  return { values, extraDirectives: extras.join("\n") };
}

const SIZE_RE = /^\d{1,5}[KMG]?$/i;
const INT_RE = /^\d{1,6}$/;
const TZ_RE = /^[A-Za-z0-9_/+.-]{2,64}$/;
const KEY_RE = /^[a-z][a-z0-9_.-]{1,60}$/i;

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";

  try {
    if (!(await canAccessOwner(ctx, owner))) {
      return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
    }
    const { filePath } = getIniPath(owner, domain);
    const exists = fs.existsSync(filePath);
    const raw = exists ? fs.readFileSync(filePath, "utf8") : "";
    const parsed = parseIni(raw);
    return NextResponse.json({
      exists,
      path: filePath,
      values: parsed.values,
      extraDirectives: parsed.extraDirectives,
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Erro ao ler php.ini" }, { status: 400 });
  }
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  try {
    const body = (await req.json()) as {
      owner: string;
      domain: string;
      phpVersion?: string;
      action?: "save" | "reset";
      values?: Record<string, string>;
      extraDirectives?: string;
    };
    if (!(await canAccessOwner(ctx, body.owner))) {
      return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
    }
    const { safeOwner, safeDom, filePath } = getIniPath(body.owner, body.domain);

    if (body.action === "reset") {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      await recordAudit({ ctx, action: "php-ini-reset", target: safeDom, detail: "Restaurado padrão (.user.ini removido)", ok: true });
      return NextResponse.json({ ok: true, message: "Configurações PHP restauradas para o padrão do servidor." });
    }

    const v = body.values || {};
    const mem = (v.memory_limit || DEFAULTS.memory_limit).trim().toUpperCase();
    const upl = (v.upload_max_filesize || DEFAULTS.upload_max_filesize).trim().toUpperCase();
    const post = (v.post_max_size || DEFAULTS.post_max_size).trim().toUpperCase();
    const execT = (v.max_execution_time || DEFAULTS.max_execution_time).trim();
    const inpT = (v.max_input_time || DEFAULTS.max_input_time).trim();
    const inpV = (v.max_input_vars || DEFAULTS.max_input_vars).trim();
    const disp = v.display_errors === "On" ? "On" : "Off";
    const tz = (v["date.timezone"] || DEFAULTS["date.timezone"]).trim();

    if (!SIZE_RE.test(mem) || !SIZE_RE.test(upl) || !SIZE_RE.test(post)) {
      return NextResponse.json({ ok: false, error: "Formato inválido de tamanho (use ex: 256M, 64M, 1G)." }, { status: 400 });
    }
    if (!INT_RE.test(execT) || !INT_RE.test(inpT) || !INT_RE.test(inpV)) {
      return NextResponse.json({ ok: false, error: "Tempos e max_input_vars devem ser números inteiros." }, { status: 400 });
    }
    if (!TZ_RE.test(tz)) {
      return NextResponse.json({ ok: false, error: "Timezone inválido." }, { status: 400 });
    }

    const extraLines: string[] = [];
    for (const line of String(body.extraDirectives || "").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(";") || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 1) return NextResponse.json({ ok: false, error: `Diretiva inválida: "${trimmed}". Use chave = valor.` }, { status: 400 });
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (!KEY_RE.test(key) || BLOCKED_DIRECTIVES.has(key.toLowerCase()) || MANAGED_KEYS.has(key)) {
        return NextResponse.json({ ok: false, error: `Diretiva "${key}" não permitida ou já gerenciada acima.` }, { status: 400 });
      }
      if (/[\r\n`$|;&<>]/.test(val) || val.length > 120) {
        return NextResponse.json({ ok: false, error: `Valor inválido para "${key}".` }, { status: 400 });
      }
      extraLines.push(`${key} = ${val}`);
    }

    const content = [
      "; Gerenciado pelo MHost — Configurações PHP do domínio",
      `memory_limit = ${mem}`,
      `upload_max_filesize = ${upl}`,
      `post_max_size = ${post}`,
      `max_execution_time = ${execT}`,
      `max_input_time = ${inpT}`,
      `max_input_vars = ${inpV}`,
      `display_errors = ${disp}`,
      `date.timezone = "${tz}"`,
      ...extraLines,
      "",
    ].join("\n");

    fs.writeFileSync(filePath, content, { mode: 0o644 });
    await execFileAsync("chown", [`${safeOwner}:${safeOwner}`, filePath]).catch(() => {});

    const ver = (body.phpVersion || "").match(/^(\d+\.\d+)$/)?.[1];
    if (ver) {
      await execFileAsync("systemctl", ["reload", `php${ver}-fpm`], { timeout: 10000 }).catch(() => {});
    }

    await recordAudit({ ctx, action: "php-ini-save", target: safeDom, detail: `mem=${mem} upload=${upl} post=${post}`, ok: true });
    return NextResponse.json({ ok: true, message: "Configurações do PHP salvas e aplicadas com sucesso!" });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro ao salvar php.ini" }, { status: 400 });
  }
}
