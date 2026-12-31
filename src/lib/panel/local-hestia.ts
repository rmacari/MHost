import fs from "node:fs";
import { runSshCommand } from "../ssh";
import type {
  ClientAccount,
  DomainItem,
  Fail2banEntry,
  FirewallRule,
  HostingOverview,
  HostingPackage,
} from "./types";

export type {
  ClientAccount,
  DomainItem,
  Fail2banEntry,
  FirewallRule,
  HostingOverview,
  HostingPackage,
  ServiceStatus,
} from "./types";

function getTargetServer() {
  return {
    sshAlias: process.env.MHOST_TARGET_ALIAS || null,
    sshHost: process.env.MHOST_LOCAL_HOST || process.env.MHOST_TARGET_HOST || "local",
    sshPort: Number(process.env.MHOST_TARGET_PORT || 22),
    sshUser: process.env.MHOST_TARGET_USER || "root",
    sshIdentityFile: process.env.MHOST_TARGET_KEY || null,
  };
}

export function safeToken(value: string, label: string): string {
  if (!/^[a-zA-Z0-9._@:/,-]+$/.test(value) || value.includes("..")) {
    throw new Error(`${label} contém caracteres inválidos.`);
  }
  return value;
}

export async function runOnHost(command: string, timeoutMs = 25000) {
  return runSshCommand(getTargetServer(), command, timeoutMs);
}

const SERVICE_DEFS = [
  { id: "nginx", label: "Nginx", description: "Proxy reverso e SSL", unit: "nginx" },
  { id: "apache2", label: "Apache2", description: "Backend .htaccess", unit: "apache2" },
  { id: "mariadb", label: "MariaDB", description: "Banco de dados SQL", unit: "mariadb" },
  { id: "exim4", label: "Exim4", description: "Envio/Recebimento SMTP", unit: "exim4" },
  { id: "dovecot", label: "Dovecot", description: "IMAP / POP3 / Sieve", unit: "dovecot" },
  { id: "rspamd", label: "Rspamd", description: "Anti-Spam + Redis Bayes", unit: "rspamd" },
  { id: "clamav-daemon", label: "ClamAV", description: "Antivírus de e-mail", unit: "clamav-daemon" },
  { id: "fail2ban", label: "Fail2ban", description: "Proteção brute-force", unit: "fail2ban" },
  { id: "cron", label: "Cron", description: "Agendador de tarefas", unit: "cron" },
];

function parseSections(stdout: string): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let sec = "";
  const normalized = stdout.replace(/(===[A-Z0-9_]+===)/g, "\n$1\n");
  for (const raw of normalized.split("\n")) {
    const line = raw.trim();
    const m = line.match(/^===([A-Z0-9_]+)===$/);
    if (m) {
      sec = m[1];
      sections[sec] = [];
    } else if (sec && line) {
      sections[sec].push(line);
    }
  }
  return sections;
}

function safeJson<T>(lines: string[] | undefined, fallback: T): T {
  try {
    return JSON.parse((lines ?? []).join("")) as T;
  } catch {
    return fallback;
  }
}

export async function fetchHostingOverview(clientIp = ""): Promise<HostingOverview> {
  const unitList = SERVICE_DEFS.map((s) => s.unit).join(" ");
  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    'echo "===SYS==="',
    'echo "HOST=$(hostname -f 2>/dev/null || hostname)"',
    'echo "OS=$(grep -E "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2 | tr -d \'"\')"',
    'echo "KERNEL=$(uname -r)"',
    'echo "UPTIME=$(uptime -p 2>/dev/null || uptime)"',
    'echo "CORES=$(nproc)"',
    'echo "LOAD=$(cut -d" " -f1-3 /proc/loadavg 2>/dev/null || echo 0)"',
    'free -m | awk \'/^Mem:/ {print "RAM="$2","$3} /^Swap:/ {print "SWAP="$3}\'',
    'df -BG / | awk \'NR==2 {gsub("G","",$2); gsub("G","",$3); gsub("%","",$5); print "DISK="$2","$3","$5}\'',
    'echo "===PHP==="; v-list-sys-php plain 2>/dev/null || true',
    'echo "===DEFPHP==="; php -r \'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION.PHP_EOL;\' 2>/dev/null || echo "8.3"',
    'echo "===SVC==="',
    `for u in ${unitList}; do echo "$u=$(systemctl is-active $u 2>/dev/null || echo inactive)"; done`,
    'echo "===USERS==="; v-list-users json 2>/dev/null || echo "{}"',
    'echo "===PKGS==="; v-list-user-packages json 2>/dev/null || echo "{}"',
    'echo "===FW==="; v-list-firewall json 2>/dev/null || echo "{}"',
    'echo "===BAN==="; v-list-firewall-ban json 2>/dev/null || echo "{}"',
    'printf "\\n===FWPRESET===\\n"; cat /etc/mhost-firewall-preset.txt 2>/dev/null || echo "custom"',
    'printf "\\n===WL===\\n"; cat /etc/mhost-whitelist.txt 2>/dev/null || true',
    'printf "\\n===RSPAMD===\\n"',
    'cat /etc/rspamd/local.d/actions.conf 2>/dev/null || true',
    'grep -E "autolearn" /etc/rspamd/local.d/classifier-bayes.conf 2>/dev/null || true',
    'test -f /etc/rspamd/local.d/antivirus.conf && echo "clamav_conf=true" || echo "clamav_conf=false"',
    'test -f /etc/rspamd/local.d/multimap.conf && echo "multimap_conf=true" || echo "multimap_conf=false"',
    'echo "clamav_auto=$(systemctl is-active clamav-freshclam 2>/dev/null || echo inactive)"',
    'CLAM_FILE=$(ls -t /var/lib/clamav/daily.cld /var/lib/clamav/daily.cvd 2>/dev/null | head -n 1); if [ -n "$CLAM_FILE" ]; then echo "clamav_ts=$(date -r "$CLAM_FILE" "+%d/%m/%Y %H:%M")"; else echo "clamav_ts=Nunca"; fi',
    'printf "\\n===RULES===\\n"; cat /etc/rspamd/local.d/mhost-rules.json 2>/dev/null || echo "[]"',
    'printf "\\n===DBSIZE===\\n"; mariadb -N -B -e "SELECT table_schema, ROUND(COALESCE(SUM(data_length + index_length), 0)/1024/1024, 1) FROM information_schema.TABLES WHERE table_schema NOT IN (\'information_schema\',\'mysql\',\'performance_schema\',\'sys\') GROUP BY table_schema;" 2>/dev/null || true',
    'printf "\\n===SA_CUSTOM===\\n"; for f in /etc/rspamd/local.d/sa-migrated/*.cf; do [ -f "$f" ] || continue; b=$(basename "$f"); sz=$(stat -c%s "$f" 2>/dev/null || echo 0); rc=$(grep -cE "^(header|body|uri|meta|rawbody|full)[[:space:]]+" "$f" 2>/dev/null || true); rc=${rc:-0}; echo "$b|$sz|$rc"; done',
    'printf "\\n===SSL_OFF===\\n"; cat /etc/mhost-ssl-autorenew-disabled.txt 2>/dev/null || true',
  ].join(" ; ");

  const res = await runOnHost(cmd, 15000);
  const sections = parseSections(res.stdout);

  const kv: Record<string, string> = {};
  for (const l of sections.SYS ?? []) {
    const i = l.indexOf("=");
    if (i > 0) kv[l.slice(0, i)] = l.slice(i + 1);
  }
  const svcMap: Record<string, boolean> = {};
  for (const l of sections.SVC ?? []) {
    const [u, st] = l.split("=");
    if (u) svcMap[u] = st === "active";
  }

  const usersJson = safeJson<Record<string, Record<string, string>>>(sections.USERS, {});
  const pkgsJson = safeJson<Record<string, Record<string, string>>>(sections.PKGS, {});
  const fwJson = safeJson<Record<string, Record<string, string>>>(sections.FW, {});
  const banJson = safeJson<Record<string, Record<string, string>>>(sections.BAN, {});
  const antispamRules = safeJson<HostingOverview["antispamRules"]>(sections.RULES, []);

  const dbSizes = new Map<string, number>();
  for (const l of sections.DBSIZE ?? []) {
    const [schemaName, mbStr] = l.split(/\s+/);
    if (schemaName) dbSizes.set(schemaName.trim(), Number(mbStr || 0) || 0);
  }

  const clients: ClientAccount[] = Object.entries(usersJson).map(([u, info]) => ({
    username: u,
    email: info.CONTACT || "",
    packageName: info.PACKAGE || "default",
    suspended: info.SUSPENDED === "yes",
    diskUsedMb: Number(info.U_DISK || 0),
    diskQuotaMb: info.DISK_QUOTA || "unlimited",
    diskWebMb: Number(info.U_DISK_WEB || 0),
    diskMailMb: Number(info.U_DISK_MAIL || 0),
    diskDbMb: Number(info.U_DISK_DB || 0),
    webDomains: Number(info.U_WEB_DOMAINS || 0),
    mailDomains: Number(info.U_MAIL_DOMAINS || 0),
    databases: Number(info.U_DATABASES || 0),
  }));

function readPkgCustomFields(name: string): { mailQuotaMb?: string; planType?: string; maxClients?: string } {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) return {};
  try {
    const raw = fs.readFileSync(`/usr/local/hestia/data/packages/${name}.pkg`, "utf8");
    const getVal = (key: string) => {
      const m = raw.match(new RegExp(`^${key}='?([^'\\r\\n]*)'?`, "m"));
      return m ? m[1].trim() : "";
    };
    return {
      mailQuotaMb: getVal("MHOST_MAIL_QUOTA_MB") || undefined,
      planType: getVal("MHOST_PLAN_TYPE") || undefined,
      maxClients: getVal("MHOST_MAX_CLIENTS") || undefined,
    };
  } catch {
    return {};
  }
}

function jailToServiceLabel(jailOrChain: string): string {
  const k = jailOrChain.toLowerCase();
  if (k.includes("ssh")) return "SSH (Porta 22)";
  if (k.includes("exim") || k.includes("smtp")) return "SMTP / Exim (E-mail)";
  if (k.includes("dovecot") || k.includes("imap") || k.includes("pop")) return "IMAP / POP3 (Dovecot)";
  if (k.includes("mail") || k.includes("roundcube")) return "E-mail / Webmail";
  if (k.includes("ftp")) return "FTP";
  if (k.includes("hestia") || k.includes("panel")) return "Painel / Login";
  if (k.includes("nginx") || k.includes("apache") || k.includes("web") || k.includes("http")) return "Web / HTTP";
  if (k.includes("recidive")) return "Reincidente (múltiplos serviços)";
  return jailOrChain.toUpperCase();
}

function enrichFail2banBans(bans: Fail2banEntry[]): Fail2banEntry[] {
  if (bans.length === 0) return bans;
  const ipSet = new Set(bans.map((b) => b.ip));
  const stats = new Map<string, { lastJail: string; banCount: number; foundCount: number }>();

  const logFiles = ["/var/log/fail2ban.log", "/var/log/fail2ban.log.1"];
  for (const logPath of logFiles) {
    try {
      if (!fs.existsSync(logPath)) continue;
      const st = fs.statSync(logPath);
      const maxRead = 262144;
      const start = Math.max(0, st.size - maxRead);
      const len = st.size - start;
      if (len <= 0) continue;
      const fd = fs.openSync(logPath, "r");
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      fs.closeSync(fd);

      const lines = buf.toString("utf8").split("\n");
      for (const line of lines) {
        const m = line.match(/\[([a-zA-Z0-9._-]+)\]\s+(Ban|Restore Ban|Found)\s+([0-9a-fA-F:.]+)/);
        if (!m) continue;
        const [, jail, kind, ip] = m;
        if (!ipSet.has(ip)) continue;
        const cur = stats.get(ip) ?? { lastJail: "", banCount: 0, foundCount: 0 };
        const isRecidive = jail.toLowerCase().includes("recidive");
        if (!isRecidive) cur.lastJail = jail;
        if (kind === "Ban") cur.banCount += 1;
        else if (kind === "Found") cur.foundCount += 1;
        stats.set(ip, cur);
      }
    } catch {
      // ignore unreadable log
    }
  }

  return bans.map((b) => {
    const info = stats.get(b.ip);
    const isRecidive = b.chain.toUpperCase() === "RECIDIVE";
    const originJail = info?.lastJail || "";
    const serviceLabel = jailToServiceLabel(originJail || b.chain);
    const banCount = info?.banCount || (isRecidive ? 1 : 0);
    let reason = "";
    if (isRecidive && originJail) {
      reason = `Tentativas repetidas em ${originJail} · escalado para RECIDIVE`;
    } else if (isRecidive) {
      reason = "Bloqueio prolongado por múltiplos banimentos (RECIDIVE)";
    } else if (originJail) {
      reason = `Falhas repetidas de acesso em ${originJail}`;
    } else {
      reason = `Bloqueado na regra ${b.chain}`;
    }
    return { ...b, serviceLabel, originJail: originJail || undefined, banCount: banCount > 0 ? banCount : undefined, reason };
  });
}

  const packages: HostingPackage[] = Object.entries(pkgsJson).map(([name, p]) => {
    const custom = readPkgCustomFields(name);
    const planTypeRaw = custom.planType || p.MHOST_PLAN_TYPE || "";
    return {
      name,
      webDomains: p.WEB_DOMAINS || "unlimited",
      mailDomains: p.MAIL_DOMAINS || "unlimited",
      mailAccounts: p.MAIL_ACCOUNTS || "unlimited",
      mailQuotaMb: custom.mailQuotaMb || p.MHOST_MAIL_QUOTA_MB || "",
      planType: planTypeRaw === "reseller" ? "reseller" : "client",
      maxClients: custom.maxClients || p.MHOST_MAX_CLIENTS || "",
      databases: p.DATABASES || "unlimited",
      diskQuotaMb: p.DISK_QUOTA || "unlimited",
      bandwidthMb: p.BANDWIDTH || "unlimited",
    };
  });

  const firewallRules: FirewallRule[] = Object.entries(fwJson).map(([id, r]) => ({
    id,
    action: r.ACTION || "ACCEPT",
    protocol: r.PROTOCOL || "TCP",
    port: r.PORT || "",
    ip: r.IP || "0.0.0.0/0",
    comment: (r.COMMENT || "").replace(/^HESTIA$/i, "PAINEL"),
    suspended: r.SUSPENDED === "yes",
  }));

  const fail2banBans: Fail2banEntry[] = enrichFail2banBans(
    Object.entries(banJson).map(([ip, b]) => ({
      ip,
      chain: b.CHAIN || "SSH",
      date: b.DATE || "",
      time: b.TIME || "",
    })),
  );

  const sites: DomainItem[] = [];
  const databases: HostingOverview["databases"] = [];
  const mails: HostingOverview["mails"] = [];

  for (const c of clients) {
    const safeU = safeToken(c.username, "Usuário");
    const uRes = await runOnHost(
      [
        'export PATH="$PATH:/usr/local/hestia/bin"',
        `echo "===W==="; v-list-web-domains ${safeU} json 2>/dev/null || echo "{}"`,
        `echo "===D==="; v-list-databases ${safeU} plain 2>/dev/null || true`,
        `echo "===DU==="; du -sm /home/${safeU}/web 2>/dev/null | awk '{print "web="$1}'; du -sm /home/${safeU}/mail 2>/dev/null | awk '{print "mail="$1}'`,
        `echo "===MDU==="; du -sk /home/${safeU}/mail/*/* 2>/dev/null || true`,
        `echo "===M==="; for d in $(v-list-mail-domains ${safeU} plain 2>/dev/null | awk '{print $1}'); do v-list-mail-accounts ${safeU} "$d" json 2>/dev/null | node -e 'const d=process.argv[1];let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{const j=JSON.parse(s||"{}");for(const [k,v] of Object.entries(j))console.log(k+"@"+d+"\t"+(v.QUOTA||"unlimited")+"\t"+(v.U_DISK||0)+"\t"+(v.FWD||"")+"\t"+(v.ALIAS||"")+"\t"+(v.FWD_ONLY||"no"));}catch{}})' "$d"; done`,
      ].join(" ; "),
      15000
    );
    const uSec = parseSections(uRes.stdout);
    const userDbs: HostingOverview["databases"] = [];
    for (const l of uSec.D ?? []) {
      const cols = l.split(/\s+/);
      if (cols[0]) userDbs.push({ name: cols[0], dbUser: cols[1] || cols[0], owner: safeU, engine: cols[3] || "MariaDB" });
    }
    databases.push(...userDbs);

    let liveWebMb = 0;
    let liveMailMb = 0;
    for (const l of uSec.DU ?? []) {
      const [k, v] = l.split("=");
      if (k === "web") liveWebMb = Number(v || 0) || 0;
      if (k === "mail") liveMailMb = Number(v || 0) || 0;
    }
    const liveDbMb = Math.round(userDbs.reduce((acc, dbItem) => acc + (dbSizes.get(dbItem.name) || 0), 0));
    const liveTotalMb = liveWebMb + liveMailMb + liveDbMb;
    c.diskWebMb = liveWebMb > 0 ? liveWebMb : c.diskWebMb;
    c.diskMailMb = liveMailMb > 0 ? liveMailMb : c.diskMailMb;
    c.diskDbMb = liveDbMb > 0 ? liveDbMb : c.diskDbMb;
    if (liveTotalMb > 0) c.diskUsedMb = liveTotalMb;

    const mailDiskMap = new Map<string, number>();
    for (const l of uSec.MDU ?? []) {
      const m = l.match(/^(\d+)\s+\/home\/[^/]+\/mail\/([^/]+)\/([^/\s]+)/);
      if (m) {
        const kb = Number(m[1] || 0);
        const addrKey = `${m[3]}@${m[2]}`.toLowerCase();
        const mb = kb / 1024;
        mailDiskMap.set(addrKey, mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10);
      }
    }

    const userMails: HostingOverview["mails"] = [];
    for (const l of uSec.M ?? []) {
      const [addr, quotaRaw, diskRaw, fwdRaw = "", aliasRaw = "", fwdOnlyRaw = "no"] = l.split("\t");
      if (addr && addr.includes("@")) {
        const cleanAddr = addr.trim();
        const liveMb = mailDiskMap.get(cleanAddr.toLowerCase());
        const fallbackMb = Number(diskRaw || 0) || 0;
        const forwards = fwdRaw.split(",").map((x) => x.trim()).filter(Boolean);
        const aliases = aliasRaw.split(",").map((x) => x.trim()).filter(Boolean);
        userMails.push({
          address: cleanAddr,
          domain: cleanAddr.split("@")[1] || "",
          owner: safeU,
          quota: (quotaRaw || "unlimited").trim(),
          diskUsedMb: liveMb !== undefined && liveMb > 0 ? liveMb : fallbackMb,
          forwards,
          aliases,
          fwdOnly: fwdOnlyRaw.trim().toLowerCase() === "yes",
        });
      }
    }
    mails.push(...userMails);

    const sslDisabledSet = new Set(
      (sections.SSL_OFF ?? []).map((l) => l.trim().toLowerCase()).filter(Boolean),
    );
    const webJson = safeJson<Record<string, Record<string, string>>>(uSec.W, {});
    for (const [dom, info] of Object.entries(webJson)) {
      const backend = info.BACKEND || "default";
      const phpVer =
        backend === "default"
          ? (sections.DEFPHP ?? ["8.3"])[0] || "8.3"
          : backend.replace(/^PHP-/i, "").replace(/_/g, ".");
      sites.push({
        domain: dom,
        owner: safeU,
        phpVersion: phpVer,
        docroot: info.CUSTOM_DOCROOT || `/home/${safeU}/web/${dom}/public_html`,
        ssl: info.SSL === "yes",
        sslAutoRenew: !sslDisabledSet.has(dom.toLowerCase()),
        suspended: info.SUSPENDED === "yes",
        mailCount: userMails.filter((m) => m.domain === dom).length,
        dbCount: userDbs.length,
      });
    }
  }

  const [ramTotalMb, ramUsedMb] = (kv.RAM ?? "0,0").split(",").map(Number);
  const [diskTotalGb, diskUsedGb, diskPct] = (kv.DISK ?? "0,0,0").split(",").map(Number);
  const hostingUser = clients.find((c) => c.username !== "mhostadmin")?.username || clients[0]?.username || "mhostadmin";

  const rspamdText = (sections.RSPAMD ?? []).join("\n");
  const parseNum = (k: string, def: number) => {
    const m = rspamdText.match(new RegExp(`${k}\\s*=\\s*([0-9.]+)`));
    return m ? Number(m[1]) : def;
  };
  const clamTsMatch = rspamdText.match(/clamav_ts=(.+)/);
  const antispamConfig = {
    addHeader: parseNum("add_header", 6),
    greylist: parseNum("greylist", 10),
    reject: parseNum("reject", 15),
    autolearn: !/autolearn\s*=\s*false/.test(rspamdText),
    clamavEnabled: /clamav_conf=true/.test(rspamdText),
    clamavAutoUpdate: /clamav_auto=active/.test(rspamdText),
    clamavLastUpdate: clamTsMatch?.[1]?.trim() || "Desconhecida",
    multimapActive: /multimap_conf=true/.test(rspamdText),
  };

  return {
    online: res.exitCode === 0,
    hostingUser,
    system: {
      hostname: kv.HOST || "localhost",
      osName: kv.OS || "Linux",
      kernel: kv.KERNEL || "-",
      uptime: kv.UPTIME || "-",
      cpuCores: Number(kv.CORES || 0),
      loadAvg: kv.LOAD || "-",
      ramTotalGb: Number((ramTotalMb / 1024).toFixed(1)),
      ramUsedGb: Number((ramUsedMb / 1024).toFixed(1)),
      ramPct: ramTotalMb > 0 ? Math.round((ramUsedMb / ramTotalMb) * 100) : 0,
      swapUsedMb: Number(kv.SWAP || 0),
      diskTotalGb: diskTotalGb || 0,
      diskUsedGb: diskUsedGb || 0,
      diskPct: diskPct || 0,
      phpVersions: (sections.PHP ?? []).filter(Boolean),
      defaultPhp: (sections.DEFPHP ?? ["8.3"])[0] || "8.3",
    },
    services: SERVICE_DEFS.map((s) => ({ ...s, active: Boolean(svcMap[s.unit]) })),
    clients,
    packages,
    sites,
    databases,
    mails,
    firewallRules,
    firewallPreset: (sections.FWPRESET ?? ["custom"])[0] || "custom",
    fail2banBans,
    clientIp,
    whitelistIps: (sections.WL ?? []).filter(Boolean),
    antispamConfig,
    antispamRules,
    antispamCustomFiles: (sections.SA_CUSTOM ?? [])
      .filter((l) => l.includes("|"))
      .map((l) => {
        const [name = "", sz = "0", rc = "0"] = l.split("|");
        return {
          name: name.trim(),
          sizeKb: Number((Number(sz) / 1024).toFixed(1)),
          rulesCount: Number(rc) || 0,
        };
      }),
  };
}
