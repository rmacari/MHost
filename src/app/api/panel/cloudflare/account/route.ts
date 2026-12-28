import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { cloudflareAccounts, cloudflareZones } from "@/lib/db/schema";

const execFileAsync = promisify(execFile);
const CF_API = "https://api.cloudflare.com/client/v4";

async function cfFetch(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`${CF_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  return res.json();
}

async function detectPublicIp(): Promise<string> {
  try {
    const { stdout } = await execFileAsync("curl", ["-4s", "--max-time", "5", "https://api.ipify.org"]);
    const ip = stdout.trim();
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ip : "";
  } catch {
    return "";
  }
}

function rootDomain(domain: string): string {
  const parts = domain.toLowerCase().trim().split(".");
  if (parts.length >= 3 && parts[parts.length - 1].length === 2 && parts[parts.length - 2].length <= 3) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
}

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureDatabase();

  const serverIp = await detectPublicIp();
  const rows = await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, ctx.effective));
  const acc = rows[0];
  if (!acc) return NextResponse.json({ connected: false, serverIp, zonesCount: 0, zones: [] });

  try {
    const token = decryptSecret(acc.apiTokenEnc);
    const zRes = await cfFetch("/zones?per_page=100", token);
    const zones = ((zRes?.result ?? []) as Array<{ id: string; name: string; status: string }>).map((z) => ({
      id: z.id,
      name: z.name,
      status: z.status,
    }));
    return NextResponse.json({ connected: true, label: acc.label, serverIp, zonesCount: zones.length, zones });
  } catch (err: unknown) {
    return NextResponse.json({ connected: false, serverIp, zonesCount: 0, zones: [], error: err instanceof Error ? err.message : "Erro Cloudflare" });
  }
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureDatabase();

  const body = (await req.json()) as Record<string, unknown>;
  const action = String(body.action || "");

  if (action === "connect") {
    const apiToken = String(body.apiToken || "").trim();
    const label = String(body.label || ctx.effective).trim().slice(0, 60);
    if (!apiToken) return NextResponse.json({ ok: false, error: "Informe o API Token da Cloudflare." }, { status: 400 });
    const zRes = await cfFetch("/zones?per_page=100", apiToken);
    if (!zRes?.success) {
      return NextResponse.json({ ok: false, error: zRes?.errors?.[0]?.message || "Token inválido ou sem permissão de leitura de zonas." }, { status: 400 });
    }
    const zonesCount = Array.isArray(zRes.result) ? zRes.result.length : 0;
    const enc = encryptSecret(apiToken);
    const existing = await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, ctx.effective));
    if (existing[0]) {
      await db.update(cloudflareAccounts).set({ label, apiTokenEnc: enc, zonesCount, updatedAt: new Date().toISOString() }).where(eq(cloudflareAccounts.owner, ctx.effective));
    } else {
      await db.insert(cloudflareAccounts).values({ owner: ctx.effective, label, apiTokenEnc: enc, zonesCount, updatedAt: new Date().toISOString() });
    }
    return NextResponse.json({ ok: true, zonesCount, message: `Conta Cloudflare conectada (${zonesCount} zona(s) disponível(is)).` });
  }

  if (action === "disconnect") {
    await db.delete(cloudflareAccounts).where(eq(cloudflareAccounts.owner, ctx.effective));
    return NextResponse.json({ ok: true, message: "Conta Cloudflare desconectada." });
  }

  if (action === "bulk-cutover") {
    if (body.confirmed !== true) {
      return NextResponse.json({ ok: false, error: "Confirmação explícita obrigatória antes de alterar IPs na Cloudflare." }, { status: 400 });
    }
    const domains = Array.isArray(body.domains) ? body.domains.map((d) => String(d).trim().toLowerCase()).filter(Boolean) : [];
    if (domains.length === 0) return NextResponse.json({ ok: false, error: "Selecione pelo menos um domínio." }, { status: 400 });
    const accRows = await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, ctx.effective));
    if (!accRows[0]) return NextResponse.json({ ok: false, error: "Conecte sua conta Cloudflare primeiro." }, { status: 400 });
    const ip = await detectPublicIp();
    if (!ip) return NextResponse.json({ ok: false, error: "Não foi possível detectar o IP público deste servidor." }, { status: 400 });

    const token = decryptSecret(accRows[0].apiTokenEnc);
    const zRes = await cfFetch("/zones?per_page=100", token);
    const zones = (zRes?.result ?? []) as Array<{ id: string; name: string }>;
    const results: Array<{ domain: string; ok: boolean; detail: string }> = [];

    for (const dom of domains) {
      const zone = zones.find((z) => z.name.toLowerCase() === rootDomain(dom));
      if (!zone) {
        results.push({ domain: dom, ok: false, detail: "Zona não encontrada na conta Cloudflare." });
        continue;
      }
      const existing = await cfFetch(`/zones/${zone.id}/dns_records?type=A&per_page=100`, token);
      const list = (existing?.result ?? []) as Array<{ id: string; name: string; proxied?: boolean }>;
      for (const targetName of [dom, `www.${dom}`]) {
        const found = list.find((r) => r.name.toLowerCase() === targetName.toLowerCase());
        const payload = { type: "A", name: targetName, content: ip, ttl: 1, proxied: found ? Boolean(found.proxied) : true };
        const path = found ? `/zones/${zone.id}/dns_records/${found.id}` : `/zones/${zone.id}/dns_records`;
        await cfFetch(path, token, { method: found ? "PUT" : "POST", body: JSON.stringify(payload) });
      }
      results.push({ domain: dom, ok: true, detail: `A (@ e www) apontados para ${ip}` });
    }
    const okCount = results.filter((r) => r.ok).length;
    await recordAudit({ ctx, action: "cf-cutover", target: domains.join(", "), detail: `${okCount}/${domains.length} domínio(s) -> ${ip}`, ok: okCount > 0 });
    return NextResponse.json({ ok: okCount > 0, results, message: `DNS atualizado na Cloudflare em ${okCount}/${domains.length} domínio(s) para ${ip}.` });
  }

  if (action === "bulk-under-attack") {
    if (ctx.effectiveRole !== "admin") {
      return NextResponse.json({ ok: false, error: "Ação global restrita ao administrador do servidor." }, { status: 403 });
    }
    const enabled = Boolean(body.enabled);
    const level = enabled ? "under_attack" : "medium";
    const targets = new Map<string, { zoneId: string; token: string }>();

    const accRows = await db.select().from(cloudflareAccounts);
    for (const acc of accRows) {
      try {
        const token = decryptSecret(acc.apiTokenEnc);
        const zRes = await cfFetch("/zones?per_page=100", token);
        for (const z of (zRes?.result ?? []) as Array<{ id: string }>) targets.set(z.id, { zoneId: z.id, token });
      } catch { /* skip invalid token */ }
    }
    const zoneRows = await db.select().from(cloudflareZones);
    for (const zr of zoneRows) {
      if (!targets.has(zr.zoneId)) {
        try { targets.set(zr.zoneId, { zoneId: zr.zoneId, token: decryptSecret(zr.apiTokenEnc) }); } catch { /* skip */ }
      }
    }

    if (targets.size === 0) {
      return NextResponse.json({ ok: false, count: 0, message: "Nenhuma conta ou zona Cloudflare conectada para aplicar Under Attack." });
    }
    let updated = 0;
    for (const { zoneId, token } of targets.values()) {
      const resp = await cfFetch(`/zones/${zoneId}/settings/security_level`, token, { method: "PATCH", body: JSON.stringify({ value: level }) });
      if (resp?.success) updated++;
    }
    await recordAudit({ ctx, action: "cf-under-attack", target: `${updated}/${targets.size} zonas`, detail: enabled ? "Under Attack ativado" : "Under Attack desativado", ok: updated > 0 });
    return NextResponse.json({
      ok: updated > 0,
      count: updated,
      message: enabled
        ? `Cloudflare Under Attack ativado em ${updated}/${targets.size} zona(s).`
        : `Cloudflare voltou ao nível normal em ${updated}/${targets.size} zona(s).`,
    });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
