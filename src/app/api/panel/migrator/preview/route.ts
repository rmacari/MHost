import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const url = new URL(req.url);
  let domain: string;
  try {
    domain = safeToken((url.searchParams.get("domain") || "").trim().toLowerCase(), "Domínio");
  } catch {
    return new NextResponse("Invalid domain", { status: 400 });
  }

  // Strictly restrict preview to domains hosted on this MHost server (zero SSRF)
  const ownerCheck = await runOnHost(
    `export PATH="$PATH:/usr/local/hestia/bin"; v-search-domain-owner '${domain}' web 2>/dev/null | head -n1 | tr -d '[:space:]'`,
    6000,
  );
  if (!ownerCheck.stdout.trim()) {
    return new NextResponse("Domain not found on this server", { status: 404 });
  }

  const side = url.searchParams.get("side") === "origin" ? "origin" : "dest";

  const fetchCmd =
    side === "origin"
      ? [
          `TMP_B="$(mktemp)"; trap 'rm -f "$TMP_B"' EXIT`,
          `EFF_URL="$(curl -k -sSL --max-time 8 --max-redirs 5 -o "$TMP_B" -w '%{url_effective}' 'https://${domain}/' 2>/dev/null || true)"`,
          `if [ ! -s "$TMP_B" ]; then EFF_URL="$(curl -sSL --max-time 8 --max-redirs 5 -o "$TMP_B" -w '%{url_effective}' 'http://${domain}/' 2>/dev/null || true)"; fi`,
          `printf '===MHOST_EFF_URL===%s===MHOST_BODY===' "$EFF_URL"`,
          `cat "$TMP_B" 2>/dev/null || true`,
        ].join("\n")
      : [
          'export PATH="$PATH:/usr/local/hestia/bin"',
          'TARGET_IP="$(hostname -I 2>/dev/null | awk \'{print $1}\' || true)"',
          '[ -z "$TARGET_IP" ] && TARGET_IP="$(v-list-sys-ips plain 2>/dev/null | head -n1 | awk \'{print $1}\' || true)"',
          '[ -z "$TARGET_IP" ] && TARGET_IP="127.0.0.1"',
          `TMP_B="$(mktemp)"; trap 'rm -f "$TMP_B"' EXIT`,
          `EFF_URL="$(curl -k -sSL --max-time 8 --max-redirs 5 --resolve "${domain}:443:$TARGET_IP" --resolve "${domain}:80:$TARGET_IP" --resolve "www.${domain}:443:$TARGET_IP" --resolve "www.${domain}:80:$TARGET_IP" -o "$TMP_B" -w '%{url_effective}' 'https://${domain}/' 2>/dev/null || true)"`,
          `if [ ! -s "$TMP_B" ]; then EFF_URL="$(curl -sSL --max-time 8 --max-redirs 5 --resolve "${domain}:80:$TARGET_IP" --resolve "${domain}:443:$TARGET_IP" --resolve "www.${domain}:80:$TARGET_IP" --resolve "www.${domain}:443:$TARGET_IP" -o "$TMP_B" -w '%{url_effective}' 'http://${domain}/' 2>/dev/null || true)"; fi`,
          `printf '===MHOST_EFF_URL===%s===MHOST_BODY===' "$EFF_URL"`,
          `cat "$TMP_B" 2>/dev/null || true`,
        ].join("\n");

  const res = await runOnHost(fetchCmd, 15000);
  const rawOut = res.stdout || "";
  let effUrl = `https://${domain}/`;
  let html = rawOut;
  const markerIdx = rawOut.indexOf("===MHOST_BODY===");
  if (rawOut.startsWith("===MHOST_EFF_URL===") && markerIdx !== -1) {
    const parsedUrl = rawOut.slice("===MHOST_EFF_URL===".length, markerIdx).trim();
    if (/^https?:\/\//i.test(parsedUrl)) effUrl = parsedUrl;
    html = rawOut.slice(markerIdx + "===MHOST_BODY===".length);
  }
  if (!html.trim()) {
    html = `<!doctype html><html><body style="font-family:system-ui;padding:32px;color:#334155"><h3>Sem resposta HTML de ${domain} no servidor local.</h3></body></html>`;
  } else if (!/<base\s/i.test(html)) {
    const baseTag = `<base href="${effUrl.replace(/"/g, "&quot;")}" />`;
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
    } else {
      html = `${baseTag}${html}`;
    }
  }

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "default-src * 'unsafe-inline' data: blob:; script-src 'none';",
      "Cache-Control": "no-store",
    },
  });
}
