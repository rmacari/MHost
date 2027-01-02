import { runOnHost, safeToken } from "./local-hestia";

function safeQuota(val: string, label: string): string {
  const v = (val || "unlimited").trim().toLowerCase();
  if (v === "unlimited" || /^\d+$/.test(v)) return v;
  throw new Error(`${label} deve ser "unlimited" ou um número inteiro.`);
}

export function sanitizePackageName(raw: string): string {
  const ascii = (raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 32);
  if (!/^[a-zA-Z0-9_-]{2,32}$/.test(ascii)) {
    throw new Error("Nome do plano deve ter 2–32 caracteres (letras, números, espaços, - ou _).");
  }
  return ascii;
}

export async function savePackage(p: Record<string, string>) {
  const name = sanitizePackageName(p.name);
  const originalName = p.originalName ? sanitizePackageName(p.originalName) : "";
  const isRename = Boolean(originalName && originalName !== name);
  if (isRename && (originalName === "default" || originalName === "system")) {
    throw new Error("Os planos padrão do sistema (default/system) não podem ser renomeados.");
  }
  const web = safeQuota(p.webDomains, "Domínios");
  const mail = safeQuota(p.mailDomains || p.webDomains, "Domínios de e-mail");
  const mailAccounts = safeQuota(p.mailAccounts || "5", "Contas de e-mail");
  const mailQuotaMb = safeQuota(p.mailQuotaMb || "500", "Cota por conta de e-mail");
  const planType = p.planType === "reseller" ? "reseller" : "client";
  const maxClients = planType === "reseller" ? safeQuota(p.maxClients || "20", "Máx. clientes") : "0";
  const dbs = safeQuota(p.databases, "Bancos");
  const disk = safeQuota(p.diskQuotaMb, "Disco (MB)");
  const bw = safeQuota(p.bandwidthMb || "unlimited", "Tráfego");

  const renameStep = isRename
    ? [
        `OLD_PKG="/usr/local/hestia/data/packages/${originalName}.pkg"`,
        `if [ -f "$PKG" ]; then echo "Já existe um plano com o nome ${name}." >&2; exit 1; fi`,
        `if [ -f "$OLD_PKG" ]; then mv "$OLD_PKG" "$PKG"; fi`,
        `for u in $(v-list-users plain | awk -v p="${originalName}" '$2==p {print $1}'); do v-change-user-package "$u" "${name}" || true; done`,
      ]
    : [];

  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    `PKG="/usr/local/hestia/data/packages/${name}.pkg"`,
    ...renameStep,
    'if [ ! -f "$PKG" ]; then cp /usr/local/hestia/data/packages/default.pkg "$PKG"; fi',
    `sed -i "s/^WEB_DOMAINS=.*/WEB_DOMAINS='${web}'/" "$PKG"`,
    `sed -i "s/^MAIL_DOMAINS=.*/MAIL_DOMAINS='${mail}'/" "$PKG"`,
    `sed -i "s/^MAIL_ACCOUNTS=.*/MAIL_ACCOUNTS='${mailAccounts}'/" "$PKG"`,
    `if grep -q "^MHOST_MAIL_QUOTA_MB=" "$PKG"; then sed -i "s/^MHOST_MAIL_QUOTA_MB=.*/MHOST_MAIL_QUOTA_MB='${mailQuotaMb}'/" "$PKG"; else echo "MHOST_MAIL_QUOTA_MB='${mailQuotaMb}'" >> "$PKG"; fi`,
    `if grep -q "^MHOST_PLAN_TYPE=" "$PKG"; then sed -i "s/^MHOST_PLAN_TYPE=.*/MHOST_PLAN_TYPE='${planType}'/" "$PKG"; else echo "MHOST_PLAN_TYPE='${planType}'" >> "$PKG"; fi`,
    `if grep -q "^MHOST_MAX_CLIENTS=" "$PKG"; then sed -i "s/^MHOST_MAX_CLIENTS=.*/MHOST_MAX_CLIENTS='${maxClients}'/" "$PKG"; else echo "MHOST_MAX_CLIENTS='${maxClients}'" >> "$PKG"; fi`,
    `sed -i "s/^DATABASES=.*/DATABASES='${dbs}'/" "$PKG"`,
    `sed -i "s/^DISK_QUOTA=.*/DISK_QUOTA='${disk}'/" "$PKG"`,
    `sed -i "s/^BANDWIDTH=.*/BANDWIDTH='${bw}'/" "$PKG"`,
    `for u in $(v-list-users plain | awk -v p="${name}" '$2==p {print $1}'); do v-change-user-package "$u" "${name}" || true; done`,
  ].join(" && ");

  return runOnHost(cmd, 120000);
}

export async function deletePackage(nameRaw: string) {
  const name = safeToken(nameRaw, "Nome do plano");
  if (name === "default" || name === "system") {
    throw new Error("Os planos padrão do sistema não podem ser removidos.");
  }
  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    `if v-list-users plain | awk '{print $2}' | grep -qxF '${name}'; then echo "IN_USE" >&2; exit 1; fi`,
    `v-delete-user-package ${name}`,
  ].join(" && ");
  return runOnHost(cmd, 15000);
}

export async function applyFirewallPreset(preset: string) {
  if (!["webhosting", "web-only", "cloudflare-only", "under-attack"].includes(preset)) {
    throw new Error("Preset de firewall inválido.");
  }

  const cleanupJson = `for id in $(v-list-firewall json | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8"));const ids=[];for(const[k,r]of Object.entries(d)){if(!/^(22|8083)$/.test(String(r.PORT))&&r.COMMENT!=="MHOST_WHITELIST")ids.push(Number(k));}ids.sort((a,b)=>b-a).forEach(i=>console.log(i));'); do v-delete-firewall-rule "$id" || true; done; (v-list-firewall json | grep -q '"PORT": "22"' || v-add-firewall-rule ACCEPT 0.0.0.0/0 22 TCP SSH || true)`;

  if (preset === "cloudflare-only") {
    const cmd = [
      'export PATH="$PATH:/usr/local/hestia/bin"',
      'CF_IPS=$(curl -fsSL --max-time 10 https://www.cloudflare.com/ips-v4)',
      'COUNT=$(echo "$CF_IPS" | grep -cE "^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+/[0-9]+$")',
      'if [ "$COUNT" -lt 10 ]; then echo "Falha ao baixar faixas oficiais da Cloudflare." >&2; exit 1; fi',
      cleanupJson,
      'for cidr in $CF_IPS; do v-add-firewall-rule ACCEPT "$cidr" 80,443 TCP CF_WEB || true; done',
      'echo "cloudflare-only" > /etc/mhost-firewall-preset.txt',
      "v-update-firewall",
      "(systemctl is-active --quiet fail2ban && fail2ban-client reload >/dev/null 2>&1 || true)",
    ].join(" && ");
    return runOnHost(cmd, 45000);
  }

  const baseReset = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    cleanupJson,
    "v-add-firewall-rule ACCEPT 0.0.0.0/0 80,443 TCP WEB || true",
  ];

  if (preset === "webhosting") {
    baseReset.push(
      "v-add-firewall-rule ACCEPT 0.0.0.0/0 25,465,587 TCP SMTP || true",
      "v-add-firewall-rule ACCEPT 0.0.0.0/0 143,993 TCP IMAP || true",
      "v-add-firewall-rule ACCEPT 0.0.0.0/0 110,995 TCP POP3 || true",
      "v-add-firewall-rule ACCEPT 0.0.0.0/0 0 ICMP PING || true",
      "rm -f /etc/fail2ban/jail.d/mhost-under-attack.local && systemctl restart fail2ban || true"
    );
  } else if (preset === "web-only") {
    baseReset.push("rm -f /etc/fail2ban/jail.d/mhost-under-attack.local && systemctl restart fail2ban || true");
  } else if (preset === "under-attack") {
    baseReset.push(
      "v-add-firewall-rule ACCEPT 0.0.0.0/0 25,587,993 TCP MAIL_SAFE || true",
      'printf "[DEFAULT]\\nmaxretry = 3\\nbantime = 24h\\nfindtime = 10m\\n" > /etc/fail2ban/jail.d/mhost-under-attack.local && fail2ban-client -t >/dev/null 2>&1 && systemctl restart fail2ban || true'
    );
  }

  baseReset.push(
    `echo "${preset}" > /etc/mhost-firewall-preset.txt`,
    "v-update-firewall",
    "(systemctl is-active --quiet fail2ban && fail2ban-client reload >/dev/null 2>&1 || true)",
  );
  return runOnHost(baseReset.join(" && "), 30000);
}

export async function saveAntiSpamConfig(p: Record<string, string>) {
  const addHeader = Number(p.addHeader || 6);
  const greylist = Number(p.greylist || 10);
  const reject = Number(p.reject || 15);
  if ([addHeader, greylist, reject].some((n) => Number.isNaN(n) || n < 1 || n > 1000)) {
    throw new Error("Pontuações devem ser números entre 1 e 1000.");
  }
  if (!(addHeader < greylist && greylist < reject)) {
    throw new Error("As pontuações devem seguir a ordem crescente: Marcar Spam < Greylist < Rejeitar.");
  }
  const autolearn = p.autolearn === "true" ? "true" : "false";
  const clamav = p.clamavEnabled === "true";
  const eximSpamScore = Math.round(addHeader * 10);
  const eximRejectScore = Math.round(reject * 10);

  const syncEximScores = [
    `if [ -f /etc/exim4/exim4.conf.template ]; then`,
    `cp -a /etc/exim4/exim4.conf.template /etc/exim4/exim4.conf.template.bak-mhost`,
    `sed -i -E "s/^#?SPAM_SCORE\\s*=.*/SPAM_SCORE = ${eximSpamScore}/; s/^#?SPAM_REJECT_SCORE\\s*=.*/SPAM_REJECT_SCORE = ${eximRejectScore}/" /etc/exim4/exim4.conf.template`,
    `if exim4 -bV >/dev/null 2>&1; then systemctl reload exim4 2>/dev/null || systemctl restart exim4 2>/dev/null || true; else mv -f /etc/exim4/exim4.conf.template.bak-mhost /etc/exim4/exim4.conf.template; exit 1; fi`,
    `fi`,
  ].join("; ");

  const cmd = [
    `printf "reject = %s;\\nadd_header = %s;\\ngreylist = %s;\\n" "${reject}" "${addHeader}" "${greylist}" > /etc/rspamd/local.d/actions.conf`,
    `printf "backend = \\"redis\\";\\nautolearn = %s;\\n" "${autolearn}" > /etc/rspamd/local.d/classifier-bayes.conf`,
    clamav
      ? `printf 'clamav {\\n  action = "reject";\\n  symbol = "CLAM_VIRUS";\\n  type = "clamav";\\n  servers = "/var/run/clamav/clamd.ctl";\\n}\\n' > /etc/rspamd/local.d/antivirus.conf`
      : "rm -f /etc/rspamd/local.d/antivirus.conf",
    `cat <<'EOF' > /etc/rspamd/local.d/multimap.conf
MHOST_BLACKLIST_FROM {
  type = "from";
  map = "/etc/rspamd/local.d/mhost_blacklist.map";
  action = "reject";
}
MHOST_WHITELIST_FROM {
  type = "from";
  map = "/etc/rspamd/local.d/mhost_whitelist.map";
  action = "accept";
}
EOF`,
    "touch /etc/rspamd/local.d/mhost_blacklist.map /etc/rspamd/local.d/mhost_whitelist.map",
    "systemctl reload rspamd",
    syncEximScores,
  ].join(" && ");

  return runOnHost(cmd, 20000);
}

function validatePublicIpv4(ip: string): string {
  const clean = ip.trim();
  if (!/^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/.test(clean)) {
    throw new Error("Informe um endereço IPv4 ou CIDR válido.");
  }
  return clean;
}

export async function addWhitelistIp(ipRaw: string) {
  const ip = validatePublicIpv4(ipRaw);
  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    "touch /etc/mhost-whitelist.txt",
    `(grep -qxF '${ip}' /etc/mhost-whitelist.txt || echo '${ip}' >> /etc/mhost-whitelist.txt)`,
    `IPS=$(grep -v '^$' /etc/mhost-whitelist.txt | tr '\\n' ' ' | xargs)`,
    `cp -f /etc/fail2ban/jail.d/mhost-whitelist.local /etc/fail2ban/jail.d/mhost-whitelist.local.bak 2>/dev/null || true`,
    `printf "[DEFAULT]\\nignoreip = 127.0.0.1/8 ::1 %s\\n" "$IPS" > /etc/fail2ban/jail.d/mhost-whitelist.local`,
    `if fail2ban-client -t >/dev/null 2>&1; then systemctl restart fail2ban; else mv -f /etc/fail2ban/jail.d/mhost-whitelist.local.bak /etc/fail2ban/jail.d/mhost-whitelist.local 2>/dev/null || rm -f /etc/fail2ban/jail.d/mhost-whitelist.local; exit 1; fi`,
    `v-add-firewall-rule ACCEPT '${ip}' 0 TCP MHOST_WHITELIST || true`,
    `v-delete-firewall-ban '${ip}' SSH 2>/dev/null || true`,
    "v-update-firewall || true",
  ].join(" && ");
  return runOnHost(cmd, 120000);
}

export async function removeWhitelistIp(ipRaw: string) {
  const ip = validatePublicIpv4(ipRaw);
  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    "touch /etc/mhost-whitelist.txt",
    `grep -vxF '${ip}' /etc/mhost-whitelist.txt > /etc/mhost-whitelist.txt.tmp || true`,
    "mv /etc/mhost-whitelist.txt.tmp /etc/mhost-whitelist.txt",
    `IPS=$(grep -v '^$' /etc/mhost-whitelist.txt | tr '\\n' ' ' | xargs)`,
    `if [ -n "$IPS" ]; then printf "[DEFAULT]\\nignoreip = 127.0.0.1/8 ::1 %s\\n" "$IPS" > /etc/fail2ban/jail.d/mhost-whitelist.local; else rm -f /etc/fail2ban/jail.d/mhost-whitelist.local; fi`,
    "fail2ban-client -t >/dev/null 2>&1 && systemctl restart fail2ban || true",
    `for id in $(v-list-firewall plain | awk -v ip='${ip}' '$5==ip && $6=="MHOST_WHITELIST" {print $1}'); do v-delete-firewall-rule "$id" || true; done`,
    "v-update-firewall || true",
  ].join(" && ");
  return runOnHost(cmd, 120000);
}

export async function managePhpVersion(mode: "default" | "install" | "delete", verRaw: string) {
  const ver = verRaw.trim();
  if (!/^(5\.6|7\.[0-4]|8\.[0-6])$/.test(ver)) {
    throw new Error("Versão PHP inválida.");
  }
  if (mode === "default") {
    return runOnHost(`export PATH="$PATH:/usr/local/hestia/bin" && v-change-sys-php ${ver}`, 30000);
  }
  if (mode === "install") {
    return runOnHost(`export PATH="$PATH:/usr/local/hestia/bin" && v-add-web-php ${ver}`, 180000);
  }
  const tpl = `PHP-${ver.replace(".", "_")}`;
  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    `DEF=$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;' 2>/dev/null || echo "")`,
    `if [ "$DEF" = "${ver}" ]; then echo "Versão padrão não pode ser removida. Defina outra versão como padrão antes." >&2; exit 1; fi`,
    `if grep -rn "BACKEND='${tpl}'" /usr/local/hestia/data/users/*/web.conf >/dev/null 2>&1; then echo "PHP ${ver} está em uso por um site ativo." >&2; exit 1; fi`,
    `v-delete-web-php ${ver}`,
  ].join(" && ");
  return runOnHost(cmd, 90000);
}
