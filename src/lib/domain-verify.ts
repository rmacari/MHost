import crypto from "node:crypto";
import dns from "node:dns";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { cloudflareAccounts } from "@/lib/db/schema";
import { runOnHost } from "@/lib/panel/local-hestia";
import { getMasterSecret } from "@/lib/secret";

export interface DomainVerifyResult {
  verified: boolean;
  method?: "dns-a" | "dns-txt" | "cloudflare" | "unregistered";
  verifyHost: string;
  verifyValue: string;
  serverIp: string;
  reason?: string;
}

let cachedPublicIp: { ip: string; ts: number } | null = null;

async function getServerPublicIp(): Promise<string> {
  if (cachedPublicIp && Date.now() - cachedPublicIp.ts < 10 * 60 * 1000) {
    return cachedPublicIp.ip;
  }
  const r = await runOnHost("curl -4s --max-time 4 https://api.ipify.org || hostname -I | awk '{print $1}'", 6000);
  const ip = r.stdout.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    cachedPublicIp = { ip, ts: Date.now() };
    return ip;
  }
  return "";
}

export function getVerificationToken(owner: string, domain: string): string {
  const digest = crypto
    .createHmac("sha256", getMasterSecret() + ":mhost-domain-verify")
    .update(`${owner.toLowerCase()}:${domain.toLowerCase()}`)
    .digest("hex")
    .slice(0, 16);
  return `mhost-verify=${digest}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}

const MULTI_SLD = new Set([
  "com.br", "net.br", "org.br", "tur.br", "adv.br", "ind.br", "gov.br", "edu.br", "art.br", "eco.br", "esp.br", "etc.br",
  "co.uk", "org.uk", "com.ar", "com.mx", "com.au", "com.pt", "co.nz",
]);

export function rootApex(domain: string): string {
  const parts = domain.toLowerCase().trim().split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const sld = parts.slice(-2).join(".");
  if (MULTI_SLD.has(sld) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return sld;
}

export function isSubdomain(domain: string): boolean {
  const clean = domain.toLowerCase().trim().replace(/\.+$/, "");
  return Boolean(clean && clean !== rootApex(clean));
}

export async function verifyDomainOwnership(params: {
  owner: string;
  effectiveUser: string;
  domain: string;
}): Promise<DomainVerifyResult> {
  const domain = params.domain.trim().toLowerCase();
  const verifyHost = `_mhost-verify.${domain}`;
  const verifyValue = getVerificationToken(params.owner, domain);
  const serverIp = await getServerPublicIp();

  // 0. Se o domínio não existe no DNS público (NXDOMAIN / sem NS nem A), permite criar diretamente (testes / domínio novo)
  let domainExistsInDns = false;
  const apex = rootApex(domain);
  try {
    const ns = await withTimeout(dns.promises.resolveNs(apex), 4000);
    if (ns.length > 0) domainExistsInDns = true;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code && code !== "ENOTFOUND" && code !== "ENODATA") domainExistsInDns = true;
  }

  // 1. Prova via registro A já apontando para este servidor
  try {
    const ips = await withTimeout(dns.promises.resolve4(domain), 4000);
    if (ips.length > 0) {
      domainExistsInDns = true;
      if (serverIp && ips.includes(serverIp)) {
        return { verified: true, method: "dns-a", verifyHost, verifyValue, serverIp };
      }
    }
  } catch {
    // domain not pointing here or NXDOMAIN
  }

  if (!domainExistsInDns) {
    return { verified: true, method: "unregistered", verifyHost, verifyValue, serverIp };
  }

  // 2. Prova via registro TXT _mhost-verify.<domain>
  try {
    const txtRecords = await withTimeout(dns.promises.resolveTxt(verifyHost), 4000);
    const flat = txtRecords.map((chunks) => chunks.join("").trim());
    if (flat.some((v) => v === verifyValue)) {
      return { verified: true, method: "dns-txt", verifyHost, verifyValue, serverIp };
    }
  } catch {
    // no TXT record found
  }

  // 3. Prova via conta Cloudflare conectada do usuário/revenda
  try {
    await ensureDatabase();
    const accRows = await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, params.effectiveUser));
    const fallback = accRows[0] ? accRows : await db.select().from(cloudflareAccounts).where(eq(cloudflareAccounts.owner, params.owner));
    if (fallback[0]) {
      const token = decryptSecret(fallback[0].apiTokenEnc);
      const apex = rootApex(domain);
      const res = await withTimeout(
        fetch(`https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(apex)}`, {
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        }),
        4500,
      );
      if (res.ok) {
        const json = (await res.json()) as { success?: boolean; result?: Array<{ id?: string; status?: string }> };
        if (json.success && json.result && json.result.length > 0) {
          return { verified: true, method: "cloudflare", verifyHost, verifyValue, serverIp };
        }
      }
    }
  } catch {
    // cloudflare check failed
  }

  return {
    verified: false,
    verifyHost,
    verifyValue,
    serverIp,
    reason: `Não foi possível comprovar posse de ${domain}. Crie o registro TXT "${verifyHost}" com o valor "${verifyValue}", aponte o registro A para ${serverIp || "o IP deste servidor"} ou conecte sua conta Cloudflare.`,
  };
}
