import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { safeToken } from "./local-hestia";

const execFileAsync = promisify(execFile);

export type DomainWebmailMode = "mhost" | "roundcube";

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

function buildMailProxySnippet(): string {
  return [
    "# MHost Native Webmail (White-Label Proxy — URL limpa sem redirect)",
    "location ^~ /api/panel/ { return 404; }",
    "location ^~ /api/auth/  { return 404; }",
    "location = / {",
    "    proxy_pass http://127.0.0.1:3000/mail;",
    "    proxy_http_version 1.1;",
    "    proxy_set_header Host $host;",
    "    proxy_set_header X-Real-IP $remote_addr;",
    "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "    proxy_set_header X-Forwarded-Proto $scheme;",
    "    proxy_set_header X-Forwarded-Host $host;",
    "}",
    "location ^~ /mail {",
    "    proxy_pass http://127.0.0.1:3000;",
    "    proxy_http_version 1.1;",
    "    proxy_set_header Host $host;",
    "    proxy_set_header X-Real-IP $remote_addr;",
    "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "    proxy_set_header X-Forwarded-Proto $scheme;",
    "    proxy_set_header X-Forwarded-Host $host;",
    "}",
    "location ^~ /api/mail/ {",
    "    proxy_pass http://127.0.0.1:3000;",
    "    proxy_http_version 1.1;",
    "    proxy_set_header Host $host;",
    "    proxy_set_header X-Real-IP $remote_addr;",
    "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "    proxy_set_header X-Forwarded-Proto $scheme;",
    "    proxy_set_header X-Forwarded-Host $host;",
    "    client_max_body_size 50m;",
    "}",
    "location ^~ /_next/ {",
    "    proxy_pass http://127.0.0.1:3000;",
    "    proxy_http_version 1.1;",
    "    proxy_set_header Host $host;",
    "    proxy_set_header X-Forwarded-Proto $scheme;",
    "}",
    "location = /icon.svg {",
    "    proxy_pass http://127.0.0.1:3000;",
    "    proxy_http_version 1.1;",
    "    proxy_set_header Host $host;",
    "}",
    "",
  ].join("\n");
}

function buildWebRedirectSnippet(domain: string, mode: DomainWebmailMode): string {
  if (mode === "mhost") {
    return [
      "# MHost Native Webmail on /mail (URL limpa sem redirect)",
      "location = /mail {",
      "    proxy_pass http://127.0.0.1:3000/mail;",
      "    proxy_http_version 1.1;",
      "    proxy_set_header Host $host;",
      "    proxy_set_header X-Real-IP $remote_addr;",
      "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
      "    proxy_set_header X-Forwarded-Proto $scheme;",
      "    proxy_set_header X-Forwarded-Host $host;",
      "}",
      "location ^~ /mail/ {",
      "    proxy_pass http://127.0.0.1:3000;",
      "    proxy_http_version 1.1;",
      "    proxy_set_header Host $host;",
      "    proxy_set_header X-Real-IP $remote_addr;",
      "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
      "    proxy_set_header X-Forwarded-Proto $scheme;",
      "    proxy_set_header X-Forwarded-Host $host;",
      "}",
      "location ^~ /api/mail/ {",
      "    proxy_pass http://127.0.0.1:3000;",
      "    proxy_http_version 1.1;",
      "    proxy_set_header Host $host;",
      "    proxy_set_header X-Real-IP $remote_addr;",
      "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
      "    proxy_set_header X-Forwarded-Proto $scheme;",
      "    proxy_set_header X-Forwarded-Host $host;",
      "    client_max_body_size 50m;",
      "}",
      "location ^~ /_next/ {",
      "    try_files $uri @mhost_mail_assets;",
      "}",
      "location = /icon.svg {",
      "    try_files $uri @mhost_mail_assets;",
      "}",
      "location @mhost_mail_assets {",
      "    proxy_pass http://127.0.0.1:3000;",
      "    proxy_http_version 1.1;",
      "    proxy_set_header Host $host;",
      "    proxy_set_header X-Forwarded-Proto $scheme;",
      "}",
      "",
    ].join("\n");
  }
  return [
    "# MHost White-Label /mail redirect (Roundcube)",
    `location = /mail  { return 302 https://webmail.${domain}/; }`,
    `location = /mail/ { return 302 https://webmail.${domain}/; }`,
    "",
  ].join("\n");
}

export function getDomainWebmailMode(owner: string, domain: string): DomainWebmailMode {
  const safeOwner = assertStrictOwner(owner);
  const safeDom = assertStrictDomain(domain);
  const mailDir = path.join("/home", safeOwner, "conf", "mail", safeDom);
  const modeFile = path.join(mailDir, ".mhost-webmail-mode");
  try {
    if (fs.existsSync(modeFile)) {
      const raw = fs.readFileSync(modeFile, "utf8").trim().toLowerCase();
      if (raw === "roundcube") return "roundcube";
      if (raw === "mhost") return "mhost";
    }
    if (fs.existsSync(path.join(mailDir, "nginx.ssl.conf_mhost_webmail"))) return "mhost";
  } catch {
    // ignore read error
  }
  return "mhost";
}

export async function setDomainWebmailMode(
  owner: string,
  domain: string,
  mode: DomainWebmailMode,
  reloadNginx = true,
): Promise<{ ok: boolean; mode: DomainWebmailMode; message: string }> {
  const safeOwner = assertStrictOwner(owner);
  const safeDom = assertStrictDomain(domain);
  const mailDir = path.join("/home", safeOwner, "conf", "mail", safeDom);
  const webDir = path.join("/home", safeOwner, "conf", "web", safeDom);

  const trackedFiles = [
    path.join(mailDir, "nginx.ssl.conf_mhost_webmail"),
    path.join(mailDir, "nginx.conf_mhost_webmail"),
    path.join(mailDir, ".mhost-webmail-mode"),
    path.join(webDir, "nginx.ssl.conf_mhost_mail"),
    path.join(webDir, "nginx.conf_mhost_mail"),
  ];

  // Snapshot previous file contents for automatic rollback if nginx -t fails
  const snapshots = new Map<string, string | null>();
  for (const fp of trackedFiles) {
    try {
      snapshots.set(fp, fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : null);
    } catch {
      snapshots.set(fp, null);
    }
  }

  const restoreSnapshots = () => {
    for (const [fp, prev] of snapshots.entries()) {
      try {
        if (prev === null) {
          if (fs.existsSync(fp)) fs.unlinkSync(fp);
        } else {
          fs.writeFileSync(fp, prev, { mode: 0o644 });
        }
      } catch {
        // ignore rollback error
      }
    }
  };

  try {
    if (fs.existsSync(mailDir)) {
      const sslFile = path.join(mailDir, "nginx.ssl.conf_mhost_webmail");
      const httpFile = path.join(mailDir, "nginx.conf_mhost_webmail");
      if (mode === "mhost") {
        const snippet = buildMailProxySnippet();
        fs.writeFileSync(sslFile, snippet, { mode: 0o644 });
        fs.writeFileSync(httpFile, snippet, { mode: 0o644 });
      } else {
        if (fs.existsSync(sslFile)) fs.unlinkSync(sslFile);
        if (fs.existsSync(httpFile)) fs.unlinkSync(httpFile);
      }
      fs.writeFileSync(path.join(mailDir, ".mhost-webmail-mode"), `${mode}\n`, { mode: 0o644 });
    }

    if (fs.existsSync(webDir)) {
      const webSnippet = buildWebRedirectSnippet(safeDom, mode);
      fs.writeFileSync(path.join(webDir, "nginx.ssl.conf_mhost_mail"), webSnippet, { mode: 0o644 });
      fs.writeFileSync(path.join(webDir, "nginx.conf_mhost_mail"), webSnippet, { mode: 0o644 });
    }

    if (reloadNginx) {
      try {
        await execFileAsync("nginx", ["-t"], { timeout: 10000 });
        await execFileAsync("systemctl", ["reload", "nginx"], { timeout: 15000 });
      } catch (err: unknown) {
        restoreSnapshots();
        const e = err as { stderr?: string; message?: string };
        return {
          ok: false,
          mode: getDomainWebmailMode(safeOwner, safeDom),
          message: `Falha na validação do Nginx (rollback automático aplicado): ${(e.stderr || e.message || "").trim().slice(0, 180)}`,
        };
      }
    }

    return {
      ok: true,
      mode,
      message:
        mode === "mhost"
          ? `Webmail de ${safeDom} configurado para MHost Mail (https://webmail.${safeDom} e https://${safeDom}/mail).`
          : `Webmail de ${safeDom} configurado para Roundcube (https://webmail.${safeDom} e https://${safeDom}/mail).`,
    };
  } catch (err: unknown) {
    restoreSnapshots();
    return {
      ok: false,
      mode: getDomainWebmailMode(safeOwner, safeDom),
      message: err instanceof Error ? err.message : "Erro ao configurar webmail do domínio.",
    };
  }
}
