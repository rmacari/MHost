import type { ServerRecord } from "../db/schema";
import { runSshCommand } from "../ssh";
import { inspectPleskServer } from "./plesk";
import type { DatabaseItem, MailItem, MigratedAccountItem, MigratedPlanItem, PanelInventory, SiteItem, SourceKind } from "./types";

function slugify(raw: string, fallback = "default"): string {
  const s = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28);
  return s || fallback;
}

const LABELS: Record<SourceKind, string> = {
  plesk: "Plesk",
  cpanel: "cPanel / WHM",
  directadmin: "DirectAdmin",
  cyberpanel: "CyberPanel",
  linux_panel: "Painel Linux (Vesta/aaPanel)",
  linux_raw: "Servidor Linux sem painel (Nginx / Apache)",
};

function splitSections(raw: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let cur = "";
  for (const l of raw.split("\n")) {
    const t = l.trim();
    const m = t.match(/^===([A-Z0-9_]+)===$/);
    if (m) {
      cur = m[1];
      out[cur] = [];
    } else if (cur && t) {
      out[cur].push(t);
    }
  }
  return out;
}

export async function inspectUniversalServer(server: ServerRecord): Promise<PanelInventory> {
  const probeCmd = [
    'echo "===OS==="; grep -m1 "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2 | tr -d \'"\' || uname -s',
    'echo "===PHP==="; php -r \'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION.PHP_EOL;\' 2>/dev/null || echo "8.3"',
    'echo "===TYPE==="; if command -v plesk >/dev/null || [ -d /usr/local/psa ]; then echo plesk; elif [ -d /var/cpanel/users ]; then echo cpanel; elif [ -d /usr/local/directadmin ]; then echo directadmin; elif [ -d /usr/local/CyberCP ]; then echo cyberpanel; elif [ -d /usr/local/hestia ] || [ -d /usr/local/vesta ] || [ -d /www/server/panel ]; then echo linux_panel; else echo linux_raw; fi',
    'echo "===SA_FILES==="; ls -1 /etc/spamassassin/*.cf 2>/dev/null | xargs -r -n1 basename | grep -vE "^(65_debian\\.cf|.*\\.bak.*)$" || true',
  ].join(" ; ");

  const probe = await runSshCommand(server, probeCmd, 20000);
  if (probe.exitCode !== 0 && !probe.stdout.includes("===TYPE===")) {
    return {
      panelType: "linux",
      sourceType: "linux_raw",
      sourceLabel: "Indisponível",
      panelVersion: "Erro SSH",
      installed: false,
      sites: [],
      databases: [],
      mails: [],
      wordpressCount: 0,
      notes: [probe.stderr.trim() || "Não foi possível conectar via SSH ao servidor de origem."],
    };
  }

  const p = splitSections(probe.stdout);
  const osName = p.OS?.[0] || "Linux";
  const defaultPhp = p.PHP?.[0] || "8.3";
  const sourceType = (p.TYPE?.[0] || "linux_raw") as SourceKind;
  const spamAssassinFiles = (p.SA_FILES ?? []).filter((f) => /^[a-zA-Z0-9._-]+\.cf$/.test(f));

  if (sourceType === "plesk") {
    const inv = await inspectPleskServer(server);
    return { ...inv, sourceType: "plesk", sourceLabel: LABELS.plesk, osName, spamAssassinFiles };
  }

  const discoverSitesCmd =
    sourceType === "cpanel"
      ? `awk -F': ' '{split($2,a,"=="); print $1 "\t" a[1] "\t" a[5]}' /etc/userdatadomains 2>/dev/null | head -n 200`
      : sourceType === "directadmin"
        ? `awk -F': ' '{print $1 "\t" $2 "\t/home/" $2 "/domains/" $1 "/public_html"}' /etc/virtual/domainowners 2>/dev/null | head -n 200`
        : sourceType === "cyberpanel"
          ? `for d in /home/*/public_html; do [ -d "$d" ] && dom=$(basename "$(dirname "$d")") && echo "$dom\t$dom\t$d"; done`
          : sourceType === "linux_panel"
            ? `for d in /home/*/web/*/public_html /www/wwwroot/*; do [ -d "$d" ] || continue; dom=$(echo "$d" | sed -E 's|.*/web/([^/]+)/public_html|\\1|; s|.*/wwwroot/([^/]+)|\\1|'); usr=$(echo "$d" | awk -F/ '{print ($2=="home"?$3:"www")}'); echo "$dom\t$usr\t$d"; done`
            : `python3 -c '
import glob, re, os
seen = set()
for pat in ["/etc/nginx/sites-enabled/*", "/etc/nginx/conf.d/*.conf"]:
  for f in glob.glob(pat):
    if not os.path.isfile(f): continue
    txt = open(f, errors="ignore").read()
    for blk in re.split(r"server\\s*\\{", txt)[1:]:
      sn = re.search(r"server_name\\s+([^;]+);", blk)
      rt = re.search(r"\\broot\\s+([^;]+);", blk)
      if sn and rt:
        for d in sn.group(1).split():
          if "." in d and not d.startswith("_") and not d.startswith("*") and d not in seen:
            seen.add(d); print(f"{d}\\twww-data\\t{rt.group(1).strip()}")
for f in glob.glob("/etc/apache2/sites-enabled/*.conf") + glob.glob("/etc/httpd/conf.d/*.conf"):
  if not os.path.isfile(f): continue
  txt = open(f, errors="ignore").read()
  sn = re.search(r"ServerName\\s+(\\S+)", txt)
  rt = re.search(r"DocumentRoot\\s+\"?([^\s\"]+)", txt)
  if sn and rt and "." in sn.group(1) and sn.group(1) not in seen:
    seen.add(sn.group(1)); print(f"{sn.group(1)}\\twww-data\\t{rt.group(1).strip()}")
' 2>/dev/null`;

  const mailCmd =
    sourceType === "cpanel"
      ? `find /home/*/mail -mindepth 2 -maxdepth 2 -type d 2>/dev/null | awk -F/ '{print $6 "@" $5 "\t" $5 "\t" $3}'`
      : sourceType === "directadmin"
        ? `find /home/*/imap -mindepth 2 -maxdepth 2 -type d 2>/dev/null | awk -F/ '{print $6 "@" $5 "\t" $5 "\t" $3}'`
        : `find /var/vmail /home/vmail -mindepth 2 -maxdepth 2 -type d 2>/dev/null | awk -F/ '{print $(NF) "@" $(NF-1) "\t" $(NF-1) "\tvmail"}'`;

  const extraCmd =
    sourceType === "cpanel"
      ? [
          `echo "===PLANS==="; for f in /var/cpanel/packages/*; do [ -f "$f" ] || continue; n=$(basename "$f"); q=$(grep -m1 '^QUOTA=' "$f"|cut -d= -f2); bw=$(grep -m1 '^BWLIMIT=' "$f"|cut -d= -f2); wd=$(grep -m1 '^MAXADDON=' "$f"|cut -d= -f2); db=$(grep -m1 '^MAXSQL=' "$f"|cut -d= -f2); ml=$(grep -m1 '^MAXPOP=' "$f"|cut -d= -f2); echo "$n\t$q\t$bw\t$wd\t$db\t$ml"; done`,
          `echo "===RESELLERS==="; cut -d: -f1 /var/cpanel/resellers 2>/dev/null || true`,
          `echo "===ACCOUNTS==="; for f in /var/cpanel/users/*; do [ -f "$f" ] || continue; u=$(basename "$f"); o=$(grep -m1 '^OWNER=' "$f"|cut -d= -f2); pl=$(grep -m1 '^PLAN=' "$f"|cut -d= -f2); em=$(grep -m1 '^CONTACTEMAIL=' "$f"|cut -d= -f2); sp=$(grep -m1 '^SUSPENDED=' "$f"|cut -d= -f2); echo "$u\t$o\t$pl\t$em\t$sp"; done`,
        ]
      : sourceType === "directadmin"
        ? [
            `echo "===RESELLERS==="; cat /usr/local/directadmin/data/admin/reseller.list 2>/dev/null || true`,
            `echo "===ACCOUNTS==="; for f in /usr/local/directadmin/data/users/*/user.conf; do [ -f "$f" ] || continue; u=$(basename "$(dirname "$f")"); o=$(grep -m1 '^creator=' "$f"|cut -d= -f2); pl=$(grep -m1 '^package=' "$f"|cut -d= -f2); em=$(grep -m1 '^email=' "$f"|cut -d= -f2); sp=$(grep -m1 '^suspended=' "$f"|cut -d= -f2); echo "$u\t$o\t$pl\t$em\t$sp"; done`,
          ]
        : [];

  const fullCmd = [
    `echo "===SITES==="; ${discoverSitesCmd}`,
    `echo "===DBS==="; mysql -NBe "SHOW DATABASES;" 2>/dev/null | grep -Ev '^(information_schema|performance_schema|mysql|sys|roundcube|phpmyadmin)$' || true`,
    `echo "===MAIL==="; ${mailCmd} | head -n 200`,
    `echo "===RSPAMD==="; find /etc/rspamd/local.d /etc/rspamd/override.d -maxdepth 2 -type f 2>/dev/null | wc -l || echo 0`,
    ...extraCmd,
  ].join(" ; ");

  const res = await runSshCommand(server, fullCmd, 25000);
  const sec = splitSections(res.stdout);

  const resellerSet = new Set((sec.RESELLERS ?? []).map((r) => slugify(r)).filter(Boolean));
  const plans: MigratedPlanItem[] = (sec.PLANS ?? []).map((line) => {
    const [name = "default", q = "unlimited", bw = "unlimited", wd = "unlimited", db = "unlimited", ml = "unlimited"] = line.split("\t");
    const ownerReseller = name.includes("_") && resellerSet.has(slugify(name.split("_")[0])) ? slugify(name.split("_")[0]) : null;
    const norm = (v: string) => (!v || v === "unlimited" || v === "-1" ? "unlimited" : v);
    return { name, safeName: slugify(name), ownerReseller, diskQuotaMb: norm(q), bandwidthMb: norm(bw), webDomains: norm(wd), databases: norm(db), mailDomains: norm(ml) };
  });

  const accounts: MigratedAccountItem[] = (sec.ACCOUNTS ?? []).map((line) => {
    const [u = "", o = "", pl = "default", em = "", sp = "0"] = line.split("\t");
    const username = slugify(u);
    const ownerClean = o && o !== "root" && o !== "admin" && o !== u ? slugify(o) : null;
    return {
      username,
      email: em || `${username}@mhost.local`,
      role: (resellerSet.has(username) ? "reseller" : "client") as "reseller" | "client",
      resellerOwner: ownerClean,
      planName: slugify(pl || "default"),
      suspended: sp === "1" || sp === "yes",
    };
  }).filter((a) => Boolean(a.username));

  const accByUser = new Map(accounts.map((a) => [a.username, a]));

  const sites: SiteItem[] = (sec.SITES ?? [])
    .map((line) => {
      const [domain = "", owner = "root", docroot = ""] = line.split("\t");
      const accUser = slugify(owner, "");
      const acc = accByUser.get(accUser);
      return {
        domain: domain.trim(),
        owner: accUser || owner.trim() || "root",
        accountUser: acc?.username,
        resellerOwner: acc?.resellerOwner ?? null,
        planName: acc?.planName || "default",
        docroot: docroot.trim(),
        phpVersion: defaultPhp,
        sslEnabled: true,
        status: "ativo",
      };
    })
    .filter((s) => s.domain.includes("."));

  const databases: DatabaseItem[] = (sec.DBS ?? []).map((name) => ({
    name: name.trim(),
    domain: sites[0]?.domain || "",
    engine: "mariadb/mysql",
    owner: "root",
  }));

  const mails: MailItem[] = (sec.MAIL ?? [])
    .map((line) => {
      const [address = "", domain = ""] = line.split("\t");
      return { address: address.trim(), domain: domain.trim(), type: "mailbox" as const };
    })
    .filter((m) => m.address.includes("@") && m.domain.includes("."));

  return {
    panelType: "linux",
    sourceType,
    sourceLabel: LABELS[sourceType],
    osName,
    panelVersion: `${LABELS[sourceType]} · ${osName}`,
    installed: true,
    sites,
    databases,
    mails,
    plans,
    accounts,
    rspamdRulesCount: Number((sec.RSPAMD ?? ["0"])[0] || 0),
    spamAssassinFiles,
    wordpressCount: 0,
    notes: [
      `Ambiente detectado: ${LABELS[sourceType]} (${osName})`,
      `${sites.length} site(s), ${databases.length} banco(s) e ${mails.length} caixa(s) de e-mail encontrados.`,
    ],
  };
}
