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
  destFiles: number;
  srcFiles: number | null;
  destMailCount: number;
  srcMailCount: number | null;
  destMailMb: number;
  srcMailMb: number | null;
  destMailMsgs: number;
  srcMailMsgs: number | null;
  dbCount: number;
  destTables: number;
  srcTables: number | null;
  destDbMb: number;
  srcDbMb: number | null;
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

  // 1) Local destination audit (HTTP, du -sm, file count, mail count/MB, SSL, MariaDB tables/MB, owner DBs, Rspamd, public IP)
  const localChecks = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    'TARGET_IP="$(v-list-sys-ips plain 2>/dev/null | head -n1 | awk \'{print $1}\' || true)"',
    '[ -z "$TARGET_IP" ] && TARGET_IP="$(hostname -I 2>/dev/null | awk \'{print $1}\' || true)"',
    '[ -z "$TARGET_IP" ] && TARGET_IP="127.0.0.1"',
    'echo "===IP==="; curl -4s --max-time 4 https://api.ipify.org || echo "$TARGET_IP"',
    'echo "===RSPAMD==="; rspamadm configtest >/dev/null 2>&1 && echo "OK" || echo "ERR"',
    'echo "===DBTABLES==="; mariadb -N -B -e "SELECT table_schema, COUNT(*), ROUND(COALESCE(SUM(data_length + index_length), 0) / 1048576) FROM information_schema.TABLES WHERE table_schema NOT IN (\'information_schema\',\'mysql\',\'performance_schema\',\'sys\') GROUP BY table_schema;" 2>/dev/null || true',
    'echo "===OWNER_DBS==="; for F in /usr/local/hestia/data/users/*/db.conf; do [ -s "$F" ] || continue; U="$(basename "$(dirname "$F")")"; awk -F"\'" \'/^DB=/{print "\'"$U"\'|"$2}\' "$F" 2>/dev/null || true; done',
    'echo "===DOMS==="',
    ...safeDomains.map(({ domain }) =>
      `O="$(v-search-domain-owner '${domain}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"; ` +
        `MB="0"; FCNT="0"; if [ -n "$O" ] && [ -d "/home/$O/web/${domain}/public_html" ]; then MB="$(du -sm "/home/$O/web/${domain}/public_html" 2>/dev/null | awk '{print $1}' || echo 0)"; FCNT="$(find "/home/$O/web/${domain}/public_html" -type f 2>/dev/null | wc -l | tr -d '[:space:]' || echo 0)"; fi; ` +
        `MCNT="0"; MMB="0"; MMSG="0"; ` +
        `if [ -n "$O" ] && [ -s "/usr/local/hestia/data/users/$O/mail/${domain}.conf" ]; then MCNT="$(grep -c "^ACCOUNT=" "/usr/local/hestia/data/users/$O/mail/${domain}.conf" 2>/dev/null || echo 0)"; ` +
        `elif [ -n "$O" ] && [ -d "/home/$O/mail/${domain}" ]; then MCNT="$(find "/home/$O/mail/${domain}" -mindepth 1 -maxdepth 1 -type d ! -name '.*' 2>/dev/null | wc -l | tr -d '[:space:]' || echo 0)"; fi; ` +
        `if [ -n "$O" ] && [ -d "/home/$O/mail/${domain}" ]; then MMB="$(du -sm --exclude='dovecot*.index*' --exclude='dovecot.index*' "/home/$O/mail/${domain}" 2>/dev/null | awk '{print $1}' || echo 0)"; MMSG="$(find "/home/$O/mail/${domain}" -type f \\( -path '*/cur/*' -o -path '*/new/*' \\) 2>/dev/null | wc -l | tr -d '[:space:]' || echo 0)"; fi; ` +
        `SSL="0"; [ -n "$O" ] && [ -s "/home/$O/conf/web/${domain}/ssl/${domain}.crt" ] && openssl x509 -in "/home/$O/conf/web/${domain}/ssl/${domain}.crt" -noout -checkend 0 >/dev/null 2>&1 && SSL="1"; ` +
        `BODY_TMP="$(mktemp)"; CODE="$(curl -k -sSL --max-time 6 --max-redirs 3 --resolve "${domain}:443:$TARGET_IP" --resolve "${domain}:80:$TARGET_IP" --resolve "www.${domain}:443:$TARGET_IP" --resolve "www.${domain}:80:$TARGET_IP" -o "$BODY_TMP" -w '%{http_code}' 'https://${domain}/' 2>/dev/null || true)"; ` +
        `[ -z "$CODE" ] && CODE="000"; ` +
        `if [ "$CODE" = "000" ]; then CODE="$(curl -sSL --max-time 6 --max-redirs 3 --resolve "${domain}:80:$TARGET_IP" --resolve "${domain}:443:$TARGET_IP" --resolve "www.${domain}:80:$TARGET_IP" --resolve "www.${domain}:443:$TARGET_IP" -o "$BODY_TMP" -w '%{http_code}' 'http://${domain}/' 2>/dev/null || true)"; [ -z "$CODE" ] && CODE="000"; fi; ` +
        `DBERR="0"; grep -qiE "Error establishing a database connection|Erro ao estabelecer uma conex|SQLSTATE\\[|Access denied for user|Fatal error:" "$BODY_TMP" 2>/dev/null && DBERR="1"; rm -f "$BODY_TMP"; ` +
        `echo "${domain}|$O|$CODE|$DBERR|$SSL|$MB|$FCNT|$MCNT|$MMB|$MMSG"`,
    ),
  ].join("\n");

  const localRes = await runOnHost(localChecks, 180000);
  const out = localRes.stdout || "";
  const serverIp = (out.split("===IP===")[1]?.split("===RSPAMD===")[0] || "").trim().split(/\s+/)[0] || "";
  const rspamdOk = (out.split("===RSPAMD===")[1]?.split("===DBTABLES===")[0] || "").trim() === "OK";

  const destTableMap = new Map<string, number>();
  const destDbMbMap = new Map<string, number>();
  for (const line of (out.split("===DBTABLES===")[1]?.split("===OWNER_DBS===")[0] || "").split("\n")) {
    const [schema, cnt, mb] = line.trim().split(/\s+/);
    if (schema) {
      destTableMap.set(schema, Number(cnt) || 0);
      destDbMbMap.set(schema, Number(mb) || 0);
    }
  }

  const ownerDbMap = new Map<string, string[]>();
  for (const line of (out.split("===OWNER_DBS===")[1]?.split("===DOMS===")[0] || "").split("\n")) {
    const [u, db] = line.trim().split("|");
    if (u && db) {
      const list = ownerDbMap.get(u) ?? [];
      if (!list.includes(db)) list.push(db);
      ownerDbMap.set(u, list);
    }
  }

  // 2) Optional source comparison via SSH (if host & key available)
  const srcMbMap = new Map<string, number>();
  const srcFilesMap = new Map<string, number>();
  const srcMailCntMap = new Map<string, number>();
  const srcMailMbMap = new Map<string, number>();
  const srcMailMsgMap = new Map<string, number>();
  const srcTableMap = new Map<string, number>();
  const srcDbMbMap = new Map<string, number>();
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
        'mysql -N -B -e "SELECT table_schema, COUNT(*), ROUND(COALESCE(SUM(data_length + index_length), 0) / 1048576) FROM information_schema.TABLES WHERE table_schema NOT IN (\'information_schema\',\'mysql\',\'performance_schema\',\'sys\') GROUP BY table_schema;" 2>/dev/null || true',
        'PLESK_DOCS="$(mysql -N -B psa -e "SELECT d.name, h.www_root FROM domains d JOIN hosting h ON h.dom_id=d.id" 2>/dev/null || true)"',
        'PLESK_MAILS="$(mysql -N -B psa -e "SELECT d.name, COUNT(*) FROM mail m JOIN domains d ON d.id=m.dom_id GROUP BY d.name" 2>/dev/null || true)"',
        'echo "===SRC_DOMS==="',
        ...safeDomains.map((d) => {
          const endsWithPublic = d.docroot && /\/public\/?$/.test(d.docroot);
          const parentDir = endsWithPublic ? d.docroot.replace(/\/public\/?$/, "") : "";
          const docAssign = d.docroot
            ? endsWithPublic && parentDir
              ? `P='${d.docroot}'; [ -f '${parentDir}/artisan' ] && P='${parentDir}'`
              : `P='${d.docroot}'`
            : `P="$(printf '%s\\n' "$PLESK_DOCS" | awk -F'\\t' -v dom='${d.domain}' '$1==dom {print $2; exit}')"; ` +
              `[ -z "$P" ] && [ -d "/var/www/vhosts/${d.domain}/httpdocs" ] && P="/var/www/vhosts/${d.domain}/httpdocs"; ` +
              `if [ -n "$P" ] && echo "$P" | grep -qE '/public/?$'; then PP="$(dirname "$P")"; [ -f "$PP/artisan" ] && P="$PP"; fi`;
          return (
            `${docAssign}; SMB=""; SFC=""; ` +
            `if [ -n "$P" ] && [ -d "$P" ]; then SMB="$(du -sm "$P" 2>/dev/null | awk '{print $1}' || echo 0)"; SFC="$(find "$P" -type f 2>/dev/null | wc -l | tr -d '[:space:]' || echo 0)"; fi; ` +
            `MD=""; if [ -d "/var/qmail/mailnames/${d.domain}" ]; then MD="/var/qmail/mailnames/${d.domain}"; else MD="$(find /home -maxdepth 3 -type d -path "*/mail/${d.domain}" 2>/dev/null | head -n1 || true)"; fi; ` +
            `SMC="$(printf '%s\\n' "$PLESK_MAILS" | awk -F'\\t' -v dom='${d.domain}' '$1==dom {print $2; exit}')"; SMMB="0"; SMMSG="0"; ` +
            `if [ -z "$SMC" ]; then if [ -n "$MD" ] && [ -d "$MD" ]; then SMC="$(find "$MD" -mindepth 1 -maxdepth 1 -type d ! -name '.*' ! -name '@*' 2>/dev/null | wc -l | tr -d '[:space:]' || echo 0)"; else SMC="0"; fi; fi; ` +
            `if [ -n "$MD" ] && [ -d "$MD" ]; then SMMB="$(du -sm --exclude='dovecot*.index*' --exclude='dovecot.index*' --exclude='@attachments' "$MD" 2>/dev/null | awk '{print $1}' || echo 0)"; SMMSG="$(find "$MD" -type f \\( -path '*/cur/*' -o -path '*/new/*' \\) 2>/dev/null | wc -l | tr -d '[:space:]' || echo 0)"; fi; ` +
            `echo "${d.domain}|$SMB|$SFC|$SMC|$SMMB|$SMMSG"`
          );
        }),
      ].join("\n");
      const srcRes = await runOnHost(
        `ssh ${sshOpt} '${sshUser}@${host}' bash -s <<'MHOST_AUDIT_EOF'\n${srcScript}\nMHOST_AUDIT_EOF`,
        180000,
      );
      const sOut = srcRes.stdout || "";
      for (const line of (sOut.split("===SRC_TABLES===")[1]?.split("===SRC_DOMS===")[0] || "").split("\n")) {
        const [schema, cnt, mb] = line.trim().split(/\s+/);
        if (schema) {
          srcTableMap.set(schema, Number(cnt) || 0);
          srcDbMbMap.set(schema, Number(mb) || 0);
        }
      }
      for (const line of (sOut.split("===SRC_DOMS===")[1] || "").split("\n")) {
        const [dom, mb, fc, mc, mmb, mmsg] = line.trim().split("|");
        if (!dom) continue;
        if (mb !== undefined && mb !== "") srcMbMap.set(dom, Number(mb) || 0);
        if (fc !== undefined && fc !== "") srcFilesMap.set(dom, Number(fc) || 0);
        if (mc !== undefined && mc !== "") srcMailCntMap.set(dom, Number(mc) || 0);
        if (mmb !== undefined && mmb !== "") srcMailMbMap.set(dom, Number(mmb) || 0);
        if (mmsg !== undefined && mmsg !== "") srcMailMsgMap.set(dom, Number(mmsg) || 0);
      }
    } catch {
      // Source comparison is best-effort; local audit still completes
    }
  }

  const rows: DomainAuditRow[] = [];
  const countedDbNames = new Set<string>();
  let totalDestDbTables = 0;
  let totalSrcDbTables: number | null = srcTableMap.size > 0 ? 0 : null;
  let totalDestDbMb = 0;
  let totalSrcDbMb: number | null = srcDbMbMap.size > 0 ? 0 : null;

  for (const line of (out.split("===DOMS===")[1] || "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes("|")) continue;
    const [domain, owner, httpCode, dbErrStr, sslStr, mbStr, fcntStr, mcntStr, mmbStr, mmsgStr] = trimmed.split("|");
    const dbError = dbErrStr === "1";
    const sslValid = sslStr === "1";
    const destMb = Number(mbStr) || 0;
    const destFiles = Number(fcntStr) || 0;
    const destMailCount = Number(mcntStr) || 0;
    const destMailMb = Number(mmbStr) || 0;
    const destMailMsgs = Number(mmsgStr) || 0;
    const srcMb = srcMbMap.has(domain) ? srcMbMap.get(domain)! : null;
    const srcFiles = srcFilesMap.has(domain) ? srcFilesMap.get(domain)! : null;
    const srcMailCount = srcMailCntMap.has(domain) ? srcMailCntMap.get(domain)! : null;
    const srcMailMb = srcMailMbMap.has(domain) ? srcMailMbMap.get(domain)! : null;
    const srcMailMsgs = srcMailMsgMap.has(domain) ? srcMailMsgMap.get(domain)! : null;

    const dbNames =
      safeDbs.length > 0
        ? safeDbs.filter((d) => d.domain === domain).map((d) => d.name)
        : (owner ? ownerDbMap.get(owner) ?? [] : []);
    const destTables = dbNames.reduce((acc, n) => acc + (destTableMap.get(n) ?? 0), 0);
    const destDbMb = dbNames.reduce((acc, n) => acc + (destDbMbMap.get(n) ?? 0), 0);
    const srcTables =
      dbNames.length > 0 && srcTableMap.size > 0
        ? dbNames.reduce((acc, n) => acc + (srcTableMap.get(n) ?? 0), 0)
        : null;
    const srcDbMb =
      dbNames.length > 0 && srcDbMbMap.size > 0
        ? dbNames.reduce((acc, n) => acc + (srcDbMbMap.get(n) ?? 0), 0)
        : null;

    for (const n of dbNames) {
      if (!countedDbNames.has(n)) {
        countedDbNames.add(n);
        totalDestDbTables += destTableMap.get(n) ?? 0;
        totalDestDbMb += destDbMbMap.get(n) ?? 0;
        if (totalSrcDbTables !== null) totalSrcDbTables += srcTableMap.get(n) ?? 0;
        if (totalSrcDbMb !== null) totalSrcDbMb += srcDbMbMap.get(n) ?? 0;
      }
    }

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
    if (srcMb !== null && srcMb > 5 && Math.abs(destMb - srcMb) / Math.max(1, srcMb) > 0.15) {
      status = status === "error" ? "error" : "warn";
      notes.push(`Arquivos: ${destMb}MB vs ${srcMb}MB`);
    }
    if (srcFiles !== null && srcFiles > 20 && Math.abs(destFiles - srcFiles) / Math.max(1, srcFiles) > 0.1) {
      status = status === "error" ? "error" : "warn";
      notes.push(`Qtd arq.: ${destFiles}/${srcFiles}`);
    }
    if (srcMailCount !== null && destMailCount !== srcMailCount) {
      status = status === "error" ? "error" : "warn";
      notes.push(`E-mails: ${destMailCount}/${srcMailCount}`);
    }
    if (srcMailMsgs !== null && srcMailMsgs > 0 && destMailMsgs < srcMailMsgs) {
      status = status === "error" ? "error" : "warn";
      notes.push(`Msgs: ${destMailMsgs}/${srcMailMsgs}`);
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
      destFiles,
      srcFiles,
      destMailCount,
      srcMailCount,
      destMailMb,
      srcMailMb,
      destMailMsgs,
      srcMailMsgs,
      dbCount: dbNames.length,
      destTables,
      srcTables,
      destDbMb,
      srcDbMb,
      status,
      note: notes.join(" · ") || "Espelho OK",
    });
  }

  const hasSrcFiles = rows.some((r) => r.srcMb !== null);
  const hasSrcMails = rows.some((r) => r.srcMailCount !== null);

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
    totals: {
      files: {
        destCount: rows.reduce((a, r) => a + r.destFiles, 0),
        srcCount: hasSrcFiles ? rows.reduce((a, r) => a + (r.srcFiles ?? 0), 0) : null,
        destMb: rows.reduce((a, r) => a + r.destMb, 0),
        srcMb: hasSrcFiles ? rows.reduce((a, r) => a + (r.srcMb ?? 0), 0) : null,
      },
      mails: {
        destCount: rows.reduce((a, r) => a + r.destMailCount, 0),
        srcCount: hasSrcMails ? rows.reduce((a, r) => a + (r.srcMailCount ?? 0), 0) : null,
        destMb: rows.reduce((a, r) => a + r.destMailMb, 0),
        srcMb: hasSrcMails ? rows.reduce((a, r) => a + (r.srcMailMb ?? 0), 0) : null,
      },
      dbs: {
        count: countedDbNames.size,
        destTables: totalDestDbTables,
        srcTables: totalSrcDbTables,
        destMb: totalDestDbMb,
        srcMb: totalSrcDbMb,
      },
    },
    rows,
    hostsBlock: hostsLines,
  });
}
