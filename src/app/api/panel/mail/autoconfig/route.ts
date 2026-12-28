import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";

function xmlEscape(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

const SAFE_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const SAFE_HOST = /^[a-z0-9.-]{3,120}$/i;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const email = url.searchParams.get("email")?.trim().toLowerCase() || "";
  const host = url.searchParams.get("host")?.trim().toLowerCase() || "";
  const protocol = url.searchParams.get("protocol")?.trim().toLowerCase() === "pop3" ? "pop3" : "imap";
  const isPop = protocol === "pop3";
  const accountType = isPop ? "EmailTypePOP" : "EmailTypeIMAP";
  const incomingPort = isPop ? 995 : 993;
  const protoLabel = isPop ? "POP3" : "IMAP";

  if (!SAFE_EMAIL.test(email) || !SAFE_HOST.test(host)) {
    return NextResponse.json({ error: "Parâmetros email ou host inválidos." }, { status: 400 });
  }

  const domain = email.split("@")[1] || host;
  const mailUuid = randomUUID().toUpperCase();
  const profileUuid = randomUUID().toUpperCase();
  const safeEmail = xmlEscape(email);
  const safeHost = xmlEscape(host);
  const safeDomain = xmlEscape(domain);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>EmailAccountDescription</key>
      <string>${safeEmail}</string>
      <key>EmailAccountName</key>
      <string>${safeEmail}</string>
      <key>EmailAccountType</key>
      <string>${accountType}</string>
      <key>EmailAddress</key>
      <string>${safeEmail}</string>
      <key>IncomingMailServerAuthentication</key>
      <string>EmailAuthPassword</string>
      <key>IncomingMailServerHostName</key>
      <string>${safeHost}</string>
      <key>IncomingMailServerPortNumber</key>
      <integer>${incomingPort}</integer>
      <key>IncomingMailServerUseSSL</key>
      <true/>
      <key>IncomingMailServerUsername</key>
      <string>${safeEmail}</string>
      <key>OutgoingMailServerAuthentication</key>
      <string>EmailAuthPassword</string>
      <key>OutgoingMailServerHostName</key>
      <string>${safeHost}</string>
      <key>OutgoingMailServerPortNumber</key>
      <integer>465</integer>
      <key>OutgoingMailServerUseSSL</key>
      <true/>
      <key>OutgoingMailServerUsername</key>
      <string>${safeEmail}</string>
      <key>OutgoingPasswordSameAsIncomingPassword</key>
      <true/>
      <key>PayloadDescription</key>
      <string>Configuração automática de e-mail ${protoLabel}/SMTP via MHost</string>
      <key>PayloadDisplayName</key>
      <string>E-mail ${safeEmail}</string>
      <key>PayloadIdentifier</key>
      <string>mhost.mail.${safeDomain}.${mailUuid}</string>
      <key>PayloadType</key>
      <string>com.apple.mail.managed</string>
      <key>PayloadUUID</key>
      <string>${mailUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Perfil de configuração automática de e-mail para Apple Mail (macOS / iOS)</string>
  <key>PayloadDisplayName</key>
  <string>MHost Mail · ${safeEmail}</string>
  <key>PayloadIdentifier</key>
  <string>mhost.profile.${safeDomain}.${profileUuid}</string>
  <key>PayloadOrganization</key>
  <string>MHost</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${profileUuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;

  const filename = `${email.replace(/[^a-z0-9._-]/gi, "_")}-${protocol}.mobileconfig`;
  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/x-apple-aspen-config; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
