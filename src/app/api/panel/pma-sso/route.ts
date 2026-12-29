import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

const execFileAsync = promisify(execFile);
const SSO_BASE = "/var/lib/hestiamail/mhost-sso";
const SSO_DIR = `${SSO_BASE}/pma`;

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const rawOwner = url.searchParams.get("owner") || ctx.effective || "";
  const rawDb = url.searchParams.get("db") || "";

  try {
    const owner = safeToken(rawOwner, "Cliente");
    if (!(await canAccessOwner(ctx, owner))) {
      return NextResponse.json({ error: "Sem permissão para acessar bancos desta conta." }, { status: 403 });
    }

    let targetDb = "";
    if (rawDb.trim()) {
      const safeDb = safeToken(rawDb.trim(), "Banco");
      if (!safeDb.startsWith(`${owner}_`)) {
        return NextResponse.json({ error: "Banco não pertence a esta conta." }, { status: 403 });
      }
      targetDb = safeDb;
    }

    const pmaUser = `mhost_sso_${owner.slice(0, 20)}`;
    const ssoPass = randomBytes(24).toString("base64url");
    const dbPattern = `${owner.replace(/_/g, "\\_")}\\_%`;

    const sql = [
      `DROP USER IF EXISTS '${pmaUser}'@'localhost';`,
      `CREATE USER '${pmaUser}'@'localhost' IDENTIFIED BY '${ssoPass}';`,
      `GRANT ALL PRIVILEGES ON \`${dbPattern}\`.* TO '${pmaUser}'@'localhost';`,
      `FLUSH PRIVILEGES;`,
    ].join(" ");

    await execFileAsync("mysql", ["-u", "root", "-e", sql], { timeout: 10000 });

    fs.mkdirSync(SSO_DIR, { recursive: true, mode: 0o770 });
    await execFileAsync("chgrp", ["hestiamail", SSO_BASE, SSO_DIR]).catch(() => {});
    fs.chmodSync(SSO_BASE, 0o770);
    fs.chmodSync(SSO_DIR, 0o770);

    const token = randomBytes(32).toString("hex");
    const tokenFile = path.join(SSO_DIR, `${token}.json`);
    const payload = JSON.stringify({
      user: pmaUser,
      password: ssoPass,
      db: targetDb,
      exp: Math.floor(Date.now() / 1000) + 30,
    });
    fs.writeFileSync(tokenFile, payload, { mode: 0o660 });
    await execFileAsync("chgrp", ["hestiamail", tokenFile]).catch(() => {});

    await recordAudit({
      ctx,
      action: "pma-sso",
      target: targetDb || owner,
      detail: `SSO phpMyAdmin isolado para ${owner}`,
      ok: true,
    });

    const proto = req.headers.get("x-forwarded-proto") || "https";
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
    const location = host
      ? `${proto}://${host}/phpmyadmin/mhost-sso.php?token=${token}`
      : `/phpmyadmin/mhost-sso.php?token=${token}`;
    return new NextResponse(null, {
      status: 302,
      headers: { Location: location, "Cache-Control": "no-store" },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao gerar sessão phpMyAdmin." },
      { status: 500 }
    );
  }
}
