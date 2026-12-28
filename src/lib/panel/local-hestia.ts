import { runSshCommand } from "../ssh";

export interface ServiceStatus {
  id: string;
  label: string;
  description: string;
  unit: string;
  active: boolean;
}

export interface HostingOverview {
  online: boolean;
  hostingUser: string;
  system: {
    hostname: string;
    osName: string;
    uptime: string;
    cpuCores: number;
    loadAvg: string;
    ramTotalGb: number;
    ramUsedGb: number;
    ramPct: number;
    diskTotalGb: number;
    diskUsedGb: number;
    diskPct: number;
  };
  services: ServiceStatus[];
  sites: Array<{
    domain: string;
    owner: string;
    phpVersion: string;
    ssl: boolean;
    suspended: boolean;
  }>;
  databases: Array<{
    name: string;
    dbUser: string;
    owner: string;
    engine: string;
  }>;
  mails: Array<{
    address: string;
    domain: string;
    owner: string;
  }>;
  antispamRules: Array<{
    type: "block" | "allow";
    target: string;
    createdAt: string;
  }>;
}

function getTargetServer() {
  return {
    sshAlias: null,
    sshHost: process.env.MHOST_LOCAL_HOST || "168.227.239.160",
    sshPort: 22,
    sshUser: "root",
    sshIdentityFile: "~/.ssh/macari_root",
  };
}

export function safeToken(value: string, label: string): string {
  if (!/^[a-zA-Z0-9._@:-]+$/.test(value)) {
    throw new Error(`${label} contém caracteres inválidos.`);
  }
  return value;
}

export async function runOnHost(command: string, timeoutMs = 25000) {
  return runSshCommand(getTargetServer(), command, timeoutMs);
}

const SERVICE_DEFS = [
  { id: "web", label: "Servidor Web", description: "Nginx + Apache + PHP-FPM", unit: "nginx" },
  { id: "db", label: "Banco de Dados", description: "MariaDB", unit: "mariadb" },
  { id: "mail", label: "E-mail", description: "Exim4 + Dovecot", unit: "exim4" },
  { id: "rspamd", label: "Anti-Spam", description: "Rspamd + Redis Bayes", unit: "rspamd" },
  { id: "clamav", label: "Antivírus", description: "ClamAV Scanner", unit: "clamav-daemon" },
  { id: "firewall", label: "Firewall", description: "Fail2ban + iptables", unit: "fail2ban" },
];

export async function fetchHostingOverview(): Promise<HostingOverview> {
  const unitList = SERVICE_DEFS.map((s) => s.unit).join(" ");
  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    'echo "===SYS==="',
    'echo "HOST=$(hostname -f 2>/dev/null || hostname)"',
    'echo "OS=$(grep -E "^PRETTY_NAME=" /etc/os-release | cut -d= -f2 | tr -d \'"\')"',
    'echo "UPTIME=$(uptime -p 2>/dev/null || uptime)"',
    'echo "CORES=$(nproc)"',
    'echo "LOAD=$(cut -d" " -f1-3 /proc/loadavg)"',
    'free -m | awk \'/^Mem:/ {print "RAM="$2","$3}\'',
    'df -BG / | awk \'NR==2 {gsub("G","",$2); gsub("G","",$3); gsub("%","",$5); print "DISK="$2","$3","$5}\'',
    'echo "===SVC==="',
    `for u in ${unitList}; do echo "$u=$(systemctl is-active $u 2>/dev/null || echo inactive)"; done`,
    'echo "===USERS==="',
    'v-list-users plain 2>/dev/null | awk \'{print $1}\' || true',
    'echo "===RULES==="',
    'cat /etc/rspamd/local.d/mhost-rules.json 2>/dev/null || echo "[]"',
  ].join(" ; ");

  const res = await runOnHost(cmd, 15000);
  const sections: Record<string, string[]> = {};
  let sec = "";
  for (const raw of res.stdout.split("\n")) {
    const line = raw.trim();
    const m = line.match(/^===([A-Z]+)===$/);
    if (m) {
      sec = m[1];
      sections[sec] = [];
    } else if (sec && line) {
      sections[sec].push(line);
    }
  }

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

  const [ramTotalMb, ramUsedMb] = (kv.RAM ?? "0,0").split(",").map(Number);
  const [diskTotalGb, diskUsedGb, diskPct] = (kv.DISK ?? "0,0,0").split(",").map(Number);
  const users = (sections.USERS ?? []).filter(Boolean);
  const hostingUser = users.includes("ricardo") ? "ricardo" : users[0] || "mhostadmin";

  const sites: HostingOverview["sites"] = [];
  const databases: HostingOverview["databases"] = [];
  const mails: HostingOverview["mails"] = [];

  for (const u of users) {
    const safeU = safeToken(u, "Usuário");
    const uRes = await runOnHost(
      [
        'export PATH="$PATH:/usr/local/hestia/bin"',
        `echo "===W==="; v-list-web-domains ${safeU} plain 2>/dev/null || true`,
        `echo "===D==="; v-list-databases ${safeU} plain 2>/dev/null || true`,
        `echo "===M==="; for d in $(v-list-mail-domains ${safeU} plain 2>/dev/null | awk '{print $1}'); do v-list-mail-accounts ${safeU} "$d" plain 2>/dev/null | awk -v dom="$d" '{print $1"@"dom}'; done`,
      ].join(" ; "),
      15000
    );
    let sub = "";
    for (const raw of uRes.stdout.split("\n")) {
      const l = raw.trim();
      if (l === "===W===" || l === "===D===" || l === "===M===") {
        sub = l;
        continue;
      }
      if (!l) continue;
      const cols = l.split(/\s+/);
      if (sub === "===W===" && cols[0]) {
        sites.push({
          domain: cols[0],
          owner: safeU,
          phpVersion: (cols[4] || "PHP-8_3").replace("PHP-", "").replace("_", "."),
          ssl: cols[5] === "yes",
          suspended: cols[9] === "yes",
        });
      } else if (sub === "===D===" && cols[0]) {
        databases.push({
          name: cols[0],
          dbUser: cols[1] || cols[0],
          owner: safeU,
          engine: cols[3] || "MariaDB",
        });
      } else if (sub === "===M===" && l.includes("@")) {
        mails.push({
          address: l,
          domain: l.split("@")[1] || "",
          owner: safeU,
        });
      }
    }
  }

  let antispamRules: HostingOverview["antispamRules"] = [];
  try {
    antispamRules = JSON.parse((sections.RULES ?? ["[]"]).join(""));
  } catch {
    antispamRules = [];
  }

  return {
    online: res.exitCode === 0,
    hostingUser,
    system: {
      hostname: kv.HOST || "mhost.nautilus.host",
      osName: kv.OS || "Ubuntu 24.04 LTS",
      uptime: kv.UPTIME || "-",
      cpuCores: Number(kv.CORES || 0),
      loadAvg: kv.LOAD || "-",
      ramTotalGb: Number((ramTotalMb / 1024).toFixed(1)),
      ramUsedGb: Number((ramUsedMb / 1024).toFixed(1)),
      ramPct: ramTotalMb > 0 ? Math.round((ramUsedMb / ramTotalMb) * 100) : 0,
      diskTotalGb: diskTotalGb || 0,
      diskUsedGb: diskUsedGb || 0,
      diskPct: diskPct || 0,
    },
    services: SERVICE_DEFS.map((s) => ({ ...s, active: Boolean(svcMap[s.unit]) })),
    sites,
    databases,
    mails,
    antispamRules,
  };
}
