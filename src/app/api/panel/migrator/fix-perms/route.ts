import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { getDecryptedMigrationSecret } from "@/lib/migrator-profiles";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";
import { ensureMigrationPublicKey } from "@/lib/panel/migrator-key";

const WP_ENV_SYNC_NODE = `
const fs = require("fs");
const cp = require("child_process");
const dir = process.argv[1];
const bad = new Set(["root","admin","mariadb.sys","mysql.sys","mysql.session","debian-sys-maint",""]);
const esc = (s) => s.replace(/\\\\/g, "\\\\\\\\").replace(/'/g, "''");
const pairs = [];
for (const f of ["wp-config.php", "config.php"]) {
  const p = dir + "/" + f;
  if (!fs.existsSync(p)) continue;
  const t = fs.readFileSync(p, "utf8");
  const mDb = t.match(/define\\s*\\(\\s*["']DB_NAME["']\\s*,\\s*["']([^"']+)["']/);
  const mU = t.match(/define\\s*\\(\\s*["']DB_USER["']\\s*,\\s*["']([^"']+)["']/);
  const mP = t.match(/define\\s*\\(\\s*["']DB_PASSWORD["']\\s*,\\s*["']([^"']*)["']/);
  if (mDb && mU && mP) pairs.push([mDb[1], mU[1], mP[1]]);
}
if (fs.existsSync(dir + "/.env")) {
  const t = fs.readFileSync(dir + "/.env", "utf8");
  const get = (k) => {
    const m = t.match(new RegExp("^" + k + "\\\\s*=\\\\s*(.*)$", "m"));
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
  };
  const db = get("DB_DATABASE"), u = get("DB_USERNAME"), pw = get("DB_PASSWORD");
  if (db && u) pairs.push([db, u, pw]);
}
for (const [db, u, pw] of pairs) {
  if (bad.has(u) || !/^[a-zA-Z0-9._-]+$/.test(u) || !/^[a-zA-Z0-9_$-]+$/.test(db)) continue;
  const chk = cp.spawnSync("mariadb", ["-N", "-B", "-e", "SHOW DATABASES LIKE '" + esc(db) + "'"], { encoding: "utf8" });
  if (!(chk.stdout || "").trim()) continue;
  const sql = ["localhost", "127.0.0.1", "%"].map((h) =>
    "CREATE USER IF NOT EXISTS '" + esc(u) + "'@'" + h + "' IDENTIFIED BY '" + esc(pw) + "'; " +
    "ALTER USER '" + esc(u) + "'@'" + h + "' IDENTIFIED BY '" + esc(pw) + "'; " +
    "GRANT ALL PRIVILEGES ON \`" + db + "\`.* TO '" + esc(u) + "'@'" + h + "';"
  ).join("\\n") + "\\nFLUSH PRIVILEGES;\\n";
  cp.spawnSync("mariadb", ["--force"], { input: sql, encoding: "utf8" });
}
`.trim();

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Acesso restrito ao administrador." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    domains?: string[];
    domains403?: string[];
    host?: string;
    port?: number;
    sshUser?: string;
  };
  const rawDomains = Array.isArray(body.domains) ? body.domains.slice(0, 100) : [];
  if (rawDomains.length === 0) {
    return NextResponse.json({ ok: false, error: "Nenhum domínio informado." }, { status: 400 });
  }

  let domains: string[];
  let domains403: Set<string>;
  try {
    domains = rawDomains.map((d) => safeToken(d, "Domínio"));
    domains403 = new Set(
      (Array.isArray(body.domains403) ? body.domains403.slice(0, 100) : []).map((d) => safeToken(d, "Domínio 403")),
    );
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Domínio inválido." }, { status: 400 });
  }

  const lines: string[] = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    'FIXED=0',
    'DB_SYNCED=0',
  ];

  // PHASE 1: Sync ALL MariaDB users & grants from origin server (backtick-safe @'%' -> @'localhost' & @'127.0.0.1')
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

      const singleOwnerDbFilter =
        domains.length === 1
          ? `O1="$(v-search-domain-owner '${domains[0]}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"; ` +
            `if [ -n "$O1" ] && [ -s "/usr/local/hestia/data/users/$O1/db.conf" ]; then LOCAL_DBS="$(awk -F"'" '/^DB=/{print $2}' "/usr/local/hestia/data/users/$O1/db.conf" 2>/dev/null | tr '\\n' ',' || true)"; else LOCAL_DBS="$(mariadb -N -B -e "SHOW DATABASES" 2>/dev/null | grep -Ev '^(information_schema|mysql|performance_schema|sys|roundcube|phpmyadmin|psa)$' | tr '\\n' ',' || true)"; fi`
          : `LOCAL_DBS="$(mariadb -N -B -e "SHOW DATABASES" 2>/dev/null | grep -Ev '^(information_schema|mysql|performance_schema|sys|roundcube|phpmyadmin|psa)$' | tr '\\n' ',' || true)"`;

      lines.push(
        singleOwnerDbFilter,
        `if [ -n "$LOCAL_DBS" ]; then`,
        `  GRANTS_SQL="$(ssh ${sshOpt} '${sshUser}@${host}' bash -s -- "$LOCAL_DBS" <<'MHOST_ALLGRANTS_EOF' 2>/dev/null || true`,
        `IFS=',' read -r -a DBS <<< "$1"`,
        `for DBN in "\${DBS[@]}"; do`,
        `  [ -n "$DBN" ] || continue`,
        `  mysql -N -B -e "SELECT DISTINCT User, Host FROM mysql.db WHERE (Db='$DBN' OR REPLACE(Db, CHAR(92), '')='$DBN') AND User NOT IN ('root','admin','mariadb.sys','mysql.sys','mysql.session','debian-sys-maint','pma','roundcube','phpmyadmin','apsc','horde','')" 2>/dev/null`,
        `done | sort -u | while read -r U H; do`,
        `  echo "$U" | grep -Eq '^[a-zA-Z0-9._-]+$' || continue`,
        `  echo "$H" | grep -Eq '^[a-zA-Z0-9.%_:-]+$' || continue`,
        `  CU="$(mysql -N -B -r -e "SHOW CREATE USER '$U'@'$H'" 2>/dev/null | sed -E 's/^CREATE USER /CREATE USER IF NOT EXISTS /; s/ PASSWORD EXPIRE DEFAULT//g; s/ FAILED_LOGIN_ATTEMPTS [0-9]+//g; s/ PASSWORD_LOCK_TIME [0-9]+//g; s/$/;/' || true)"`,
        `  GR="$(mysql -N -B -r -e "SHOW GRANTS FOR '$U'@'$H'" 2>/dev/null | sed 's/$/;/' || true)"`,
        `  [ -n "$CU" ] && printf '%s\\n' "$CU"`,
        `  [ -n "$GR" ] && printf '%s\\n' "$GR"`,
        `  if [ "$H" = "%" ] && [ -n "$CU" ]; then`,
        `    printf '%s\\n' "$CU" | sed -E "s/@['\`]%['\`]/@'localhost'/g"`,
        `    printf '%s\\n' "$GR" | sed -E "s/@['\`]%['\`]/@'localhost'/g"`,
        `    printf '%s\\n' "$CU" | sed -E "s/@['\`]%['\`]/@'127.0.0.1'/g"`,
        `    printf '%s\\n' "$GR" | sed -E "s/@['\`]%['\`]/@'127.0.0.1'/g"`,
        `  fi`,
        `done`,
        `MHOST_ALLGRANTS_EOF`,
        `  )"`,
        `  if [ -n "$GRANTS_SQL" ]; then`,
        `    printf '%s\\nFLUSH PRIVILEGES;\\n' "$GRANTS_SQL" | mariadb --force 2>/dev/null || true`,
        `    DB_SYNCED="$(printf '%s\\n' "$GRANTS_SQL" | grep -c '^CREATE USER' || echo 0)"`,
        `  fi`,
        `fi`,
      );
    } catch {
      // Best-effort origin DB grant sync
    }
  }

  // PHASE 2: Fast repairs on ALL domains (~3s total: top-level public_html, placeholder index.html, Laravel open_basedir + docroot, wp-config/.env DB sync)
  for (const dom of domains) {
    lines.push(
      `O="$(v-search-domain-owner '${dom}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
      `D="/home/$O/web/${dom}/public_html"`,
      `if [ -n "$O" ] && [ -d "$D" ]; then`,
      `  chown "$O:www-data" "$D" 2>/dev/null || true`,
      `  chmod 0751 "$D" 2>/dev/null || true`,
      `  if [ -f "$D/index.php" ] && [ -f "$D/index.html" ] && grep -qiE "working on it|MHOST-DEFAULT-SKELETON" "$D/index.html" 2>/dev/null; then rm -f "$D/index.html"; fi`,
      `  if [ ! -s "/home/$O/conf/web/${dom}/ssl/${dom}.crt" ]; then`,
      `    ( umask 077; SSL_TMP="/tmp/mhost-selfssl-${dom}-$$"; mkdir -p "$SSL_TMP"; trap 'rm -rf "$SSL_TMP"' EXIT; openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout "$SSL_TMP/${dom}.key" -out "$SSL_TMP/${dom}.crt" -subj "/CN=${dom}" >/dev/null 2>&1 && v-add-web-domain-ssl "$O" '${dom}' "$SSL_TMP" >/dev/null 2>&1 || true )`,
      `  fi`,
      `  CUSTOM_DR="$(grep -m1 -E '^[[:space:]]*DocumentRoot[[:space:]]+' "/home/$O/conf/web/${dom}/apache2.conf" 2>/dev/null | awk '{print $2}' || true)"`,
      `  if [ -n "$CUSTOM_DR" ] && echo "$CUSTOM_DR" | grep -qE '^/home/[^/]+/web/[^/]+/public_html/.+'; then`,
      `    PAR_PUB="$(echo "$CUSTOM_DR" | sed -E 's|^(/home/[^/]+/web/[^/]+/public_html)/.*|\\1|')"`,
      `    printf '<Directory %s>\\n    AllowOverride All\\n</Directory>\\n' "$PAR_PUB" | tee "/home/$O/conf/web/${dom}/apache2.conf_parent_allow" "/home/$O/conf/web/${dom}/apache2.ssl.conf_parent_allow" >/dev/null`,
      `    apache2ctl configtest >/dev/null 2>&1 && systemctl reload apache2 >/dev/null 2>&1 || true`,
      `  fi`,
      `  if [ -f "$D/artisan" ] && [ -f "$D/public/index.php" ]; then`,
      `    v-change-web-domain-docroot "$O" '${dom}' '${dom}' 'public' >/dev/null 2>&1 || true`,
      `    [ -f "$D/public/.htaccess" ] && [ -f "$D/.htaccess" ] && rm -f "$D/.htaccess"`,
      `    rm -f "$D/bootstrap/cache/"*.php 2>/dev/null || true`,
      `    chmod -R 0775 "$D/storage" "$D/bootstrap/cache" 2>/dev/null || true`,
      `    CUR_TPL="$(v-list-web-domain "$O" '${dom}' plain 2>/dev/null | grep -oE 'PHP-[0-9]+_[0-9]+' | head -n1 || true)"`,
      `    [ -z "$CUR_TPL" ] && CUR_TPL="PHP-8_4"`,
      `    TPL_DIR="/usr/local/hestia/data/templates/web/php-fpm"`,
      `    if [ -f "$TPL_DIR/$CUR_TPL.tpl" ]; then`,
      `      sed 's|:/home/%user%/web/%domain%/public_html:|:/home/%user%/web/%domain%:|g' "$TPL_DIR/$CUR_TPL.tpl" > "$TPL_DIR/$CUR_TPL-laravel.tpl"`,
      `      v-change-web-domain-backend-tpl "$O" '${dom}' "$CUR_TPL-laravel" >/dev/null 2>&1 || true`,
      `      v-rebuild-web-domain "$O" '${dom}' yes >/dev/null 2>&1 || true`,
      `    fi`,
      `  fi`,
      `  if [ -f "$D/wp-config.php" ] || [ -f "$D/.env" ] || [ -f "$D/config.php" ]; then`,
      `    node - "$D" <<'MHOST_WPDB_EOF' 2>/dev/null || true`,
      WP_ENV_SYNC_NODE,
      `MHOST_WPDB_EOF`,
      `  fi`,
      `  FIXED=$((FIXED + 1))`,
      `fi`,
    );
  }

  // PHASE 3: Heavy recursive chown/chmod ONLY on domains that actually returned 403
  for (const dom of domains403) {
    lines.push(
      `O="$(v-search-domain-owner '${dom}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"`,
      `D="/home/$O/web/${dom}/public_html"`,
      `if [ -n "$O" ] && [ -d "$D" ]; then`,
      `  chown -R "$O:$O" "$D" 2>/dev/null || true`,
      `  chown "$O:www-data" "$D" 2>/dev/null || true`,
      `  chmod 0751 "$D" 2>/dev/null || true`,
      `  find "$D" -mindepth 1 -type d -exec chmod 0755 {} + 2>/dev/null || true`,
      `  find "$D" -type f ! -name '.env' -exec chmod 0644 {} + 2>/dev/null || true`,
      `  if [ -f "$D/wp-config.php" ]; then for WPD in "$D/wp-content/uploads" "$D/wp-content/cache" "$D/wp-content/upgrade"; do [ -d "$WPD" ] && chmod -R 0775 "$WPD" 2>/dev/null || true; done; fi`,
      `fi`,
    );
  }

  lines.push('echo "FIXED=$FIXED"', 'echo "DB_SYNCED=$DB_SYNCED"');

  const res = await runOnHost(lines.join("\n"), 180000);
  const fixedMatch = (res.stdout || "").match(/FIXED=(\d+)/);
  const dbMatch = (res.stdout || "").match(/DB_SYNCED=(\d+)/);
  const fixed = fixedMatch ? Number(fixedMatch[1]) : 0;
  const dbUsersSynced = dbMatch ? Number(dbMatch[1]) : 0;

  return NextResponse.json({ ok: true, fixed, dbUsersSynced });
}
