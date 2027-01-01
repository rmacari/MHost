import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import type { DatabaseItem, MailItem, MigratedAccountItem, MigratedPlanItem, SiteItem, SourceKind } from "@/lib/adapters/types";
import { getSessionContext } from "@/lib/auth";
import { isSubdomain, rootApex } from "@/lib/domain-verify";
import { getDecryptedMigrationSecret } from "@/lib/migrator-profiles";
import { safeToken } from "@/lib/panel/local-hestia";
import { ensureMigrationPublicKey } from "@/lib/panel/migrator-key";
import { savePackage } from "@/lib/panel/server-actions";
import { registerPanelAccount, setPackageOwner } from "@/lib/rbac";

function jobDir() {
  const dir = path.join(process.cwd(), "data", "migrations");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function isSafeDocroot(p: string): boolean {
  if (!p || p.includes("..") || !/^[a-zA-Z0-9/._-]+$/.test(p)) return false;
  return ["/var/www/", "/home/", "/www/wwwroot/", "/srv/", "/opt/"].some((pref) => p.startsWith(pref));
}

function safeEmail(raw: string | undefined, user: string, fallbackDomain?: string): string {
  const candidate = (raw || "").trim();
  if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(candidate)) {
    return safeToken(candidate, "E-mail");
  }
  const dom = (fallbackDomain || "").trim();
  const domainPart = /^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(dom) ? dom : "mhost.local";
  return safeToken(`${user}@${domainPart}`, "E-mail");
}

function resolveMaildirSource(sourceType: SourceKind | undefined, owner: string, domain: string, local: string): string {
  if (sourceType === "plesk") return `/var/qmail/mailnames/${domain}/${local}/Maildir/`;
  if (sourceType === "cpanel") return `/home/${owner}/mail/${domain}/${local}/`;
  if (sourceType === "directadmin") return `/home/${owner}/imap/${domain}/${local}/Maildir/`;
  if (sourceType === "cyberpanel") return `/home/vmail/${domain}/${local}/Maildir/`;
  if (sourceType === "linux_panel") return `/home/${owner}/mail/${domain}/${local}/`;
  return `/var/vmail/${domain}/${local}/`;
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });

  const jobId = safeToken(new URL(req.url).searchParams.get("jobId") || "", "Job ID");
  const statusFile = path.join(jobDir(), `${jobId}.json`);
  const logFile = path.join(jobDir(), `${jobId}.log`);

  if (!fs.existsSync(statusFile)) {
    return NextResponse.json({ error: "Migração não encontrada." }, { status: 404 });
  }

  const status = JSON.parse(fs.readFileSync(statusFile, "utf8"));
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").slice(-8000) : "";
  return NextResponse.json({ ...status, log });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });

  const body = (await req.json()) as {
    host: string;
    port?: number;
    sshUser?: string;
    sourceType?: SourceKind;
    mode?: "reseller-per-site" | "preserve" | "single";
    targetUser: string;
    resellerUser?: string;
    resellerPlan?: string;
    includePlans?: boolean;
    targetPlan?: string;
    includeAccounts?: boolean;
    includeFiles?: boolean;
    includeDbs?: boolean;
    includeMails?: boolean;
    includeAntiSpam?: boolean;
    plans?: MigratedPlanItem[];
    accounts?: MigratedAccountItem[];
    domains: SiteItem[];
    databases: DatabaseItem[];
    mails: MailItem[];
  };

  try {
    const host = safeToken(body.host, "Host");
    const sshUser = safeToken(body.sshUser || "root", "Usuário SSH");
    const sshPort = Number(body.port || 22);
    const defaultTargetUser = safeToken(body.targetUser, "Cliente destino");
    const isResellerPerSite = body.mode === "reseller-per-site";
    const preserve = body.mode === "preserve";
    const resellerUser = isResellerPerSite
      ? safeToken((body.resellerUser || defaultTargetUser).trim(), "Revenda")
      : "";
    const resellerPlan = isResellerPerSite && body.resellerPlan?.trim()
      ? safeToken(body.resellerPlan.trim(), "Plano da Revenda")
      : "default";
    const { privateKeyPath: defaultKeyPath } = await ensureMigrationPublicKey();
    const customKeyPath = path.join(process.cwd(), "data", "mhost_custom_key");
    if (!fs.existsSync(customKeyPath)) {
      const saved = await getDecryptedMigrationSecret(ctx.actor);
      if (saved && saved.authMode === "key" && saved.secret.trim()) {
        fs.writeFileSync(customKeyPath, saved.secret.replace(/\r/g, "").trim() + "\n", { mode: 0o600 });
        try { fs.chmodSync(customKeyPath, 0o600); } catch { /* ignore */ }
      }
    }
    const privateKeyPath = fs.existsSync(customKeyPath) ? customKeyPath : defaultKeyPath;

    const jobId = `mig-${Date.now()}`;
    const dir = jobDir();
    const statusFile = path.join(dir, `${jobId}.json`);
    const logFile = path.join(dir, `${jobId}.log`);
    const scriptFile = path.join(dir, `${jobId}.sh`);

    const sshOpt = `-i '${privateKeyPath}' -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=accept-new`;
    const lines: string[] = [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      'export PATH="$PATH:/usr/local/hestia/bin"',
      `update_status() { printf '{"jobId":"%s","state":"%s","percent":%s,"step":"%s"}\n' "${jobId}" "$1" "$2" "$3" > "${statusFile}"; }`,
      'trap \'RC=$?; echo ">>> [ERRO] Falha (código $RC) na linha $LINENO: $BASH_COMMAND"; update_status "failed" 100 "Erro durante a migração (código $RC — veja o log)"\' ERR',
      'update_status "running" 8 "Preparando planos, revendas e clientes..."',
    ];

    const overridePlan = body.targetPlan?.trim() ? safeToken(body.targetPlan.trim(), "Plano padrão") : "";
    if (preserve && !overridePlan && body.includePlans !== false && (body.plans ?? []).length > 0) {
      for (const pl of body.plans ?? []) {
        const pName = safeToken(pl.safeName || pl.name, "Plano");
        if (pName === "default" || pName === "system") continue;
        await savePackage({
          name: pName,
          webDomains: pl.webDomains || "unlimited",
          mailDomains: pl.mailDomains || "unlimited",
          databases: pl.databases || "unlimited",
          diskQuotaMb: pl.diskQuotaMb || "unlimited",
          bandwidthMb: pl.bandwidthMb || "unlimited",
        });
        await setPackageOwner(pName, pl.ownerReseller ? safeToken(pl.ownerReseller, "Revenda") : "admin");
        lines.push(`echo ">>> Plano recriado/verificado: ${pName} (Disco: ${pl.diskQuotaMb} MB)"`);
      }
    }

    const accountPasswords = new Map<string, string>();
    // Map each root apex (and all its subdomains) to the exact original sysUser (mirror) or clean apex slug
    const clientByDomain = new Map<string, string>();
    if (isResellerPerSite) {
      const reserved = new Set<string>(["root", "admin", "mhostadmin", resellerUser.toLowerCase()]);
      const used = new Set<string>(reserved);
      const clientByApex = new Map<string, string>();
      const stripTld = (d: string) =>
        d.toLowerCase().replace(/\.(com|net|org|tur|adv|ind|gov|edu)\.br$/, "").replace(/\.(com|net|org|io|br|host|app|dev)$/, "");

      // First pass: prefer exact original sysUser from root domains (or first domain in each apex group)
      for (const s of body.domains ?? []) {
        const apex = rootApex(s.domain);
        const rawSys = (s.sysUser || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 28);
        if (rawSys && !reserved.has(rawSys) && /^[a-z]/.test(rawSys)) {
          if (!clientByApex.has(apex) || s.domain.toLowerCase() === apex) {
            clientByApex.set(apex, rawSys);
            used.add(rawSys);
          }
        }
      }
      // Second pass: derive clean slug per apex only for groups without a source sysUser
      for (const s of body.domains ?? []) {
        const apex = rootApex(s.domain);
        let chosen = clientByApex.get(apex);
        if (!chosen) {
          let base = stripTld(apex).replace(/[^a-z0-9]/g, "");
          if (!base || /^\d/.test(base)) base = `c${base || "site"}`;
          base = base.slice(0, 20);
          let candidate = base;
          let idx = 2;
          while (used.has(candidate)) {
            candidate = `${base.slice(0, 18)}${idx++}`;
          }
          used.add(candidate);
          clientByApex.set(apex, candidate);
          chosen = candidate;
        }
        clientByDomain.set(s.domain, chosen);
      }

      if (resellerUser !== "mhostadmin" && resellerUser !== "admin" && resellerUser !== "root") {
        const resPwd = crypto.randomBytes(12).toString("base64url").slice(0, 14);
        const firstDom = (body.domains ?? [])[0]?.domain;
        const resEmail = safeEmail(undefined, resellerUser, firstDom);
        accountPasswords.set(resellerUser, resPwd);
        await registerPanelAccount({ username: resellerUser, password: resPwd, role: "reseller", resellerOwner: null });
        lines.push(
          `echo ">>> Criando/verificando Revenda: ${resellerUser} (Plano: ${resellerPlan})"`,
          `RES_PLAN='${resellerPlan}'; v-list-user-packages plain | awk '{print $1}' | grep -qx "$RES_PLAN" || RES_PLAN="default"`,
          `v-list-user '${resellerUser}' >/dev/null 2>&1 || v-add-user '${resellerUser}' '${resPwd}' '${resEmail}' "$RES_PLAN"`,
          `v-change-user-package '${resellerUser}' "$RES_PLAN" 2>/dev/null || true`,
        );
      }
    }

    const domCountByUser = new Map<string, number>();
    for (const s of body.domains ?? []) {
      const owner = isResellerPerSite
        ? (clientByDomain.get(s.domain) || defaultTargetUser)
        : preserve && s.accountUser && s.accountUser !== "admin" && s.accountUser !== "root"
          ? safeToken(s.accountUser, "Cliente")
          : defaultTargetUser;
      domCountByUser.set(owner, (domCountByUser.get(owner) ?? 0) + 1);
    }

    if (preserve && body.includeAccounts !== false && (body.accounts ?? []).length > 0) {
      const sorted = [...(body.accounts ?? [])].sort((a, b) => (a.role === "reseller" ? -1 : b.role === "reseller" ? 1 : 0));
      for (const acc of sorted) {
        const u = safeToken(acc.username, "Conta");
        if (u === "mhostadmin" || u === "admin" || u === "root") continue;
        const plan = overridePlan || safeToken(acc.planName || "default", "Plano");
        const firstAccDom = (body.domains ?? []).find((d) => d.accountUser === u)?.domain;
        const email = safeEmail(acc.email, u, firstAccDom);
        const pwd = crypto.randomBytes(12).toString("base64url").slice(0, 14);
        const resellerOwner = acc.resellerOwner ? safeToken(acc.resellerOwner, "Revenda") : null;
        const resolvedRole: "reseller" | "client" =
          acc.role === "reseller" || (!resellerOwner && (domCountByUser.get(u) ?? 0) > 1)
            ? "reseller"
            : "client";
        accountPasswords.set(u, pwd);
        await registerPanelAccount({
          username: u,
          password: pwd,
          role: resolvedRole,
          resellerOwner,
        });
        lines.push(
          `echo ">>> Criando/verificando ${resolvedRole === "reseller" ? "Revenda" : "Cliente"}: ${u} (Plano: ${plan})"`,
          `EFF_PLAN='${plan}'; v-list-user-packages plain | awk '{print $1}' | grep -qx "$EFF_PLAN" || EFF_PLAN="default"`,
          `v-list-user '${u}' >/dev/null 2>&1 || v-add-user '${u}' '${pwd}' '${email}' "$EFF_PLAN"`,
          `v-change-user-package '${u}' "$EFF_PLAN" 2>/dev/null || true`,
        );
      }
    }

    const ownerForDomain = (dom: string): string => {
      if (isResellerPerSite) return clientByDomain.get(dom) || defaultTargetUser;
      if (!preserve) return defaultTargetUser;
      const found = (body.domains ?? []).find((s) => s.domain === dom);
      if (found?.accountUser && found.accountUser !== "admin" && found.accountUser !== "root") {
        return safeToken(found.accountUser, "Cliente");
      }
      return defaultTargetUser;
    };

    // Auto-install missing Multi-PHP versions required by migrated domains (only safe X.Y versions)
    const neededPhpVersions = [
      ...new Set(
        (body.domains ?? [])
          .map((s) => safeToken(s.phpVersion || "8.3", "PHP"))
          .filter((v) => /^(7\.4|8\.[0-5])$/.test(v)),
      ),
    ];
    if (neededPhpVersions.length > 0) {
      lines.push('update_status "running" 25 "Verificando versões Multi-PHP necessárias..."');
      for (const ver of neededPhpVersions) {
        const tpl = `PHP-${ver.replace(".", "_")}`;
        lines.push(
          `if [ ! -f "/usr/local/hestia/data/templates/web/php-fpm/${tpl}.tpl" ]; then ` +
            `echo ">>> Instalando PHP ${ver} (Multi-PHP) no MHost..."; ` +
            `v-add-web-php '${ver}' 2>&1 || echo ">>> Aviso: PHP ${ver} indisponível neste servidor — domínios usarão PHP padrão."; ` +
            `fi`,
        );
      }
    }

    const ensuredUsers = new Set<string>();
    const deferredUserPlans = new Map<string, string>();
    const domList = body.domains ?? [];
    const deferredDocroots: Array<{ domain: string; parentDomain: string; subPath: string }> = [];
    for (let domIdx = 0; domIdx < domList.length; domIdx++) {
      const s = domList[domIdx];
      const domPct = Math.min(60, 25 + Math.round(((domIdx + 1) / Math.max(1, domList.length)) * 35));
      const dom = safeToken(s.domain, "Domínio");
      const targetUser = ownerForDomain(dom);
      const safePhp = safeToken(s.phpVersion || "8.3", "PHP");
      const php = safePhp.replace(".", "_");
      if (!ensuredUsers.has(targetUser)) {
        ensuredUsers.add(targetUser);
        const autoPlan = overridePlan || safeToken(s.planName || "default", "Plano");
        if (!accountPasswords.has(targetUser) && targetUser !== "mhostadmin") {
          const pwd = crypto.randomBytes(12).toString("base64url").slice(0, 14);
          const autoEmail = safeEmail(undefined, targetUser, dom);
          const autoRole: "reseller" | "client" = !isResellerPerSite && (domCountByUser.get(targetUser) ?? 0) > 1 ? "reseller" : "client";
          const autoReseller = isResellerPerSite ? resellerUser : null;
          deferredUserPlans.set(targetUser, autoPlan);
          await registerPanelAccount({ username: targetUser, password: pwd, role: autoRole, resellerOwner: autoReseller });
          lines.push(
            `echo ">>> Criando/verificando ${autoRole === "reseller" ? "Revenda" : "Cliente"}: ${targetUser}${autoReseller ? ` (Revenda: ${autoReseller})` : ""} · Plano final: ${autoPlan}"`,
            `v-list-user '${targetUser}' >/dev/null 2>&1 || v-add-user '${targetUser}' '${pwd}' '${autoEmail}' 'default'`,
            `v-change-user-package '${targetUser}' 'default' 2>/dev/null || true`,
          );
        }
      }
      const domApex = rootApex(dom);
      lines.push(
        `EXIST_OWNER="$(v-search-domain-owner '${dom}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
        `if [ -z "$EXIST_OWNER" ] && [ '${domApex}' != '${dom}' ]; then APEX_OWNER="$(v-search-domain-owner '${domApex}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"; else APEX_OWNER=""; fi`,
        `if [ -n "$EXIST_OWNER" ]; then EFF_OWNER="$EXIST_OWNER"; echo ">>> Domínio ${dom} já existe em $EFF_OWNER — sincronizando (PHP ${safePhp})..."; else EFF_OWNER="\${APEX_OWNER:-${targetUser}}"; echo ">>> Criando domínio ${dom} em $EFF_OWNER (PHP ${safePhp})"; v-add-web-domain "$EFF_OWNER" '${dom}'; fi`,
        ...(isSubdomain(dom) ? [`v-delete-web-domain-alias "$EFF_OWNER" '${dom}' 'www.${dom}' >/dev/null 2>&1 || true`] : []),
        `if [ -f "/usr/local/hestia/data/templates/web/php-fpm/PHP-${php}.tpl" ]; then v-change-web-domain-backend-tpl "$EFF_OWNER" '${dom}' 'PHP-${php}' >/dev/null 2>&1 || true; else echo ">>> Aviso: template PHP-${php} indisponível; mantendo PHP padrão em ${dom}"; fi`
      );
      if (body.includeFiles !== false && s.docroot && isSafeDocroot(s.docroot)) {
        const crossMatch = s.docroot.match(/^\/var\/www\/vhosts\/([^/]+)\/(?:httpdocs|public_html)\/(.+?)\/?$/);
        const crossParent = crossMatch ? crossMatch[1].toLowerCase() : "";
        const crossSub = crossMatch ? crossMatch[2].replace(/^\/+|\/+$/g, "") : "";
        if (
          crossParent &&
          crossParent !== dom.toLowerCase() &&
          crossSub &&
          !crossSub.includes("..") &&
          /^[a-zA-Z0-9._/-]+$/.test(crossSub)
        ) {
          deferredDocroots.push({
            domain: dom,
            parentDomain: safeToken(crossParent, "Domínio pai"),
            subPath: crossSub,
          });
          lines.push(
            `echo ">>> Document Root em subpasta detectado (${dom} -> ${crossParent}/${crossSub}) — será vinculado após criar os domínios..."`,
          );
        } else {
        const endsWithPublic = /\/public\/?$/.test(s.docroot);
        const parentDocroot = endsWithPublic ? s.docroot.replace(/\/public\/?$/, "") : "";
        lines.push(
          `update_status "running" ${domPct} "Sincronizando arquivos de ${dom} (${domIdx + 1}/${domList.length})..."`,
          ...(endsWithPublic && parentDocroot
            ? [
                `SRC_DOC='${s.docroot}'; if ssh ${sshOpt} '${sshUser}@${host}' "test -f '${parentDocroot}/artisan'" 2>/dev/null; then SRC_DOC='${parentDocroot}'; echo ">>> Laravel detectado na origem (${dom}) — sincronizando raiz completa do projeto..."; fi`,
              ]
            : [`SRC_DOC='${s.docroot}'`]),
          `( set +e +o pipefail; START_SZ="$(du -sh "/home/$EFF_OWNER/web/${dom}/public_html" 2>/dev/null | awk '{print $1}' || true)"; rsync -rltz --exclude='.mhost-503.html' --no-owner --no-group --no-perms --omit-dir-times --ignore-errors -e "ssh ${sshOpt}" "${sshUser}@${host}:$SRC_DOC/" "/home/$EFF_OWNER/web/${dom}/public_html/" & RSYNC_PID=$!; T0=$(date +%s); LAST_SZ="$START_SZ"; while kill -0 "$RSYNC_PID" 2>/dev/null; do sleep 10; kill -0 "$RSYNC_PID" 2>/dev/null || break; SZ="$(du -sh "/home/$EFF_OWNER/web/${dom}/public_html" 2>/dev/null | awk '{print $1}' || true)"; EL=$(( $(date +%s) - T0 )); if [ -n "$SZ" ] && [ "$SZ" != "$LAST_SZ" ]; then echo "    ... ${dom}: $SZ em disco ($((EL/60))m $((EL%60))s)"; LAST_SZ="$SZ"; fi; done; wait "$RSYNC_PID"; RC=$?; if [ "$RC" -ne 0 ]; then echo ">>> Aviso: rsync de ${dom} encerrou com código $RC (arquivo temporário/permissão na origem) — continuando migração..."; fi; exit 0 )`,
          `rm -f "/home/$EFF_OWNER/web/${dom}/public_html/.mhost-503.html" 2>/dev/null || true`,
          `if [ -f "/home/$EFF_OWNER/web/${dom}/public_html/.htaccess" ] && grep -q "BEGIN MHOST-FREEZE-503" "/home/$EFF_OWNER/web/${dom}/public_html/.htaccess" 2>/dev/null; then sed -i '/# BEGIN MHOST-FREEZE-503/,/# END MHOST-FREEZE-503/d' "/home/$EFF_OWNER/web/${dom}/public_html/.htaccess"; fi`,
          `chown -R "$EFF_OWNER:$EFF_OWNER" "/home/$EFF_OWNER/web/${dom}/public_html" 2>/dev/null || true`,
          `chown "$EFF_OWNER:www-data" "/home/$EFF_OWNER/web/${dom}/public_html" 2>/dev/null || true`,
          `chmod 0751 "/home/$EFF_OWNER/web/${dom}/public_html" 2>/dev/null || true`,
          `find "/home/$EFF_OWNER/web/${dom}/public_html" -mindepth 1 -type d -exec chmod 0755 {} + 2>/dev/null || true`,
          `find "/home/$EFF_OWNER/web/${dom}/public_html" -type f ! -name '.env' -exec chmod 0644 {} + 2>/dev/null || true`,
          `if [ -f "/home/$EFF_OWNER/web/${dom}/public_html/index.html" ] && grep -qiE "working on it|MHOST-DEFAULT-SKELETON" "/home/$EFF_OWNER/web/${dom}/public_html/index.html" 2>/dev/null; then rm -f "/home/$EFF_OWNER/web/${dom}/public_html/index.html"; fi`,
          // Auto-detect & configure WordPress, Laravel, Node.js (PM2), and Docker apps
          `( set +e; WEB_DIR="/home/$EFF_OWNER/web/${dom}/public_html"; ` +
            `if [ -f "$WEB_DIR/wp-config.php" ]; then ` +
            `  echo ">>> WordPress detectado em ${dom} — ajustando caminhos legados, permissões e extensões PHP ${safePhp}..."; ` +
            `  for CFG in "$WEB_DIR/.user.ini" "$WEB_DIR/.htaccess" "$WEB_DIR/wordfence-waf.php" "$WEB_DIR/wp-config.php"; do ` +
            `    if [ -f "$CFG" ] && [ -n "$SRC_DOC" ] && grep -qF "$SRC_DOC" "$CFG" 2>/dev/null; then ` +
            `      sed -i "s|$SRC_DOC|$WEB_DIR|g" "$CFG" 2>/dev/null || true; ` +
            `      echo "    ... caminho legado atualizado em $(basename "$CFG")"; ` +
            `    fi; ` +
            `  done; ` +
            `  for WPD in "$WEB_DIR/wp-content/uploads" "$WEB_DIR/wp-content/cache" "$WEB_DIR/wp-content/upgrade"; do [ -d "$WPD" ] && chmod -R 775 "$WPD" 2>/dev/null || true; done; ` +
            `  WP_PKGS=""; for EXT in imagick gd intl zip xml mbstring curl mysql exif soap; do P="php${safePhp}-$EXT"; dpkg -s "$P" >/dev/null 2>&1 || { apt-cache show "$P" >/dev/null 2>&1 && WP_PKGS="$WP_PKGS $P"; }; done; ` +
            `  if [ -n "$WP_PKGS" ]; then DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y -qq $WP_PKGS >/dev/null 2>&1 && systemctl reload "php${safePhp}-fpm" >/dev/null 2>&1 || true; fi; ` +
            `  if ! command -v wp >/dev/null 2>&1; then curl -fsSL https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar -o /usr/local/bin/wp 2>/dev/null && chmod +x /usr/local/bin/wp || true; fi; ` +
            `fi; ` +
            `if [ -f "$WEB_DIR/artisan" ] && [ -f "$WEB_DIR/public/index.php" ]; then ` +
            `  echo ">>> Laravel detectado em ${dom} — configurando docroot /public, open_basedir, permissões e extensões PHP ${safePhp}..."; ` +
            `  v-change-web-domain-docroot "$EFF_OWNER" '${dom}' '${dom}' 'public' >/dev/null 2>&1 || true; ` +
            `  [ -f "$WEB_DIR/public/.htaccess" ] && [ -f "$WEB_DIR/.htaccess" ] && rm -f "$WEB_DIR/.htaccess"; ` +
            `  TPL_DIR="/usr/local/hestia/data/templates/web/php-fpm"; ` +
            `  if [ -f "$TPL_DIR/PHP-${php}.tpl" ]; then sed 's|:/home/%user%/web/%domain%/public_html:|:/home/%user%/web/%domain%:|g' "$TPL_DIR/PHP-${php}.tpl" > "$TPL_DIR/PHP-${php}-laravel.tpl"; v-change-web-domain-backend-tpl "$EFF_OWNER" '${dom}' "PHP-${php}-laravel" >/dev/null 2>&1 || true; v-rebuild-web-domain "$EFF_OWNER" '${dom}' yes >/dev/null 2>&1 || true; fi; ` +
            `  rm -f "$WEB_DIR/bootstrap/cache/"*.php 2>/dev/null || true; ` +
            `  chmod -R 775 "$WEB_DIR/storage" "$WEB_DIR/bootstrap/cache" 2>/dev/null || true; ` +
            `  LV_PKGS=""; for EXT in mbstring xml bcmath intl zip curl mysql gd; do P="php${safePhp}-$EXT"; dpkg -s "$P" >/dev/null 2>&1 || { apt-cache show "$P" >/dev/null 2>&1 && LV_PKGS="$LV_PKGS $P"; }; done; ` +
            `  if [ -n "$LV_PKGS" ]; then DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y -qq $LV_PKGS >/dev/null 2>&1 && systemctl reload "php${safePhp}-fpm" >/dev/null 2>&1 || true; fi; ` +
            `fi; ` +
            `if [ -f "$WEB_DIR/package.json" ] && [ ! -f "$WEB_DIR/artisan" ] && [ ! -f "$WEB_DIR/wp-config.php" ]; then ` +
            `  echo ">>> App Node.js detectado em ${dom} — garantindo PM2 instalado..."; ` +
            `  command -v pm2 >/dev/null 2>&1 || npm install -g pm2 >/dev/null 2>&1 || true; ` +
            `fi; ` +
            `if [ -f "$WEB_DIR/docker-compose.yml" ] || [ -f "$WEB_DIR/compose.yaml" ]; then ` +
            `  echo ">>> Stack Docker detectado em ${dom} — garantindo Docker Engine instalado..."; ` +
            `  if ! command -v docker >/dev/null 2>&1; then DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y -qq docker.io docker-compose-v2 >/dev/null 2>&1 || true; systemctl enable --now docker >/dev/null 2>&1 || true; fi; ` +
            `fi; exit 0 )`
        );
        }
      }
      lines.push(
        `echo ">>> Verificando certificado SSL de ${dom} na origem..."`,
        `( umask 077; SSL_TMP="/tmp/mhost-ssl-${dom}-$$"; mkdir -p "$SSL_TMP"; trap 'rm -rf "$SSL_TMP"' EXIT; ` +
          `ssh ${sshOpt} '${sshUser}@${host}' "CERT=\\$(grep -m1 -E 'ssl_certificate[[:space:]]' /var/www/vhosts/system/${dom}/conf/nginx.conf /var/www/vhosts/system/${dom}/conf/httpd.conf 2>/dev/null | head -n1 | awk '{print \\$2}' | tr -d '\\\";'); [ -n \\"\\$CERT\\" ] && [ -f \\"\\$CERT\\" ] && cat \\"\\$CERT\\" || true" > "$SSL_TMP/bundle.pem"; ` +
          `if [ -s "$SSL_TMP/bundle.pem" ] && grep -q "BEGIN .*PRIVATE KEY" "$SSL_TMP/bundle.pem" && grep -q "BEGIN CERTIFICATE" "$SSL_TMP/bundle.pem"; then ` +
          `node -e 'const fs=require("fs"),p=process.argv[1],d=process.argv[2],raw=fs.readFileSync(p+"/bundle.pem","utf8");` +
          `const key=raw.match(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----/);` +
          `const certs=raw.match(/-----BEGIN CERTIFICATE-----[\\s\\S]*?-----END CERTIFICATE-----/g)||[];` +
          `if(key&&certs.length>0){fs.writeFileSync(p+"/"+d+".key",key[0]+"\\n");fs.writeFileSync(p+"/"+d+".crt",certs[0]+"\\n");if(certs.length>1)fs.writeFileSync(p+"/"+d+".ca",certs.slice(1).join("\\n")+"\\n");}' "$SSL_TMP" '${dom}'; ` +
          `if [ -s "$SSL_TMP/${dom}.key" ] && [ -s "$SSL_TMP/${dom}.crt" ] && openssl x509 -in "$SSL_TMP/${dom}.crt" -noout -checkend 0 >/dev/null 2>&1; then ` +
          `v-delete-web-domain-ssl "$EFF_OWNER" '${dom}' 2>/dev/null || true; ` +
          `v-add-web-domain-ssl "$EFF_OWNER" '${dom}' "$SSL_TMP" && echo ">>> Certificado SSL de ${dom} transferido e ativado!" || echo ">>> Aviso: falha ao instalar SSL de ${dom}"; ` +
          `fi; fi; ` +
          `if [ ! -s "/home/$EFF_OWNER/conf/web/${dom}/ssl/${dom}.crt" ]; then ` +
          `  openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout "$SSL_TMP/${dom}.key" -out "$SSL_TMP/${dom}.crt" -subj "/CN=${dom}" >/dev/null 2>&1 && ` +
          `  v-add-web-domain-ssl "$EFF_OWNER" '${dom}' "$SSL_TMP" >/dev/null 2>&1 && echo ">>> SSL autoassinado temporário ativado em ${dom} (pronto para preview HTTPS e Cloudflare Full SSL)" || true; ` +
          `fi ) || true`
      );
    }

    if (deferredDocroots.length > 0) {
      lines.push('echo ">>> Aplicando Document Roots em subpasta de outro domínio da conta..."');
      for (const dr of deferredDocroots) {
        lines.push(
          `DR_OWNER="$(v-search-domain-owner '${dr.domain}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
          `PAR_OWNER="$(v-search-domain-owner '${dr.parentDomain}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
          `if [ -n "$DR_OWNER" ] && [ "$DR_OWNER" = "$PAR_OWNER" ]; then v-change-web-domain-docroot "$DR_OWNER" '${dr.domain}' '${dr.parentDomain}' '${dr.subPath}' >/dev/null 2>&1 && printf '<Directory /home/%s/web/%s/public_html>\\n    AllowOverride All\\n</Directory>\\n' "$DR_OWNER" '${dr.parentDomain}' | tee "/home/$DR_OWNER/conf/web/${dr.domain}/apache2.conf_parent_allow" "/home/$DR_OWNER/conf/web/${dr.domain}/apache2.ssl.conf_parent_allow" >/dev/null && apache2ctl configtest >/dev/null 2>&1 && systemctl reload apache2 >/dev/null 2>&1 && echo ">>> Document Root aplicado: ${dr.domain} -> ${dr.parentDomain}/${dr.subPath}" || echo ">>> Aviso: falha ao aplicar docroot ${dr.domain} -> ${dr.parentDomain}/${dr.subPath}"; fi`,
        );
      }
    }

    if (body.includeDbs !== false && (body.databases ?? []).length > 0) {
      lines.push(
        'update_status "running" 65 "Migrando bancos MariaDB (preservando nomes, usuários e senhas)..."',
        'DB_CLI="$(command -v mariadb || command -v mysql)"',
      );
      for (const d of body.databases) {
        const targetUser = ownerForDomain(d.domain);
        const dbName = safeToken(d.name, "Banco");
        lines.push(
          `echo ">>> Importando banco ${dbName} (nome, usuário e senha preservados) -> dono ${targetUser}"`,
          `"$DB_CLI" -e "CREATE DATABASE IF NOT EXISTS \\\`${dbName}\\\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;" 2>/dev/null || true`,
          `ORIG_DBUSER="${dbName}"`,
          `DB_GRANTS_SQL="$(ssh ${sshOpt} '${sshUser}@${host}' bash -s -- '${dbName}' <<'MHOST_DBGRANTS_EOF' 2>/dev/null || true\n` +
            `DBN="$1"\n` +
            `mysql -N -B -e "SELECT DISTINCT User, Host FROM mysql.db WHERE (Db='$DBN' OR REPLACE(Db, CHAR(92), '')='$DBN') AND User NOT IN ('root','admin','mariadb.sys','mysql.sys','mysql.session','debian-sys-maint','pma','roundcube','phpmyadmin','apsc','horde','')" 2>/dev/null | while read -r U H; do\n` +
            `  echo "$U" | grep -Eq '^[a-zA-Z0-9._-]+$' || continue\n` +
            `  echo "$H" | grep -Eq '^[a-zA-Z0-9.%_:-]+$' || continue\n` +
            `  CU="$(mysql -N -B -r -e "SHOW CREATE USER '$U'@'$H'" 2>/dev/null | sed -E 's/^CREATE USER /CREATE USER IF NOT EXISTS /; s/ PASSWORD EXPIRE DEFAULT//g; s/ FAILED_LOGIN_ATTEMPTS [0-9]+//g; s/ PASSWORD_LOCK_TIME [0-9]+//g; s/$/;/' || true)"\n` +
            `  GR="$(mysql -N -B -r -e "SHOW GRANTS FOR '$U'@'$H'" 2>/dev/null | sed 's/$/;/' || true)"\n` +
            `  [ -n "$CU" ] && printf '%s\\n' "$CU"\n` +
            `  [ -n "$GR" ] && printf '%s\\n' "$GR"\n` +
            `  if [ "$H" = "%" ] && [ -n "$CU" ]; then\n` +
            `    printf '%s\\n' "$CU" | sed -E "s/@['\`]%['\`]/@'localhost'/g"\n` +
            `    printf '%s\\n' "$GR" | sed -E "s/@['\`]%['\`]/@'localhost'/g"\n` +
            `    printf '%s\\n' "$CU" | sed -E "s/@['\`]%['\`]/@'127.0.0.1'/g"\n` +
            `    printf '%s\\n' "$GR" | sed -E "s/@['\`]%['\`]/@'127.0.0.1'/g"\n` +
            `  fi\n` +
            `done\n` +
            `MHOST_DBGRANTS_EOF\n` +
            `)"`,
          `if [ -n "$DB_GRANTS_SQL" ]; then printf '%s\\nFLUSH PRIVILEGES;\\n' "$DB_GRANTS_SQL" | "$DB_CLI" --force 2>/dev/null || true; FIRST_U="$(printf '%s\\n' "$DB_GRANTS_SQL" | grep -m1 -oE "CREATE USER IF NOT EXISTS '[^']+'" | sed -E "s/.*'([^']+)'/\\1/" || true)"; [ -n "$FIRST_U" ] && ORIG_DBUSER="$FIRST_U"; fi`,
          `ssh ${sshOpt} '${sshUser}@${host}' "mysqldump --single-transaction --routines --triggers '${dbName}'" | ` +
            `sed -E 's/\\/\\*!50017 DEFINER=[^*]+\\*\\///g; s/DEFINER=\`[^\`]+\`@\`[^\`]+\`//g' | ` +
            `"$DB_CLI" --force '${dbName}' || echo ">>> Aviso: falha parcial ao importar ${dbName} (continuando migração...)"`,
          `DB_CONF="/usr/local/hestia/data/users/${targetUser}/db.conf"; touch "$DB_CONF"; ` +
            `if ! grep -q "^DB='${dbName}' " "$DB_CONF" 2>/dev/null; then ` +
            `echo "DB='${dbName}' DBUSER='$ORIG_DBUSER' MD5='' HOST='localhost' TYPE='mysql' CHARSET='utf8mb4' U_DISK='0' SUSPENDED='no' TIME='$(date +%H:%M:%S)' DATE='$(date +%Y-%m-%d)'" >> "$DB_CONF"; ` +
            `DB_CNT="$(grep -c "^DB=" "$DB_CONF" 2>/dev/null || echo 0)"; ` +
            `sed -i "s/^U_DATABASES=.*/U_DATABASES='$DB_CNT'/" "/usr/local/hestia/data/users/${targetUser}/user.conf" 2>/dev/null || true; ` +
            `fi`
        );
      }
    }

    if (body.includeMails !== false && (body.mails ?? []).length > 0) {
      lines.push('update_status "running" 85 "Migrando contas de e-mail..."');
      const mailDoms = [...new Set(body.mails.map((m) => safeToken(m.domain, "Domínio mail")))];
      for (const md of mailDoms) {
        const targetUser = ownerForDomain(md);
        lines.push(
          `MAIL_OWNER="$(v-search-domain-owner '${md}' mail 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
          `[ -z "$MAIL_OWNER" ] && MAIL_OWNER="$(v-search-domain-owner '${md}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
          `[ -z "$MAIL_OWNER" ] && MAIL_OWNER='${targetUser}'`,
          `v-change-user-package "$MAIL_OWNER" 'default' 2>/dev/null || true`,
          `v-add-mail-domain "$MAIL_OWNER" '${md}' >/dev/null 2>&1 || true`,
          `v-add-mail-domain-antispam "$MAIL_OWNER" '${md}' >/dev/null 2>&1 || true`,
          `v-add-mail-domain-reject "$MAIL_OWNER" '${md}' >/dev/null 2>&1 || true`
        );
      }
      for (const m of body.mails.filter((x) => x.type === "mailbox")) {
        const [localPart, md] = m.address.split("@");
        if (!localPart || !md) continue;
        const safeLocal = safeToken(localPart, "Conta");
        const safeMd = safeToken(md, "Domínio");
        const targetUser = ownerForDomain(safeMd);
        const srcOwner = safeToken(body.domains?.find((d) => d.domain === md)?.owner || "root", "Owner");
        const mailSrc = resolveMaildirSource(body.sourceType, srcOwner, safeMd, safeLocal);
        lines.push(
          `MAIL_OWNER="$(v-search-domain-owner '${safeMd}' mail 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
          `[ -z "$MAIL_OWNER" ] && MAIL_OWNER='${targetUser}'`,
          `v-add-mail-account "$MAIL_OWNER" '${safeMd}' '${safeLocal}' "$(openssl rand -base64 14 | tr -dc A-Za-z0-9 | head -c 14)" >/dev/null 2>&1 || true`,
          `rsync -rltz --no-owner --no-group --no-perms --omit-dir-times --ignore-errors -e "ssh ${sshOpt}" '${sshUser}@${host}:${mailSrc}' "/home/$MAIL_OWNER/mail/${safeMd}/${safeLocal}/" 2>/dev/null || true`,
          `chown -R "$MAIL_OWNER:mail" "/home/$MAIL_OWNER/mail/${safeMd}/${safeLocal}" 2>/dev/null || true`,
          `chmod 0750 "/home/$MAIL_OWNER/mail/${safeMd}/${safeLocal}" 2>/dev/null || true`,
          `find "/home/$MAIL_OWNER/mail/${safeMd}/${safeLocal}" -maxdepth 2 -name 'dovecot*.index*' -delete 2>/dev/null || true`
        );
      }
    }

    if (body.includeAntiSpam) {
      lines.push(
        'update_status "running" 92 "Migrando regras globais Anti-Spam (Rspamd + SpamAssassin .cf)..."',
        `BK="/etc/rspamd/backup-${jobId}"`,
        'mkdir -p "$BK/local.d" "$BK/override.d"',
        'cp -a /etc/rspamd/local.d/. "$BK/local.d/" 2>/dev/null || true',
        'cp -a /etc/rspamd/override.d/. "$BK/override.d/" 2>/dev/null || true',
        `rsync -az -e "ssh ${sshOpt}" '${sshUser}@${host}:/etc/rspamd/local.d/' '/etc/rspamd/local.d/' 2>/dev/null || true`,
        `rsync -az -e "ssh ${sshOpt}" '${sshUser}@${host}:/etc/rspamd/override.d/' '/etc/rspamd/override.d/' 2>/dev/null || true`,
        'mkdir -p /etc/rspamd/local.d/sa-migrated',
        `rsync -az --exclude='65_debian.cf' --exclude='*.bak*' --include='*.cf' --exclude='*' -e "ssh ${sshOpt}" '${sshUser}@${host}:/etc/spamassassin/' '/etc/rspamd/local.d/sa-migrated/' 2>/dev/null || true`,
        'SA_COUNT=$(ls -1 /etc/rspamd/local.d/sa-migrated/*.cf 2>/dev/null | wc -l || echo 0)',
        'if [ "$SA_COUNT" -gt 0 ]; then',
        '  printf \'ruleset = "/etc/rspamd/local.d/sa-migrated/*.cf";\\nalpha = 0.5;\\n\' > /etc/rspamd/local.d/spamassassin.conf',
        '  echo ">>> Importados $SA_COUNT arquivo(s) SpamAssassin .cf para o módulo nativo do Rspamd."',
        'fi',
        'if rspamadm configtest >/dev/null 2>&1; then',
        '  systemctl reload rspamd 2>/dev/null || systemctl restart rspamd 2>/dev/null || true',
        '  echo ">>> Regras Anti-Spam (Rspamd + SpamAssassin .cf) migradas e validadas com sucesso!"',
        'else',
        '  echo ">>> Aviso: incompatibilidade detectada no configtest — restaurando backup do Rspamd..."',
        '  rm -rf /etc/rspamd/local.d/* /etc/rspamd/override.d/* 2>/dev/null || true',
        '  cp -a "$BK/local.d/." /etc/rspamd/local.d/ 2>/dev/null || true',
        '  cp -a "$BK/override.d/." /etc/rspamd/override.d/ 2>/dev/null || true',
        '  systemctl reload rspamd 2>/dev/null || true',
        'fi',
      );
    }

    // Automatic Plesk FTP accounts (with password hashes), Mail Forwarders, Mail Aliases & Domain Aliases
    const migratedDomainList = (body.domains ?? []).map((s) => safeToken(s.domain, "Domínio")).join(" ");
    if (migratedDomainList) {
      lines.push(
        'update_status "running" 92 "Migrando contas FTP, forwarders/aliases de e-mail e aliases de domínio..."',
        `MIG_DOMS=" ${migratedDomainList} "`,
        `PLESK_EXTRA=$(ssh ${sshOpt} '${sshUser}@${host}' 'if command -v plesk >/dev/null 2>&1; then SHADOW=$(cat /etc/shadow 2>/dev/null || true); echo "===FTP==="; plesk db -Ne "SELECT d.name, s.login, s.home FROM ftp_users f JOIN sys_users s ON s.id=f.sys_user_id JOIN domains d ON d.id=f.dom_id;" 2>/dev/null | while IFS="$(printf "\\t")" read -r D L H; do HASH=$(printf "%s\\n" "$SHADOW" | awk -F: -v u="$L" "\$1==u {print \$2; exit}"); printf "%s\\t%s\\t%s\\t%s\\n" "$D" "$L" "$H" "$HASH"; done; echo "===FWD==="; plesk db -Ne "SELECT d.name, m.mail_name, m.postbox, r.address FROM mail_redir r JOIN mail m ON m.id=r.mn_id JOIN domains d ON d.id=m.dom_id;" 2>/dev/null || true; echo "===MALIAS==="; plesk db -Ne "SELECT d.name, m.mail_name, a.alias FROM mail_aliases a JOIN mail m ON m.id=a.mn_id JOIN domains d ON d.id=m.dom_id;" 2>/dev/null || true; echo "===DALIAS==="; plesk db -Ne "SELECT da.name, d.name FROM domain_aliases da JOIN domains d ON d.id=da.dom_id;" 2>/dev/null || true; fi' 2>/dev/null || true)`,
        'if [ -n "$PLESK_EXTRA" ]; then',
        '  PSEC=""; CNT_FTP=0; CNT_FWD=0; CNT_MA=0; CNT_DA=0',
        '  while IFS= read -r PLINE; do',
        '    case "$PLINE" in "===FTP===") PSEC="FTP"; continue ;; "===FWD===") PSEC="FWD"; continue ;; "===MALIAS===") PSEC="MALIAS"; continue ;; "===DALIAS===") PSEC="DALIAS"; continue ;; esac',
        '    [ -z "$PLINE" ] && continue',
        '    if [ "$PSEC" = "FTP" ]; then',
        '      IFS="$(printf "\\t")" read -r DOM LOGIN HOME HASH <<< "$PLINE"',
        '      case "$MIG_DOMS" in *" $DOM "*) ;; *) continue ;; esac',
        '      OWNER=$(v-search-domain-owner "$DOM" web 2>/dev/null | head -n1 | tr -d "[:space:]")',
        '      [ -z "$OWNER" ] && continue',
        '      SHORT=$(echo "$LOGIN" | sed "s/^${OWNER}_//" | tr -cd "a-zA-Z0-9_-" | cut -c1-24); [ -z "$SHORT" ] && SHORT="ftp1"',
        '      case "$HOME" in */public_html/*) SUBP="public_html/${HOME#*/public_html/}" ;; */httpdocs/*) SUBP="public_html/${HOME#*/httpdocs/}" ;; *) SUBP="public_html" ;; esac',
        '      [ ! -d "/home/$OWNER/web/$DOM/$SUBP" ] && SUBP="public_html"',
        '      v-add-web-domain-ftp "$OWNER" "$DOM" "$SHORT" "$(openssl rand -base64 14 | tr -dc A-Za-z0-9 | head -c 14)" "$SUBP" >/dev/null 2>&1 || true',
        '      HFTP="${OWNER}_${SHORT}"',
        '      if id "$HFTP" >/dev/null 2>&1; then [ -n "$HASH" ] && printf "%s:%s\\n" "$HFTP" "$HASH" | chpasswd -e 2>/dev/null || true; CNT_FTP=$((CNT_FTP+1)); fi',
        '    elif [ "$PSEC" = "FWD" ]; then',
        '      IFS="$(printf "\\t")" read -r DOM ACC POSTBOX TARGET <<< "$PLINE"',
        '      case "$MIG_DOMS" in *" $DOM "*) ;; *) continue ;; esac',
        '      OWNER=$(v-search-domain-owner "$DOM" mail 2>/dev/null | head -n1 | tr -d "[:space:]")',
        '      [ -z "$OWNER" ] && OWNER=$(v-search-domain-owner "$DOM" web 2>/dev/null | head -n1 | tr -d "[:space:]")',
        '      [ -z "$OWNER" ] && continue',
        '      v-add-mail-domain "$OWNER" "$DOM" >/dev/null 2>&1 || true',
        '      v-add-mail-domain-antispam "$OWNER" "$DOM" >/dev/null 2>&1 || true',
        '      v-add-mail-domain-reject "$OWNER" "$DOM" >/dev/null 2>&1 || true',
        '      if ! v-list-mail-account "$OWNER" "$DOM" "$ACC" >/dev/null 2>&1; then',
        '        v-add-mail-account "$OWNER" "$DOM" "$ACC" "$(openssl rand -base64 14 | tr -dc A-Za-z0-9 | head -c 14)" >/dev/null 2>&1 || true',
        '        [ "$POSTBOX" = "false" ] && v-add-mail-account-fwd-only "$OWNER" "$DOM" "$ACC" >/dev/null 2>&1 || true',
        '      fi',
        '      v-add-mail-account-forward "$OWNER" "$DOM" "$ACC" "$TARGET" >/dev/null 2>&1 && CNT_FWD=$((CNT_FWD+1)) || true',
        '    elif [ "$PSEC" = "MALIAS" ]; then',
        '      IFS="$(printf "\\t")" read -r DOM ACC ALIAS <<< "$PLINE"',
        '      case "$MIG_DOMS" in *" $DOM "*) ;; *) continue ;; esac',
        '      OWNER=$(v-search-domain-owner "$DOM" mail 2>/dev/null | head -n1 | tr -d "[:space:]")',
        '      [ -z "$OWNER" ] && continue',
        '      v-add-mail-account-alias "$OWNER" "$DOM" "$ACC" "$ALIAS" >/dev/null 2>&1 && CNT_MA=$((CNT_MA+1)) || true',
        '    elif [ "$PSEC" = "DALIAS" ]; then',
        '      IFS="$(printf "\\t")" read -r ALIAS DOM <<< "$PLINE"',
        '      case "$MIG_DOMS" in *" $DOM "*) ;; *) continue ;; esac',
        '      OWNER=$(v-search-domain-owner "$DOM" web 2>/dev/null | head -n1 | tr -d "[:space:]")',
        '      [ -z "$OWNER" ] && continue',
        '      v-add-web-domain-alias "$OWNER" "$DOM" "$ALIAS" no >/dev/null 2>&1 && CNT_DA=$((CNT_DA+1)) || true',
        '    fi',
        '  done <<< "$PLESK_EXTRA"',
        '  echo ">>> Extras Plesk migrados: FTP=$CNT_FTP | Forwarders=$CNT_FWD | Aliases E-mail=$CNT_MA | Aliases Domínio=$CNT_DA"',
        'fi',
        // Restore real Plesk mailbox passwords (supports both SHA512/MD5/BLF hashes and plaintext via mail_auth_view; never logs passwords)
        'update_status "running" 93 "Restaurando senhas originais das caixas de e-mail (Plesk)..."',
        `ssh ${sshOpt} '${sshUser}@${host}' 'if command -v plesk >/dev/null 2>&1; then /usr/local/psa/admin/sbin/mail_auth_view 2>/dev/null || plesk sbin mail_auth_view 2>/dev/null || true; fi' 2>/dev/null | python3 -c '
import os, subprocess, sys
mig_doms = set(sys.argv[1].split())
lines = sys.stdin.read().splitlines()
borders = None
entries = []
for line in lines:
    if line.startswith("+") and line.count("+") >= 4 and borders is None:
        idx = [i for i, ch in enumerate(line) if ch == "+"]
        borders = (idx[0], idx[1], idx[2], idx[3])
        continue
    if borders and line.startswith("|"):
        p0, p1, p2, p3 = borders
        addr = line[p0+1:p1].strip().lower()
        if "@" not in addr or addr == "address":
            continue
        end_pipe = line.rfind("|")
        raw_pwd = line[p2+1:end_pipe] if end_pipe > p2 else line[p2+1:]
        pwd = raw_pwd[:-1].lstrip(" ") if raw_pwd.endswith(" ") else raw_pwd.strip()
        if pwd:
            entries.append((addr, pwd))
def hash_scheme(h):
    if h.startswith("$6$"): return "{SHA512-CRYPT}" + h
    if h.startswith("$5$"): return "{SHA256-CRYPT}" + h
    if h.startswith("$1$"): return "{MD5-CRYPT}" + h
    if h.startswith(("$2y$", "$2a$", "$2b$")): return "{BLF-CRYPT}" + h
    return None
owner_cache = {}
def get_owner(dom):
    if dom not in owner_cache:
        r = subprocess.run(["/usr/local/hestia/bin/v-search-domain-owner", dom, "mail"], capture_output=True, text=True)
        owner_cache[dom] = r.stdout.strip().splitlines()[0].strip() if r.returncode == 0 and r.stdout.strip() else ""
    return owner_cache[dom]
ok = 0
passwd_updates = {}
for addr, pwd in entries:
    local, dom = addr.split("@", 1)
    if dom not in mig_doms:
        continue
    owner = get_owner(dom)
    if not owner:
        continue
    pf = f"/home/{owner}/conf/mail/{dom}/passwd"
    if not os.path.isfile(pf):
        continue
    dh = hash_scheme(pwd)
    if dh:
        passwd_updates.setdefault(pf, {})[local] = dh
    else:
        chk = subprocess.run(["/usr/local/hestia/bin/v-list-mail-account", owner, dom, local], capture_output=True, text=True)
        if chk.returncode == 0:
            res = subprocess.run(["/usr/local/hestia/bin/v-change-mail-account-password", owner, dom, local, pwd], capture_output=True, text=True)
            if res.returncode == 0:
                ok += 1
for pf, updates in passwd_updates.items():
    st = os.stat(pf)
    with open(pf, "r", encoding="utf-8") as f:
        plines = f.read().splitlines()
    new_lines = []
    for pl in plines:
        parts = pl.split(":")
        if len(parts) >= 2 and parts[0].lower() in updates:
            parts[1] = updates[parts[0].lower()]
            new_lines.append(":".join(parts))
            ok += 1
        else:
            new_lines.append(pl)
    with open(pf, "w", encoding="utf-8") as f:
        f.write("\\n".join(new_lines) + ("\\n" if new_lines else ""))
    os.chown(pf, st.st_uid, st.st_gid)
    os.chmod(pf, st.st_mode & 0o777)
subprocess.run(["doveadm", "auth", "cache", "flush"], capture_output=True)
print(f">>> Senhas originais de e-mail Plesk restauradas: {ok}")
' "$MIG_DOMS" || true`,
      );
    }

    // Ensure cron daemon is active on destination + migrate non-system client crontabs from source
    lines.push(
      'update_status "running" 94 "Verificando serviço cron e migrando tarefas agendadas (crontabs)..."',
      'systemctl enable --now cron 2>/dev/null || true',
      `SRC_CRONS=$(ssh ${sshOpt} '${sshUser}@${host}' 'for f in /var/spool/cron/crontabs/*; do [ -f "$f" ] || continue; u=$(basename "$f"); case "$u" in root|psaadm|hestiaweb) continue ;; esac; grep -Ev "^(#|$|MAILTO=|SHELL=|PATH=|CONTENT_TYPE=|MAILFROM=)" "$f" 2>/dev/null | grep -v "/opt/psa/" | while IFS= read -r L; do printf "%s\\t%s\\n" "$u" "$L"; done; done' 2>/dev/null || true)`,
      'if [ -n "$SRC_CRONS" ]; then',
      '  CNT_CRON=0',
      '  while IFS="$(printf "\\t")" read -r CU CLINE; do',
      '    [ -z "$CU" ] || [ -z "$CLINE" ] && continue',
      '    v-list-user "$CU" plain >/dev/null 2>&1 || continue',
      '    read -r C1 C2 C3 C4 C5 CCMD <<< "$CLINE"',
      '    [ -z "$CCMD" ] && continue',
      '    CCMD=$(printf "%s" "$CCMD" | sed -E "s#/var/www/vhosts/([^/]+)/httpdocs#/home/${CU}/web/\\1/public_html#g")',
      '    if ! v-list-cron-jobs "$CU" plain 2>/dev/null | grep -qF "$CCMD"; then',
      '      v-add-cron-job "$CU" "$C1" "$C2" "$C3" "$C4" "$C5" "$CCMD" >/dev/null 2>&1 && CNT_CRON=$((CNT_CRON+1)) || true',
      '    fi',
      '  done <<< "$SRC_CRONS"',
      '  echo ">>> Serviço cron ativo; tarefas agendadas migradas: $CNT_CRON"',
      'fi',
    );

    // Emit Let's Encrypt Mail SSL automatically for migrated mail domains whose mail.<dom> already points here
    if (migratedDomainList) {
      lines.push(
        'update_status "running" 95 "Verificando certificados SSL de e-mail (IMAPS/SMTPS)..."',
        'LOCAL_PUB_IP=$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk "{print \\$1}")',
        'CNT_MSSL=0',
        `for MDOM in ${migratedDomainList}; do`,
        '  MOWNER=$(v-search-domain-owner "$MDOM" mail 2>/dev/null | head -n1 | tr -d "[:space:]")',
        '  [ -z "$MOWNER" ] && continue',
        '  [ "$(v-list-mail-domain "$MOWNER" "$MDOM" plain 2>/dev/null | awk "{print \\$5}")" = "yes" ] && continue',
        '  MAIL_IP=$(dig +short A "mail.$MDOM" @1.1.1.1 2>/dev/null | head -n1)',
        '  [ -z "$MAIL_IP" ] && continue',
        '  if [ -n "$LOCAL_PUB_IP" ] && [ "$MAIL_IP" = "$LOCAL_PUB_IP" ]; then',
        '    MOUT=$(v-add-letsencrypt-domain "$MOWNER" "$MDOM" "" yes 2>&1)',
        '    if [ $? -eq 0 ]; then',
        '      CNT_MSSL=$((CNT_MSSL+1))',
        '    elif printf "%s" "$MOUT" | grep -qi "webmail\\."; then',
        '      v-delete-mail-domain-webmail "$MOWNER" "$MDOM" >/dev/null 2>&1 || true',
        '      v-add-letsencrypt-domain "$MOWNER" "$MDOM" "" yes >/dev/null 2>&1 && CNT_MSSL=$((CNT_MSSL+1)) || true',
        '    fi',
        '  fi',
        'done',
        'if [ "$CNT_MSSL" -gt 0 ]; then systemctl reload dovecot 2>/dev/null || true; systemctl reload exim4 2>/dev/null || true; fi',
        'echo ">>> Certificados SSL de e-mail emitidos automaticamente: $CNT_MSSL"',
        // Apply white-label MHost Mail Nginx snippets (default: mhost) for migrated domains
        'CNT_WM=0',
        `for MDOM in ${migratedDomainList}; do`,
        '  MOWNER=$(v-search-domain-owner "$MDOM" mail 2>/dev/null | head -n1 | tr -d "[:space:]")',
        '  [ -z "$MOWNER" ] && continue',
        '  MDIR="/home/$MOWNER/conf/mail/$MDOM"; WDIR="/home/$MOWNER/conf/web/$MDOM"',
        '  if [ -d "$MDIR" ] && [ ! -f "$MDIR/.mhost-webmail-mode" ]; then',
        '    printf "%s\\n" "# MHost Native Webmail (White-Label Proxy)" "location ^~ /api/panel/ { return 404; }" "location ^~ /api/auth/  { return 404; }" "location = / { proxy_pass http://127.0.0.1:3000/mail; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Real-IP \\$remote_addr; proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \\$scheme; proxy_set_header X-Forwarded-Host \\$host; }" "location ^~ /mail { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Real-IP \\$remote_addr; proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \\$scheme; proxy_set_header X-Forwarded-Host \\$host; }" "location ^~ /api/mail/ { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Real-IP \\$remote_addr; proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \\$scheme; proxy_set_header X-Forwarded-Host \\$host; client_max_body_size 50m; }" "location ^~ /_next/ { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Forwarded-Proto \\$scheme; }" "location = /icon.svg { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host \\$host; }" > "$MDIR/nginx.ssl.conf_mhost_webmail"',
        '    cp -f "$MDIR/nginx.ssl.conf_mhost_webmail" "$MDIR/nginx.conf_mhost_webmail"',
        '    printf "mhost\\n" > "$MDIR/.mhost-webmail-mode"',
        '    if [ -d "$WDIR" ]; then',
        '      printf "%s\\n" "# MHost Native Webmail on /mail" "location = /mail { proxy_pass http://127.0.0.1:3000/mail; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Real-IP \\$remote_addr; proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \\$scheme; proxy_set_header X-Forwarded-Host \\$host; }" "location ^~ /mail/ { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Real-IP \\$remote_addr; proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \\$scheme; proxy_set_header X-Forwarded-Host \\$host; }" "location ^~ /api/mail/ { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Real-IP \\$remote_addr; proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \\$scheme; proxy_set_header X-Forwarded-Host \\$host; client_max_body_size 50m; }" "location ^~ /_next/ { try_files \\$uri @mhost_mail_assets; }" "location = /icon.svg { try_files \\$uri @mhost_mail_assets; }" "location @mhost_mail_assets { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host \\$host; proxy_set_header X-Forwarded-Proto \\$scheme; }" > "$WDIR/nginx.ssl.conf_mhost_mail"',
        '      cp -f "$WDIR/nginx.ssl.conf_mhost_mail" "$WDIR/nginx.conf_mhost_mail"',
        '    fi',
        '    CNT_WM=$((CNT_WM+1))',
        '  fi',
        'done',
        'if [ "$CNT_WM" -gt 0 ] && nginx -t >/dev/null 2>&1; then systemctl reload nginx 2>/dev/null || true; echo ">>> Webmail nativo MHost Mail ativado em $CNT_WM domínio(s)."; fi',
      );
    }

    if (deferredUserPlans.size > 0) {
      lines.push('update_status "running" 96 "Aplicando planos finais às contas migradas (permitindo saldo negativo)..."');
      for (const [u, finalPlan] of deferredUserPlans.entries()) {
        lines.push(
          `EFF_PLAN='${finalPlan}'; v-list-user-packages plain | awk '{print $1}' | grep -qx "$EFF_PLAN" || EFF_PLAN="default"`,
          `v-change-user-package '${u}' "$EFF_PLAN" 2>/dev/null || true`,
        );
      }
    }

    lines.push('v-update-user-stats 2>/dev/null || true', 'update_status "completed" 100 "Migração concluída com sucesso!"', 'echo "=== FIM DA MIGRAÇÃO ==="');

    fs.writeFileSync(scriptFile, lines.join("\n"), { mode: 0o700 });
    fs.writeFileSync(statusFile, JSON.stringify({ jobId, state: "running", percent: 5, step: "Iniciando migração..." }));

    const outFd = fs.openSync(logFile, "a");
    const child = spawn("bash", [scriptFile], { detached: true, stdio: ["ignore", outFd, outFd] });
    child.unref();

    return NextResponse.json({ ok: true, jobId });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro ao iniciar migração" }, { status: 400 });
  }
}
