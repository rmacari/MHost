import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Acesso restrito ao administrador." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { domains?: string[] };
  const rawDomains = Array.isArray(body.domains) ? body.domains.slice(0, 100) : [];
  if (rawDomains.length === 0) {
    return NextResponse.json({ ok: false, error: "Nenhum domínio informado." }, { status: 400 });
  }

  let domains: string[];
  try {
    domains = rawDomains.map((d) => safeToken(d, "Domínio"));
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Domínio inválido." }, { status: 400 });
  }

  const lines = [
    'export PATH="$PATH:/usr/local/hestia/bin"',
    'FIXED=0',
    ...domains.map(
      (dom) =>
        `O="$(v-search-domain-owner '${dom}' web 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"; ` +
        `D="/home/$O/web/${dom}/public_html"; ` +
        `if [ -n "$O" ] && [ -d "$D" ]; then ` +
        `  chown -R "$O:$O" "$D" 2>/dev/null || true; ` +
        `  chown "$O:www-data" "$D" 2>/dev/null || true; ` +
        `  chmod 0751 "$D" 2>/dev/null || true; ` +
        `  find "$D" -mindepth 1 -type d -exec chmod 0755 {} + 2>/dev/null || true; ` +
        `  find "$D" -type f ! -name '.env' -exec chmod 0644 {} + 2>/dev/null || true; ` +
        `  if [ -f "$D/index.php" ] && [ -f "$D/index.html" ] && grep -qiE "working on it|MHOST-DEFAULT-SKELETON" "$D/index.html" 2>/dev/null; then rm -f "$D/index.html"; fi; ` +
        `  if [ -f "$D/artisan" ] && [ -f "$D/public/index.php" ]; then v-change-web-domain-docroot "$O" '${dom}' '${dom}' 'public' >/dev/null 2>&1 || true; [ -f "$D/public/.htaccess" ] && [ -f "$D/.htaccess" ] && rm -f "$D/.htaccess"; chmod -R 0775 "$D/storage" "$D/bootstrap/cache" 2>/dev/null || true; fi; ` +
        `  if [ -f "$D/wp-config.php" ]; then for WPD in "$D/wp-content/uploads" "$D/wp-content/cache" "$D/wp-content/upgrade"; do [ -d "$WPD" ] && chmod -R 0775 "$WPD" 2>/dev/null || true; done; fi; ` +
        `  node -e 'const fs=require("fs"),cp=require("child_process"),dir=process.argv[1];` +
        `const bad=new Set(["root","admin","mariadb.sys","mysql.sys","mysql.session","debian-sys-maint",""]);` +
        `const esc=(s)=>s.replace(/\\\\/g,"\\\\\\\\").replace(/\x27/g,"\x27\x27");` +
        `const pairs=[];` +
        `for(const f of ["wp-config.php","config.php"]){const p=dir+"/"+f;if(!fs.existsSync(p))continue;const t=fs.readFileSync(p,"utf8");` +
        `const mDb=t.match(/define\\s*\\(\\s*["\x27]DB_NAME["\x27]\\s*,\\s*["\x27]([^"\x27]+)["\x27]/);` +
        `const mU=t.match(/define\\s*\\(\\s*["\x27]DB_USER["\x27]\\s*,\\s*["\x27]([^"\x27]+)["\x27]/);` +
        `const mP=t.match(/define\\s*\\(\\s*["\x27]DB_PASSWORD["\x27]\\s*,\\s*["\x27]([^"\x27]*)["\x27]/);` +
        `if(mDb&&mU&&mP)pairs.push([mDb[1],mU[1],mP[1]]);}` +
        `if(fs.existsSync(dir+"/.env")){const t=fs.readFileSync(dir+"/.env","utf8");` +
        `const get=(k)=>{const m=t.match(new RegExp("^"+k+"\\\\s*=\\\\s*(.*)$","m"));return m?m[1].trim().replace(/^["\x27]|["\x27]$/g,""):"";};` +
        `const db=get("DB_DATABASE"),u=get("DB_USERNAME"),pw=get("DB_PASSWORD");if(db&&u)pairs.push([db,u,pw]);}` +
        `for(const [db,u,pw] of pairs){` +
        `if(bad.has(u)||!/^[a-zA-Z0-9._-]+$/.test(u)||!/^[a-zA-Z0-9_$-]+$/.test(db))continue;` +
        `const chk=cp.spawnSync("mariadb",["-N","-B","-e","SHOW DATABASES LIKE \x27"+esc(db)+"\x27"],{encoding:"utf8"});` +
        `if(!(chk.stdout||"").trim())continue;` +
        `const sql=["localhost","127.0.0.1","%"].map((h)=>"CREATE USER IF NOT EXISTS \x27"+esc(u)+"\x27@\x27"+h+"\x27 IDENTIFIED BY \x27"+esc(pw)+"\x27; ALTER USER \x27"+esc(u)+"\x27@\x27"+h+"\x27 IDENTIFIED BY \x27"+esc(pw)+"\x27; GRANT ALL PRIVILEGES ON \`"+db+"\`.* TO \x27"+esc(u)+"\x27@\x27"+h+"\x27;").join("\\n")+"\\nFLUSH PRIVILEGES;\\n";` +
        `cp.spawnSync("mariadb",["--force"],{input:sql,encoding:"utf8"});}` +
        `' "$D" 2>/dev/null || true; ` +
        `  FIXED=$((FIXED + 1)); ` +
        `fi`,
    ),
    'echo "FIXED=$FIXED"',
  ];

  const res = await runOnHost(lines.join("\n"), 120000);
  const match = (res.stdout || "").match(/FIXED=(\d+)/);
  const fixed = match ? Number(match[1]) : 0;

  return NextResponse.json({ ok: true, fixed });
}
