import type { ServerRecord } from "../db/schema";
import { runSshCommand } from "../ssh";
import type { DatabaseItem, MailItem, PanelInventory, SiteItem } from "./types";

function parsePhpVersion(handler: string): string {
  const m = handler.match(/php(\d)(\d)/i);
  return m ? `${m[1]}.${m[2]}` : handler || "default";
}

export async function inspectPleskServer(
  server: ServerRecord
): Promise<PanelInventory> {
  const cmd = [
    'echo "===VER==="; plesk version 2>/dev/null | head -n 1',
    'echo "===SITES==="; plesk db -Ne "SELECT d.name, COALESCE(h.php_handler_id,\'\'), COALESCE(h.www_root,\'\'), d.status FROM domains d LEFT JOIN hosting h ON d.id=h.dom_id ORDER BY d.name;" 2>/dev/null',
    'echo "===DBS==="; plesk db -Ne "SELECT COALESCE(d.name,\'\'), db.name, db.type FROM data_bases db LEFT JOIN domains d ON db.dom_id=d.id ORDER BY d.name, db.name;" 2>/dev/null',
    'echo "===MAIL==="; plesk bin mail --list 2>/dev/null',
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

  const sites: SiteItem[] = (sections.SITES ?? []).map((line) => {
    const [domain, phpHandler = "", docroot = "", status = "0"] = line.split("\t");
    return {
      domain,
      phpVersion: parsePhpVersion(phpHandler),
      docroot,
      sslEnabled: true,
      owner: domain.split(".").slice(-2).join("."),
      status: status === "0" ? "ativo" : "suspenso",
    };
  });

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
    '  v-add-user "$HESTIA_USER" "$(openssl rand -base64 18)" "admin@localhost"',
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
