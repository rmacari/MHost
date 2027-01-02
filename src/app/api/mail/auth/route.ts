import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ImapFlow } from "imapflow";
import { NextResponse } from "next/server";
import { encodeMailSession, getMailSession, MAIL_COOKIE_NAME } from "@/lib/mail-session";
import { safeToken } from "@/lib/panel/local-hestia";

const execFileAsync = promisify(execFile);

const failTracker = new Map<string, { count: number; resetAt: number }>();
const MAX_TRACKED_IPS = 5000;

function getClientIp(req: Request): string {
  return (
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function isRateLimited(ip: string): boolean {
  const entry = failTracker.get(ip);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failTracker.delete(ip);
    return false;
  }
  return entry.count >= 15;
}

function recordFailure(ip: string) {
  const now = Date.now();
  if (failTracker.size >= MAX_TRACKED_IPS) {
    for (const [k, v] of failTracker.entries()) {
      if (now > v.resetAt) failTracker.delete(k);
    }
    if (failTracker.size >= MAX_TRACKED_IPS) {
      const oldest = failTracker.keys().next().value;
      if (oldest) failTracker.delete(oldest);
    }
  }
  const entry = failTracker.get(ip);
  if (!entry || now > entry.resetAt) {
    failTracker.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

export async function GET() {
  const session = await getMailSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(
    {
      authenticated: true,
      owner: session.owner,
      domain: session.domain,
      account: session.account,
      email: session.email,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas de login. Aguarde alguns minutos e tente novamente." },
      { status: 429 },
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string; remember?: boolean };
    let rawEmail = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const remember = Boolean(body.remember);

    if (!rawEmail || !password) {
      return NextResponse.json({ ok: false, error: "Informe seu e-mail e senha." }, { status: 400 });
    }

    // If user typed only local part on webmail.<domain> or <domain>/mail, append host domain
    if (!rawEmail.includes("@")) {
      const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "")
        .split(":")[0]
        .trim()
        .toLowerCase();
      const inferredDomain = host.replace(/^(webmail|mail|www)\./, "");
      if (inferredDomain && inferredDomain.includes(".")) {
        rawEmail = `${rawEmail}@${inferredDomain}`;
      }
    }

    const parts = rawEmail.split("@");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return NextResponse.json({ ok: false, error: "Endereço de e-mail inválido." }, { status: 400 });
    }

    const account = safeToken(parts[0], "Conta");
    const domain = safeToken(parts[1], "Domínio");
    const email = `${account}@${domain}`;

    // Resolve Hestia owner for this mail domain
    let owner = "";
    try {
      const { stdout } = await execFileAsync(
        "/usr/local/hestia/bin/v-search-domain-owner",
        [domain, "mail"],
        { timeout: 8000 },
      );
      owner = stdout.trim().split(/\r?\n/)[0]?.trim() || "";
    } catch {
      owner = "";
    }

    if (!owner) {
      recordFailure(ip);
      return NextResponse.json({ ok: false, error: "E-mail ou senha incorretos." }, { status: 401 });
    }

    // Verify real credentials against local Dovecot IMAP
    const client = new ImapFlow({
      host: "127.0.0.1",
      port: 143,
      secure: false,
      tls: { rejectUnauthorized: false },
      auth: { user: email, pass: password },
      logger: false,
    });

    try {
      await client.connect();
      await client.logout().catch(() => {});
    } catch {
      recordFailure(ip);
      return NextResponse.json({ ok: false, error: "E-mail ou senha incorretos." }, { status: 401 });
    }

    failTracker.delete(ip);
    const ttlMs = remember ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    const token = encodeMailSession({
      owner,
      domain,
      account,
      email,
      exp: Date.now() + ttlMs,
    });

    const isHttps = (req.headers.get("x-forwarded-proto") || "https") === "https";
    const res = NextResponse.json({ ok: true, owner, domain, account, email });
    res.cookies.set(MAIL_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: Math.floor(ttlMs / 1000),
    });
    return res;
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Erro ao autenticar." },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request) {
  const isHttps = (req.headers.get("x-forwarded-proto") || "https") === "https";
  const res = NextResponse.json({ ok: true });
  res.cookies.set(MAIL_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 0,
  });
  return res;
}
