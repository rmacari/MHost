import { eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { db, ensureDatabase } from "@/lib/db";
import { mailboxSettings } from "@/lib/db/schema";
import { authorizeMailbox, findSpecialFolder, withImap } from "@/lib/mail-client";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      owner: string;
      domain: string;
      account: string;
      extId?: string;
      to: string;
      cc?: string;
      subject: string;
      text: string;
      inReplyTo?: string;
    };

    const access = await authorizeMailbox({ owner: body.owner, domain: body.domain, account: body.account, extId: body.extId });
    const stripCrlf = (s: string) => s.replace(/[\r\n\0]+/g, " ").trim();
    const to = stripCrlf(body.to || "");
    const cc = stripCrlf(body.cc || "");
    const subject = stripCrlf(body.subject || "") || "(Sem assunto)";
    const inReplyTo = stripCrlf(body.inReplyTo || "");
    const text = String(body.text || "");

    if (!to || !to.includes("@")) {
      return NextResponse.json({ ok: false, error: "Informe um destinatário válido." }, { status: 400 });
    }

    const transporter = nodemailer.createTransport({
      host: access.smtpHost,
      port: access.smtpPort,
      secure: access.smtpSecure,
      tls: { rejectUnauthorized: access.isExternal },
      auth: { user: access.masterLogin, pass: access.masterSecret },
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      socketTimeout: 20000,
    });

    await ensureDatabase();
    const mbRow = (await db.select().from(mailboxSettings).where(eq(mailboxSettings.email, access.ownerEmail)))[0];
    const displayName = (mbRow?.displayName || "").replace(/["\r\n]/g, "").trim();
    const fromHeader = displayName ? `"${displayName}" <${access.email}>` : access.email;

    const mailOpts = {
      from: fromHeader,
      to,
      cc: cc || undefined,
      subject,
      text,
      inReplyTo: inReplyTo || undefined,
      references: inReplyTo || undefined,
    };

    let info: { messageId?: string };
    try {
      info = await transporter.sendMail(mailOpts);
    } finally {
      transporter.close();
    }

    // Save a copy in IMAP Sent folder
    try {
      const rawLines = [
        `From: ${fromHeader}`,
        `To: ${to}`,
        ...(cc ? [`Cc: ${cc}`] : []),
        `Subject: ${subject}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: ${info.messageId || `<${Date.now()}@${access.domain}>`}`,
        `Content-Type: text/plain; charset=UTF-8`,
        "",
        text,
      ].join("\r\n");

      await withImap(access, async (client) => {
        const sentFolder = (await findSpecialFolder(client, "sent")) || "Sent";
        await client.append(sentFolder, Buffer.from(rawLines, "utf8"), ["\\Seen"]).catch(() => {});
      });
    } catch {
      // Sending already succeeded; Sent copy is best-effort
    }

    await recordAudit({
      ctx: access.ctx,
      action: "mail-send",
      target: to.slice(0, 80),
      detail: `De ${access.email}: ${subject.slice(0, 60)}`,
      ok: true,
    });

    return NextResponse.json({ ok: true, message: "E-mail enviado com sucesso!" });
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao enviar e-mail";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ ok: false, error: m }, { status: 400 });
  }
}
