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
const MAX_EDIT_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function resolveConfined(owner: string, _domain: string, rel: string) {
  const safeOwner = safeToken(owner, "Cliente");
  const baseRaw = `/home/${safeOwner}`;
  if (!fs.existsSync(baseRaw)) throw new Error(`Diretório /home/${safeOwner} não encontrado.`);
  const baseReal = fs.realpathSync(baseRaw);
  const cleanRel = (rel || "").replace(/^\/+/, "");
  if (cleanRel.includes("..")) throw new Error("Caminho inválido.");
  const target = path.resolve(baseReal, cleanRel);
  if (target !== baseReal && !target.startsWith(`${baseReal}${path.sep}`)) {
    throw new Error("Acesso fora do diretório do usuário bloqueado.");
  }
  // Walk up to the nearest existing ancestor to ensure no symlink escapes baseReal
  let probe = target;
  while (!fs.existsSync(probe) && probe !== baseReal && probe !== path.dirname(probe)) {
    probe = path.dirname(probe);
  }
  if (fs.existsSync(probe)) {
    const probeReal = fs.realpathSync(probe);
    if (probeReal !== baseReal && !probeReal.startsWith(`${baseReal}${path.sep}`)) {
      throw new Error("Symlink fora do diretório do usuário bloqueado.");
    }
  }
  return { baseReal, target, safeOwner };
}

function purgeUnsafeSymlinks(dir: string, baseReal: string) {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of entries) {
    const full = path.join(dir, d.name);
    if (d.isSymbolicLink()) {
      try {
        const real = fs.realpathSync(full);
        if (real !== baseReal && !real.startsWith(`${baseReal}${path.sep}`)) {
          fs.unlinkSync(full);
        }
      } catch {
        fs.unlinkSync(full);
      }
    } else if (d.isDirectory()) {
      purgeUnsafeSymlinks(full, baseReal);
    }
  }
}

async function chownOwner(target: string, owner: string, recursive = false) {
  const args = recursive ? ["-R", `${owner}:${owner}`, target] : [`${owner}:${owner}`, target];
  await execFileAsync("chown", args, { timeout: 15000 }).catch(() => {});
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const rel = url.searchParams.get("path") || "";
  const mode = url.searchParams.get("mode") || "list";

  try {
    if (!(await canAccessOwner(ctx, owner))) {
      return NextResponse.json({ error: "Sem permissão para acessar arquivos desta conta." }, { status: 403 });
    }
    const { baseReal, target } = resolveConfined(owner, domain, rel);

    if (mode === "read") {
      const stat = fs.statSync(target);
      if (stat.isDirectory()) return NextResponse.json({ error: "Não é possível editar uma pasta." }, { status: 400 });
      if (stat.size > MAX_EDIT_BYTES) return NextResponse.json({ error: "Arquivo maior que 2 MB (edite via FTP/SFTP)." }, { status: 400 });
      const content = fs.readFileSync(target, "utf8");
      return NextResponse.json({ path: rel, content, size: stat.size });
    }

    const entries = fs.readdirSync(target, { withFileTypes: true }).map((d) => {
      const full = path.join(target, d.name);
      let size = 0;
      let mtime = "";
      try {
        const st = fs.statSync(full);
        size = st.size;
        mtime = st.mtime.toISOString();
      } catch { /* ignore broken symlink */ }
      return {
        name: d.name,
        path: path.relative(baseReal, full).replaceAll("\\", "/"),
        isDir: d.isDirectory(),
        size,
        mtime,
      };
    });
    entries.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
    return NextResponse.json({ path: path.relative(baseReal, target).replaceAll("\\", "/"), entries });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Erro ao ler diretório" }, { status: 400 });
  }
}

function assertNotSystemConf(baseReal: string, target: string) {
  const relFromBase = path.relative(baseReal, target).replaceAll("\\", "/");
  if (relFromBase === "conf" || relFromBase.startsWith("conf/")) {
    throw new Error("A pasta de sistema conf/ é protegida contra alterações pelo Gerenciador de Arquivos.");
  }
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const ctype = req.headers.get("content-type") || "";
  try {
    if (ctype.includes("multipart/form-data")) {
      const fd = await req.formData();
      const owner = String(fd.get("owner") || "");
      const domain = String(fd.get("domain") || "");
      const relDir = String(fd.get("path") || "");
      const file = fd.get("file");
      if (!(await canAccessOwner(ctx, owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
      if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Arquivo obrigatório." }, { status: 400 });
      if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ ok: false, error: "Limite máximo de upload: 50 MB." }, { status: 400 });
      const safeName = path.basename(file.name).replace(/[^a-zA-Z0-9._-]/g, "_");
      const { baseReal, target, safeOwner } = resolveConfined(owner, domain, relDir ? `${relDir}/${safeName}` : safeName);
      assertNotSystemConf(baseReal, target);
      const buf = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(target, buf);
      await chownOwner(target, safeOwner);
      await recordAudit({ ctx, action: "file-upload", target: `${domain}/${safeName}`, detail: `${buf.length} bytes`, ok: true });
      return NextResponse.json({ ok: true, message: `Arquivo ${safeName} enviado com sucesso!` });
    }

    const body = (await req.json()) as { owner: string; domain: string; action: string; path?: string; name?: string; content?: string };
    if (!(await canAccessOwner(ctx, body.owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });

    if (body.action === "save") {
      const { baseReal, target, safeOwner } = resolveConfined(body.owner, body.domain, body.path || "");
      assertNotSystemConf(baseReal, target);
      fs.writeFileSync(target, String(body.content ?? ""), "utf8");
      await chownOwner(target, safeOwner);
      await recordAudit({ ctx, action: "file-save", target: `${body.domain}/${body.path}`, detail: "Arquivo editado", ok: true });
      return NextResponse.json({ ok: true, message: "Arquivo salvo com sucesso!" });
    }

    if (body.action === "mkdir" || body.action === "touch") {
      const cleanName = path.basename(String(body.name || "")).replace(/[^a-zA-Z0-9._-]/g, "");
      if (!cleanName) return NextResponse.json({ ok: false, error: "Nome inválido." }, { status: 400 });
      const rel = body.path ? `${body.path}/${cleanName}` : cleanName;
      const { baseReal, target, safeOwner } = resolveConfined(body.owner, body.domain, rel);
      assertNotSystemConf(baseReal, target);
      if (body.action === "mkdir") fs.mkdirSync(target, { recursive: true });
      else if (!fs.existsSync(target)) fs.writeFileSync(target, "", "utf8");
      await chownOwner(target, safeOwner);
      return NextResponse.json({ ok: true, message: body.action === "mkdir" ? `Pasta ${cleanName} criada.` : `Arquivo ${cleanName} criado.` });
    }

    if (body.action === "unzip") {
      const { baseReal, target, safeOwner } = resolveConfined(body.owner, body.domain, body.path || "");
      assertNotSystemConf(baseReal, target);
      if (!target.toLowerCase().endsWith(".zip")) return NextResponse.json({ ok: false, error: "Selecione um arquivo .zip." }, { status: 400 });
      const { stdout: listOut } = await execFileAsync("unzip", ["-Z1", target], { timeout: 15000, maxBuffer: 5 * 1024 * 1024 });
      for (const entry of listOut.split(/\r?\n/)) {
        const e = entry.trim();
        if (!e) continue;
        if (e.startsWith("/") || e.split("/").includes("..")) {
          return NextResponse.json({ ok: false, error: "Arquivo ZIP contém caminhos inválidos (Zip-Slip bloqueado)." }, { status: 400 });
        }
      }
      const destDir = path.dirname(target);
      await execFileAsync("unzip", ["-o", target, "-d", destDir], { timeout: 60000 });
      purgeUnsafeSymlinks(destDir, baseReal);
      await chownOwner(destDir, safeOwner, true);
      await recordAudit({ ctx, action: "file-unzip", target: `${body.domain}/${body.path}`, detail: "ZIP extraído", ok: true });
      return NextResponse.json({ ok: true, message: "ZIP extraído com sucesso!" });
    }

    if (body.action === "delete") {
      const { baseReal, target } = resolveConfined(body.owner, body.domain, body.path || "");
      const relFromBase = path.relative(baseReal, target).replaceAll("\\", "/");
      if (target === baseReal || relFromBase === "conf" || relFromBase.startsWith("conf/")) {
        return NextResponse.json({ ok: false, error: "A pasta raiz do usuário e a pasta de sistema conf/ não podem ser apagadas." }, { status: 400 });
      }
      fs.rmSync(target, { recursive: true, force: true });
      await recordAudit({ ctx, action: "file-delete", target: `${body.domain}/${body.path}`, detail: "Removido", ok: true });
      return NextResponse.json({ ok: true, message: "Item removido." });
    }

    return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro na operação de arquivo" }, { status: 400 });
  }
}
