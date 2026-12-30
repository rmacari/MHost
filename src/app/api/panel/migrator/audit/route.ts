import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { getDecryptedMigrationSecret } from "@/lib/migrator-profiles";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";
import { ensureMigrationPublicKey } from "@/lib/panel/migrator-key";

interface AuditDomainInput {
  domain: string;
  docroot?: string;
}

interface AuditDbInput {
  name: string;
  domain: string;
}

interface DomainAuditRow {
  domain: string;
  owner: string;
  httpCode: string;
  dbError: boolean;
  sslValid: boolean;
  destMb: number;
  srcMb: number | null;
  dbCount: number;
  destTables: number;
  srcTables: number | null;
  status: "ok" | "warn" | "error";
  note: string;
}

function isSafeDocroot(docroot: string): boolean {
  return docroot.startsWith("/") && !docroot.includes("..") && /^[a-zA-Z0-9/._-]+$/.test(docroot);
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Acesso restrito ao administrador." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    host?: string;
    port?: number;
    sshUser?: string;
    domains?: AuditDomainInput[];
    databases?: AuditDbInput[];
  };

  const domains = (body.domains ?? []).slice(0, 80);
  const databases = (body.databases ?? []).slice(0, 200);
  if (domains.length === 0) {
    return NextResponse.json({ ok: false, error: "Nenhum domínio para auditar." }, { status: 400 });
  }

  const safeDomains = domains.map((d) => ({
    domain: safeToken(d.domain, "Domínio"),
    docroot: d.docroot && isSafeDocroot(d.docroot) ? d.docroot : "",
  }));
  const safeDbs = databases.map((d) => ({
    name: safeToken(d.name, "Banco"),
    domain: safeToken(d.domain, "Domínio"),
  }));

  // 1) Local destination audit (HTTP, du -sm, SSL, MariaDB tables, Rspamd, public IP)
  const localChecks = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    'TARGET_IP="$(v-list-sys-ips plain 2>/dev/null | head -n1 | awk \'{print $1}\' || true)"',
    '[ -z "$TARGET_IP" ] && TARGET_IP="$(hostname -I 2>/dev/null | awk \'{print $1}\' || true)"',
    '[ -z "$TARGET_IP" ] && TARGET_IP="127.0.0.1"',
    'echo "===IP==="; curl -4s --max-time 4 https://api.ipify.org || echo "$TARGET_IP"',
    'echo "===RSPAMD==="; rspamadm configtest >/dev/null 2>&1 && echo "OK" || echo "ERR"',
    'echo "===DBTABLES==="; mariadb -N -B -e "SELECT table_schema, COUNT(*) FROM information_schema.TABLES WHERE table_schema NOT IN (\'information_schema\',\'mysql\',\'performance_schema\',\'sys\') GROUP BY table_schema;" 2>/dev/null || true',
    'echo "===DOMS==="',
    ...safeDomains.map(({ domain }) =>
      `O="$(v-search-domain-owner '${domain}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"; ` +
        `MB="0"; [ -n "$O" ] && [ -d "/home/$O/web/${domain}/public_html" ] && MB="$(du -sm "/home/$O/web/${domain}/public_html" 2>/dev/null | awk '{print $1}' || echo 0)"; ` +
        `SSL="0"; [ -n "$O" ] && [ -s "/home/$O/conf/web/${domain}/ssl/${domain}.crt" ] && openssl x509 -in "/home/$O/conf/web/${domain}/ssl/${domain}.crt" -noout -checkend 0 >/dev/null 2>&1 && SSL="1"; ` +
        `BODY_TMP="$(mktemp)"; CODE="$(curl -k -sSL --max-time 6 --max-redirs 3 --resolve "${domain}:443:$TARGET_IP" --resolve "${domain}:80:$TARGET_IP" --resolve "www.${domain}:443:$TARGET_IP" --resolve "www.${domain}:80:$TARGET_IP" -o "$BODY_TMP" -w '%{http_code}' 'https://${domain}/' 2>/dev/null || true)"; ` +
        `[ -z "$CODE" ] && CODE="000"; ` +
        `if [ "$CODE" = "000" ]; then CODE="$(curl -sSL --max-time 6 --max-redirs 3 --resolve "${domain}:80:$TARGET_IP" --resolve "${domain}:443:$TARGET_IP" --resolve "www.${domain}:80:$TARGET_IP" --resolve "www.${domain}:443:$TARGET_IP" -o "$BODY_TMP" -w '%{http_code}' 'http://${domain}/' 2>/dev/null || true)"; [ -z "$CODE" ] && CODE="000"; fi; ` +
        `DBERR="0"; grep -qiE "Error establishing a database connection|SQLSTATE\\[|Access denied for user|Fatal error:" "$BODY_TMP" 2>/dev/null && DBERR="1"; rm -f "$BODY_TMP"; ` +
        `echo "${domain}|$O|$CODE|$DBERR|$SSL|$MB"`,
    ),
  ].join("\n");

  const localRes = await runOnHost(localChecks, 120000);
  const out = localRes.stdout || "";
  const serverIp = (out.split("===IP===")[1]?.split("===RSPAMD===")[0] || "").trim().split(/\s+/)[0] || "";
  const rspamdOk = (out.split("===RSPAMD===")[1]?.split("===DBTABLES===")[0] || "").trim() === "OK";

  const destTableMap = new Map<string, number>();
  for (const line of (out.split("===DBTABLES===")[1]?.split("===DOMS===")[0] || "").split("\n")) {
    const [schema, cnt] = line.trim().split(/\s+/);
    if (schema) destTableMap.set(schema, Number(cnt) || 0);
  }

  // 2) Optional source comparison via SSH (if host & key available)
  const srcMbMap = new Map<string, number>();
  const srcTableMap = new Map<string, number>();
  if (body.host?.trim()) {
    try {
      const host = safeToken(body.host.trim(), "Host");
      const sshUser = safeToken(body.sshUser || "root", "SSH");
      const sshPort = Number(body.port || 22);
      const { privateKeyPath: defaultKeyPath } = await ensureMigrationPublicKey();
      const customKeyPath = path.join(process.cwd(), "data", "mhost_custom_key");
      if (!fs.existsSync(customKeyPath)) {
        const saved = await getDecryptedMigrationSecret(ctx.actor);
        if (saved && saved.authMode === "key" && saved.secret.trim()) {
          fs.writeFileSync(customKeyPath, saved.secret.replace(/\r/g, "").trim() + "\n", { mode: 0o600 });
        }
      }
      const keyPath = fs.existsSync(customKeyPath) ? customKeyPath : defaultKeyPath;
      const sshOpt = `-i '${keyPath}' -p ${sshPort} -o BatchMode=yes -o ConnectTimeout=8 -o StrictHostKeyChecking=accept-new`;
      const srcScript = [
        'echo "===SRC_TABLES==="',
        'mysql -N -B -e "SELECT table_schema, COUNT(*) FROM information_schema.TABLES WHERE table_schema NOT IN (\'information_schema\',\'mysql\',\'performance_schema\',\'sys\') GROUP BY table_schema;" 2>/dev/null || true',
        'echo "===SRC_DU==="',
        ...safeDomains
          .filter((d) => d.docroot)
          .map((d) => {
            const endsWithPublic = /\/public\/?$/.test(d.docroot);
            const parentDir = endsWithPublic ? d.docroot.replace(/\/public\/?$/, "") : "";
            return endsWithPublic && parentDir
              ? `P='${d.docroot}'; [ -f '${parentDir}/artisan' ] && P='${parentDir}'; echo "${d.domain}|$(du -sm "$P" 2>/dev/null | awk '{print $1}' || echo 0)"`
              : `echo "${d.domain}|$(du -sm '${d.docroot}' 2>/dev/null | awk '{print $1}' || echo 0)"`;
          }),
      ].join("\n");
      const srcRes = await runOnHost(
        `ssh ${sshOpt} '${sshUser}@${host}' bash -s <<'MHOST_AUDIT_EOF'\n${srcScript}\nMHOST_AUDIT_EOF`,
        120000,
      );
      const sOut = srcRes.stdout || "";
      for (const line of (sOut.split("===SRC_TABLES===")[1]?.split("===SRC_DU===")[0] || "").split("\n")) {
        const [schema, cnt] = line.trim().split(/\s+/);
        if (schema) srcTableMap.set(schema, Number(cnt) || 0);
      }
      for (const line of (sOut.split("===SRC_DU===")[1] || "").split("\n")) {
        const [dom, mb] = line.trim().split("|");
        if (dom && mb) srcMbMap.set(dom, Number(mb) || 0);
      }
    } catch {
      // Source comparison is best-effort; local audit still completes
    }
  }

  const rows: DomainAuditRow[] = [];
  for (const line of (out.split("===DOMS===")[1] || "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes("|")) continue;
    const [domain, owner, httpCode, dbErrStr, sslStr, mbStr] = trimmed.split("|");
    const dbError = dbErrStr === "1";
    const sslValid = sslStr === "1";
    const destMb = Number(mbStr) || 0;
    const srcMb = srcMbMap.has(domain) ? srcMbMap.get(domain)! : null;
    const domDbs = safeDbs.filter((d) => d.domain === domain);
    const destTables = domDbs.reduce((acc, d) => acc + (destTableMap.get(d.name) ?? 0), 0);
    const srcTables = domDbs.length > 0 && srcTableMap.size > 0
      ? domDbs.reduce((acc, d) => acc + (srcTableMap.get(d.name) ?? 0), 0)
      : null;

    const codeNum = Number(httpCode) || 0;
    const httpOk = codeNum >= 200 && codeNum < 400;
    let status: "ok" | "warn" | "error" = "ok";
    const notes: string[] = [];

    if (!owner) {
      status = "error";
      notes.push("Domínio não criado no destino");
    } else if (dbError) {
      status = "error";
      notes.push("Erro de conexão com banco/PHP detectado na página");
    } else if (codeNum >= 500 || codeNum === 0) {
      status = "error";
      notes.push(`HTTP ${httpCode}`);
    } else if (!httpOk) {
      status = "warn";
      notes.push(`HTTP ${httpCode} (verifique docroot/índice)`);
    }

    if (srcTables !== null && destTables < srcTables) {
      status = status === "error" ? "error" : "warn";
      notes.push(`Tabelas: ${destTables}/${srcTables}`);
    }
    if (srcMb !== null && srcMb > 20 && destMb < srcMb * 0.85) {
      status = status === "error" ? "error" : "warn";
      notes.push(`Arquivos: ${destMb}MB vs ${srcMb}MB`);
    }
    if (!sslValid && status === "ok") {
      notes.push("Sem SSL (ative após apontar DNS)");
    }

    rows.push({
      domain,
      owner,
      httpCode,
      dbError,
      sslValid,
      destMb,
      srcMb,
      dbCount: domDbs.length,
      destTables,
      srcTables,
      status,
      note: notes.join(" · ") || "Espelho OK",
    });
  }

  const hostsLines = serverIp
    ? [
        `# Teste MHost (${serverIp}) — remova após virar o DNS`,
        ...safeDomains.map((d) => `${serverIp} ${d.domain} www.${d.domain}`),
      ].join("\n")
    : "";

  return NextResponse.json({
    ok: true,
    serverIp,
    rspamdOk,
    summary: {
      total: rows.length,
      ok: rows.filter((r) => r.status === "ok").length,
      warn: rows.filter((r) => r.status === "warn").length,
      error: rows.filter((r) => r.status === "error").length,
    },
    rows,
    hostsBlock: hostsLines,
  });
}
