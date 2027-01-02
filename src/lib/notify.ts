import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import { decryptSecret } from "@/lib/crypto";
import { db, ensureDatabase } from "@/lib/db";
import { notificationSettings, notifications, panelAccounts } from "@/lib/db/schema";
import { assertSafeExternalHost } from "@/lib/mail-client";

export type NotifyEventKey = "loginFail" | "security" | "migration" | "updates" | "test";

const MASTER_SECRET_FILE = "/etc/mhost/webmail-master.secret";

function resolveLocalMasterAuth(host: string, user: string, pass: string): { authUser: string; authPass: string } | null {
  if (pass) return { authUser: user, authPass: pass };
  const h = host.trim().toLowerCase();
  const localHost = os.hostname().trim().toLowerCase();
  const isLocal = h === "localhost" || h === "127.0.0.1" || h === localHost;
  if (!isLocal || !user.includes("@") || !fs.existsSync(MASTER_SECRET_FILE)) return null;
  const secret = fs.readFileSync(MASTER_SECRET_FILE, "utf8").trim();
  if (!secret) return null;
  return { authUser: `${user}*mhost_master`, authPass: secret };
}

export async function sendSmtpEmail(cfg: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  text: string;
}): Promise<{ ok: boolean; detail: string }> {
  const auth = resolveLocalMasterAuth(cfg.host, cfg.user, cfg.pass);
  if (!cfg.host || !cfg.user || !auth || !cfg.to) {
    return { ok: false, detail: "Configure Host SMTP, Usuário, Senha (ou conta local do servidor) e Destinatário." };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port || 465,
      secure: cfg.secure,
      auth: { user: auth.authUser, pass: auth.authPass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 12000,
    });
    try {
      await transporter.sendMail({
        from: cfg.from || cfg.user,
        to: cfg.to,
        subject: cfg.subject,
        text: cfg.text,
      });
    } finally {
      transporter.close();
    }
    return { ok: true, detail: `E-mail enviado via SMTP autenticado (${cfg.host}:${cfg.port}) para ${cfg.to}.` };
  } catch (err: unknown) {
    return { ok: false, detail: err instanceof Error ? err.message : "Erro SMTP ao enviar e-mail." };
  }
}

export async function sendWhatsAppMessage(cfg: {
  provider: string;
  url: string;
  token: string;
  phone: string;
  title: string;
  body: string;
  level: string;
}): Promise<{ ok: boolean; detail: string }> {
  if (!cfg.url || !/^https?:\/\//i.test(cfg.url)) {
    return { ok: false, detail: "Informe uma URL http(s) válida da API de WhatsApp." };
  }
  const cleanPhone = cfg.phone.replace(/[^\d]/g, "");
  if (!cleanPhone) return { ok: false, detail: "Informe o número de WhatsApp (com DDI, ex: 5511999999999)." };

  try {
    const parsedUrl = new URL(cfg.url.trim());
    await assertSafeExternalHost(parsedUrl.hostname);
    const text = `*[MHost · ${cfg.level.toUpperCase()}]* ${cfg.title}\n${cfg.body}`;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    let endpoint = cfg.url.trim().replace(/\/+$/, "");
    let payload: Record<string, unknown>;

    if (cfg.provider === "orkesio") {
      if (endpoint.endsWith("/messages")) {
        if (cfg.token) {
          headers.token = cfg.token;
          headers.Authorization = `Bearer ${cfg.token}`;
        }
        payload = { to: cleanPhone, type: "text", text };
      } else {
        if (!endpoint.endsWith("/send/text")) endpoint = `${endpoint}/send/text`;
        if (cfg.token) headers.token = cfg.token;
        payload = { number: cleanPhone, text };
      }
    } else if (cfg.provider === "evolution") {
      if (cfg.token) headers.apikey = cfg.token;
      payload = { number: cleanPhone, text };
    } else {
      if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
      payload = { phone: cleanPhone, title: cfg.title, body: cfg.body, text, level: cfg.level, source: "MHost" };
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errTxt = (await res.text()).slice(0, 140);
      return { ok: false, detail: `WhatsApp HTTP ${res.status}: ${errTxt || res.statusText}` };
    }
    return { ok: true, detail: `Mensagem WhatsApp enviada para ${cleanPhone}.` };
  } catch (err: unknown) {
    return { ok: false, detail: err instanceof Error ? err.message : "Erro ao enviar WhatsApp." };
  }
}

export async function dispatchNotification(params: {
  owner: string;
  eventKey: NotifyEventKey;
  level: "info" | "warning" | "critical";
  title: string;
  body: string;
}) {
  try {
    await ensureDatabase();
    await db.insert(notifications).values({
      id: `ntf-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      owner: params.owner,
      level: params.level,
      title: params.title.slice(0, 120),
      body: params.body.slice(0, 400),
      read: 0,
      createdAt: new Date().toISOString(),
    });

    const [cfgRows, accRows] = await Promise.all([
      db.select().from(notificationSettings).where(eq(notificationSettings.owner, params.owner)),
      db.select().from(panelAccounts).where(eq(panelAccounts.username, params.owner)),
    ]);
    const cfg = cfgRows[0];
    const acc = accRows[0];
    if (!cfg) return;

    let events: Record<string, boolean> = {};
    try { events = JSON.parse(cfg.eventsJson); } catch { events = {}; }
    if (params.eventKey !== "test" && events[params.eventKey] === false) return;

    const emailTo = cfg.emailTo || acc?.email || "";
    if (cfg.emailEnabled && cfg.smtpHost && cfg.smtpUser && emailTo) {
      const pass = cfg.smtpPassEnc ? decryptSecret(cfg.smtpPassEnc) : "";
      await sendSmtpEmail({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure === 1,
        user: cfg.smtpUser,
        pass,
        from: cfg.smtpFrom || cfg.smtpUser,
        to: emailTo,
        subject: `[MHost] ${params.title}`,
        text: `${params.title}\n\n${params.body}\n\nData: ${new Date().toLocaleString("pt-BR")}`,
      });
    }

    const phone = cfg.whatsappPhone || acc?.whatsapp || "";
    if (cfg.whatsappEnabled && cfg.whatsappUrl && phone) {
      const token = cfg.whatsappTokenEnc ? decryptSecret(cfg.whatsappTokenEnc) : "";
      await sendWhatsAppMessage({
        provider: cfg.whatsappProvider,
        url: cfg.whatsappUrl,
        token,
        phone,
        title: params.title,
        body: params.body,
        level: params.level,
      });
    }
  } catch {
    // never crash caller on notification error
  }
}
