import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { NextResponse } from "next/server";

const execFileAsync = promisify(execFile);
import { recordAudit } from "@/lib/audit";
import { getSessionContext, type PanelRole } from "@/lib/auth";
import { setDomainWebmailMode } from "@/lib/panel/domain-webmail";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";
import {
  addWhitelistIp,
  applyFirewallPreset,
  deletePackage,
  managePhpVersion,
  removeWhitelistIp,
  sanitizePackageName,
  saveAntiSpamConfig,
  savePackage,
} from "@/lib/panel/server-actions";
import { isSubdomain, verifyDomainOwnership } from "@/lib/domain-verify";
import { canAccessOwner, countResellerClients, deletePackageOwner, deletePanelAccount, getDefaultPackage, getPackageOwner, getPackagesByOwner, pruneOrphanResellerClients, registerPanelAccount, setDefaultPackage, setPackageOwner, setPanelAccountRole } from "@/lib/rbac";

const ADMIN_ONLY_ACTIONS = new Set([
  "fw-add",
  "fw-delete",
  "fw-preset",
  "fw-whitelist-add",
  "fw-whitelist-remove",
  "f2b-ban",
  "f2b-unban",
  "restart-service",
  "php-default",
  "php-install",
  "php-delete",
  "antispam-config",
  "antispam-rule",
  "antispam-remove",
  "clamav-update",
  "clamav-autoupdate",
  "set-account-role",
]);

const RESERVED_DOMAINS = new Set([
  "localhost",
  "gmail.com",
  "google.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.com.br",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.br",
  "icloud.com",
  "me.com",
  "apple.com",
  "microsoft.com",
  "amazon.com",
  "cloudflare.com",
  "facebook.com",
  "instagram.com",
  "whatsapp.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "globo.com",
  "ig.com.br",
]);

function isReservedOrInvalidDomain(domain: string): string | null {
  const d = domain.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(d)) {
    return "Domínio inválido. Informe um FQDN válido (ex: empresa.com.br).";
  }
  if (
    d.endsWith(".local") ||
    d.endsWith(".internal") ||
    d.endsWith(".localhost") ||
    d.endsWith(".arpa") ||
    d.endsWith(".gov.br") ||
    d.endsWith(".mil.br") ||
    d.endsWith(".jus.br") ||
    d.endsWith(".leg.br") ||
    d.endsWith(".gov") ||
    d.endsWith(".mil")
  ) {
    return `O domínio reservado/institucional "${d}" não pode ser cadastrado.`;
  }
  for (const res of RESERVED_DOMAINS) {
    if (d === res || d.endsWith(`.${res}`)) {
      return `O domínio público/reservado "${d}" é bloqueado por segurança (proteção contra sequestro de e-mail e phishing).`;
    }
  }
  return null;
}

const RESTARTABLE_SERVICES = new Set([
  "nginx",
  "apache2",
  "mariadb",
  "exim4",
  "dovecot",
  "fail2ban",
  "rspamd",
  "redis-server",
  "clamav-daemon",
  "cron",
]);

function isPrivateIp(ip: string): boolean {
  return /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(ip);
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    payload?: Record<string, string>;
  };
  if (!body.action) {
    return NextResponse.json({ ok: false, error: "Ação não informada." }, { status: 400 });
  }

  if (ADMIN_ONLY_ACTIONS.has(body.action) && ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Ação restrita ao administrador do servidor." }, { status: 403 });
  }

  try {
    const p = body.payload ?? {};
    let cmd = 'export PATH="$PATH:/usr/local/hestia/bin" && ';

    if (body.action === "create-client") {
      if (ctx.effectiveRole === "client") {
        return NextResponse.json({ ok: false, error: "Clientes não podem criar novas contas." }, { status: 403 });
      }
      const newUser = safeToken(p.username, "Usuário");
      const newPass = safeToken(p.password, "Senha");
      const newRole: PanelRole = ctx.effectiveRole === "admin" && p.role === "reseller" ? "reseller" : "client";
      const resellerOwner = ctx.effectiveRole === "reseller" ? ctx.effective : (p.resellerOwner?.trim() || null);
      const chosenPkg = safeToken(p.packageName || (ctx.effectiveRole === "reseller" ? "" : "default"), "Plano");
      if (ctx.effectiveRole === "reseller") {
        const pkgOwner = await getPackageOwner(chosenPkg);
        if (pkgOwner !== ctx.effective) {
          return NextResponse.json({ ok: false, error: "Revendas só podem atribuir os seus próprios planos. Crie um plano próprio primeiro." }, { status: 403 });
        }
        // Enforce reseller plan limits (MHOST_MAX_CLIENTS & DISK_QUOTA)
        const limCheck = await runOnHost(
          `RP=$(grep -E "^PACKAGE=" "/usr/local/hestia/data/users/${ctx.effective}/user.conf" 2>/dev/null | cut -d"'" -f2); ` +
            `MC=$(grep -E "^MHOST_MAX_CLIENTS=" "/usr/local/hestia/data/packages/$RP.pkg" 2>/dev/null | cut -d"'" -f2); ` +
            `RD=$(grep -E "^DISK_QUOTA=" "/usr/local/hestia/data/packages/$RP.pkg" 2>/dev/null | cut -d"'" -f2); ` +
            `CD=$(grep -E "^DISK_QUOTA=" "/usr/local/hestia/data/packages/${chosenPkg}.pkg" 2>/dev/null | cut -d"'" -f2); ` +
            `echo "$MC|$RD|$CD"`,
          8000,
        );
        const [maxCliRaw, resDiskRaw, cliDiskRaw] = limCheck.stdout.trim().split("|");
        const maxCli = Number(maxCliRaw);
        if (maxCliRaw && maxCliRaw !== "unlimited" && Number.isFinite(maxCli) && maxCli > 0) {
          const usersRes = await runOnHost(`${cmd}v-list-users plain 2>/dev/null | awk '{print $1}'`, 8000);
          const realUsers = new Set(usersRes.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
          const curCount = realUsers.size > 0
            ? await pruneOrphanResellerClients(ctx.effective, realUsers)
            : await countResellerClients(ctx.effective);
          if (curCount >= maxCli) {
            return NextResponse.json(
              { ok: false, error: `Limite da revenda atingido: seu plano permite no máximo ${maxCli} conta(s) de cliente (atual: ${curCount}).` },
              { status: 403 },
            );
          }
        }
        const resDisk = Number(resDiskRaw);
        const cliDisk = Number(cliDiskRaw);
        if (resDiskRaw && resDiskRaw !== "unlimited" && Number.isFinite(resDisk) && resDisk > 0 && Number.isFinite(cliDisk) && cliDisk > resDisk) {
          return NextResponse.json(
            { ok: false, error: `O plano escolhido (${chosenPkg}) exige mais disco (${cliDisk} MB) do que o limite total da sua revenda (${resDisk} MB).` },
            { status: 403 },
          );
        }
      }
      const initialDom = (p.initialDomain || "").trim().toLowerCase();
      if (initialDom) {
        const domErr = isReservedOrInvalidDomain(initialDom);
        if (domErr) return NextResponse.json({ ok: false, error: domErr }, { status: 400 });
        if (ctx.effectiveRole !== "admin") {
          const check = await verifyDomainOwnership({ owner: newUser, effectiveUser: ctx.effective, domain: initialDom });
          if (!check.verified) {
            return NextResponse.json(
              { ok: false, verificationRequired: true, verifyHost: check.verifyHost, verifyValue: check.verifyValue, serverIp: check.serverIp, error: check.reason },
              { status: 403 },
            );
          }
        }
      }
      const addDomPart = initialDom ? ` && v-add-web-domain ${newUser} ${safeToken(initialDom, "Domínio inicial")}` : "";
      const createCmd = `${cmd}v-add-user ${newUser} ${newPass} ${safeToken(p.email, "E-mail")} ${chosenPkg}${addDomPart}`;
      const res = await runOnHost(createCmd, 35000);
      if (res.exitCode === 0) {
        await registerPanelAccount({ username: newUser, password: newPass, role: newRole, resellerOwner });
      }
      return NextResponse.json({
        ok: res.exitCode === 0,
        message: res.exitCode === 0
          ? `${newRole === "reseller" ? "Revenda" : "Cliente"} ${newUser}${initialDom ? ` + domínio ${initialDom}` : ""} criado com sucesso.`
          : res.stderr.trim() || res.stdout.trim() || "Erro ao criar conta.",
      });
    } else if (body.action === "suspend-client") {
      const u = safeToken(p.username, "Usuário");
      if (ctx.effectiveRole === "client" || !(await canAccessOwner(ctx, u))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para suspender esta conta." }, { status: 403 });
      }
      if (u === "mhostadmin" || u === "admin" || u === "root" || u === ctx.effective || u === ctx.actor) {
        return NextResponse.json({ ok: false, error: "A conta administrativa principal ou sua própria conta não pode ser suspensa." }, { status: 400 });
      }
      cmd += `v-suspend-user ${u}`;
    } else if (body.action === "unsuspend-client") {
      const u = safeToken(p.username, "Usuário");
      if (ctx.effectiveRole === "client" || !(await canAccessOwner(ctx, u))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para reativar esta conta." }, { status: 403 });
      }
      cmd += `v-unsuspend-user ${u}`;
    } else if (body.action === "backup-client") {
      const u = safeToken(p.username, "Usuário");
      if (!(await canAccessOwner(ctx, u))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para backup desta conta." }, { status: 403 });
      }
      cmd += `v-backup-user ${u} no`;
    } else if (body.action === "change-plan") {
      const u = safeToken(p.username, "Usuário");
      const pkg = safeToken(p.packageName, "Plano");
      if (ctx.effectiveRole === "client" || !(await canAccessOwner(ctx, u))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para alterar o plano desta conta." }, { status: 403 });
      }
      if (u === "root" || (ctx.effectiveRole === "reseller" && (u === "mhostadmin" || u === "admin" || u === ctx.effective))) {
        return NextResponse.json({ ok: false, error: "Esta conta administrativa não pode ter o plano alterado por revenda." }, { status: 403 });
      }
      if (ctx.effectiveRole === "reseller") {
        const pkgOwner = await getPackageOwner(pkg);
        if (pkgOwner && pkgOwner !== "admin" && pkgOwner !== ctx.effective) {
          return NextResponse.json({ ok: false, error: "Sem permissão para aplicar este plano." }, { status: 403 });
        }
      }
      const res = await runOnHost(
        `test -f '/usr/local/hestia/data/packages/${pkg}.pkg' && ${cmd}v-change-user-package '${u}' '${pkg}'`,
        20000,
      );
      await recordAudit({ ctx, action: "change-plan", target: u, detail: `Plano alterado para ${pkg}`, ok: res.exitCode === 0 });
      return NextResponse.json({
        ok: res.exitCode === 0,
        message: res.exitCode === 0
          ? `Plano de ${u} atualizado para ${pkg} com sucesso.`
          : res.stderr.trim() || res.stdout.trim() || `Erro ao aplicar plano ${pkg}.`,
      });
    } else if (body.action === "delete-client") {
      const u = safeToken(p.username, "Usuário");
      if (ctx.effectiveRole === "client" || !(await canAccessOwner(ctx, u))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para apagar esta conta." }, { status: 403 });
      }
      if (u === "mhostadmin" || u === "admin" || u === "root" || u === ctx.effective || u === ctx.actor) {
        return NextResponse.json({ ok: false, error: "Esta conta administrativa protegida não pode ser apagada." }, { status: 400 });
      }
      const usersRes = await runOnHost(`${cmd}v-list-users plain 2>/dev/null | awk '{print $1}'`, 8000);
      const realUsers = new Set(usersRes.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
      const subClients = realUsers.size > 0
        ? await pruneOrphanResellerClients(u, realUsers)
        : await countResellerClients(u);
      if (subClients > 0) {
        return NextResponse.json({ ok: false, error: `Esta revenda ainda possui ${subClients} cliente(s) vinculado(s). Remova ou transfira os clientes antes de apagar a revenda.` }, { status: 400 });
      }
      const deleteScript = [
        `ERR_TMP="$(mktemp /tmp/mhost-del-XXXXXX.log)"`,
        `trap 'rm -f "$ERR_TMP"' EXIT`,
        `for d in $(${cmd}v-list-databases '${u}' plain 2>/dev/null | awk '{print $1}'); do ${cmd}v-delete-database '${u}' "$d" >>"$ERR_TMP" 2>&1 || true; done`,
        `for m in $(${cmd}v-list-mail-domains '${u}' plain 2>/dev/null | awk '{print $1}'); do ${cmd}v-delete-mail-domain '${u}' "$m" >>"$ERR_TMP" 2>&1 || true; done`,
        `for w in $(${cmd}v-list-web-domains '${u}' plain 2>/dev/null | awk '{print $1}'); do ${cmd}v-delete-web-domain '${u}' "$w" no >>"$ERR_TMP" 2>&1 || true; done`,
        `${cmd}v-delete-user '${u}' >>"$ERR_TMP" 2>&1 || true`,
        `if [ -d "/usr/local/hestia/data/users/${u}" ]; then`,
        `  chattr -i -R "/home/${u}/conf" 2>/dev/null || true`,
        `  rm -rf "/usr/local/hestia/data/users/${u}" "/home/${u}" >>"$ERR_TMP" 2>&1 || true`,
        `  userdel -rf '${u}' >>"$ERR_TMP" 2>&1 || true`,
        `fi`,
        `nginx -t >/dev/null 2>&1 && systemctl reload nginx 2>/dev/null || true`,
        `systemctl reload apache2 exim4 dovecot 2>/dev/null || true`,
        `if [ -d "/usr/local/hestia/data/users/${u}" ]; then`,
        `  tail -n 10 "$ERR_TMP" >&2`,
        `  echo "Diretório /usr/local/hestia/data/users/${u} ainda existe após tentativa de remoção." >&2`,
        `  exit 1`,
        `fi`,
      ].join("\n");
      const res = await runOnHost(deleteScript, 300000);
      let deletedPkgs = 0;
      if (res.exitCode === 0) {
        await deletePanelAccount(u);
        const ownedPkgs = await getPackagesByOwner(u);
        for (const pkgName of ownedPkgs) {
          if (pkgName === "default" || pkgName === "system") continue;
          await runOnHost(`${cmd}v-delete-user-package '${safeToken(pkgName, "Plano")}' 2>/dev/null || true`, 10000);
          await deletePackageOwner(pkgName);
          deletedPkgs++;
        }
      }
      const errDetail = (res.stderr.trim() || res.stdout.trim() || `Falha desconhecida (exit ${res.exitCode})`).slice(0, 400);
      await recordAudit({
        ctx,
        action: "delete-client",
        target: u,
        detail: res.exitCode === 0
          ? `Conta ${u} removida${deletedPkgs ? ` (+ ${deletedPkgs} plano(s) da revenda)` : ""}`
          : `Erro ao remover ${u}: ${errDetail}`,
        ok: res.exitCode === 0,
      });
      return NextResponse.json({
        ok: res.exitCode === 0,
        message: res.exitCode === 0
          ? `Conta ${u}${deletedPkgs ? ` e ${deletedPkgs} plano(s) próprio(s)` : ""} apagados com sucesso.`
          : `Erro ao apagar conta ${u}: ${errDetail}`,
      });
    } else if (body.action === "delete-domain") {
      const owner = safeToken(p.owner || ctx.effective, "Cliente");
      const domain = safeToken(p.domain, "Domínio");
      if (!(await canAccessOwner(ctx, owner))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para apagar este domínio." }, { status: 403 });
      }
      const hostRes = await runOnHost("hostname -f 2>/dev/null || hostname", 5000);
      const panelHost = hostRes.stdout.trim().toLowerCase();
      if (panelHost && domain.toLowerCase() === panelHost) {
        return NextResponse.json({ ok: false, error: `O domínio principal do painel (${panelHost}) é protegido e não pode ser apagado.` }, { status: 400 });
      }
      const res = await runOnHost(`${cmd}v-delete-domain ${owner} ${domain}`, 30000);
      await recordAudit({ ctx, action: "delete-domain", target: `${owner}/${domain}`, detail: `Domínio ${domain} removido`, ok: res.exitCode === 0 });
      return NextResponse.json({
        ok: res.exitCode === 0,
        message: res.exitCode === 0 ? `Domínio ${domain} apagado com sucesso.` : res.stderr.trim() || res.stdout.trim() || "Erro ao apagar domínio.",
      });
    } else if (body.action === "set-account-role") {
      const u = safeToken(p.username, "Usuário");
      const newRole = p.role === "reseller" ? "reseller" : "client";
      if (u === "mhostadmin" || u === "admin" || u === "root") {
        return NextResponse.json({ ok: false, error: "A conta administrativa principal não pode ter o perfil alterado." }, { status: 400 });
      }
      await setPanelAccountRole(u, newRole);
      await recordAudit({ ctx, action: "set-account-role", target: u, detail: `Perfil alterado para ${newRole}`, ok: true });
      return NextResponse.json({
        ok: true,
        message: `${u} agora é ${newRole === "reseller" ? "Revenda (sub-root)" : "Cliente"}.`,
      });
    } else if (body.action === "create-site") {
      const owner = ctx.effectiveRole === "client" ? ctx.effective : safeToken(p.owner || ctx.effective, "Cliente");
      if (!(await canAccessOwner(ctx, owner))) {
        return NextResponse.json({ ok: false, error: "Sem permissão para criar site nesta conta." }, { status: 403 });
      }
      const domain = safeToken(p.domain, "Domínio").toLowerCase();
      const domErr = isReservedOrInvalidDomain(domain);
      if (domErr) {
        return NextResponse.json({ ok: false, error: domErr }, { status: 400 });
      }
      if (ctx.effectiveRole !== "admin") {
        const check = await verifyDomainOwnership({ owner, effectiveUser: ctx.effective, domain });
        if (!check.verified) {
          return NextResponse.json(
            {
              ok: false,
              verificationRequired: true,
              verifyHost: check.verifyHost,
              verifyValue: check.verifyValue,
              serverIp: check.serverIp,
              error: check.reason,
            },
            { status: 403 },
          );
        }
      }
      const php = safeToken(p.phpVersion || "8.3", "PHP").replace(".", "_");
      const applyMhostLanding = ` && (if [ -f /opt/mhost/config/skel/index.html ]; then cp -f /opt/mhost/config/skel/index.html /usr/local/hestia/data/templates/web/skel/document_root/index.html 2>/dev/null || true; cp -f /opt/mhost/config/skel/index.html /home/${owner}/web/${domain}/public_html/index.html 2>/dev/null && chown ${owner}:${owner} /home/${owner}/web/${domain}/public_html/index.html && chmod 0644 /home/${owner}/web/${domain}/public_html/index.html || true; fi)`;
      if (ctx.effectiveRole === "client" || (ctx.effectiveRole === "reseller" && owner === ctx.effective)) {
        // Cliente (ou revenda adicionando domínio na própria conta) mantém o plano atual da conta
        const stripWww = isSubdomain(domain)
          ? ` && (v-delete-web-domain-alias ${owner} ${domain} www.${domain} >/dev/null 2>&1 || true)`
          : "";
        cmd += `v-add-web-domain ${owner} ${domain}${stripWww} && v-change-web-domain-backend-tpl ${owner} ${domain} PHP-${php}${applyMhostLanding}`;
      } else {
        const pkg = safeToken((p.packageName || "").trim(), "Plano de hospedagem");
        if (!pkg) {
          return NextResponse.json({ ok: false, error: "Selecione um plano de hospedagem obrigatório." }, { status: 400 });
        }
        if (ctx.effectiveRole === "reseller") {
          const pkgOwner = await getPackageOwner(pkg);
          if (pkgOwner !== ctx.effective) {
            return NextResponse.json({ ok: false, error: "Revendas só podem usar seus próprios planos (não é permitido usar planos globais ou de outras revendas)." }, { status: 403 });
          }
        }
        const pkgCheck = `test -f /usr/local/hestia/data/packages/${pkg}.pkg`;
        const applyPkg =
          (owner === "mhostadmin" && pkg === "system") || (ctx.effectiveRole === "reseller" && owner === ctx.effective)
            ? "true"
            : `v-change-user-package ${owner} ${pkg}`;
        const stripWww = isSubdomain(domain)
          ? ` && (v-delete-web-domain-alias ${owner} ${domain} www.${domain} >/dev/null 2>&1 || true)`
          : "";
        cmd += `${pkgCheck} && ${applyPkg} && v-add-web-domain ${owner} ${domain}${stripWww} && v-change-web-domain-backend-tpl ${owner} ${domain} PHP-${php}${applyMhostLanding}`;
      }
    } else if (body.action === "enable-ssl") {
      const owner = safeToken(p.owner, "Cliente");
      if (!(await canAccessOwner(ctx, owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
      const dom = safeToken(p.domain, "Domínio");
      const ensureRenewCron = `if [ ! -x /etc/cron.daily/mhost-ssl-renew ]; then cat > /etc/cron.daily/mhost-ssl-renew <<'SSLCRON'
#!/usr/bin/env bash
export PATH="$PATH:/usr/local/hestia/bin"
DISABLED="/etc/mhost-ssl-autorenew-disabled.txt"
for u in $(v-list-users plain 2>/dev/null | awk '{print $1}'); do
  for d in $(v-list-web-domains "$u" plain 2>/dev/null | awk '{print $1}'); do
    grep -qxF "$d" "$DISABLED" 2>/dev/null && continue
    CRT="/home/$u/conf/web/$d/ssl/$d.crt"
    [ -s "$CRT" ] || continue
    if ! openssl x509 -in "$CRT" -noout -checkend 172800 >/dev/null 2>&1; then
      (getent ahostsv4 "www.$d" >/dev/null 2>&1 || v-delete-web-domain-alias "$u" "$d" "www.$d" >/dev/null 2>&1 || true)
      v-add-letsencrypt-domain "$u" "$d" >/dev/null 2>&1 || true
    fi
  done
done
SSLCRON
chmod +x /etc/cron.daily/mhost-ssl-renew; fi`;
      cmd += `${ensureRenewCron} && (getent ahostsv4 'www.${dom}' >/dev/null 2>&1 || v-delete-web-domain-alias '${owner}' '${dom}' 'www.${dom}' >/dev/null 2>&1 || true) && v-add-letsencrypt-domain '${owner}' '${dom}'`;
    } else if (body.action === "ssl-autorenew") {
      const owner = safeToken(p.owner, "Cliente");
      if (!(await canAccessOwner(ctx, owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
      const dom = safeToken(p.domain, "Domínio").toLowerCase();
      const enabled = p.enabled !== "false";
      const script = [
        `touch /etc/mhost-ssl-autorenew-disabled.txt`,
        `grep -vxF '${dom}' /etc/mhost-ssl-autorenew-disabled.txt > /etc/mhost-ssl-autorenew-disabled.txt.tmp || true`,
        `mv /etc/mhost-ssl-autorenew-disabled.txt.tmp /etc/mhost-ssl-autorenew-disabled.txt`,
        ...(enabled ? [] : [`echo '${dom}' >> /etc/mhost-ssl-autorenew-disabled.txt`]),
        `if [ ! -x /etc/cron.daily/mhost-ssl-renew ]; then cat > /etc/cron.daily/mhost-ssl-renew <<'SSLCRON'
#!/usr/bin/env bash
export PATH="$PATH:/usr/local/hestia/bin"
DISABLED="/etc/mhost-ssl-autorenew-disabled.txt"
for u in $(v-list-users plain 2>/dev/null | awk '{print $1}'); do
  for d in $(v-list-web-domains "$u" plain 2>/dev/null | awk '{print $1}'); do
    grep -qxF "$d" "$DISABLED" 2>/dev/null && continue
    CRT="/home/$u/conf/web/$d/ssl/$d.crt"
    [ -s "$CRT" ] || continue
    if ! openssl x509 -in "$CRT" -noout -checkend 172800 >/dev/null 2>&1; then
      (getent ahostsv4 "www.$d" >/dev/null 2>&1 || v-delete-web-domain-alias "$u" "$d" "www.$d" >/dev/null 2>&1 || true)
      v-add-letsencrypt-domain "$u" "$d" >/dev/null 2>&1 || true
    fi
  done
done
SSLCRON
chmod +x /etc/cron.daily/mhost-ssl-renew; fi`,
      ].join("\n");
      const r = await runOnHost(script, 15000);
      await recordAudit({ ctx, action: "ssl-autorenew", target: dom, detail: `Auto-renovação SSL ${enabled ? "ativada" : "desativada"}`, ok: r.exitCode === 0 });
      return NextResponse.json({
        ok: r.exitCode === 0,
        message: r.exitCode === 0
          ? `Auto-renovação SSL de ${dom} ${enabled ? "ativada (renova 1 dia antes de vencer)" : "desativada"}.`
          : r.stderr.trim() || "Erro ao salvar auto-renovação SSL.",
      });
    } else if (body.action === "change-php") {
      const owner = safeToken(p.owner, "Cliente");
      if (!(await canAccessOwner(ctx, owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
      const php = safeToken(p.phpVersion, "PHP").replace(".", "_");
      cmd += `v-change-web-domain-backend-tpl ${owner} ${safeToken(p.domain, "Domínio")} PHP-${php}`;
    } else if (body.action === "create-database") {
      const owner = safeToken(p.owner, "Cliente");
      if (!(await canAccessOwner(ctx, owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
      cmd += `v-add-database ${owner} ${safeToken(p.dbName, "Banco")} ${safeToken(p.dbUser, "Usuário")} ${safeToken(p.dbPass, "Senha")}`;
    } else if (body.action === "create-mail") {
      const owner = safeToken(p.owner, "Cliente");
      if (!(await canAccessOwner(ctx, owner))) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });
      const domain = safeToken(p.domain, "Domínio");
      cmd += `(v-add-mail-domain ${owner} ${domain} || true) && (v-add-mail-domain-antispam ${owner} ${domain} || true) && (v-add-mail-domain-reject ${owner} ${domain} || true) && v-add-mail-account ${owner} ${domain} ${safeToken(p.account, "Conta")} ${safeToken(p.password, "Senha")}`;
    } else if (body.action === "fw-add") {
      const fwAction = p.fwAction === "DROP" ? "DROP" : "ACCEPT";
      const protocol = p.protocol === "UDP" ? "UDP" : "TCP";
      const ip = safeToken(p.ip || "0.0.0.0/0", "IP/CIDR");
      const port = safeToken(p.port, "Porta");
      const comment = safeToken(p.comment || "MHOST", "Comentário");
      cmd += `v-add-firewall-rule ${fwAction} ${ip} ${port} ${protocol} ${comment} && echo "custom" > /etc/mhost-firewall-preset.txt`;
    } else if (body.action === "fw-delete") {
      const ruleId = safeToken(p.id, "ID da regra");
      if (!/^\d+$/.test(ruleId)) {
        return NextResponse.json({ ok: false, error: "ID de regra inválido." }, { status: 400 });
      }
      const port = p.port || "";
      if (/\b(22|80|443|8083)\b/.test(port)) {
        return NextResponse.json({ ok: false, error: "Portas críticas (22, 80, 443, 8083) são protegidas contra remoção acidental." }, { status: 400 });
      }
      // Validação server-side da porta real da regra no Hestia (nunca confia apenas em p.port do cliente)
      cmd += `REAL_PORT=$(v-list-firewall-rule ${ruleId} plain 2>/dev/null | awk '{print $4}'); if echo "$REAL_PORT" | grep -qE '(^|[^0-9])(22|80|443|8083)([^0-9]|$)'; then echo "Portas críticas (22, 80, 443, 8083) são protegidas contra remoção acidental." >&2; exit 1; fi && v-delete-firewall-rule ${ruleId} && echo "custom" > /etc/mhost-firewall-preset.txt`;
    } else if (body.action === "fw-whitelist-add") {
      const res = await addWhitelistIp(p.ip);
      return NextResponse.json({ ok: res.exitCode === 0, message: res.exitCode === 0 ? `IP ${p.ip} protegido na Whitelist (Firewall + Fail2ban).` : res.stderr.trim() || "Erro ao adicionar IP na Whitelist." });
    } else if (body.action === "fw-whitelist-remove") {
      const res = await removeWhitelistIp(p.ip);
      return NextResponse.json({ ok: res.exitCode === 0, message: res.exitCode === 0 ? `IP ${p.ip} removido da Whitelist.` : res.stderr.trim() || "Erro ao remover IP da Whitelist." });
    } else if (body.action === "f2b-ban") {
      const ip = safeToken(p.ip, "IP");
      const chain = safeToken(p.chain || "SSH", "Chain");
      if (isPrivateIp(ip)) {
        return NextResponse.json({ ok: false, error: "IPs privados ou locais não podem ser banidos." }, { status: 400 });
      }
      cmd += `if grep -qxF '${ip}' /etc/mhost-whitelist.txt 2>/dev/null; then echo "IP está na Whitelist e não pode ser banido." >&2; exit 1; fi && v-add-firewall-ban ${ip} ${chain}`;
    } else if (body.action === "f2b-unban") {
      cmd += `v-delete-firewall-ban ${safeToken(p.ip, "IP")} ${safeToken(p.chain || "SSH", "Chain")}`;
    } else if (body.action === "restart-service") {
      const unit = safeToken(p.unit, "Serviço");
      if (!RESTARTABLE_SERVICES.has(unit)) {
        return NextResponse.json({ ok: false, error: "Serviço não permitido." }, { status: 400 });
      }
      cmd = `systemctl restart ${unit}`;
    } else if (body.action === "php-default" || body.action === "php-install" || body.action === "php-delete") {
      const mode = body.action === "php-default" ? "default" : body.action === "php-install" ? "install" : "delete";
      const res = await managePhpVersion(mode, p.version);
      return NextResponse.json({
        ok: res.exitCode === 0,
        message: res.exitCode === 0 ? `PHP ${p.version}: ação "${mode}" concluída.` : res.stderr.trim() || res.stdout.trim() || "Erro ao gerenciar PHP.",
      });
    } else if (body.action === "pkg-save") {
      if (ctx.effectiveRole === "client") {
        return NextResponse.json({ ok: false, error: "Clientes não podem criar ou editar planos de hospedagem." }, { status: 403 });
      }
      const cleanName = sanitizePackageName(p.name);
      const originalName = p.originalName ? sanitizePackageName(p.originalName) : "";
      let finalName = cleanName;
      if (ctx.effectiveRole === "reseller") {
        const prefix = `${ctx.effective}_`;
        finalName = cleanName.startsWith(prefix) ? cleanName : `${prefix}${cleanName}`.slice(0, 32);
        const checkTarget = originalName || finalName;
        const curOwner = await getPackageOwner(checkTarget);
        if (originalName && curOwner !== ctx.effective) {
          return NextResponse.json({ ok: false, error: "Sem permissão para alterar este plano." }, { status: 403 });
        }
        if (!originalName && curOwner !== "admin" && curOwner !== ctx.effective) {
          return NextResponse.json({ ok: false, error: "Sem permissão para sobrescrever este plano." }, { status: 403 });
        }
      }
      const finalPayload = { ...p, name: finalName, originalName };
      const res = await savePackage(finalPayload);
      if (res.exitCode === 0) {
        const scopeOwner = ctx.effectiveRole === "reseller" ? ctx.effective : "admin";
        if (originalName && originalName !== finalName) {
          await deletePackageOwner(originalName);
          const curDef = await getDefaultPackage(scopeOwner);
          if (curDef === originalName) await setDefaultPackage(scopeOwner, finalName);
        }
        await setPackageOwner(finalName, scopeOwner);
        if (p.setAsDefault === "true") {
          await setDefaultPackage(scopeOwner, finalName);
        }
      }
      return NextResponse.json({
        ok: res.exitCode === 0,
        packageName: finalName,
        message: res.exitCode === 0 ? `Plano ${finalName} salvo com sucesso.` : res.stderr.trim() || "Erro ao salvar plano.",
      });
    } else if (body.action === "pkg-set-default") {
      if (ctx.effectiveRole === "client") {
        return NextResponse.json({ ok: false, error: "Clientes não podem definir plano padrão." }, { status: 403 });
      }
      const pkgName = sanitizePackageName(p.name);
      const scopeOwner = ctx.effectiveRole === "reseller" ? ctx.effective : "admin";
      if (ctx.effectiveRole === "reseller") {
        const pkgOwner = await getPackageOwner(pkgName);
        if (pkgOwner !== ctx.effective) {
          return NextResponse.json({ ok: false, error: "Revendas só podem definir seus próprios planos como padrão." }, { status: 403 });
        }
      }
      await setDefaultPackage(scopeOwner, pkgName);
      await recordAudit({ ctx, action: "pkg-set-default", target: pkgName, detail: `Plano padrão definido para ${scopeOwner}`, ok: true });
      return NextResponse.json({ ok: true, message: `Plano "${pkgName}" definido como padrão!` });
    } else if (body.action === "pkg-delete") {
      if (ctx.effectiveRole === "client") {
        return NextResponse.json({ ok: false, error: "Sem permissão para remover planos." }, { status: 403 });
      }
      const pkgName = safeToken(p.name, "Nome do plano");
      if (ctx.effectiveRole === "reseller") {
        const pkgOwner = await getPackageOwner(pkgName);
        if (pkgOwner !== ctx.effective) {
          return NextResponse.json({ ok: false, error: "Revendas só podem remover os seus próprios planos." }, { status: 403 });
        }
      }
      const res = await deletePackage(pkgName);
      if (res.exitCode === 0) await deletePackageOwner(pkgName);
      return NextResponse.json({ ok: res.exitCode === 0, message: res.exitCode === 0 ? "Plano removido." : res.stderr.includes("IN_USE") ? "Este plano está em uso por um cliente e não pode ser removido." : res.stderr.trim() || "Erro ao remover plano." });
    } else if (body.action === "fw-preset") {
      const res = await applyFirewallPreset(p.preset);
      return NextResponse.json({ ok: res.exitCode === 0, message: res.exitCode === 0 ? `Perfil de firewall "${p.preset}" aplicado!` : res.stderr.trim() || "Erro ao aplicar perfil." });
    } else if (body.action === "antispam-config") {
      const res = await saveAntiSpamConfig(p);
      return NextResponse.json({ ok: res.exitCode === 0, message: res.exitCode === 0 ? "Configurações do Rspamd salvas e aplicadas." : res.stderr.trim() || "Erro ao salvar configurações." });
    } else if (body.action === "clamav-update") {
      const res = await runOnHost("systemctl stop clamav-freshclam 2>/dev/null || true; freshclam --stdout 2>&1; CODE=$?; systemctl enable --now clamav-freshclam clamav-daemon >/dev/null 2>&1 || true; exit $CODE", 120000);
      return NextResponse.json({ ok: res.exitCode === 0, message: res.exitCode === 0 ? "Assinaturas ClamAV atualizadas e serviço ativo!" : (res.stdout || res.stderr).trim().slice(-240) || "Erro ao atualizar ClamAV." });
    } else if (body.action === "clamav-autoupdate") {
      const enabled = p.enabled === "true";
      const res = await runOnHost(enabled ? "systemctl enable --now clamav-freshclam" : "systemctl disable --now clamav-freshclam", 15000);
      return NextResponse.json({ ok: res.exitCode === 0, message: res.exitCode === 0 ? (enabled ? "Auto-atualização do ClamAV ativada." : "Auto-atualização do ClamAV desativada.") : res.stderr.trim() || "Erro ao alterar auto-atualização." });
    } else if (body.action === "antispam-remove") {
      const target = safeToken(p.target, "Alvo");
      const ruleType = p.ruleType === "allow" ? "allow" : "block";
      const listFile = ruleType === "allow" ? "/etc/rspamd/local.d/mhost_whitelist.map" : "/etc/rspamd/local.d/mhost_blacklist.map";
      const rulesFile = "/etc/rspamd/local.d/mhost-rules.json";
      if (fs.existsSync(listFile)) {
        const filtered = fs.readFileSync(listFile, "utf8").split(/\r?\n/).filter((l) => l && l !== target);
        fs.writeFileSync(listFile, filtered.length ? `${filtered.join("\n")}\n` : "", "utf8");
      }
      if (fs.existsSync(rulesFile)) {
        const arr = JSON.parse(fs.readFileSync(rulesFile, "utf8") || "[]") as Array<{ type: string; target: string }>;
        fs.writeFileSync(rulesFile, JSON.stringify(arr.filter((x) => !(x.target === target && x.type === ruleType)), null, 2), "utf8");
      }
      await execFileAsync("systemctl", ["reload", "rspamd"], { timeout: 10000 }).catch(() => {});
      await recordAudit({ ctx, action: body.action, target, detail: "Regra anti-spam removida", ok: true });
      return NextResponse.json({ ok: true, message: "Regra anti-spam removida." });
    } else if (body.action === "antispam-rule") {
      const ruleType = p.ruleType === "allow" ? "allow" : "block";
      const target = safeToken(p.target, "Alvo");
      const listFile = ruleType === "allow" ? "/etc/rspamd/local.d/mhost_whitelist.map" : "/etc/rspamd/local.d/mhost_blacklist.map";
      const rulesFile = "/etc/rspamd/local.d/mhost-rules.json";
      fs.mkdirSync("/etc/rspamd/local.d", { recursive: true });
      const existing = fs.existsSync(listFile) ? fs.readFileSync(listFile, "utf8").split(/\r?\n/).filter(Boolean) : [];
      if (!existing.includes(target)) fs.appendFileSync(listFile, `${target}\n`, "utf8");
      const arr = fs.existsSync(rulesFile)
        ? (JSON.parse(fs.readFileSync(rulesFile, "utf8") || "[]") as Array<{ type: string; target: string; createdAt: string }>)
        : [];
      arr.unshift({ type: ruleType, target, createdAt: new Date().toISOString() });
      fs.writeFileSync(rulesFile, JSON.stringify(arr.slice(0, 200), null, 2), "utf8");
      await execFileAsync("systemctl", ["reload", "rspamd"], { timeout: 10000 }).catch(() => {});
      await recordAudit({ ctx, action: body.action, target, detail: `Regra anti-spam (${ruleType}) salva`, ok: true });
      return NextResponse.json({ ok: true, message: "Regra anti-spam salva." });
    } else {
      return NextResponse.json({ ok: false, error: "Ação desconhecida" }, { status: 400 });
    }

    const res = await runOnHost(cmd, 30000);
    if (res.exitCode === 0 && (body.action === "create-site" || body.action === "create-mail") && p.owner && p.domain) {
      const safeO = safeToken(p.owner, "Cliente");
      const safeD = safeToken(p.domain, "Domínio");
      const modeFile = `/home/${safeO}/conf/mail/${safeD}/.mhost-webmail-mode`;
      if (!fs.existsSync(modeFile)) {
        await setDomainWebmailMode(safeO, safeD, "mhost").catch(() => {});
      }
    }
    const target = p.domain || p.username || p.owner || p.name || p.preset || p.ip || p.service || "-";
    await recordAudit({
      ctx,
      action: body.action,
      target,
      detail: res.exitCode === 0 ? "Executado com sucesso" : (res.stderr || res.stdout).trim().slice(0, 140),
      ok: res.exitCode === 0,
    });
    let errMsg = res.stderr.trim() || res.stdout.trim() || "Erro ao executar ação.";
    if (res.exitCode !== 0 && body.action === "enable-ssl") {
      if (/DNS record for .+ doesn'?t exist|validation status 400|No valid IP|NXDOMAIN/i.test(errMsg)) {
        errMsg = `Não foi possível emitir o SSL Let's Encrypt para ${p.domain || "este domínio"}: o registro DNS (tipo A) ainda não existe ou não aponta para este servidor. Aponte o domínio para o IP público do servidor, aguarde a propagação do DNS e tente novamente.`;
      }
    }
    return NextResponse.json({
      ok: res.exitCode === 0,
      message: res.exitCode === 0 ? "Ação executada com sucesso." : errMsg,
    });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro" }, { status: 400 });
  }
}
