import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { getDecryptedMigrationSecret } from "@/lib/migrator-profiles";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";
import { ensureMigrationPublicKey } from "@/lib/panel/migrator-key";

const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

interface FreezeRequest {
  action: "status" | "freeze" | "unfreeze";
  host: string;
  port?: number;
  sshUser?: string;
  domains?: string[];
  targetIp?: string;
  options?: {
    web503?: boolean;
    dbReadOnly?: boolean;
    stopDovecot?: boolean;
    smtpAction?: "none" | "relay" | "hold";
  };
}

async function resolveSshPrefix(actor: string, host: string, port: number, sshUser: string): Promise<string> {
  const { privateKeyPath: defaultKeyPath } = await ensureMigrationPublicKey();
  const customKeyPath = path.join(process.cwd(), "data", "mhost_custom_key");
  const saved = await getDecryptedMigrationSecret(actor);

  if (!fs.existsSync(customKeyPath) && saved?.authMode === "key" && saved.secret.trim()) {
    fs.writeFileSync(customKeyPath, saved.secret.replace(/\r/g, "").trim() + "\n", { mode: 0o600 });
  }

  if (saved?.authMode === "password" && saved.secret) {
    const passFile = path.join(process.cwd(), "data", ".mhost_freeze_pw");
    fs.writeFileSync(passFile, saved.secret, { mode: 0o600 });
    return `sshpass -f '${passFile}' ssh -p ${port} -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new '${sshUser}@${host}'`;
  }

  const keyPath = fs.existsSync(customKeyPath) ? customKeyPath : defaultKeyPath;
  return `ssh -i '${keyPath}' -p ${port} -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new '${sshUser}@${host}'`;
}

async function detectLocalTargetIp(): Promise<string> {
  const r = await runOnHost(
    `export PATH="$PATH:/usr/local/hestia/bin"; IP=$(v-list-sys-ips plain 2>/dev/null | awk 'NR==1{print $1}'); [ -z "$IP" ] && IP=$(hostname -I 2>/dev/null | awk '{print $1}'); echo "$IP"`,
    5000,
  );
  const ip = (r.stdout || "").trim().split(/\s+/)[0] || "";
  return IPV4_RE.test(ip) ? ip : "";
}

function buildStatusScript(): string {
  return [
    'BACKUP_DIR="/root/mhost-freeze-backup"',
    'SQL=$(command -v mariadb || command -v mysql || true)',
    'RO="0"; [ -n "$SQL" ] && RO=$($SQL -N -B -e "SELECT @@global.read_only;" 2>/dev/null || echo 0)',
    'DOV=$(systemctl is-active dovecot 2>/dev/null || systemctl is-active courier-imap 2>/dev/null || echo unknown)',
    'SMTP_RELAY="0"; [ -f /etc/postfix/mhost_freeze_transport ] || [ -f /etc/exim4/conf.d/router/00_mhost_freeze ] && SMTP_RELAY="1"',
    'SMTP_HOLD="0"; [ -f "$BACKUP_DIR/postfix_hold.flag" ] || [ -f "$BACKUP_DIR/exim_hold.flag" ] && SMTP_HOLD="1"',
    'STATE_JSON="{}"; [ -f "$BACKUP_DIR/state.json" ] && STATE_JSON=$(cat "$BACKUP_DIR/state.json")',
    'echo "READ_ONLY=$RO"',
    'echo "DOVECOT=$DOV"',
    'echo "SMTP_RELAY=$SMTP_RELAY"',
    'echo "SMTP_HOLD=$SMTP_HOLD"',
    'echo "HAS_STATE=$([ -f "$BACKUP_DIR/state.json" ] && echo 1 || echo 0)"',
    'echo "===STATE_JSON==="',
    'echo "$STATE_JSON"',
  ].join("\n");
}

function buildFreezeScript(domains: string[], targetIp: string, opts: Required<NonNullable<FreezeRequest["options"]>>): string {
  const domList = domains.join(" ");
  const lines: string[] = [
    'set -u',
    'BACKUP_DIR="/root/mhost-freeze-backup"',
    'mkdir -p "$BACKUP_DIR/htaccess"',
    'SQL=$(command -v mariadb || command -v mysql || true)',
    'echo "[MHost Freeze] Backup directory ready: $BACKUP_DIR"',
  ];

  if (opts.web503 && domains.length > 0) {
    lines.push(
      'PLESK_DOCS=""',
      'if [ -n "$SQL" ]; then PLESK_DOCS=$($SQL -N -B psa -e "SELECT d.name, h.www_root FROM domains d JOIN hosting h ON h.dom_id=d.id" 2>/dev/null || true); fi',
      `for DOM in ${domList}; do`,
      '  DOC=""',
      '  [ -n "$PLESK_DOCS" ] && DOC=$(printf "%s\\n" "$PLESK_DOCS" | awk -v d="$DOM" \'$1==d {print $2; exit}\')',
      '  if [ -z "$DOC" ] || [ ! -d "$DOC" ]; then',
      '    for CAND in "/var/www/vhosts/$DOM/httpdocs" "/var/www/vhosts/$DOM/public_html" /home/*/web/"$DOM"/public_html; do',
      '      if [ -d "$CAND" ]; then DOC="$CAND"; break; fi',
      '    done',
      '  fi',
      '  [ -z "$DOC" ] && { echo "[503] skip $DOM (docroot not found)"; continue; }',
      '  echo "$DOM|$DOC" >> "$BACKUP_DIR/docroots.list"',
      '  cat > "$DOC/.mhost-503.html" <<\'HTML503\'',
      '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Manutenção Programada</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#0b1117;color:#e2e8f0;padding:24px;text-align:center}.box{max-width:460px;background:#131c26;border:1px solid #233142;border-radius:16px;padding:28px}h1{margin:0 0 10px;font-size:20px;color:#2dd4bf}p{margin:0;font-size:14px;color:#94a3b8;line-height:1.6}</style></head><body><div class="box"><h1>Atualização de Infraestrutura</h1><p>Estamos migrando este site para um servidor mais rápido. Voltaremos ao ar em poucos instantes.</p></div></body></html>',
      'HTML503',
      '  HT="$DOC/.htaccess"',
      '  if [ -f "$HT" ] && [ ! -f "$BACKUP_DIR/htaccess/$DOM.htaccess" ]; then cp -a "$HT" "$BACKUP_DIR/htaccess/$DOM.htaccess"; fi',
      '  if [ ! -f "$HT" ] || ! grep -q "BEGIN MHOST-FREEZE-503" "$HT" 2>/dev/null; then',
      '    TMP_HT=$(mktemp)',
      '    cat > "$TMP_HT" <<\'HTBLOCK\'',
      '# BEGIN MHOST-FREEZE-503',
      'ErrorDocument 503 /.mhost-503.html',
      '<IfModule mod_headers.c>',
      '  Header always set Retry-After "120"',
      '</IfModule>',
      '<IfModule mod_rewrite.c>',
      '  RewriteEngine On',
      '  RewriteCond %{REQUEST_URI} !^/\\.mhost-503\\.html$',
      '  RewriteCond %{REQUEST_URI} !^/\\.well-known/',
      '  RewriteRule ^ - [R=503,L]',
      '</IfModule>',
      '# END MHOST-FREEZE-503',
      'HTBLOCK',
      '    [ -f "$HT" ] && cat "$HT" >> "$TMP_HT"',
      '    mv "$TMP_HT" "$HT" && chmod 644 "$HT"',
      '  fi',
      '  echo "[503] OK $DOM ($DOC)"',
      'done',
    );
  }

  if (opts.dbReadOnly) {
    lines.push(
      'if [ -n "$SQL" ]; then',
      '  $SQL -e "SET GLOBAL read_only = ON;" 2>&1 && echo "[DB] read_only=ON OK" || echo "[DB] read_only falhou"',
      'fi',
    );
  }

  if (opts.stopDovecot) {
    lines.push(
      'if systemctl is-active --quiet dovecot 2>/dev/null; then systemctl stop dovecot && echo "[IMAP] dovecot parado"; fi',
      'if systemctl is-active --quiet courier-imap 2>/dev/null; then systemctl stop courier-imap && echo "[IMAP] courier-imap parado"; fi',
    );
  }

  if (opts.smtpAction === "relay" && targetIp && domains.length > 0) {
    lines.push(
      'if command -v postconf >/dev/null 2>&1; then',
      '  [ ! -f "$BACKUP_DIR/postfix_transport_maps.txt" ] && postconf -h transport_maps > "$BACKUP_DIR/postfix_transport_maps.txt" 2>/dev/null || true',
      '  OLD_TM=$(cat "$BACKUP_DIR/postfix_transport_maps.txt" 2>/dev/null || true)',
      '  : > /etc/postfix/mhost_freeze_transport',
      `  for DOM in ${domList}; do echo "$DOM smtp:[${targetIp}]:25" >> /etc/postfix/mhost_freeze_transport; done`,
      '  postmap /etc/postfix/mhost_freeze_transport',
      '  if [ -n "$OLD_TM" ]; then postconf -e "transport_maps = hash:/etc/postfix/mhost_freeze_transport, $OLD_TM"; else postconf -e "transport_maps = hash:/etc/postfix/mhost_freeze_transport"; fi',
      '  postfix reload && echo "[SMTP] Postfix relay ativo -> ' + targetIp + '"',
      'elif [ -d /etc/exim4/conf.d/router ]; then',
      '  cat > /etc/exim4/conf.d/router/00_mhost_freeze <<\'EXIMR\'',
      'mhost_freeze_relay:',
      '  driver = manualroute',
      `  domains = ${domains.join(" : ")}`,
      '  transport = remote_smtp',
      `  route_list = * ${targetIp} byname`,
      '  no_more',
      'EXIMR',
      '  update-exim4.conf 2>/dev/null || true',
      '  systemctl reload exim4 && echo "[SMTP] Exim4 relay ativo -> ' + targetIp + '"',
      'fi',
    );
  } else if (opts.smtpAction === "hold") {
    lines.push(
      'if command -v postconf >/dev/null 2>&1; then',
      '  [ ! -f "$BACKUP_DIR/postfix_soft_bounce.txt" ] && postconf -h soft_bounce > "$BACKUP_DIR/postfix_soft_bounce.txt" 2>/dev/null || true',
      '  [ ! -f "$BACKUP_DIR/postfix_defer_transports.txt" ] && postconf -h defer_transports > "$BACKUP_DIR/postfix_defer_transports.txt" 2>/dev/null || true',
      '  postconf -e "soft_bounce = yes"',
      '  postconf -e "defer_transports = plesk_virtual, virtual, local"',
      '  touch "$BACKUP_DIR/postfix_hold.flag"',
      '  postfix reload && echo "[SMTP] Postfix em retencao temporaria (451/hold)"',
      'fi',
    );
  }

  const stateJson = JSON.stringify({
    frozenAt: new Date().toISOString(),
    targetIp,
    domains,
    options: opts,
  });
  lines.push(
    `cat > "$BACKUP_DIR/state.json" <<'STATEEOF'\n${stateJson}\nSTATEEOF`,
    'echo "[MHost Freeze] CONGELAMENTO CONCLUIDO"',
  );
  return lines.join("\n");
}

function buildUnfreezeScript(): string {
  return [
    'set -u',
    'BACKUP_DIR="/root/mhost-freeze-backup"',
    'SQL=$(command -v mariadb || command -v mysql || true)',
    'if [ -f "$BACKUP_DIR/docroots.list" ]; then',
    '  sort -u "$BACKUP_DIR/docroots.list" | while IFS="|" read -r DOM DOC; do',
    '    [ -z "$DOC" ] || [ ! -d "$DOC" ] && continue',
    '    rm -f "$DOC/.mhost-503.html"',
    '    if [ -f "$BACKUP_DIR/htaccess/$DOM.htaccess" ]; then',
    '      cp -a "$BACKUP_DIR/htaccess/$DOM.htaccess" "$DOC/.htaccess"',
    '    elif [ -f "$DOC/.htaccess" ]; then',
    '      sed -i "/# BEGIN MHOST-FREEZE-503/,/# END MHOST-FREEZE-503/d" "$DOC/.htaccess"',
    '    fi',
    '    echo "[503] revertido $DOM"',
    '  done',
    'fi',
    'if [ -n "$SQL" ]; then $SQL -e "SET GLOBAL read_only = OFF;" 2>&1 && echo "[DB] read_only=OFF OK"; fi',
    'if systemctl list-unit-files dovecot.service >/dev/null 2>&1; then systemctl start dovecot && echo "[IMAP] dovecot iniciado"; fi',
    'if command -v postconf >/dev/null 2>&1; then',
    '  if [ -f "$BACKUP_DIR/postfix_transport_maps.txt" ]; then',
    '    OLD_TM=$(cat "$BACKUP_DIR/postfix_transport_maps.txt")',
    '    postconf -e "transport_maps = $OLD_TM"',
    '    rm -f /etc/postfix/mhost_freeze_transport /etc/postfix/mhost_freeze_transport.db "$BACKUP_DIR/postfix_transport_maps.txt"',
    '  fi',
    '  if [ -f "$BACKUP_DIR/postfix_hold.flag" ]; then',
    '    postconf -e "soft_bounce = $(cat "$BACKUP_DIR/postfix_soft_bounce.txt" 2>/dev/null || echo no)"',
    '    postconf -e "defer_transports = $(cat "$BACKUP_DIR/postfix_defer_transports.txt" 2>/dev/null || true)"',
    '    rm -f "$BACKUP_DIR/postfix_hold.flag" "$BACKUP_DIR/postfix_soft_bounce.txt" "$BACKUP_DIR/postfix_defer_transports.txt"',
    '  fi',
    '  postfix reload 2>/dev/null || true',
    '  postqueue -f 2>/dev/null || true',
    '  echo "[SMTP] Postfix restaurado e fila liberada"',
    'fi',
    'if [ -f /etc/exim4/conf.d/router/00_mhost_freeze ]; then',
    '  rm -f /etc/exim4/conf.d/router/00_mhost_freeze',
    '  update-exim4.conf 2>/dev/null || true',
    '  systemctl reload exim4 2>/dev/null || true',
    '  echo "[SMTP] Exim4 restaurado"',
    'fi',
    'rm -f "$BACKUP_DIR/state.json" "$BACKUP_DIR/docroots.list"',
    'echo "[MHost Freeze] ROLLBACK CONCLUIDO"',
  ].join("\n");
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Apenas administradores podem usar o Modo Congelamento." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as FreezeRequest;
  const action = body.action;
  if (!action || !["status", "freeze", "unfreeze"].includes(action)) {
    return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
  }
  if (!body.host?.trim()) {
    return NextResponse.json({ ok: false, error: "Host de origem não informado." }, { status: 400 });
  }

  const host = safeToken(body.host.trim(), "Host");
  const sshUser = safeToken(body.sshUser || "root", "SSH");
  const port = Math.min(65535, Math.max(1, Number(body.port || 22) || 22));
  const domains = (body.domains || []).map((d) => d.trim().toLowerCase()).filter((d) => DOMAIN_RE.test(d));
  const targetIp = body.targetIp && IPV4_RE.test(body.targetIp.trim()) ? body.targetIp.trim() : await detectLocalTargetIp();

  const sshPrefix = await resolveSshPrefix(ctx.actor, host, port, sshUser);

  if (action === "status") {
    const script = buildStatusScript();
    const res = await runOnHost(`${sshPrefix} 'bash -s' <<'MHOST_FREEZE_EOF'\n${script}\nMHOST_FREEZE_EOF`, 15000);
    if (res.exitCode !== 0 && !res.stdout.includes("READ_ONLY=")) {
      return NextResponse.json({ ok: false, error: res.stderr.trim() || "Falha ao consultar origem via SSH." }, { status: 500 });
    }
    const out = res.stdout || "";
    const getVal = (k: string) => (out.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1] || "").trim();
    const rawState = out.split("===STATE_JSON===")[1]?.trim() || "{}";
    let state: Record<string, unknown> = {};
    try { state = JSON.parse(rawState); } catch { /* ignore */ }
    const hasState = getVal("HAS_STATE") === "1";
    const readOnly = getVal("READ_ONLY") === "1";
    const dovecot = getVal("DOVECOT");
    const smtpRelay = getVal("SMTP_RELAY") === "1";
    const smtpHold = getVal("SMTP_HOLD") === "1";
    return NextResponse.json({
      ok: true,
      frozen: hasState || readOnly || smtpRelay || smtpHold,
      targetIp,
      details: { readOnly, dovecot, smtpRelay, smtpHold, state },
    });
  }

  const opts: Required<NonNullable<FreezeRequest["options"]>> = {
    web503: body.options?.web503 !== false,
    dbReadOnly: body.options?.dbReadOnly !== false,
    stopDovecot: body.options?.stopDovecot !== false,
    smtpAction: body.options?.smtpAction ?? "relay",
  };

  const script = action === "freeze" ? buildFreezeScript(domains, targetIp, opts) : buildUnfreezeScript();
  const res = await runOnHost(`${sshPrefix} 'bash -s' <<'MHOST_FREEZE_EOF'\n${script}\nMHOST_FREEZE_EOF`, 45000);

  return NextResponse.json({
    ok: res.exitCode === 0,
    frozen: action === "freeze" && res.exitCode === 0,
    targetIp,
    log: [res.stdout, res.stderr].filter(Boolean).join("\n").trim(),
    error: res.exitCode !== 0 ? (res.stderr.trim() || "Falha ao executar na origem.") : undefined,
  });
}
