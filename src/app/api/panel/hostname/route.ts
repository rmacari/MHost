import dns from "node:dns";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { cloudflareAccounts } from "@/lib/db/schema";
import { runOnHost } from "@/lib/panel/local-hestia";

const FQDN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

function isValidFqdn(h: string): boolean {
  return h.length <= 253 && FQDN_RE.test(h) && !/^\d+(\.\d+){3}$/.test(h);
}

function rootApex(domain: string): string {
  const parts = domain.toLowerCase().split(".");
  if (parts.length <= 2) return domain.toLowerCase();
  const sld = parts.slice(-2).join(".");
  if (["com.br", "net.br", "org.br", "tur.br", "adv.br", "ind.br", "co.uk", "com.ar"].includes(sld) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return sld;
}

async function getServerIp(): Promise<string> {
  const r = await runOnHost("curl -4s --max-time 4 https://api.ipify.org || hostname -I | awk '{print $1}'", 6000);
  const ip = r.stdout.trim();
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ip : "";
}

async function findCloudflareZone(owner: string, hostname: string): Promise<{ token: string; zoneId: string; zoneName: string } | null> {
  await ensureDatabase();
  const rows = await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, owner));
  const fallback = rows[0] ? rows : await db.select().from(cloudflareAccounts).limit(1);
  if (!fallback[0]) return null;
  try {
    const token = decryptSecret(fallback[0].apiTokenEnc);
    const apex = rootApex(hostname);
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(apex)}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    const j = (await res.json()) as { success?: boolean; result?: Array<{ id: string; name: string }> };
    if (j.success && j.result?.[0]?.id) {
      return { token, zoneId: j.result[0].id, zoneName: j.result[0].name };
    }
  } catch {
    // ignore CF errors
  }
  return null;
}

async function resolveA(hostname: string): Promise<string[]> {
  try {
    const resolver = new dns.promises.Resolver();
    resolver.setServers(["1.1.1.1", "8.8.8.8"]);
    return await Promise.race([
      resolver.resolve4(hostname),
      new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error("timeout")), 4500)),
    ]);
  } catch {
    return [];
  }
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Apenas Administrador Root pode alterar o hostname." }, { status: 403 });
  }
  const url = new URL(req.url);
  const hostname = (url.searchParams.get("hostname") || "").trim().toLowerCase();
  if (!isValidFqdn(hostname)) {
    return NextResponse.json({ ok: false, error: "Hostname inválido. Use um FQDN como picard.macari.com.br." }, { status: 400 });
  }

  const [serverIp, resolvedIps, cfZone] = await Promise.all([
    getServerIp(),
    resolveA(hostname),
    findCloudflareZone(ctx.effective, hostname),
  ]);
  const dnsMatches = Boolean(serverIp && resolvedIps.includes(serverIp));

  return NextResponse.json({
    ok: true,
    hostname,
    serverIp,
    resolvedIps,
    dnsMatches,
    cloudflareAvailable: Boolean(cfZone),
    cloudflareZone: cfZone?.zoneName || null,
  });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx || ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Apenas Administrador Root pode alterar o hostname." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { action?: string; hostname?: string };
  const hostname = (body.hostname || "").trim().toLowerCase();
  if (!isValidFqdn(hostname)) {
    return NextResponse.json({ ok: false, error: "Hostname inválido. Use um FQDN como picard.macari.com.br." }, { status: 400 });
  }

  const serverIp = await getServerIp();
  if (!serverIp) {
    return NextResponse.json({ ok: false, error: "Não foi possível detectar o IP público IPv4 deste servidor." }, { status: 500 });
  }

  if (body.action === "cloudflare-a") {
    const cf = await findCloudflareZone(ctx.effective, hostname);
    if (!cf) {
      return NextResponse.json({ ok: false, error: "Zona não encontrada na conta Cloudflare conectada." }, { status: 400 });
    }
    const headers = { Authorization: `Bearer ${cf.token}`, "Content-Type": "application/json" };
    const existingRes = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/dns_records?type=A&name=${encodeURIComponent(hostname)}`,
      { headers, signal: AbortSignal.timeout(8000) },
    );
    const existingJson = (await existingRes.json()) as { result?: Array<{ id: string }> };
    const payload = JSON.stringify({ type: "A", name: hostname, content: serverIp, ttl: 120, proxied: false });
    const recId = existingJson.result?.[0]?.id;
    const upsertRes = await fetch(
      recId
        ? `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/dns_records/${recId}`
        : `https://api.cloudflare.com/client/v4/zones/${cf.zoneId}/dns_records`,
      { method: recId ? "PUT" : "POST", headers, body: payload, signal: AbortSignal.timeout(8000) },
    );
    const upsertJson = (await upsertRes.json()) as { success?: boolean; errors?: Array<{ message: string }> };
    if (!upsertJson.success) {
      return NextResponse.json({ ok: false, error: upsertJson.errors?.[0]?.message || "Falha ao criar registro A na Cloudflare." }, { status: 400 });
    }
    await recordAudit({ ctx, action: "change-hostname-dns", target: hostname, detail: `Registro A (${serverIp}, DNS Only) criado na Cloudflare`, ok: true });
    return NextResponse.json({ ok: true, serverIp, message: `Registro A criado na Cloudflare (${hostname} → ${serverIp}, DNS Only).` });
  }

  if (body.action !== "apply") {
    return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
  }

  const resolvedIps = await resolveA(hostname);
  if (!resolvedIps.includes(serverIp)) {
    return NextResponse.json({
      ok: false,
      error: `O DNS de ${hostname} ainda não aponta para ${serverIp} (atual: ${resolvedIps.join(", ") || "sem registro A"}). Aponte o registro A e tente novamente.`,
    }, { status: 400 });
  }

  const script = [
    'set -e',
    'export PATH="$PATH:/usr/local/hestia/bin"',
    `NEW_HOST='${hostname}'`,
    `cat > /usr/local/hestia/data/templates/web/nginx/mhost-proxy.tpl <<'TPLEOF'`,
    `server {`,
    `    listen      %ip%:%proxy_port%;`,
    `    server_name %domain_idn% %alias_idn%;`,
    `    location ^~ /.well-known/acme-challenge/ {`,
    `        root /home/%user%/web/%domain%/public_html;`,
    `        allow all;`,
    `    }`,
    `    location / {`,
    `        return 301 https://$host$request_uri;`,
    `    }`,
    `}`,
    `TPLEOF`,
    `v-add-web-domain mhostadmin "$NEW_HOST" >/dev/null 2>&1 || true`,
    `v-delete-web-domain-alias mhostadmin "$NEW_HOST" "www.$NEW_HOST" >/dev/null 2>&1 || true`,
    `v-change-web-domain-proxy-tpl mhostadmin "$NEW_HOST" default >/dev/null 2>&1 || true`,
    `v-add-letsencrypt-domain mhostadmin "$NEW_HOST"`,
    `v-change-web-domain-proxy-tpl mhostadmin "$NEW_HOST" mhost-proxy`,
    `v-change-sys-hostname "$NEW_HOST" 2>&1 || true`,
    `v-add-letsencrypt-host 2>&1 || true`,
    `if [ -x /opt/mhost/scripts/setup-sso.sh ]; then bash /opt/mhost/scripts/setup-sso.sh >/dev/null 2>&1 || true; fi`,
    `nginx -t && systemctl reload nginx`,
    `systemctl reload exim4 dovecot 2>/dev/null || true`,
  ].join("\n");

  const res = await runOnHost(script, 180000);
  const ok = res.exitCode === 0;
  await recordAudit({
    ctx,
    action: "change-hostname",
    target: hostname,
    detail: ok ? `Hostname do servidor alterado para ${hostname} com SSL Let's Encrypt` : (res.stderr || res.stdout).slice(0, 300),
    ok,
  });

  return NextResponse.json({
    ok,
    newUrl: `https://${hostname}`,
    serverIp,
    message: ok
      ? `Hostname alterado para ${hostname} com sucesso! SSL emitido e serviços recarregados.`
      : res.stderr.trim() || res.stdout.trim() || "Falha ao alterar hostname.",
  }, { status: ok ? 200 : 500 });
}
