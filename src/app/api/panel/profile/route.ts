import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { normalizeLocale } from "@/i18n";
import { ensureInitialAdmin } from "@/lib/admin-seed";
import { recordAudit } from "@/lib/audit";
import { createSessionContextCookie, getSessionContext, hashPassword, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";
import { cloudflareAccounts, notificationSettings, panelAccounts } from "@/lib/db/schema";
import { normalizeWebmailClient, resolveWebmailClient } from "@/lib/webmail";

const SAFE_USER = /^[a-z0-9._-]{3,32}$/i;

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureInitialAdmin();

  const rows = await db.select().from(panelAccounts).where(eq(panelAccounts.username, ctx.effective));
  const me = rows[0];
  const subAdmins =
    ctx.effectiveRole === "admin"
      ? (await db.select().from(panelAccounts).where(eq(panelAccounts.role, "admin"))).map((a) => ({
          username: a.username,
          email: a.email,
          whatsapp: a.whatsapp,
          status: a.status,
          createdAt: a.createdAt,
        }))
      : [];

  const effectiveWebmailClient = await resolveWebmailClient(ctx.effective);

  return NextResponse.json({
    profile: {
      username: me?.username || ctx.effective,
      role: ctx.effectiveRole,
      email: me?.email || "",
      whatsapp: me?.whatsapp || "",
      locale: normalizeLocale(me?.locale || process.env.MHOST_DEFAULT_LANG),
      webmailClient: normalizeWebmailClient(me?.webmailClient),
      effectiveWebmailClient,
    },
    subAdmins,
  });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureInitialAdmin();

  const body = (await req.json().catch(() => ({}))) as Record<string, string>;
  const action = body.action || "";

  if (action === "update-locale") {
    const nextLocale = normalizeLocale(body.locale);
    await db.update(panelAccounts).set({ locale: nextLocale }).where(eq(panelAccounts.username, ctx.effective));
    const res = NextResponse.json({ ok: true, locale: nextLocale, message: "Idioma atualizado com sucesso!" });
    res.cookies.set("mhost_locale", nextLocale, { path: "/", maxAge: 31536000, sameSite: "lax" });
    return res;
  }

  if (action === "update-webmail") {
    const nextClient = normalizeWebmailClient(body.webmailClient);
    await db.update(panelAccounts).set({ webmailClient: nextClient }).where(eq(panelAccounts.username, ctx.effective));
    const effective = await resolveWebmailClient(ctx.effective);
    return NextResponse.json({
      ok: true,
      webmailClient: nextClient,
      effectiveWebmailClient: effective,
      message: `Webmail preferido atualizado (${effective === "mhost" ? "MHost Mail" : "Roundcube"})!`,
    });
  }

  if (action === "update-self") {
    const rows = await db.select().from(panelAccounts).where(eq(panelAccounts.username, ctx.effective));
    const me = rows[0];
    if (!me) return NextResponse.json({ ok: false, error: "Conta não encontrada no banco." }, { status: 404 });

    const newUsername = (body.newUsername || me.username).trim();
    const email = (body.email || "").trim().slice(0, 120);
    const whatsapp = (body.whatsapp || "").replace(/[^\d+]/g, "").slice(0, 24);
    const nextLocale = body.locale ? normalizeLocale(body.locale) : normalizeLocale(me.locale);
    const currentPassword = body.currentPassword || "";
    const newPassword = body.newPassword || "";

    const changingCredentials = newUsername !== me.username || Boolean(newPassword);
    if (changingCredentials) {
      if (!currentPassword || !verifyPassword(currentPassword, me.passwordHash)) {
        return NextResponse.json({ ok: false, error: "Senha atual incorreta." }, { status: 400 });
      }
      if (!SAFE_USER.test(newUsername)) {
        return NextResponse.json({ ok: false, error: "Usuário inválido (3-32 caracteres: letras, números, . _ -)." }, { status: 400 });
      }
      if (newPassword && newPassword.length < 8) {
        return NextResponse.json({ ok: false, error: "A nova senha deve ter pelo menos 8 caracteres." }, { status: 400 });
      }
    }

    const nextHash = newPassword ? hashPassword(newPassword) : me.passwordHash;
    if (newUsername !== me.username) {
      if (me.role !== "admin") {
        return NextResponse.json(
          { ok: false, error: "Apenas administradores do painel podem alterar o nome de usuário (contas de cliente/revenda são vinculadas ao usuário Linux)." },
          { status: 400 },
        );
      }
      const clash = await db.select().from(panelAccounts).where(eq(panelAccounts.username, newUsername));
      if (clash[0]) return NextResponse.json({ ok: false, error: "Este nome de usuário já existe." }, { status: 400 });
      await db.insert(panelAccounts).values({ ...me, username: newUsername, email, whatsapp, locale: nextLocale, passwordHash: nextHash });
      await db.update(notificationSettings).set({ owner: newUsername }).where(eq(notificationSettings.owner, me.username));
      await db.update(cloudflareAccounts).set({ owner: newUsername }).where(eq(cloudflareAccounts.owner, me.username));
      await db.delete(panelAccounts).where(eq(panelAccounts.username, me.username));

      const nextChain = ctx.chain.map((h) => (h.username === me.username ? { ...h, username: newUsername } : h));
      await createSessionContextCookie({
        ...ctx,
        actor: ctx.actor === me.username ? newUsername : ctx.actor,
        effective: newUsername,
        chain: nextChain,
        ts: Date.now(),
      });
    } else {
      await db.update(panelAccounts).set({ email, whatsapp, locale: nextLocale, passwordHash: nextHash }).where(eq(panelAccounts.username, me.username));
    }

    await recordAudit({ ctx, action: "profile-update", target: newUsername, detail: newPassword ? "Perfil e senha atualizados" : "Perfil atualizado", ok: true });
    const resp = NextResponse.json({ ok: true, username: newUsername, locale: nextLocale, message: "Perfil atualizado com sucesso!" });
    resp.cookies.set("mhost_locale", nextLocale, { path: "/", maxAge: 31536000, sameSite: "lax" });
    return resp;
  }

  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Gestão de Sub-Admins restrita ao Root." }, { status: 403 });
  }

  if (action === "create-subadmin") {
    const username = (body.username || "").trim().toLowerCase();
    const password = body.password || "";
    const email = (body.email || "").trim().slice(0, 120);
    const whatsapp = (body.whatsapp || "").replace(/[^\d+]/g, "").slice(0, 24);
    if (!SAFE_USER.test(username) || password.length < 8) {
      return NextResponse.json({ ok: false, error: "Informe usuário válido (3-32 chars) e senha com 8+ caracteres." }, { status: 400 });
    }
    const existing = await db.select().from(panelAccounts).where(eq(panelAccounts.username, username));
    if (existing[0]) return NextResponse.json({ ok: false, error: "Usuário já existe." }, { status: 400 });

    await db.insert(panelAccounts).values({
      username,
      role: "admin",
      resellerOwner: null,
      email,
      whatsapp,
      passwordHash: hashPassword(password),
      maxClients: 0,
      maxDiskMb: 0,
      status: "active",
      createdAt: new Date().toISOString(),
    });
    await recordAudit({ ctx, action: "subadmin-create", target: username, detail: "Novo Sub-Admin criado", ok: true });
    return NextResponse.json({ ok: true, message: `Sub-Admin ${username} criado com sucesso!` });
  }

  if (action === "delete-subadmin" || action === "toggle-subadmin") {
    const target = (body.username || "").trim();
    if (!target || target === ctx.effective) {
      return NextResponse.json({ ok: false, error: "Você não pode remover ou suspender sua própria conta." }, { status: 400 });
    }
    const admins = await db.select().from(panelAccounts).where(eq(panelAccounts.role, "admin"));
    const activeAdmins = admins.filter((a) => a.status === "active");
    const item = admins.find((a) => a.username === target);
    if (!item) return NextResponse.json({ ok: false, error: "Sub-Admin não encontrado." }, { status: 404 });
    if (item.status === "active" && activeAdmins.length <= 1) {
      return NextResponse.json({ ok: false, error: "O servidor precisa manter pelo menos 1 administrador ativo." }, { status: 400 });
    }

    if (action === "delete-subadmin") {
      await db.delete(panelAccounts).where(eq(panelAccounts.username, target));
      await recordAudit({ ctx, action: "subadmin-delete", target, detail: "Sub-Admin removido", ok: true });
      return NextResponse.json({ ok: true, message: `Sub-Admin ${target} removido.` });
    }
    const nextStatus = item.status === "active" ? "suspended" : "active";
    await db.update(panelAccounts).set({ status: nextStatus }).where(eq(panelAccounts.username, target));
    await recordAudit({ ctx, action: "subadmin-toggle", target, detail: `Status: ${nextStatus}`, ok: true });
    return NextResponse.json({ ok: true, message: `Sub-Admin ${target}: ${nextStatus === "active" ? "ativo" : "suspenso"}.` });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
