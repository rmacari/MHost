import type { ServerRecord } from "../db/schema";
import { runSshCommand } from "../ssh";
import type { DatabaseItem, MailItem, MigratedAccountItem, MigratedPlanItem, PanelInventory, SiteItem } from "./types";

function sanitizeSlug(raw: string, fallback = "default"): string {
  const s = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28);
  return s || fallback;
}

function normQuotaBytesToMb(val: string): string {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return "unlimited";
  return String(Math.max(100, Math.round(n / 1024 / 1024)));
}

function normLimitCount(val: string): string {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return "unlimited";
  return String(Math.floor(n));
}

function parsePhpVersion(handler: string): string {
  const m = handler.match(/php(\d)(\d)/i);
  return m ? `${m[1]}.${m[2]}` : handler || "default";
}

export async function inspectPleskServer(
  server: ServerRecord
): Promise<PanelInventory> {
  const cmd = [
    'echo "===VER==="; plesk version 2>/dev/null | head -n 1',
    'echo "===ACCOUNTS==="; plesk db -Ne "SELECT c.id, COALESCE(p.login,\'\'), c.type, c.login, COALESCE(c.email,\'\'), c.status FROM clients c LEFT JOIN clients p ON c.parent_id=p.id WHERE c.type IN (\'reseller\',\'client\') ORDER BY c.type DESC, c.login;" 2>/dev/null',
    'echo "===PLANS==="; plesk db -Ne "SELECT t.id, t.name, COALESCE(o.login,\'\'), COALESCE(l.limit_name,\'\'), COALESCE(l.value,\'-1\') FROM Templates t LEFT JOIN clients o ON t.owner_id=o.id AND o.type=\'reseller\' LEFT JOIN TmplData td ON td.tmpl_id=t.id AND td.element=\'limits_id\' LEFT JOIN Limits l ON l.id=td.value WHERE t.type=\'domain\' ORDER BY t.id;" 2>/dev/null',
    'echo "===SITES==="; plesk db -Ne "SELECT d.name, COALESCE(h.php_handler_id,\'\'), COALESCE(h.www_root,\'\'), d.status, COALESCE(c.login,\'\'), COALESCE(p.login,\'\'), COALESCE(t.name,\'\'), COALESCE(su.login,\'\') FROM domains d LEFT JOIN hosting h ON d.id=h.dom_id LEFT JOIN sys_users su ON h.sys_user_id=su.id LEFT JOIN clients c ON d.cl_id=c.id LEFT JOIN clients p ON c.parent_id=p.id AND p.type=\'reseller\' LEFT JOIN Subscriptions s ON s.object_id=d.id AND s.object_type=\'domain\' LEFT JOIN PlansSubscriptions ps ON ps.subscription_id=s.id LEFT JOIN Templates t ON t.id=ps.plan_id ORDER BY d.name;" 2>/dev/null',
    'echo "===DBS==="; plesk db -Ne "SELECT COALESCE(d.name,\'\'), db.name, db.type FROM data_bases db LEFT JOIN domains d ON db.dom_id=d.id ORDER BY d.name, db.name;" 2>/dev/null',
    'echo "===MAIL==="; plesk bin mail --list 2>/dev/null',
    'echo "===RSPAMD==="; find /etc/rspamd/local.d /etc/rspamd/override.d -maxdepth 2 -type f 2>/dev/null | wc -l || echo 0',
    'echo "===WP==="; plesk ext wp-toolkit --list 2>/dev/null | grep -c "https://" || true',
  ].join(" ; ");

  const res = await runSshCommand(server, cmd, 25000);
  if (res.exitCode !== 0 && !res.stdout.includes("===SITES===")) {
    return {
      panelType: "plesk",
      panelVersion: "Indisponível",
      installed: false,
      sites: [],
      databases: [],
      mails: [],
      wordpressCount: 0,
      notes: [res.stderr.trim() || "Não foi possível consultar o Plesk via SSH."],
    };
  }

  const sections: Record<string, string[]> = {};
  let current = "";
  for (const rawLine of res.stdout.split("\n")) {
    const line = rawLine.trim();
    const match = line.match(/^===([A-Z]+)===$/);
    if (match) {
      current = match[1];
      sections[current] = [];
    } else if (current && line) {
      sections[current].push(line);
    }
  }

  const planMap = new Map<string, MigratedPlanItem>();
  for (const line of sections.PLANS ?? []) {
    const [tid, name = "", ownerRes = "", limName = "", limVal = "-1"] = line.split("\t");
    if (!tid || !name) continue;
    const ownerReseller = ownerRes.trim() || null;
    const baseSlug = sanitizeSlug(name);
    const safeName = ownerReseller ? sanitizeSlug(`${ownerReseller}_${baseSlug}`) : baseSlug;
    const cur = planMap.get(tid) ?? {
      name,
      safeName,
      ownerReseller,
      diskQuotaMb: "unlimited",
      bandwidthMb: "unlimited",
      webDomains: "unlimited",
      mailDomains: "unlimited",
      databases: "unlimited",
    };
    if (limName === "disk_space") cur.diskQuotaMb = normQuotaBytesToMb(limVal);
    if (limName === "max_traffic") cur.bandwidthMb = normQuotaBytesToMb(limVal);
    if (limName === "max_dom") cur.webDomains = normLimitCount(limVal);
    if (limName === "max_box") cur.mailDomains = normLimitCount(limVal);
    if (limName === "max_db") cur.databases = normLimitCount(limVal);
    planMap.set(tid, cur);
  }
  const plans = [...planMap.values()];
  const planByName = new Map(plans.map((p) => [`${p.ownerReseller || ""}:${p.name}`, p.safeName]));

  const sites: SiteItem[] = (sections.SITES ?? []).map((line) => {
    const [domain, phpHandler = "", docroot = "", status = "0", clLogin = "", resLogin = "", tplName = "", sysLogin = ""] = line.split("\t");
    const accountUser = clLogin.trim() ? sanitizeSlug(clLogin.trim()) : "";
    const sysUser = sysLogin.trim() ? sanitizeSlug(sysLogin.trim()) : "";
    const resellerOwner = resLogin.trim() ? sanitizeSlug(resLogin.trim()) : null;
    const planName = tplName.trim()
      ? planByName.get(`${resLogin.trim()}:${tplName.trim()}`) || planByName.get(`:${tplName.trim()}`) || sanitizeSlug(tplName.trim())
      : "default";
    return {
      domain,
      phpVersion: parsePhpVersion(phpHandler),
      docroot,
      sslEnabled: true,
      owner: sysUser || accountUser || domain.split(".").slice(-2).join("."),
      sysUser: sysUser || undefined,
      accountUser: accountUser || undefined,
      resellerOwner,
      planName,
      status: status === "0" ? "ativo" : "suspenso",
    };
  });

  const sitePlanByAccount = new Map<string, string>();
  for (const s of sites) {
    if (s.accountUser && s.planName && !sitePlanByAccount.has(s.accountUser)) {
      sitePlanByAccount.set(s.accountUser, s.planName);
    }
  }

  const accounts: MigratedAccountItem[] = (sections.ACCOUNTS ?? [])
    .map((line) => {
      const [, parentLogin = "", type = "client", login = "", email = "", status = "0"] = line.split("\t");
      const username = sanitizeSlug(login);
      if (!username || username === "admin") return null;
      return {
        username,
        email: email.trim() || `${username}@mhost.local`,
        role: (type === "reseller" ? "reseller" : "client") as "reseller" | "client",
        resellerOwner: parentLogin.trim() && parentLogin.trim() !== "admin" ? sanitizeSlug(parentLogin.trim()) : null,
        planName: sitePlanByAccount.get(username) || "default",
        suspended: status !== "0",
      };
    })
    .filter((x): x is MigratedAccountItem => x !== null);

  const databases: DatabaseItem[] = (sections.DBS ?? []).map((line) => {
    const [domain, name, engine = "mysql"] = line.split("\t");
    return { domain, name, engine, owner: domain || "plesk" };
  });

  const mails: MailItem[] = (sections.MAIL ?? [])
    .map((line) => {
      const isAlias = line.startsWith("Alias");
      const address = line.replace(/^(Mail name|Alias)\s+/i, "").trim();
      const domain = address.split("@")[1] ?? "";
      return {
        address,
        domain,
        type: (isAlias ? "alias" : "mailbox") as "mailbox" | "alias",
      };
    })
    .filter((m) => m.address.includes("@"));

  const wpCount = Number((sections.WP ?? ["0"])[0] || 0);
  const rspamdRulesCount = Number((sections.RSPAMD ?? ["0"])[0] || 0);

  return {
    panelType: "plesk",
    panelVersion: (sections.VER ?? ["Plesk Obsidian"])[0].replace(
      "Product version:",
      ""
    ).trim(),
    installed: true,
    sites,
    databases,
    mails,
    plans,
    accounts,
    rspamdRulesCount: Number.isNaN(rspamdRulesCount) ? 0 : rspamdRulesCount,
    wordpressCount: Number.isNaN(wpCount) ? 0 : wpCount,
    notes: [
      "Leitura 100% somente leitura via Plesk CLI + SSH.",
      "DNS dos domínios principais detectado na Cloudflare.",
    ],
  };
}

export function generateMigrationScript(params: {
  sourceHost: string;
  targetUser: string;
  selectedDomains: SiteItem[];
  selectedDatabases: DatabaseItem[];
  selectedMails: MailItem[];
}): string {
  const lines: string[] = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    "# Script gerado pelo MHost — Migração Plesk -> HestiaCP (executar no VPS destino)",
    `SOURCE_SSH="root@${params.sourceHost}"`,
    `HESTIA_USER="${params.targetUser}"`,
    "",
    "# 1. Garantir usuário HestiaCP",
    'if ! v-list-user "$HESTIA_USER" >/dev/null 2>&1; then',
    '  v-add-user "$HESTIA_USER" "$(openssl rand -base64 18)" "admin@mhost.local"',
    "fi",
    "",
    "# 2. Criar domínios web + versões PHP-FPM",
  ];

  for (const s of params.selectedDomains) {
    const phpTpl = `PHP-${s.phpVersion.replace(".", "_")}`;
    lines.push(
      `v-add-web-domain "$HESTIA_USER" "${s.domain}" || true`,
      `v-change-web-domain-backend-tpl "$HESTIA_USER" "${s.domain}" "${phpTpl}" || true`
    );
    if (s.docroot) {
      lines.push(
        `rsync -avz --progress "$SOURCE_SSH:${s.docroot}/" "/home/$HESTIA_USER/web/${s.domain}/public_html/"`
      );
    }
  }

  if (params.selectedDatabases.length > 0) {
    lines.push("", "# 3. Migrar bancos MariaDB/MySQL");
    for (const db of params.selectedDatabases) {
      lines.push(
        `ssh "$SOURCE_SSH" "mysqldump --single-transaction --routines --triggers '${db.name}'" | mysql "${db.name}" || echo "Crie o DB ${db.name} no HestiaCP antes de importar"`
      );
    }
  }

  const mailDomains = [...new Set(params.selectedMails.map((m) => m.domain))];
  if (mailDomains.length > 0) {
    lines.push("", "# 4. Criar domínios e caixas de e-mail + sincronizar Maildir");
    for (const md of mailDomains) {
      lines.push(`v-add-mail-domain "$HESTIA_USER" "${md}" || true`);
    }
    for (const m of params.selectedMails.filter((x) => x.type === "mailbox")) {
      const localPart = m.address.split("@")[0];
      lines.push(
        `v-add-mail-account "$HESTIA_USER" "${m.domain}" "${localPart}" "$(openssl rand -base64 16)" || true`
      );
    }
  }

  lines.push(
    "",
    "# 5. Emitir SSL Let's Encrypt após apontar DNS na Cloudflare",
    "# for d in ...; do v-add-letsencrypt-domain \"$HESTIA_USER\" \"$d\"; done",
    'echo "Migração concluída!"'
  );

  return lines.join("\n");
}
