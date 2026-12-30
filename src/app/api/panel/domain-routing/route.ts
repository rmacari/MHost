import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

const FQDN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

function safeSubfolder(raw: string): string {
  const clean = raw.trim().replace(/^\/+|\/+$/g, "");
  if (!clean) return "";
  if (clean.includes("..") || !/^[a-zA-Z0-9/_-]+$/.test(clean) || clean.length > 120) {
    throw new Error("Subpasta inválida. Use apenas letras, números, '/', '_' ou '-'.");
  }
  return clean;
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const url = new URL(req.url);
  let owner: string;
  let domain: string;
  try {
    owner = safeToken(url.searchParams.get("owner") || "", "Cliente");
    domain = safeToken(url.searchParams.get("domain") || "", "Domínio");
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Parâmetros inválidos." }, { status: 400 });
  }
  if (!(await canAccessOwner(ctx, owner))) {
    return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
  }

  const res = await runOnHost(
    `export PATH="$PATH:/usr/local/hestia/bin"; v-list-web-domain '${owner}' '${domain}' json 2>/dev/null || echo "{}"`,
    12000,
  );
  let aliases: string[] = [];
  let customDocroot = "";
  try {
    const parsed = JSON.parse(res.stdout || "{}") as Record<string, { ALIAS?: string; CUSTOM_DOCROOT?: string }>;
    const info = parsed[domain];
    if (info?.ALIAS) {
      aliases = info.ALIAS.split(",").map((s) => s.trim()).filter(Boolean);
    }
    if (info?.CUSTOM_DOCROOT) {
      customDocroot = info.CUSTOM_DOCROOT.trim();
    }
  } catch {
    // ignore parse error
  }

  const defaultDocroot = `/home/${owner}/web/${domain}/public_html`;
  return NextResponse.json({
    ok: true,
    owner,
    domain,
    aliases,
    customDocroot,
    effectiveDocroot: customDocroot || defaultDocroot,
    defaultDocroot,
  });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    owner?: string;
    domain?: string;
    alias?: string;
    targetDomain?: string;
    subfolder?: string;
  };

  let owner: string;
  let domain: string;
  try {
    owner = safeToken(body.owner || "", "Cliente");
    domain = safeToken(body.domain || "", "Domínio");
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Parâmetros inválidos." }, { status: 400 });
  }
  if (!(await canAccessOwner(ctx, owner))) {
    return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
  }

  const env = 'export PATH="$PATH:/usr/local/hestia/bin" && ';

  if (body.action === "add-alias") {
    const alias = (body.alias || "").trim().toLowerCase();
    if (!FQDN_RE.test(alias) || alias.length > 253 || alias === domain.toLowerCase()) {
      return NextResponse.json({ ok: false, error: "Domínio alias inválido." }, { status: 400 });
    }
    const r = await runOnHost(`${env}v-add-web-domain-alias '${owner}' '${domain}' '${alias}'`, 25000);
    await recordAudit({ ctx, action: "add-domain-alias", target: `${domain} ← ${alias}`, detail: r.exitCode === 0 ? "Alias adicionado" : (r.stderr || r.stdout).slice(0, 200), ok: r.exitCode === 0 });
    return NextResponse.json({
      ok: r.exitCode === 0,
      message: r.exitCode === 0 ? `Alias ${alias} adicionado a ${domain}.` : r.stderr.trim() || r.stdout.trim() || "Erro ao adicionar alias.",
    }, { status: r.exitCode === 0 ? 200 : 400 });
  }

  if (body.action === "delete-alias") {
    const alias = (body.alias || "").trim().toLowerCase();
    if (!FQDN_RE.test(alias)) {
      return NextResponse.json({ ok: false, error: "Alias inválido." }, { status: 400 });
    }
    const r = await runOnHost(`${env}v-delete-web-domain-alias '${owner}' '${domain}' '${alias}'`, 25000);
    await recordAudit({ ctx, action: "delete-domain-alias", target: `${domain} ✕ ${alias}`, detail: r.exitCode === 0 ? "Alias removido" : (r.stderr || r.stdout).slice(0, 200), ok: r.exitCode === 0 });
    return NextResponse.json({
      ok: r.exitCode === 0,
      message: r.exitCode === 0 ? `Alias ${alias} removido.` : r.stderr.trim() || r.stdout.trim() || "Erro ao remover alias.",
    }, { status: r.exitCode === 0 ? 200 : 400 });
  }

  if (body.action === "set-docroot") {
    const targetDomainRaw = (body.targetDomain || "").trim().toLowerCase();
    if (targetDomainRaw === "default" || !targetDomainRaw) {
      const r = await runOnHost(`${env}rm -f '/home/${owner}/conf/web/${domain}/apache2.conf_parent_allow' '/home/${owner}/conf/web/${domain}/apache2.ssl.conf_parent_allow' 2>/dev/null || true; v-change-web-domain-docroot '${owner}' '${domain}' default`, 25000);
      await recordAudit({ ctx, action: "set-docroot", target: domain, detail: "Diretório raiz restaurado para o padrão", ok: r.exitCode === 0 });
      return NextResponse.json({
        ok: r.exitCode === 0,
        message: r.exitCode === 0 ? `Diretório raiz de ${domain} restaurado para o padrão.` : r.stderr.trim() || r.stdout.trim() || "Erro ao restaurar diretório raiz.",
      }, { status: r.exitCode === 0 ? 200 : 400 });
    }

    let targetDomain: string;
    let subfolder: string;
    try {
      targetDomain = safeToken(targetDomainRaw, "Domínio alvo");
      subfolder = safeSubfolder(body.subfolder || "");
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Parâmetros inválidos." }, { status: 400 });
    }

    // Ensure targetDomain belongs to the exact same owner (prevent cross-tenant path access)
    const ownCheck = await runOnHost(`${env}v-list-web-domain '${owner}' '${targetDomain}' plain >/dev/null 2>&1`, 8000);
    if (ownCheck.exitCode !== 0) {
      return NextResponse.json({ ok: false, error: `O domínio alvo ${targetDomain} não pertence à conta ${owner}.` }, { status: 403 });
    }

    const args = subfolder ? `'${owner}' '${domain}' '${targetDomain}' '${subfolder}'` : `'${owner}' '${domain}' '${targetDomain}'`;
    const parentAllowCmd = subfolder
      ? ` && printf '<Directory /home/${owner}/web/${targetDomain}/public_html>\\n    AllowOverride All\\n</Directory>\\n' | tee '/home/${owner}/conf/web/${domain}/apache2.conf_parent_allow' '/home/${owner}/conf/web/${domain}/apache2.ssl.conf_parent_allow' >/dev/null && (apache2ctl configtest >/dev/null 2>&1 && systemctl reload apache2 >/dev/null 2>&1 || true)`
      : ` && (rm -f '/home/${owner}/conf/web/${domain}/apache2.conf_parent_allow' '/home/${owner}/conf/web/${domain}/apache2.ssl.conf_parent_allow' 2>/dev/null || true)`;
    const r = await runOnHost(`${env}v-change-web-domain-docroot ${args}${parentAllowCmd}`, 25000);
    await recordAudit({
      ctx,
      action: "set-docroot",
      target: domain,
      detail: `Document root → ${targetDomain}${subfolder ? `/${subfolder}` : ""}`,
      ok: r.exitCode === 0,
    });
    return NextResponse.json({
      ok: r.exitCode === 0,
      message: r.exitCode === 0
        ? `Diretório raiz de ${domain} atualizado para /home/${owner}/web/${targetDomain}/public_html${subfolder ? `/${subfolder}` : ""}.`
        : r.stderr.trim() || r.stdout.trim() || "Erro ao alterar diretório raiz.",
    }, { status: r.exitCode === 0 ? 200 : 400 });
  }

  return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
}
