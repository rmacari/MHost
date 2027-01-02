import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { cloudflareAccounts, cloudflareZones } from "@/lib/db/schema";
import { canAccessDomain, canAccessOwner } from "@/lib/rbac";

async function resolveZoneAuth(domain: string, owner: string, effectiveUser: string) {
  const rows = await db.select().from(cloudflareZones).where(eq(cloudflareZones.domain, domain));
  if (rows[0]) {
    return { zoneId: rows[0].zoneId, zoneName: rows[0].zoneName, token: decryptSecret(rows[0].apiTokenEnc), owner: rows[0].owner, fromAccount: false };
  }
  const accRows = await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, effectiveUser));
  const fallbackRows = accRows[0] ? accRows : await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, owner));
  if (!fallbackRows[0]) return null;
  const token = decryptSecret(fallbackRows[0].apiTokenEnc);
  const lookup = await cfFetch(`/zones?name=${encodeURIComponent(rootDomain(domain))}`, token);
  const zone = lookup?.result?.[0];
  if (!zone?.id) return null;
  return { zoneId: zone.id as string, zoneName: zone.name as string, token, owner: fallbackRows[0].owner, fromAccount: true };
}

const execFileAsync = promisify(execFile);
const CF_API = "https://api.cloudflare.com/client/v4";

async function cfFetch(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`${CF_API}${path}`, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  return res.json().catch(() => ({ success: false, errors: [{ message: `HTTP ${res.status} da Cloudflare` }] }));
}

function rootDomain(domain: string): string {
  const parts = domain.toLowerCase().trim().split(".");
  if (parts.length >= 3 && parts[parts.length - 1].length === 2 && parts[parts.length - 2].length <= 3) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureDatabase();

  const domain = new URL(req.url).searchParams.get("domain")?.trim().toLowerCase() || "";
  if (!domain) return NextResponse.json({ error: "Domínio obrigatório" }, { status: 400 });
  if (!(await canAccessDomain(ctx, domain))) {
    return NextResponse.json({ error: "Sem permissão para acessar Cloudflare deste domínio." }, { status: 403 });
  }

  const resolved = await resolveZoneAuth(domain, ctx.effective, ctx.effective);
  if (!resolved) return NextResponse.json({ connected: false, records: [] });
  if (!(await canAccessOwner(ctx, resolved.owner))) {
    return NextResponse.json({ error: "Sem permissão para esta zona." }, { status: 403 });
  }

  try {
    const [dns, devMode, secLevel] = await Promise.all([
      cfFetch(`/zones/${resolved.zoneId}/dns_records?per_page=100`, resolved.token),
      cfFetch(`/zones/${resolved.zoneId}/settings/development_mode`, resolved.token),
      cfFetch(`/zones/${resolved.zoneId}/settings/security_level`, resolved.token),
    ]);
    return NextResponse.json({
      connected: true,
      fromAccount: resolved.fromAccount,
      zoneId: resolved.zoneId,
      zoneName: resolved.zoneName,
      developmentMode: devMode?.result?.value === "on",
      underAttack: secLevel?.result?.value === "under_attack",
      records: dns?.result ?? [],
    });
  } catch (err: unknown) {
    return NextResponse.json({ connected: false, error: err instanceof Error ? err.message : "Erro Cloudflare" }, { status: 400 });
  }
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureDatabase();

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "");
  const domain = String(body.domain || "").trim().toLowerCase();
  const owner = String(body.owner || ctx.effective);

  if (!domain) return NextResponse.json({ ok: false, error: "Domínio obrigatório" }, { status: 400 });
  if (!(await canAccessOwner(ctx, owner)) || !(await canAccessDomain(ctx, domain))) {
    return NextResponse.json({ ok: false, error: "Sem permissão para alterar Cloudflare deste domínio." }, { status: 403 });
  }

  if (action === "connect") {
    const apiToken = String(body.apiToken || "").trim();
    if (!apiToken) return NextResponse.json({ ok: false, error: "Informe o API Token da Cloudflare." }, { status: 400 });
    const zoneLookup = await cfFetch(`/zones?name=${encodeURIComponent(rootDomain(domain))}`, apiToken);
    const zone = zoneLookup?.result?.[0];
    if (!zone?.id) {
      return NextResponse.json({ ok: false, error: "Zona não encontrada ou token sem permissão para este domínio." }, { status: 400 });
    }
    const existing = await db.select().from(cloudflareZones).where(eq(cloudflareZones.domain, domain));
    const enc = encryptSecret(apiToken);
    if (existing[0]) {
      await db.update(cloudflareZones).set({ zoneId: zone.id, zoneName: zone.name, apiTokenEnc: enc, updatedAt: new Date().toISOString() }).where(eq(cloudflareZones.domain, domain));
    } else {
      await db.insert(cloudflareZones).values({ domain, owner, zoneId: zone.id, zoneName: zone.name, apiTokenEnc: enc, updatedAt: new Date().toISOString() });
    }
    return NextResponse.json({ ok: true, message: `Zona Cloudflare ${zone.name} conectada com sucesso.` });
  }

  if (action === "disconnect") {
    await db.delete(cloudflareZones).where(eq(cloudflareZones.domain, domain));
    return NextResponse.json({ ok: true, message: "Integração Cloudflare desconectada." });
  }

  const resolved = await resolveZoneAuth(domain, owner, ctx.effective);
  if (!resolved) return NextResponse.json({ ok: false, error: "Conecte o Cloudflare primeiro." }, { status: 400 });
  const cfg = { zoneId: resolved.zoneId };
  const token = resolved.token;

  if (action === "create-record" || action === "update-record") {
    const payload: Record<string, unknown> = {
      type: String(body.type || "A"),
      name: String(body.name || "@"),
      content: String(body.content || ""),
      ttl: Number(body.ttl || 1),
      proxied: Boolean(body.proxied),
    };
    if (payload.type === "MX") payload.priority = Number(body.priority || 10);
    const path = action === "update-record" ? `/zones/${cfg.zoneId}/dns_records/${String(body.recordId)}` : `/zones/${cfg.zoneId}/dns_records`;
    const method = action === "update-record" ? "PUT" : "POST";
    const resp = await cfFetch(path, token, { method, body: JSON.stringify(payload) });
    return NextResponse.json({ ok: Boolean(resp.success), message: resp.success ? "Registro DNS salvo na Cloudflare." : resp.errors?.[0]?.message || "Erro ao salvar registro." });
  }

  if (action === "delete-record") {
    const resp = await cfFetch(`/zones/${cfg.zoneId}/dns_records/${String(body.recordId)}`, token, { method: "DELETE" });
    return NextResponse.json({ ok: Boolean(resp.success), message: resp.success ? "Registro DNS removido." : resp.errors?.[0]?.message || "Erro ao remover." });
  }

  if (action === "purge-cache") {
    const resp = await cfFetch(`/zones/${cfg.zoneId}/purge_cache`, token, { method: "POST", body: JSON.stringify({ purge_everything: true }) });
    return NextResponse.json({ ok: Boolean(resp.success), message: resp.success ? "Cache da Cloudflare limpo!" : "Falha ao limpar cache." });
  }

  if (action === "toggle-dev") {
    const val = body.enabled ? "on" : "off";
    const resp = await cfFetch(`/zones/${cfg.zoneId}/settings/development_mode`, token, { method: "PATCH", body: JSON.stringify({ value: val }) });
    return NextResponse.json({ ok: Boolean(resp.success), message: resp.success ? `Modo Desenvolvimento: ${val.toUpperCase()}.` : "Falha ao alterar." });
  }

  if (action === "toggle-attack") {
    const val = body.enabled ? "under_attack" : "medium";
    const resp = await cfFetch(`/zones/${cfg.zoneId}/settings/security_level`, token, { method: "PATCH", body: JSON.stringify({ value: val }) });
    return NextResponse.json({ ok: Boolean(resp.success), message: resp.success ? (body.enabled ? "Under Attack ativado na Cloudflare." : "Nível de segurança voltou ao normal.") : "Falha ao alterar." });
  }

  if (action === "point-to-server") {
    let ip = "";
    try {
      const { stdout } = await execFileAsync("curl", ["-4s", "--max-time", "5", "https://api.ipify.org"]);
      ip = stdout.trim();
    } catch {
      return NextResponse.json({ ok: false, error: "Não foi possível detectar o IP público do servidor." }, { status: 400 });
    }
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      return NextResponse.json({ ok: false, error: "IP público inválido detectado." }, { status: 400 });
    }
    const existing = await cfFetch(`/zones/${cfg.zoneId}/dns_records?type=A&per_page=100`, token);
    const list = (existing?.result ?? []) as Array<{ id: string; name: string }>;
    for (const targetName of [domain, `www.${domain}`]) {
      const found = list.find((r) => r.name.toLowerCase() === targetName.toLowerCase());
      const payload = { type: "A", name: targetName, content: ip, ttl: 1, proxied: true };
      const path = found ? `/zones/${cfg.zoneId}/dns_records/${found.id}` : `/zones/${cfg.zoneId}/dns_records`;
      await cfFetch(path, token, { method: found ? "PUT" : "POST", body: JSON.stringify(payload) });
    }
    return NextResponse.json({ ok: true, message: `Registros A (@ e www) apontados para ${ip} com Proxy Cloudflare.` });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
