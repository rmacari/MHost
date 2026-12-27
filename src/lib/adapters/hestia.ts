import type { ServerRecord } from "../db/schema";
import { runSshCommand } from "../ssh";
import type { DatabaseItem, MailItem, PanelInventory, SiteItem } from "./types";

export function getHestiaInstallCommand(hostname: string, adminEmail: string) {
  return [
    "wget -q https://raw.githubusercontent.com/hestiacp/hestiacp/release/install/hst-install.sh",
    `sudo bash hst-install.sh --nginx yes --apache no --phpfpm yes --multiphp yes --vsftpd no --proftpd no --named no --mysql yes --postgresql no --exim yes --dovecot yes --sieve yes --clamav no --spamassassin yes --iptables yes --fail2ban yes --quota no --api yes --interactive no --force --hostname ${hostname} --email ${adminEmail}`,
  ].join(" && \\\n");
}

function safeArg(input: string): string {
  if (!/^[a-zA-Z0-9._@-]+$/.test(input)) {
    throw new Error(`Parâmetro inválido: ${input}`);
  }
  return input;
}

export async function inspectHestiaServer(
  server: ServerRecord
): Promise<PanelInventory> {
  const check = await runSshCommand(
    server,
    'if [ -x /usr/local/hestia/bin/v-list-sys-hestia-updates ]; then echo "INSTALLED"; else echo "MISSING"; fi',
    10000
  );

  if (check.exitCode !== 0) {
    return {
      panelType: "hestia",
      panelVersion: "Offline",
      installed: false,
      sites: [],
      databases: [],
      mails: [],
      wordpressCount: 0,
      notes: [check.stderr.trim() || "Servidor SSH ainda indisponível."],
    };
  }

  if (!check.stdout.includes("INSTALLED")) {
    return {
      panelType: "hestia",
      panelVersion: "Não instalado",
      installed: false,
      sites: [],
      databases: [],
      mails: [],
      wordpressCount: 0,
      notes: [
        "VPS acessível via SSH! Pronto para instalar o HestiaCP (use a aba Novo VPS / HestiaCP).",
      ],
    };
  }

  const cmd = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    'echo "===USERS==="; v-list-users plain | awk \'{print $1}\'',
    'echo "===VER==="; grep "^VERSION=" /usr/local/hestia/conf/hestia.conf | cut -d"\'" -f2',
  ].join(" ; ");

  const res = await runSshCommand(server, cmd, 15000);
  const lines = res.stdout.split("\n").map((l) => l.trim());
  const verIdx = lines.indexOf("===VER===");
  const version = verIdx >= 0 && lines[verIdx + 1] ? lines[verIdx + 1] : "1.9";
  const usersIdx = lines.indexOf("===USERS===");
  const users =
    usersIdx >= 0
      ? lines.slice(usersIdx + 1, verIdx >= 0 ? verIdx : undefined).filter(Boolean)
      : [];

  const sites: SiteItem[] = [];
  const databases: DatabaseItem[] = [];
  const mails: MailItem[] = [];

  for (const user of users) {
    const u = safeArg(user);
    const uCmd = [
      'export PATH="$PATH:/usr/local/hestia/bin"',
      `echo "===W==="; v-list-web-domains ${u} plain 2>/dev/null || true`,
      `echo "===D==="; v-list-databases ${u} plain 2>/dev/null || true`,
      `echo "===M==="; v-list-mail-domains ${u} plain 2>/dev/null || true`,
    ].join(" ; ");
    const uRes = await runSshCommand(server, uCmd, 15000);
    let sec = "";
    for (const raw of uRes.stdout.split("\n")) {
      const l = raw.trim();
      if (l === "===W===" || l === "===D===" || l === "===M===") {
        sec = l;
        continue;
      }
      if (!l) continue;
      const cols = l.split(/\s+/);
      if (sec === "===W===" && cols[0]) {
        sites.push({
          domain: cols[0],
          phpVersion: (cols[4] || "PHP-8_3").replace("PHP-", "").replace("_", "."),
          docroot: `/home/${u}/web/${cols[0]}/public_html`,
          sslEnabled: cols[5] === "yes",
          owner: u,
          status: cols[9] === "yes" ? "suspenso" : "ativo",
        });
      } else if (sec === "===D===" && cols[0]) {
        databases.push({
          name: cols[0],
          domain: "-",
          engine: cols[3] || "mysql",
          owner: u,
        });
      } else if (sec === "===M===" && cols[0]) {
        mails.push({
          address: `*@${cols[0]}`,
          domain: cols[0],
          type: "mailbox",
        });
      }
    }
  }

  return {
    panelType: "hestia",
    panelVersion: `HestiaCP ${version}`,
    installed: true,
    sites,
    databases,
    mails,
    wordpressCount: 0,
    notes: [`${users.length} usuário(s) Linux gerenciados pelo HestiaCP.`],
  };
}

export async function runHestiaAction(
  server: ServerRecord,
  action: "add-domain" | "add-database" | "add-mail" | "enable-ssl",
  payload: Record<string, string>
) {
  const user = safeArg(payload.user || "admin");
  let cmd = 'export PATH="$PATH:/usr/local/hestia/bin" && ';

  if (action === "add-domain") {
    const domain = safeArg(payload.domain);
    cmd += `v-add-web-domain ${user} ${domain}`;
  } else if (action === "enable-ssl") {
    const domain = safeArg(payload.domain);
    cmd += `v-add-letsencrypt-domain ${user} ${domain}`;
  } else if (action === "add-database") {
    const dbName = safeArg(payload.dbName);
    const dbUser = safeArg(payload.dbUser);
    const dbPass = safeArg(payload.dbPass);
    cmd += `v-add-database ${user} ${dbName} ${dbUser} ${dbPass}`;
  } else if (action === "add-mail") {
    const domain = safeArg(payload.domain);
    const account = safeArg(payload.account);
    const password = safeArg(payload.password);
    cmd += `(v-add-mail-domain ${user} ${domain} || true) && v-add-mail-account ${user} ${domain} ${account} ${password}`;
  }

  return runSshCommand(server, cmd, 30000);
}
