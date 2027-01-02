import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { safeToken } from "./local-hestia";

const execFileAsync = promisify(execFile);

export type WafMode = "off" | "monitor" | "block";
export type WebShieldJailId = "mhost-wp-login" | "mhost-web-scanner" | "mhost-xmlrpc-flood";

export interface DomainWafRules {
  sensitiveFiles: boolean;
  phpInUploads: boolean;
  blockXmlRpc: boolean;
  sqliTraversal: boolean;
}

export interface DomainWafState {
  owner: string;
  domain: string;
  stack: string[];
  hasJetpack: boolean;
  hasCustomSecurity: boolean;
  mode: WafMode;
  rules: DomainWafRules;
}

export interface WebShieldJailStatus {
  id: WebShieldJailId;
  label: string;
  description: string;
  enabled: boolean;
  currentlyBanned: number;
  totalBanned: number;
}

export interface WebShieldFinding {
  id: string;
  owner: string;
  domain: string;
  relativePath: string;
  fullPath: string;
  sizeBytes: number;
  detector: "clamav" | "uploads-php";
  signature: string;
  severity: "high" | "medium" | "low";
  whitelisted?: boolean;
}

export interface WebShieldScanReport {
  status?: "idle" | "running";
  startedAt?: string | null;
  lastRunAt: string | null;
  engine: "clamdscan" | "clamscan" | "none";
  scannedDomains: number;
  progressCurrent?: number;
  progressTotal?: number;
  currentDomain?: string | null;
  currentStep?: "uploads" | "clamav" | null;
  findings: WebShieldFinding[];
  scheduleEnabled: boolean;
  error?: string;
}

export interface Fail2banTimingConfig {
  defaultBanSec: number;
  defaultMaxRetry: number;
  recidiveBanSec: number;
  recidiveMaxRetry: number;
  wpLoginBanSec: number;
  wpLoginMaxRetry: number;
  xmlrpcBanSec: number;
  xmlrpcMaxRetry: number;
  scannerBanSec: number;
  scannerMaxRetry: number;
}

export type ScanScheduleFrequency = "off" | "daily" | "weekly" | "biweekly" | "monthly";

export interface ScanScheduleConfig {
  frequency: ScanScheduleFrequency;
  dayOfWeek: number; // 0 (Dom) - 6 (Sáb)
  hour: number; // 0 - 23
  minute: number; // 0 ou 30
}

export interface WebShieldState {
  cloudflareRealIpActive: boolean;
  clamavActive: boolean;
  fail2banActive: boolean;
  underAttackActive: boolean;
  banTimings: Fail2banTimingConfig;
  scanSchedule: ScanScheduleConfig;
  jails: WebShieldJailStatus[];
  domains: DomainWafState[];
  scan: WebShieldScanReport;
}

const STATE_DIR = "/var/lib/mhost";
const CONFIG_FILE = path.join(STATE_DIR, "web-shield-config.json");
const SCAN_FILE = path.join(STATE_DIR, "web-shield-scan.json");
const QUARANTINE_DIR = path.join(STATE_DIR, "quarantine");
const CRON_FILE = "/etc/cron.d/mhost-web-shield-scan";
const CRON_SCRIPT = "/usr/local/bin/mhost-web-shield-scan.mjs";
const JAIL_FILE = "/etc/fail2ban/jail.d/mhost-web-shield.local";
const BAN_TIMES_FILE = "/etc/fail2ban/jail.d/mhost-ban-times.local";

export const DEFAULT_BAN_TIMINGS: Fail2banTimingConfig = {
  defaultBanSec: 600,
  defaultMaxRetry: 5,
  recidiveBanSec: 864000,
  recidiveMaxRetry: 5,
  wpLoginBanSec: 3600,
  wpLoginMaxRetry: 10,
  xmlrpcBanSec: 7200,
  xmlrpcMaxRetry: 15,
  scannerBanSec: 21600,
  scannerMaxRetry: 5,
};

export const DEFAULT_SCAN_SCHEDULE: ScanScheduleConfig = {
  frequency: "weekly",
  dayOfWeek: 0,
  hour: 3,
  minute: 30,
};

interface PersistedConfig {
  jails: Record<WebShieldJailId, boolean>;
  domains: Record<string, { mode: WafMode; rules: DomainWafRules }>;
  whitelistedPaths: string[];
  banTimings?: Partial<Fail2banTimingConfig>;
  scanSchedule?: Partial<ScanScheduleConfig>;
}

function assertStrictOwner(raw: string): string {
  const val = safeToken(raw, "Cliente");
  if (!/^[a-zA-Z0-9._-]{1,32}$/.test(val)) {
    throw new Error("Nome de cliente inválido.");
  }
  return val;
}

function assertStrictDomain(raw: string): string {
  const val = safeToken(raw, "Domínio").toLowerCase();
  if (!/^[a-z0-9.-]{3,120}$/.test(val) || !val.includes(".") || val.startsWith(".") || val.endsWith(".")) {
    throw new Error("Nome de domínio inválido.");
  }
  return val;
}

function ensureStateDir(): void {
  if (!fs.existsSync(STATE_DIR)) {
    fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o750 });
  }
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeBanTimings(raw?: Partial<Fail2banTimingConfig>): Fail2banTimingConfig {
  return {
    defaultBanSec: clampInt(raw?.defaultBanSec, DEFAULT_BAN_TIMINGS.defaultBanSec, 300, 2592000),
    defaultMaxRetry: clampInt(raw?.defaultMaxRetry, DEFAULT_BAN_TIMINGS.defaultMaxRetry, 2, 50),
    recidiveBanSec: clampInt(raw?.recidiveBanSec, DEFAULT_BAN_TIMINGS.recidiveBanSec, 3600, 2592000),
    recidiveMaxRetry: clampInt(raw?.recidiveMaxRetry, DEFAULT_BAN_TIMINGS.recidiveMaxRetry, 2, 20),
    wpLoginBanSec: clampInt(raw?.wpLoginBanSec, DEFAULT_BAN_TIMINGS.wpLoginBanSec, 300, 604800),
    wpLoginMaxRetry: clampInt(raw?.wpLoginMaxRetry, DEFAULT_BAN_TIMINGS.wpLoginMaxRetry, 3, 50),
    xmlrpcBanSec: clampInt(raw?.xmlrpcBanSec, DEFAULT_BAN_TIMINGS.xmlrpcBanSec, 300, 604800),
    xmlrpcMaxRetry: clampInt(raw?.xmlrpcMaxRetry, DEFAULT_BAN_TIMINGS.xmlrpcMaxRetry, 5, 100),
    scannerBanSec: clampInt(raw?.scannerBanSec, DEFAULT_BAN_TIMINGS.scannerBanSec, 300, 604800),
    scannerMaxRetry: clampInt(raw?.scannerMaxRetry, DEFAULT_BAN_TIMINGS.scannerMaxRetry, 2, 50),
  };
}

function extractRealClamavError(
  stderr: string,
  statusNum: number | null,
  domain: string,
  opts?: { killed?: boolean; signal?: string; code?: unknown }
): string | undefined {
  if (opts?.killed || opts?.signal === "SIGTERM" || opts?.code === "ETIMEDOUT") {
    return `Tempo limite (10 min) excedido ao escanear ${domain}.`;
  }
  const cleaned = stderr.replace(/LibClamAV Warning:\s*cli_realpath:\s*Invalid arguments\.?/gi, "");
  const meaningful = Array.from(
    new Set(
      cleaned
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    )
  );
  if (statusNum === 1) return undefined;
  if (statusNum === 2 && meaningful.length === 0) return undefined;
  if (meaningful.length > 0) return `${domain}: ${meaningful.join(" · ")}`.slice(0, 240);
  const reason = statusNum !== null ? `código ${statusNum}` : String(opts?.code || "erro de execução");
  return `${domain}: ClamAV falhou (${reason})`.slice(0, 240);
}

function normalizeScanSchedule(raw?: Partial<ScanScheduleConfig>, cronExists?: boolean): ScanScheduleConfig {
  const validFreqs: ScanScheduleFrequency[] = ["off", "daily", "weekly", "biweekly", "monthly"];
  const fallbackFreq: ScanScheduleFrequency = cronExists === false ? "off" : DEFAULT_SCAN_SCHEDULE.frequency;
  const frequency = raw?.frequency && validFreqs.includes(raw.frequency) ? raw.frequency : fallbackFreq;
  const dayOfWeek = clampInt(raw?.dayOfWeek, DEFAULT_SCAN_SCHEDULE.dayOfWeek, 0, 6);
  const hour = clampInt(raw?.hour, DEFAULT_SCAN_SCHEDULE.hour, 0, 23);
  const minute = Number(raw?.minute) === 30 ? 30 : Number(raw?.minute) === 0 ? 0 : DEFAULT_SCAN_SCHEDULE.minute;
  return { frequency, dayOfWeek, hour, minute };
}

function buildCronExpr(s: ScanScheduleConfig): string {
  if (s.frequency === "daily") return `${s.minute} ${s.hour} * * *`;
  if (s.frequency === "biweekly") return `${s.minute} ${s.hour} 1,15 * *`;
  if (s.frequency === "monthly") return `${s.minute} ${s.hour} 1 * *`;
  return `${s.minute} ${s.hour} * * ${s.dayOfWeek}`;
}

function readConfig(): PersistedConfig {
  const defaults: PersistedConfig = {
    jails: {
      "mhost-wp-login": false,
      "mhost-web-scanner": false,
      "mhost-xmlrpc-flood": false,
    },
    domains: {},
    whitelistedPaths: [],
  };
  try {
    if (!fs.existsSync(CONFIG_FILE)) return defaults;
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) as Partial<PersistedConfig>;
    return {
      jails: { ...defaults.jails, ...(raw.jails || {}) },
      domains: raw.domains || {},
      whitelistedPaths: Array.isArray(raw.whitelistedPaths) ? raw.whitelistedPaths : [],
      banTimings: raw.banTimings,
      scanSchedule: raw.scanSchedule,
    };
  } catch {
    return defaults;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureStateDir();
  const tmp = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o640 });
  fs.renameSync(tmp, filePath);
}

function saveConfig(cfg: PersistedConfig): void {
  writeJsonAtomic(CONFIG_FILE, cfg);
}

async function isServiceActive(name: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync("systemctl", ["is-active", name], { timeout: 5000 });
    return stdout.trim() === "active";
  } catch {
    return false;
  }
}

function detectCloudflareRealIp(): { active: boolean; cidrs: string[] } {
  const cidrs: string[] = [];
  try {
    if (fs.existsSync("/etc/nginx/conf.d/cloudflare.inc")) {
      const content = fs.readFileSync("/etc/nginx/conf.d/cloudflare.inc", "utf8");
      for (const line of content.split("\n")) {
        const m = line.match(/^\s*set_real_ip_from\s+([^;\s]+);/);
        if (m) cidrs.push(m[1]);
      }
      const hasHeader = /real_ip_header\s+CF-Connecting-IP\s*;/.test(content);
      return { active: hasHeader && cidrs.length > 0, cidrs };
    }
  } catch {
    // ignore
  }
  return { active: false, cidrs };
}

function findingId(fullPath: string): string {
  return crypto.createHash("sha256").update(fullPath).digest("hex").slice(0, 16);
}

function collectFail2banIgnoreIps(): string[] {
  const set = new Set<string>(["127.0.0.1/8", "::1", "192.0.64.0/18"]); // loopback + Automattic/Jetpack
  for (const cidr of detectCloudflareRealIp().cidrs) {
    set.add(cidr);
  }
  const isSafeIpToken = (tok: string) => /^[0-9a-fA-F:./]{2,64}$/.test(tok);
  // Whitelist gerenciada pelo painel MHost (/etc/mhost-whitelist.txt)
  try {
    if (fs.existsSync("/etc/mhost-whitelist.txt")) {
      const wl = fs.readFileSync("/etc/mhost-whitelist.txt", "utf8");
      for (const line of wl.split("\n")) {
        const ip = line.trim();
        if (ip && !ip.startsWith("#") && isSafeIpToken(ip)) set.add(ip);
      }
    }
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync("/etc/fail2ban/jail.local")) {
      const text = fs.readFileSync("/etc/fail2ban/jail.local", "utf8");
      const m = text.match(/^\s*ignoreip\s*=\s*(.+)$/m);
      if (m) {
        for (const tok of m[1].trim().split(/\s+/)) {
          if (tok && isSafeIpToken(tok)) set.add(tok);
        }
      }
    }
  } catch {
    // ignore
  }
  return Array.from(set);
}

const JAIL_META: Record<WebShieldJailId, { label: string; description: string; filter: string; maxretry: number; findtime: number; bantime: number }> = {
  "mhost-wp-login": {
    label: "mhost-wp-login",
    description: "Bloqueia força bruta em POST /wp-login.php com falha (10 tentativas 200 em 5 min → ban 1h).",
    filter: `[Definition]\nfailregex = ^<HOST> \\S+ \\S+ \\[.*\\] "POST /wp-login\\.php[^"]*" 200\nignoreregex =\n`,
    maxretry: 10,
    findtime: 300,
    bantime: 3600,
  },
  "mhost-web-scanner": {
    label: "mhost-web-scanner",
    description: "Bloqueia robôs varrendo /.env, /.git/, wp-config.php.bak, phpinfo.php e eval-stdin.php (5 hits → ban 6h).",
    filter: `[Definition]\nfailregex = ^<HOST> \\S+ \\S+ \\[.*\\] "(?:GET|POST|HEAD) /(?:(?:\\.env|\\.git/|\\.svn/|wp-config\\.php(?:\\.bak|\\.old|~)|phpinfo\\.php|vendor/phpunit/phpunit/src/Util/PHP/eval-stdin\\.php|adminer\\.php)[^"]*)" (?:403|404)\nignoreregex =\n`,
    maxretry: 5,
    findtime: 600,
    bantime: 21600,
  },
  "mhost-xmlrpc-flood": {
    label: "mhost-xmlrpc-flood",
    description: "Bloqueia flood em POST /xmlrpc.php (15+ hits em 2 min → ban 2h), preservando IPs oficiais do Jetpack.",
    filter: `[Definition]\nfailregex = ^<HOST> \\S+ \\S+ \\[.*\\] "POST /xmlrpc\\.php\nignoreregex =\n`,
    maxretry: 15,
    findtime: 120,
    bantime: 7200,
  },
};

async function readJailCounts(id: WebShieldJailId): Promise<{ active: boolean; current: number; total: number }> {
  try {
    const { stdout } = await execFileAsync("fail2ban-client", ["status", id], { timeout: 5000 });
    const cur = Number(stdout.match(/Currently banned:\s*(\d+)/)?.[1] || 0);
    const tot = Number(stdout.match(/Total banned:\s*(\d+)/)?.[1] || 0);
    return { active: true, current: cur, total: tot };
  } catch {
    return { active: false, current: 0, total: 0 };
  }
}

function resolveWebLogPath(): string {
  try {
    if (fs.existsSync("/var/log/apache2/domains") && fs.readdirSync("/var/log/apache2/domains").some((f) => f.endsWith(".log"))) {
      return "/var/log/apache2/domains/*.log";
    }
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync("/var/log/nginx/domains") && fs.readdirSync("/var/log/nginx/domains").some((f) => f.endsWith(".log"))) {
      return "/var/log/nginx/domains/*.log";
    }
  } catch {
    // ignore
  }
  return "/var/log/apache2/domains/*.log";
}

export async function syncFail2banWebJails(jails: Record<WebShieldJailId, boolean>): Promise<void> {
  const backups = new Map<string, string | null>();
  const touch = (filePath: string, content: string) => {
    backups.set(filePath, fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null);
    fs.writeFileSync(filePath, content, { mode: 0o644 });
  };

  try {
    const ignoreip = collectFail2banIgnoreIps().join(" ");
    const logpath = resolveWebLogPath();
    const timings = normalizeBanTimings(readConfig().banTimings);
    const jailTiming: Record<WebShieldJailId, { maxretry: number; bantime: number }> = {
      "mhost-wp-login": { maxretry: timings.wpLoginMaxRetry, bantime: timings.wpLoginBanSec },
      "mhost-web-scanner": { maxretry: timings.scannerMaxRetry, bantime: timings.scannerBanSec },
      "mhost-xmlrpc-flood": { maxretry: timings.xmlrpcMaxRetry, bantime: timings.xmlrpcBanSec },
    };
    const sections: string[] = [
      "# Managed by MHost Web Shield — do not edit manually",
      "",
    ];

    for (const id of Object.keys(JAIL_META) as WebShieldJailId[]) {
      const meta = JAIL_META[id];
      const jt = jailTiming[id];
      touch(`/etc/fail2ban/filter.d/${id}.conf`, meta.filter);
      sections.push(
        `[${id}]`,
        `enabled = ${jails[id] ? "true" : "false"}`,
        `filter = ${id}`,
        `port = http,https`,
        `logpath = ${logpath}`,
        `ignoreip = ${ignoreip}`,
        `maxretry = ${jt.maxretry}`,
        `findtime = ${meta.findtime}`,
        `bantime = ${jt.bantime}`,
        `action = iptables[type=multiport, name=%(__name__)s, port="http,https", protocol=tcp]`,
        ""
      );
    }

    touch(JAIL_FILE, sections.join("\n"));
    await execFileAsync("fail2ban-client", ["-t"], { timeout: 10000 });
    const f2bRunning = await isServiceActive("fail2ban");
    if (f2bRunning) {
      await execFileAsync("fail2ban-client", ["reload"], { timeout: 15000 });
    } else {
      await execFileAsync("systemctl", ["start", "fail2ban"], { timeout: 15000 });
    }

    const cfg = readConfig();
    cfg.jails = { ...jails };
    saveConfig(cfg);
  } catch (err) {
    for (const [filePath, prev] of backups.entries()) {
      try {
        if (prev === null) {
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } else {
          fs.writeFileSync(filePath, prev, { mode: 0o644 });
        }
      } catch {
        // ignore rollback error
      }
    }
    throw new Error(`Falha ao validar/recarregar Fail2ban (rollback aplicado): ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function saveFail2banTimings(input: Partial<Fail2banTimingConfig>): Promise<Fail2banTimingConfig> {
  const timings = normalizeBanTimings(input);
  const prevBanTimes = fs.existsSync(BAN_TIMES_FILE) ? fs.readFileSync(BAN_TIMES_FILE, "utf8") : null;
  const cfgBefore = readConfig();

  const banTimesContent = [
    "# Managed by MHost — Fail2ban custom ban durations & retries",
    "[DEFAULT]",
    `bantime = ${timings.defaultBanSec}`,
    `maxretry = ${timings.defaultMaxRetry}`,
    "",
    "[recidive]",
    `bantime = ${timings.recidiveBanSec}`,
    `maxretry = ${timings.recidiveMaxRetry}`,
    `findtime = 86400`,
    "",
  ].join("\n");

  try {
    fs.writeFileSync(BAN_TIMES_FILE, banTimesContent, { mode: 0o644 });
    saveConfig({ ...cfgBefore, banTimings: timings });
    // Regrava também mhost-web-shield.local com os novos tempos das 3 jails web + valida & recarrega Fail2ban
    await syncFail2banWebJails(cfgBefore.jails);
    return timings;
  } catch (err) {
    try {
      if (prevBanTimes === null) {
        if (fs.existsSync(BAN_TIMES_FILE)) fs.unlinkSync(BAN_TIMES_FILE);
      } else {
        fs.writeFileSync(BAN_TIMES_FILE, prevBanTimes, { mode: 0o644 });
      }
      saveConfig(cfgBefore);
    } catch {
      // ignore rollback error
    }
    throw new Error(`Falha ao aplicar tempos de ban no Fail2ban (rollback aplicado): ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function resetFail2banTimings(): Promise<Fail2banTimingConfig> {
  const prevBanTimes = fs.existsSync(BAN_TIMES_FILE) ? fs.readFileSync(BAN_TIMES_FILE, "utf8") : null;
  const cfgBefore = readConfig();
  try {
    if (fs.existsSync(BAN_TIMES_FILE)) fs.unlinkSync(BAN_TIMES_FILE);
    saveConfig({ ...cfgBefore, banTimings: { ...DEFAULT_BAN_TIMINGS } });
    await syncFail2banWebJails(cfgBefore.jails);
    return { ...DEFAULT_BAN_TIMINGS };
  } catch (err) {
    try {
      if (prevBanTimes !== null) fs.writeFileSync(BAN_TIMES_FILE, prevBanTimes, { mode: 0o644 });
      saveConfig(cfgBefore);
    } catch {
      // ignore rollback error
    }
    throw new Error(`Falha ao restaurar tempos padrão (rollback aplicado): ${err instanceof Error ? err.message : String(err)}`);
  }
}

function detectDomainStack(owner: string, domain: string): { stack: string[]; hasJetpack: boolean; hasCustomSecurity: boolean } {
  const pub = `/home/${owner}/web/${domain}/public_html`;
  const confDir = `/home/${owner}/conf/web/${domain}`;
  const stack: string[] = [];
  let hasJetpack = false;

  if (owner === "mhostadmin") {
    stack.push("Painel MHost");
  }
  if (fs.existsSync(path.join(pub, "wp-config.php"))) stack.push("WP");
  if (fs.existsSync(path.join(pub, "wp-content/plugins/elementor"))) stack.push("Elementor");
  if (fs.existsSync(path.join(pub, "wp-content/plugins/woocommerce"))) stack.push("Woo");
  if (fs.existsSync(path.join(pub, "wp-content/plugins/jetpack"))) {
    stack.push("Jetpack");
    hasJetpack = true;
  }
  if (fs.existsSync(path.join(pub, "artisan"))) stack.push("Laravel");
  if (fs.existsSync(path.join(pub, "package.json"))) stack.push("Node");
  if (fs.existsSync(path.join(pub, "crm"))) stack.push("CRM");
  if (fs.existsSync(path.join(pub, "cloud"))) stack.push("Nextcloud");
  if (fs.existsSync(path.join(pub, "dolibarr"))) stack.push("Dolibarr");
  if (fs.existsSync(path.join(pub, "espo"))) stack.push("EspoCRM");
  if (stack.length === 0) stack.push("PHP/Static");

  const hasCustomSecurity = fs.existsSync(path.join(confDir, "nginx.ssl.conf_security"));
  return { stack, hasJetpack, hasCustomSecurity };
}

function defaultRulesForDomain(stack: string[], hasJetpack: boolean): DomainWafRules {
  const isWp = stack.includes("WP");
  return {
    sensitiveFiles: true,
    phpInUploads: true,
    blockXmlRpc: isWp && !hasJetpack,
    sqliTraversal: true,
  };
}

function buildNginxWafSnippet(mode: WafMode, rules: DomainWafRules): string | null {
  if (mode === "off") return null;

  // Modo MONITOR: nunca cria blocos location sem proxy_pass (evita servir .php cru ou quebrar proxy Apache2).
  // Sinaliza apenas via variável/header no nível server, mantendo 100% do roteamento original e ACME /.well-known/.
  if (mode === "monitor") {
    const lines: string[] = [
      `# MHost Web Shield WAF (MONITOR) — HestiaCP-safe include`,
      `# Apenas marca header X-MHost-WAF sem interceptar proxy_pass nem /.well-known/.`,
      `set $mhost_waf_hit "";`,
    ];
    if (rules.sensitiveFiles) {
      lines.push(
        `if ($request_uri ~* "/(?:\\.env(?:\\..*)?|\\.git(?:/.*)?|\\.svn(?:/.*)?|\\.hg(?:/.*)?|\\.ht(?:access|passwd)|wp-config\\.php(?:\\.bak|\\.old|~)|composer\\.(?:json|lock))(?:\\?|$)") {`,
        `    set $mhost_waf_hit "sensitive-file";`,
        `}`
      );
    }
    if (rules.phpInUploads) {
      lines.push(
        `if ($request_uri ~* "/(?:wp-content/uploads|uploads)/.*\\.php(?:\\?|$)") {`,
        `    set $mhost_waf_hit "php-in-uploads";`,
        `}`
      );
    }
    if (rules.blockXmlRpc) {
      lines.push(
        `if ($request_uri ~* "^/xmlrpc\\.php(?:\\?|$)") {`,
        `    set $mhost_waf_hit "xmlrpc";`,
        `}`
      );
    }
    if (rules.sqliTraversal) {
      lines.push(
        `if ($query_string ~* "(?:\\.\\./|%2e%2e%2f|union(?:%20|\\+)+select|<script|%3cscript|/etc/passwd|base64_decode\\()") {`,
        `    set $mhost_waf_hit "sqli-traversal";`,
        `}`
      );
    }
    lines.push(`add_header X-MHost-WAF $mhost_waf_hit always;`, "");
    return lines.join("\n");
  }

  // Modo BLOCK: retorna 403 imediato (não conflita com /.well-known/acme-challenge/ nem inspeciona POST body).
  const lines: string[] = [
    `# MHost Web Shield WAF (BLOCK) — HestiaCP-safe include`,
    `# Preserva /.well-known/acme-challenge/, /wp-json/, admin-ajax.php e corpos POST.`,
    "",
  ];

  if (rules.sensitiveFiles) {
    lines.push(
      `# Bloqueia arquivos ocultos e sensiveis (.env, .git, backups, composer)`,
      `location ~* /(?:\\.env(?:\\..*)?|\\.git(?:/.*)?|\\.svn(?:/.*)?|\\.hg(?:/.*)?|\\.ht(?:access|passwd)|wp-config\\.php(?:\\.bak|\\.old|~)|composer\\.(?:json|lock))$ {`,
      `    return 403;`,
      `}`,
      ""
    );
  }

  if (rules.phpInUploads) {
    lines.push(
      `# Bloqueia execucao HTTP direta de PHP dentro de pastas uploads/`,
      `location ~* /(?:wp-content/uploads|uploads)/.*\\.php$ {`,
      `    return 403;`,
      `}`,
      ""
    );
  }

  if (rules.blockXmlRpc) {
    lines.push(
      `# Bloqueia xmlrpc.php (desativado automaticamente em sites com Jetpack)`,
      `location = /xmlrpc.php {`,
      `    return 403;`,
      `}`,
      ""
    );
  }

  if (rules.sqliTraversal) {
    lines.push(
      `# Filtro leve de SQLi / Path Traversal apenas em Query String (nunca inspeciona POST body)`,
      `if ($query_string ~* "(?:\\.\\./|%2e%2e%2f|union(?:%20|\\+)+select|<script|%3cscript|/etc/passwd|base64_decode\\()") {`,
      `    return 403;`,
      `}`,
      ""
    );
  }

  return lines.join("\n");
}

async function listAllHostedDomains(): Promise<Array<{ owner: string; domain: string }>> {
  const results: Array<{ owner: string; domain: string }> = [];
  try {
    const { stdout: usersOut } = await execFileAsync("/usr/local/hestia/bin/v-list-users", ["plain"], { timeout: 10000 });
    const users = usersOut.split("\n").map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
    for (const owner of users) {
      try {
        const { stdout: domsOut } = await execFileAsync("/usr/local/hestia/bin/v-list-web-domains", [owner, "plain"], { timeout: 10000 });
        for (const line of domsOut.split("\n")) {
          const domain = line.trim().split(/\s+/)[0];
          if (domain) results.push({ owner, domain });
        }
      } catch {
        // skip user without web domains
      }
    }
  } catch {
    // non-Hestia local dev environment
  }
  return results;
}

export async function applyDomainWaf(
  rawOwner: string,
  rawDomain: string,
  mode: WafMode,
  rules: DomainWafRules,
  skipReload = false
): Promise<void> {
  const owner = assertStrictOwner(rawOwner);
  const domain = assertStrictDomain(rawDomain);
  const confDir = `/home/${owner}/conf/web/${domain}`;
  if (!fs.existsSync(confDir)) {
    throw new Error(`Diretório de configuração Nginx não encontrado para ${domain}.`);
  }

  const targets = [
    path.join(confDir, "nginx.ssl.conf_mhost_waf"),
    path.join(confDir, "nginx.conf_mhost_waf"),
  ];
  const backups = targets.map((t) => ({ file: t, prev: fs.existsSync(t) ? fs.readFileSync(t, "utf8") : null }));
  const snippet = buildNginxWafSnippet(mode, rules);

  try {
    for (const file of targets) {
      if (snippet === null) {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } else {
        fs.writeFileSync(file, snippet, { mode: 0o644 });
      }
    }

    if (!skipReload) {
      await execFileAsync("nginx", ["-t"], { timeout: 10000 });
      await execFileAsync("systemctl", ["reload", "nginx"], { timeout: 10000 });
      const cfg = readConfig();
      cfg.domains[`${owner}/${domain}`] = { mode, rules };
      saveConfig(cfg);
    }
  } catch (err) {
    for (const b of backups) {
      try {
        if (b.prev === null) {
          if (fs.existsSync(b.file)) fs.unlinkSync(b.file);
        } else {
          fs.writeFileSync(b.file, b.prev, { mode: 0o644 });
        }
      } catch {
        // ignore rollback failure
      }
    }
    throw new Error(`Nginx rejeitou a configuração WAF de ${domain} (rollback aplicado): ${err instanceof Error ? err.message : String(err)}`);
  }
}

function readScanReport(): WebShieldScanReport {
  const scheduleEnabled = fs.existsSync(CRON_FILE);
  try {
    if (fs.existsSync(SCAN_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SCAN_FILE, "utf8")) as WebShieldScanReport;
      // Recupera automaticamente se um processo anterior foi interrompido há mais de 45 min
      const stale =
        parsed.status === "running" &&
        parsed.startedAt &&
        Date.now() - new Date(parsed.startedAt).getTime() > 45 * 60 * 1000;
      return {
        ...parsed,
        status: stale ? "idle" : parsed.status || "idle",
        scheduleEnabled,
      };
    }
  } catch {
    // ignore
  }
  return {
    status: "idle",
    lastRunAt: null,
    engine: "none",
    scannedDomains: 0,
    findings: [],
    scheduleEnabled,
  };
}

function findPhpInUploads(baseDir: string, owner: string, domain: string, whitelist: Set<string>): WebShieldFinding[] {
  const out: WebShieldFinding[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 7) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".git" || ent.name === "vendor" || ent.name === "cache") continue;
        walk(full, depth + 1);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith(".php")) {
        const rel = path.relative(baseDir, full);
        if (!/(?:^|\/)uploads\//i.test(rel)) continue;
        let size = 0;
        try {
          size = fs.statSync(full).size;
        } catch {
          continue;
        }
        // Ignora index.php vazio padrão de proteção de diretório
        if (ent.name.toLowerCase() === "index.php" && size <= 64) continue;
        out.push({
          id: findingId(full),
          owner,
          domain,
          relativePath: rel,
          fullPath: full,
          sizeBytes: size,
          detector: "uploads-php",
          signature: size === 0 ? "PHP suspeito em uploads (0 B)" : "Arquivo PHP executável em uploads/",
          severity: /eval|shell|shit|wso|c99|r57/i.test(ent.name) ? "high" : "medium",
          whitelisted: whitelist.has(full),
        });
      }
    }
  };
  walk(baseDir, 0);
  return out;
}

export async function runWebMalwareScan(): Promise<WebShieldScanReport> {
  const startedAt = new Date().toISOString();
  const cfg = readConfig();
  const whitelist = new Set(cfg.whitelistedPaths);
  const hosted = await listAllHostedDomains();
  const clamActive = await isServiceActive("clamav-daemon");
  const engine: "clamdscan" | "clamscan" | "none" = clamActive ? "clamdscan" : "clamscan";

  const validSites = hosted
    .map(({ owner, domain }) => ({ owner, domain, pub: `/home/${owner}/web/${domain}/public_html` }))
    .filter((s) => fs.existsSync(s.pub));

  const byPath = new Map<string, WebShieldFinding>();
  const scanErrors: string[] = [];
  const cmd = engine === "clamdscan" ? "clamdscan" : "clamscan";

  const writeProgress = (idx: number, domain: string, step: "uploads" | "clamav") => {
    const partial: WebShieldScanReport = {
      status: "running",
      startedAt,
      lastRunAt: readScanReport().lastRunAt,
      engine,
      scannedDomains: idx,
      progressCurrent: idx + 1,
      progressTotal: validSites.length,
      currentDomain: domain,
      currentStep: step,
      findings: Array.from(byPath.values()),
      scheduleEnabled: fs.existsSync(CRON_FILE),
    };
    writeJsonAtomic(SCAN_FILE, partial);
  };

  for (let i = 0; i < validSites.length; i++) {
    const { owner, domain, pub } = validSites[i];
    writeProgress(i, domain, "uploads");
    for (const f of findPhpInUploads(pub, owner, domain, whitelist)) {
      byPath.set(f.fullPath, f);
    }

    writeProgress(i, domain, "clamav");
    const args =
      engine === "clamdscan"
        ? ["--multiscan", "--fdpass", "--no-summary", "--infected", pub]
        : ["-r", "--no-summary", "--infected", pub];
    try {
      await execFileAsync(cmd, args, { timeout: 600_000, maxBuffer: 25 * 1024 * 1024 });
    } catch (err: unknown) {
      const errObj =
        typeof err === "object" && err
          ? (err as { code?: unknown; killed?: boolean; signal?: string; stdout?: unknown; stderr?: unknown })
          : {};
      const stdout = String(errObj.stdout || "");
      const stderr = String(errObj.stderr || "").trim();
      const statusNum = typeof errObj.code === "number" ? errObj.code : null;

      for (const line of stdout.split("\n")) {
        const m = line.match(/^(\/home\/([^/]+)\/web\/([^/]+)\/public_html\/(.+?)):\s+(.+?)\s+FOUND$/);
        if (!m) continue;
        const [, fullPath, fOwner, fDomain, relativePath, signature] = m;
        let sizeBytes = 0;
        try {
          sizeBytes = fs.statSync(fullPath).size;
        } catch {
          // ignore
        }
        byPath.set(fullPath, {
          id: findingId(fullPath),
          owner: fOwner,
          domain: fDomain,
          relativePath,
          fullPath,
          sizeBytes,
          detector: "clamav",
          signature,
          severity: "high",
          whitelisted: whitelist.has(fullPath),
        });
      }

      const realErr = extractRealClamavError(stderr, statusNum, domain, {
        killed: Boolean(errObj.killed),
        signal: errObj.signal,
        code: errObj.code,
      });
      if (realErr && !scanErrors.includes(realErr)) {
        scanErrors.push(realErr);
      }
    }
  }

  // Relê whitelist no final para não perder marcações feitas durante o scan
  const finalWhitelist = new Set(readConfig().whitelistedPaths);
  const finalFindings = Array.from(byPath.values()).map((f) => ({
    ...f,
    whitelisted: finalWhitelist.has(f.fullPath),
  }));

  const report: WebShieldScanReport = {
    status: "idle",
    startedAt: null,
    lastRunAt: new Date().toISOString(),
    engine,
    scannedDomains: validSites.length,
    progressCurrent: validSites.length,
    progressTotal: validSites.length,
    currentDomain: null,
    currentStep: null,
    findings: finalFindings,
    scheduleEnabled: fs.existsSync(CRON_FILE),
    ...(scanErrors.length > 0 ? { error: scanErrors.join(" · ").slice(0, 240) } : {}),
  };
  writeJsonAtomic(SCAN_FILE, report);
  return report;
}

let scanInFlight = false;

export function startWebMalwareScanAsync(): { started: boolean; report: WebShieldScanReport } {
  const current = readScanReport();
  if (scanInFlight || current.status === "running") {
    return { started: false, report: current };
  }
  scanInFlight = true;
  const runningReport: WebShieldScanReport = {
    ...current,
    status: "running",
    startedAt: new Date().toISOString(),
    error: undefined,
  };
  writeJsonAtomic(SCAN_FILE, runningReport);

  void runWebMalwareScan()
    .catch((err) => {
      const failed: WebShieldScanReport = {
        ...readScanReport(),
        status: "idle",
        startedAt: null,
        error: err instanceof Error ? err.message : "Erro inesperado na varredura ClamAV.",
      };
      writeJsonAtomic(SCAN_FILE, failed);
    })
    .finally(() => {
      scanInFlight = false;
    });

  return { started: true, report: runningReport };
}

function buildCronScanScript(): string {
  return `#!/usr/bin/env node
// Managed by MHost Web Shield — Weekly ClamAV + Uploads PHP Scanner
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const STATE_DIR = "/var/lib/mhost";
const CONFIG_FILE = path.join(STATE_DIR, "web-shield-config.json");
const SCAN_FILE = path.join(STATE_DIR, "web-shield-scan.json");

function fid(full) {
  return crypto.createHash("sha256").update(full).digest("hex").slice(0, 16);
}

function readWhitelist() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return new Set();
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    return new Set(Array.isArray(raw.whitelistedPaths) ? raw.whitelistedPaths : []);
  } catch {
    return new Set();
  }
}

function atomicWriteJson(filePath, obj) {
  fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o750 });
  const tmp = filePath + ".tmp." + process.pid + "." + crypto.randomBytes(4).toString("hex");
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o640 });
  fs.renameSync(tmp, filePath);
}

// Evita sobrepor um scan manual já em execução e grava lock status=running
let prevReport = { lastRunAt: null, engine: "none", scannedDomains: 0, findings: [], scheduleEnabled: true };
try {
  if (fs.existsSync(SCAN_FILE)) {
    prevReport = JSON.parse(fs.readFileSync(SCAN_FILE, "utf8"));
    if (prevReport.status === "running" && prevReport.startedAt && Date.now() - new Date(prevReport.startedAt).getTime() < 45 * 60 * 1000) {
      console.log(\`[\${new Date().toISOString()}] Scan já em andamento, ignorando ciclo cron.\`);
      process.exit(0);
    }
  }
} catch {}

atomicWriteJson(SCAN_FILE, { ...prevReport, status: "running", startedAt: new Date().toISOString(), error: undefined });

try {
  const sites = [];
  let homeOwners = [];
  try { homeOwners = fs.readdirSync("/home"); } catch {}
  for (const owner of homeOwners) {
    try {
      const webDir = path.join("/home", owner, "web");
      if (!fs.existsSync(webDir) || !fs.statSync(webDir).isDirectory()) continue;
      for (const domain of fs.readdirSync(webDir)) {
        const pub = path.join(webDir, domain, "public_html");
        if (fs.existsSync(pub) && fs.statSync(pub).isDirectory()) sites.push({ owner, domain, pub });
      }
    } catch {}
  }

  const byPath = new Map();
  const walk = (baseDir, dir, depth, owner, domain) => {
    if (depth > 7) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".git" || ent.name === "vendor" || ent.name === "cache") continue;
        walk(baseDir, full, depth + 1, owner, domain);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith(".php")) {
        const rel = path.relative(baseDir, full);
        if (!/(?:^|\\/)uploads\\//i.test(rel)) continue;
        let size = 0;
        try { size = fs.statSync(full).size; } catch { continue; }
        if (ent.name.toLowerCase() === "index.php" && size <= 64) continue;
        byPath.set(full, {
          id: fid(full), owner, domain, relativePath: rel, fullPath: full, sizeBytes: size,
          detector: "uploads-php",
          signature: size === 0 ? "PHP suspeito em uploads (0 B)" : "Arquivo PHP executável em uploads/",
          severity: /eval|shell|shit|wso|c99|r57/i.test(ent.name) ? "high" : "medium",
        });
      }
    }
  };

  let engine = "clamscan";
  try {
    const active = execFileSync("systemctl", ["is-active", "clamav-daemon"], { encoding: "utf8", timeout: 5000 }).trim();
    if (active === "active") engine = "clamdscan";
  } catch {}

  const startedAt = new Date().toISOString();
  const scanErrors = [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    atomicWriteJson(SCAN_FILE, {
      ...prevReport, status: "running", startedAt, engine,
      progressCurrent: i + 1, progressTotal: sites.length, currentDomain: s.domain, currentStep: "uploads",
      findings: Array.from(byPath.values()), scheduleEnabled: true,
    });
    walk(s.pub, s.pub, 0, s.owner, s.domain);

    atomicWriteJson(SCAN_FILE, {
      ...prevReport, status: "running", startedAt, engine,
      progressCurrent: i + 1, progressTotal: sites.length, currentDomain: s.domain, currentStep: "clamav",
      findings: Array.from(byPath.values()), scheduleEnabled: true,
    });
    const args = engine === "clamdscan"
      ? ["--multiscan", "--fdpass", "--no-summary", "--infected", s.pub]
      : ["-r", "--no-summary", "--infected", s.pub];
    try {
      execFileSync(engine, args, { encoding: "utf8", timeout: 600000, maxBuffer: 25 * 1024 * 1024 });
    } catch (err) {
      const stdout = String(err?.stdout || "");
      const stderr = String(err?.stderr || "").trim();
      const statusNum = typeof err?.status === "number" ? err.status : null;
      for (const line of stdout.split("\\n")) {
        const m = line.match(/^(\\/home\\/([^/]+)\\/web\\/([^/]+)\\/public_html\\/(.+?)):\\s+(.+?)\\s+FOUND$/);
        if (!m) continue;
        const [, fullPath, owner, domain, relativePath, signature] = m;
        let sizeBytes = 0;
        try { sizeBytes = fs.statSync(fullPath).size; } catch {}
        byPath.set(fullPath, {
          id: fid(fullPath), owner, domain, relativePath, fullPath, sizeBytes,
          detector: "clamav", signature, severity: "high",
        });
      }
      const cleaned = stderr.replace(/LibClamAV Warning:\\s*cli_realpath:\\s*Invalid arguments\\.?/gi, "");
      const meaningful = Array.from(new Set(cleaned.split(/\\r?\\n/).map((l) => l.trim()).filter(Boolean)));
      if (err?.killed || err?.signal === "SIGTERM" || err?.code === "ETIMEDOUT") {
        const msg = \`Tempo limite (10 min) excedido ao escanear \${s.domain}.\`;
        if (!scanErrors.includes(msg)) scanErrors.push(msg);
      } else if (statusNum !== 1 && !(statusNum === 2 && meaningful.length === 0)) {
        const reason = statusNum !== null ? \`código \${statusNum}\` : String(err?.code || "erro");
        const msg = meaningful.length > 0 ? \`\${s.domain}: \${meaningful.join(" · ")}\` : \`\${s.domain}: ClamAV falhou (\${reason})\`;
        if (!scanErrors.includes(msg)) scanErrors.push(msg);
      }
    }
  }

  const wl = readWhitelist();
  const findings = Array.from(byPath.values()).map((f) => ({ ...f, whitelisted: wl.has(f.fullPath) }));
  const report = {
    status: "idle",
    startedAt: null,
    lastRunAt: new Date().toISOString(),
    engine,
    scannedDomains: sites.length,
    progressCurrent: sites.length,
    progressTotal: sites.length,
    currentDomain: null,
    currentStep: null,
    findings,
    scheduleEnabled: true,
    ...(scanErrors.length > 0 ? { error: scanErrors.join(" · ").slice(0, 240) } : {}),
  };
  atomicWriteJson(SCAN_FILE, report);
  console.log(\`[\${report.lastRunAt}] MHost Web Shield scan concluído: \${sites.length} domínios, \${findings.filter((f) => !f.whitelisted).length} alerta(s).\`);
} catch (fatal) {
  const msg = fatal instanceof Error ? fatal.message : String(fatal);
  atomicWriteJson(SCAN_FILE, { ...prevReport, status: "idle", startedAt: null, error: msg });
  console.error(\`[\${new Date().toISOString()}] Erro fatal no scan cron: \${msg}\`);
  process.exit(1);
}
`;
}

export function saveScanSchedule(input: Partial<ScanScheduleConfig>): ScanScheduleConfig {
  const schedule = normalizeScanSchedule(input);
  const cfg = readConfig();
  saveConfig({ ...cfg, scanSchedule: schedule });

  if (schedule.frequency === "off") {
    if (fs.existsSync(CRON_FILE)) fs.unlinkSync(CRON_FILE);
    if (fs.existsSync(CRON_SCRIPT)) fs.unlinkSync(CRON_SCRIPT);
    return schedule;
  }

  fs.writeFileSync(CRON_SCRIPT, buildCronScanScript(), { mode: 0o750 });
  const nodeBin = process.execPath || "/usr/bin/node";
  const expr = buildCronExpr(schedule);
  const content = [
    `# MHost Web Shield — Varredura automática ClamAV (${schedule.frequency})`,
    "SHELL=/bin/bash",
    "PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin",
    `${expr} root ${nodeBin} ${CRON_SCRIPT} >> /var/log/mhost-web-shield-scan.log 2>&1`,
    "",
  ].join("\n");
  fs.writeFileSync(CRON_FILE, content, { mode: 0o644 });
  return schedule;
}

export function setScanSchedule(enabled: boolean): boolean {
  const cfg = readConfig();
  const base = normalizeScanSchedule(cfg.scanSchedule, true);
  if (enabled) {
    saveScanSchedule({ ...base, frequency: base.frequency === "off" ? "weekly" : base.frequency });
    return true;
  }
  saveScanSchedule({ ...base, frequency: "off" });
  return false;
}

const PUBLIC_HTML_FILE_RE = /^\/home\/([a-zA-Z0-9._-]+)\/web\/([a-z0-9.-]+)\/public_html\/(.+)$/;

export function quarantineFinding(rawFullPath: string): { quarantinedTo: string } {
  let rawStat: fs.Stats;
  try {
    rawStat = fs.lstatSync(rawFullPath);
  } catch (err: unknown) {
    const code = typeof err === "object" && err && "code" in err ? String((err as { code?: unknown }).code) : "";
    if (code === "ENOENT") {
      throw new Error("Arquivo não encontrado (talvez já tenha sido removido ou movido para quarentena).");
    }
    throw err;
  }
  if (rawStat.isSymbolicLink() || !rawStat.isFile()) {
    throw new Error("Apenas arquivos regulares (não diretórios nem symlinks) podem ser movidos para quarentena.");
  }
  const resolved = fs.realpathSync(rawFullPath);
  const m = resolved.match(PUBLIC_HTML_FILE_RE);
  if (!m) {
    throw new Error("Caminho inválido: apenas arquivos dentro de public_html podem ir para quarentena.");
  }
  const [, owner, domain] = m;
  if (!fs.existsSync(QUARANTINE_DIR)) {
    fs.mkdirSync(QUARANTINE_DIR, { recursive: true, mode: 0o700 });
  }
  const safeBase = path.basename(resolved).replace(/[^a-zA-Z0-9._-]/g, "_");
  const dest = path.join(QUARANTINE_DIR, `${Date.now()}_${owner}_${domain}_${safeBase}`);
  try {
    fs.renameSync(resolved, dest);
  } catch (err: unknown) {
    const code = typeof err === "object" && err && "code" in err ? String((err as { code?: unknown }).code) : "";
    if (code !== "EXDEV") throw err;
    fs.copyFileSync(resolved, dest);
    fs.chmodSync(dest, 0o000);
    fs.unlinkSync(resolved);
  }
  fs.chmodSync(dest, 0o000);

  // Remove do relatório salvo
  const report = readScanReport();
  report.findings = report.findings.filter((f) => f.fullPath !== rawFullPath && f.fullPath !== resolved);
  writeJsonAtomic(SCAN_FILE, report);
  return { quarantinedTo: dest };
}

export function whitelistFinding(rawFullPath: string): void {
  const resolved = fs.existsSync(rawFullPath) ? fs.realpathSync(rawFullPath) : path.resolve(rawFullPath);
  if (!PUBLIC_HTML_FILE_RE.test(resolved)) {
    throw new Error("Caminho inválido: apenas arquivos dentro de public_html podem entrar na whitelist.");
  }
  const cfg = readConfig();
  if (!cfg.whitelistedPaths.includes(resolved)) {
    cfg.whitelistedPaths.push(resolved);
    saveConfig(cfg);
  }
  const report = readScanReport();
  report.findings = report.findings.map((f) =>
    f.fullPath === rawFullPath || f.fullPath === resolved ? { ...f, whitelisted: true } : f
  );
  writeJsonAtomic(SCAN_FILE, report);
}

export async function enableRecommendedWebShield(): Promise<{ enabledDomains: number }> {
  // 1. Ativa as 3 jails Fail2ban com proteção Cloudflare + Whitelist
  await syncFail2banWebJails({
    "mhost-wp-login": true,
    "mhost-web-scanner": true,
    "mhost-xmlrpc-flood": true,
  });

  // 2. Aplica Nginx WAF seguro em lote com rollback transacional caso nginx -t falhe
  const hosted = await listAllHostedDomains();
  const batchBackups = new Map<string, string | null>();
  const cfgBefore = readConfig();
  const nextDomains = { ...cfgBefore.domains };
  let count = 0;

  try {
    for (const { owner, domain } of hosted) {
      if (owner === "mhostadmin") continue; // preserva domínios do próprio painel MHost
      const confDir = `/home/${owner}/conf/web/${domain}`;
      if (!fs.existsSync(confDir)) continue;

      for (const fname of ["nginx.ssl.conf_mhost_waf", "nginx.conf_mhost_waf"]) {
        const fpath = path.join(confDir, fname);
        if (!batchBackups.has(fpath)) {
          batchBackups.set(fpath, fs.existsSync(fpath) ? fs.readFileSync(fpath, "utf8") : null);
        }
      }

      const { stack, hasJetpack } = detectDomainStack(owner, domain);
      const rules = defaultRulesForDomain(stack, hasJetpack);
      const isComplexSuite = stack.includes("Nextcloud") || stack.includes("Dolibarr") || stack.includes("EspoCRM");
      const mode: WafMode = isComplexSuite ? "monitor" : "block";
      await applyDomainWaf(owner, domain, mode, rules, true);
      nextDomains[`${owner}/${domain}`] = { mode, rules };
      count++;
    }

    if (count > 0) {
      await execFileAsync("nginx", ["-t"], { timeout: 10000 });
      await execFileAsync("systemctl", ["reload", "nginx"], { timeout: 10000 });
      saveConfig({ ...cfgBefore, domains: nextDomains });
    }
  } catch (err) {
    for (const [fpath, prev] of batchBackups.entries()) {
      try {
        if (prev === null) {
          if (fs.existsSync(fpath)) fs.unlinkSync(fpath);
        } else {
          fs.writeFileSync(fpath, prev, { mode: 0o644 });
        }
      } catch {
        // ignore rollback error
      }
    }
    saveConfig(cfgBefore);
    throw new Error(`Falha ao validar Nginx no lote WAF (rollback completo aplicado): ${err instanceof Error ? err.message : String(err)}`);
  }

  // 3. Ativa agendamento semanal ClamAV
  setScanSchedule(true);
  return { enabledDomains: count };
}

export async function getWebShieldState(): Promise<WebShieldState> {
  const cfg = readConfig();
  const [clamavActive, fail2banActive, hosted] = await Promise.all([
    isServiceActive("clamav-daemon"),
    isServiceActive("fail2ban"),
    listAllHostedDomains(),
  ]);

  const jails: WebShieldJailStatus[] = await Promise.all(
    (Object.keys(JAIL_META) as WebShieldJailId[]).map(async (id) => {
      const counts = await readJailCounts(id);
      return {
        id,
        label: JAIL_META[id].label,
        description: JAIL_META[id].description,
        enabled: fail2banActive ? counts.active : Boolean(cfg.jails[id]),
        currentlyBanned: counts.current,
        totalBanned: counts.total,
      };
    })
  );

  const domains: DomainWafState[] = hosted.map(({ owner, domain }) => {
    const { stack, hasJetpack, hasCustomSecurity } = detectDomainStack(owner, domain);
    const saved = cfg.domains[`${owner}/${domain}`];
    const hasFile =
      fs.existsSync(`/home/${owner}/conf/web/${domain}/nginx.ssl.conf_mhost_waf`) ||
      fs.existsSync(`/home/${owner}/conf/web/${domain}/nginx.conf_mhost_waf`);
    return {
      owner,
      domain,
      stack,
      hasJetpack,
      hasCustomSecurity,
      mode: saved?.mode || (hasFile ? "block" : "off"),
      rules: saved?.rules || defaultRulesForDomain(stack, hasJetpack),
    };
  });

  const cronExists = fs.existsSync(CRON_FILE);
  return {
    cloudflareRealIpActive: detectCloudflareRealIp().active,
    clamavActive,
    fail2banActive,
    underAttackActive: fs.existsSync("/etc/fail2ban/jail.d/mhost-under-attack.local"),
    banTimings: normalizeBanTimings(cfg.banTimings),
    scanSchedule: normalizeScanSchedule(cfg.scanSchedule, cronExists),
    jails,
    domains,
    scan: readScanReport(),
  };
}
