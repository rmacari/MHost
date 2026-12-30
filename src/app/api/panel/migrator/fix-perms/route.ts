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
