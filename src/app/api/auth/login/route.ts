import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { ensureInitialAdmin } from "@/lib/admin-seed";
import { recordAudit } from "@/lib/audit";
import { createSessionCookie, type PanelRole, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";
import { panelAccounts } from "@/lib/db/schema";
import { dispatchNotification } from "@/lib/notify";
import { checkLoginRateLimit, clearLoginFailures, recordLoginFailure } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const body = (await req.json()) as { username?: string; password?: string };
  const username = (body.username || "").trim();
  const password = body.password || "";

  const h = await headers();
  const ip = h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rlKey = `${ip}:${username.toLowerCase()}`;
  const rl = checkLoginRateLimit(rlKey);
  if (!rl.allowed) {
    await recordAudit({
      actor: username || "desconhecido",
      effectiveUser: username || "desconhecido",
      role: "unknown",
      action: "login-rate-limited",
      target: username || "-",
      detail: `Bloqueado por excesso de tentativas (${rl.retryAfterSec}s)`,
      ok: false,
    });
    return NextResponse.json(
      { ok: false, error: `Muitas tentativas inválidas. Aguarde ${Math.ceil(rl.retryAfterSec / 60)} minuto(s).` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  await ensureInitialAdmin();
  const rows = await db.select().from(panelAccounts).where(eq(panelAccounts.username, username));
  const acc = rows[0];

  if (acc && acc.status === "active" && verifyPassword(password, acc.passwordHash)) {
    clearLoginFailures(rlKey);
    await createSessionCookie(acc.username, acc.role as PanelRole);
    recordLoginFailure(rlKey);
  await recordAudit({
      actor: acc.username,
      effectiveUser: acc.username,
      role: acc.role,
      action: "login",
      target: acc.username,
      detail: "Login no painel MHost",
      ok: true,
    });
    return NextResponse.json({ ok: true, user: acc.username, role: acc.role });
  }

  recordLoginFailure(rlKey);
  await recordAudit({
    actor: username || "desconhecido",
    effectiveUser: username || "desconhecido",
    role: "unknown",
    action: "login-failed",
    target: username || "-",
    detail: "Credenciais inválidas",
    ok: false,
  });

  const admins = await db.select().from(panelAccounts).where(eq(panelAccounts.role, "admin"));
  if (admins[0]) {
    await dispatchNotification({
      owner: admins[0].username,
      eventKey: "loginFail",
      level: "warning",
      title: "Falha de login no MHost",
      body: `Tentativa de login inválida para o usuário "${username || "vazio"}".`,
    });
  }

  return NextResponse.json({ ok: false, error: "Usuário ou senha inválidos." }, { status: 401 });
}
