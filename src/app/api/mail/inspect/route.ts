import { simpleParser } from "mailparser";
import { NextResponse } from "next/server";
import { authorizeMailbox, withImap } from "@/lib/mail-client";

const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "rb.gy", "cutt.ly", "shorturl.at"]);

function rootDomain(host: string): string {
  const clean = host.toLowerCase().replace(/^www\./, "");
  const parts = clean.split(".").filter(Boolean);
  if (parts.length <= 2) return clean;
  // Handle common 2-level ccTLDs (.com.br, .co.uk, .com.pt, .org.br, etc.)
  const last2 = parts.slice(-2).join(".");
  if (/^(com|net|org|gov|edu|co)\.[a-z]{2}$/.test(last2) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return last2;
}

function extractEmail(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") {
    const m = val.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
    return m ? m[0].toLowerCase() : "";
  }
  if (typeof val === "object" && "value" in val) {
    const list = (val as { value?: Array<{ address?: string }> }).value;
    return (list?.[0]?.address || "").toLowerCase();
  }
  return "";
}

function parseAuthResult(headerText: string, key: "spf" | "dkim" | "dmarc"): "pass" | "fail" | "softfail" | "none" {
  const re = new RegExp(`\\b${key}=(pass|fail|softfail|neutral|temperror|permerror|none)\\b`, "i");
  const m = headerText.match(re);
  if (!m) return "none";
  const v = m[1].toLowerCase();
  if (v === "pass") return "pass";
  if (v === "softfail" || v === "neutral") return "softfail";
  if (v === "fail" || v === "permerror") return "fail";
  return "none";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const account = url.searchParams.get("account") || "";
  const extId = url.searchParams.get("extId") || "";
  const folder = url.searchParams.get("folder") || "INBOX";
  const uid = Number(url.searchParams.get("uid") || 0);

  if (!Number.isInteger(uid) || uid <= 0) {
    return NextResponse.json({ ok: false, error: "UID inválido" }, { status: 400 });
  }

  try {
    const access = await authorizeMailbox({ owner, domain, account, extId });
    const rawBuffer = await withImap(access, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        const dl = await client.download(String(uid), undefined, { uid: true });
        const chunks: Buffer[] = [];
        if (dl.content) {
          for await (const c of dl.content) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
        }
        return Buffer.concat(chunks);
      } finally {
        lock.release();
      }
    });

    const parsed = await simpleParser(rawBuffer);
    const fromEmail = (parsed.from?.value?.[0]?.address || "").toLowerCase();
    const fromDomain = fromEmail.includes("@") ? fromEmail.split("@")[1] : "";
    const fromRoot = fromDomain ? rootDomain(fromDomain) : "";

    const returnPath = extractEmail(parsed.headers.get("return-path"));
    const returnDomain = returnPath.includes("@") ? returnPath.split("@")[1] : "";
    const replyTo = extractEmail(parsed.replyTo || parsed.headers.get("reply-to"));
    const replyDomain = replyTo.includes("@") ? replyTo.split("@")[1] : "";

    // Gather all Authentication-Results + Received-SPF lines
    const authLines: string[] = [];
    for (const h of parsed.headerLines) {
      const k = h.key.toLowerCase();
      if (k === "authentication-results" || k === "arc-authentication-results" || k === "received-spf") {
        authLines.push(h.line);
      }
    }
    const authBlob = authLines.join("\n");

    let spf = parseAuthResult(authBlob, "spf");
    if (spf === "none") {
      if (/received-spf:\s*pass\b/i.test(authBlob)) spf = "pass";
      else if (/received-spf:\s*fail\b/i.test(authBlob)) spf = "fail";
      else if (/received-spf:\s*softfail\b/i.test(authBlob)) spf = "softfail";
    }
    const dkim = parseAuthResult(authBlob, "dkim");
    const dmarc = parseAuthResult(authBlob, "dmarc");

    // Extract link domains from HTML / text
    const bodyStr = (typeof parsed.html === "string" ? parsed.html : "") + "\n" + (parsed.text || "");
    const foundUrls = bodyStr.match(/https?:\/\/[^\s"'<>)]+/gi) || [];
    const domainMap = new Map<string, { domain: string; status: "official" | "external" | "suspicious"; reason: string }>();

    for (const rawUrl of foundUrls.slice(0, 120)) {
      try {
        const u = new URL(rawUrl);
        const h = u.hostname.toLowerCase();
        if (!h || domainMap.has(h)) continue;
        const rDom = rootDomain(h);
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
          domainMap.set(h, { domain: h, status: "suspicious", reason: "IP direto" });
        } else if (SHORTENERS.has(h)) {
          domainMap.set(h, { domain: h, status: "suspicious", reason: "Encurtador" });
        } else if (fromRoot && rDom === fromRoot) {
          domainMap.set(h, { domain: h, status: "official", reason: h === fromDomain ? "Oficial" : "Subdomínio" });
        } else {
          domainMap.set(h, { domain: h, status: "external", reason: "Externo" });
        }
      } catch {
        // ignore malformed url
      }
    }

    const links = Array.from(domainMap.values()).slice(0, 12);
    const alerts: string[] = [];

    if (spf === "fail") alerts.push("SPF falhou: o servidor que enviou não está autorizado pelo domínio remetente.");
    if (dkim === "fail") alerts.push("Assinatura DKIM inválida ou adulterada.");
    if (dmarc === "fail") alerts.push("Política DMARC falhou (possível falsificação de remetente).");
    if (replyDomain && fromRoot && rootDomain(replyDomain) !== fromRoot) {
      alerts.push(`Reply-To aponta para outro domínio (${replyTo}).`);
    }
    if (links.some((l) => l.status === "suspicious")) {
      alerts.push("Contém links suspeitos (encurtador ou endereço IP direto).");
    }

    const returnPathMatches = Boolean(!returnDomain || !fromRoot || rootDomain(returnDomain) === fromRoot);
    if (!returnPathMatches && spf !== "pass") {
      alerts.push(`Return-Path divergente (${returnPath}).`);
    }

    let verdict: "safe" | "warning" | "danger" = "safe";
    if (spf === "fail" || dkim === "fail" || dmarc === "fail" || links.some((l) => l.status === "suspicious")) {
      verdict = "danger";
    } else if (
      alerts.length > 0 ||
      (spf === "none" && dkim === "none") ||
      spf === "softfail" ||
      (!returnPathMatches && dmarc !== "pass")
    ) {
      verdict = "warning";
    }

    return NextResponse.json(
      {
        ok: true,
        verdict,
        fromEmail,
        fromDomain,
        returnPath,
        returnPathMatches,
        replyTo,
        spf,
        dkim,
        dmarc,
        alerts,
        links,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao verificar e-mail";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ ok: false, error: m }, { status: 400 });
  }
}
