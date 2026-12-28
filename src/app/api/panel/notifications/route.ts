import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { notificationSettings, notifications, panelAccounts } from "@/lib/db/schema";
import { sendSmtpEmail, sendWhatsAppMessage } from "@/lib/notify";

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureDatabase();

  const [cfgRows, accRows, list] = await Promise.all([
    db.select().from(notificationSettings).where(eq(notificationSettings.owner, ctx.effective)),
    db.select().from(panelAccounts).where(eq(panelAccounts.username, ctx.effective)),
    db.select().from(notifications).where(eq(notifications.owner, ctx.effective)).orderBy(desc(notifications.createdAt)).limit(30),
  ]);

  const cfg = cfgRows[0];
  const acc = accRows[0];
  let events = { loginFail: true, security: true, migration: true, updates: true };
  if (cfg?.eventsJson) {
    try { events = { ...events, ...JSON.parse(cfg.eventsJson) }; } catch { /* keep defaults */ }
  }

  return NextResponse.json(
    {
      settings: {
        browserEnabled: cfg ? cfg.browserEnabled === 1 : true,
        emailEnabled: cfg ? cfg.emailEnabled === 1 : false,
        smtpHost: cfg?.smtpHost || "",
        smtpPort: cfg?.smtpPort || 465,
        smtpSecure: cfg ? cfg.smtpSecure === 1 : true,
        smtpUser: cfg?.smtpUser || "",
        hasSmtpPass: Boolean(cfg?.smtpPassEnc),
        smtpFrom: cfg?.smtpFrom || "",
        emailTo: cfg?.emailTo || acc?.email || "",
        whatsappEnabled: cfg ? cfg.whatsappEnabled === 1 : false,
        whatsappProvider: cfg?.whatsappProvider || "orkesio",
        whatsappUrl: cfg?.whatsappUrl || "",
        hasWhatsappToken: Boolean(cfg?.whatsappTokenEnc),
        whatsappPhone: cfg?.whatsappPhone || acc?.whatsapp || "",
        events,
      },
      notifications: list,
      unreadCount: list.filter((n) => n.read === 0).length,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  await ensureDatabase();

  const body = (await req.json()) as Record<string, unknown>;
  const action = String(body.action || "");

  if (action === "mark-all-read") {
    await db.update(notifications).set({ read: 1 }).where(eq(notifications.owner, ctx.effective));
    return NextResponse.json({ ok: true });
  }

  if (action === "delete-one") {
    const id = String(body.id || "").trim();
    if (!id) return NextResponse.json({ ok: false, error: "ID obrigatório." }, { status: 400 });
    await db.delete(notifications).where(and(eq(notifications.id, id), eq(notifications.owner, ctx.effective)));
    return NextResponse.json({ ok: true });
  }

  if (action === "clear-all") {
    await db.delete(notifications).where(eq(notifications.owner, ctx.effective));
    return NextResponse.json({ ok: true });
  }

  if (action === "save-settings") {
    const existing = (await db.select().from(notificationSettings).where(eq(notificationSettings.owner, ctx.effective)))[0];
    const smtpPassRaw = String(body.smtpPass || "").trim();
    const waTokenRaw = String(body.whatsappToken || "").trim();
    const smtpPassEnc = smtpPassRaw ? encryptSecret(smtpPassRaw) : existing?.smtpPassEnc || "";
    const whatsappTokenEnc = waTokenRaw ? encryptSecret(waTokenRaw) : existing?.whatsappTokenEnc || "";

    const values = {
      owner: ctx.effective,
      browserEnabled: body.browserEnabled ? 1 : 0,
      emailEnabled: body.emailEnabled ? 1 : 0,
      smtpHost: String(body.smtpHost || "").trim().slice(0, 120),
      smtpPort: Math.min(65535, Math.max(1, Number(body.smtpPort || 465))),
      smtpSecure: body.smtpSecure === false ? 0 : 1,
      smtpUser: String(body.smtpUser || "").trim().slice(0, 120),
      smtpPassEnc,
      smtpFrom: String(body.smtpFrom || "").trim().slice(0, 140),
      emailTo: String(body.emailTo || "").trim().slice(0, 140),
      whatsappEnabled: body.whatsappEnabled ? 1 : 0,
      whatsappProvider: body.whatsappProvider === "evolution" ? "evolution" : body.whatsappProvider === "webhook" ? "webhook" : "orkesio",
      whatsappUrl: String(body.whatsappUrl || "").trim().slice(0, 260),
      whatsappTokenEnc,
      whatsappPhone: String(body.whatsappPhone || "").replace(/[^\d+]/g, "").slice(0, 24),
      eventsJson: JSON.stringify(body.events || { loginFail: true, security: true, migration: true, updates: true }),
      updatedAt: new Date().toISOString(),
    };

    if (existing) {
      await db.update(notificationSettings).set(values).where(eq(notificationSettings.owner, ctx.effective));
    } else {
      await db.insert(notificationSettings).values(values);
    }
    return NextResponse.json({ ok: true, message: "Configurações de notificação salvas!" });
  }

  if (action === "test-browser") {
    await db.insert(notifications).values({
      id: `ntf-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      owner: ctx.effective,
      level: "info",
      title: "Notificação de teste do MHost",
      body: "As notificações no painel e no navegador estão funcionando corretamente.",
      read: 0,
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true, message: "Alerta de teste enviado para o sino e navegador!" });
  }

  const cfg = (await db.select().from(notificationSettings).where(eq(notificationSettings.owner, ctx.effective)))[0];
  const acc = (await db.select().from(panelAccounts).where(eq(panelAccounts.username, ctx.effective)))[0];

  if (action === "test-email") {
    if (!cfg || !cfg.smtpHost || !cfg.smtpUser) {
      return NextResponse.json({ ok: false, error: "Salve primeiro Host SMTP e Usuário SMTP." }, { status: 400 });
    }
    const res = await sendSmtpEmail({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure === 1,
      user: cfg.smtpUser,
      pass: cfg.smtpPassEnc ? decryptSecret(cfg.smtpPassEnc) : "",
      from: cfg.smtpFrom || cfg.smtpUser,
      to: cfg.emailTo || acc?.email || cfg.smtpUser,
      subject: "[MHost] Teste de SMTP Autenticado",
      text: "Parabéns! O envio de notificações do MHost via SMTP autenticado está funcionando.",
    });
    return NextResponse.json({ ok: res.ok, message: res.detail });
  }

  if (action === "test-whatsapp") {
    if (!cfg || !cfg.whatsappUrl) {
      return NextResponse.json({ ok: false, error: "Salve primeiro a URL e o número de WhatsApp." }, { status: 400 });
    }
    const res = await sendWhatsAppMessage({
      provider: cfg.whatsappProvider,
      url: cfg.whatsappUrl,
      token: cfg.whatsappTokenEnc ? decryptSecret(cfg.whatsappTokenEnc) : "",
      phone: cfg.whatsappPhone || acc?.whatsapp || "",
      title: "Teste de Notificação WhatsApp",
      body: "Integração de alertas WhatsApp do MHost está ativa e funcionando.",
      level: "info",
    });
    return NextResponse.json({ ok: res.ok, message: res.detail });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
