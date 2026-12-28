import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { inspectUniversalServer } from "@/lib/adapters/universal";
import { getSessionContext } from "@/lib/auth";
import { getDecryptedMigrationSecret, saveMigrationProfile } from "@/lib/migrator-profiles";
import { safeToken } from "@/lib/panel/local-hestia";
import { ensureMigrationPublicKey } from "@/lib/panel/migrator-key";

const execFileAsync = promisify(execFile);

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Migração restrita ao administrador do servidor." }, { status: 403 });
  }

  const body = (await req.json()) as {
    host?: string;
    port?: number;
    user?: string;
    password?: string;
    privateKey?: string;
    authMode?: "key" | "password";
    useSavedProfile?: boolean;
    saveProfile?: boolean;
  };

  try {
    const host = safeToken((body.host || "").trim(), "Host do Plesk");
    const sshUser = safeToken((body.user || "root").trim(), "Usuário SSH");
    const sshPort = Number(body.port || 22);
    if (!Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535) {
      return NextResponse.json({ ok: false, error: "Porta SSH inválida." }, { status: 400 });
    }

    const { privateKeyPath: defaultKeyPath, installCommand } = await ensureMigrationPublicKey();
    let activeKeyPath = defaultKeyPath;

    let effectivePrivateKey = (body.privateKey || "").trim();
    let effectivePassword = body.password || "";
    const effectiveAuthMode: "key" | "password" = body.authMode === "password" ? "password" : "key";

    // Se o usuário pediu para usar o perfil salvo e não colou nova credencial, descriptografa do SQLite
    if (body.useSavedProfile && !effectivePrivateKey && !effectivePassword) {
      const saved = await getDecryptedMigrationSecret(ctx.actor);
      if (saved) {
        if (saved.authMode === "key") effectivePrivateKey = saved.secret;
        else effectivePassword = saved.secret;
      }
    }

    if (effectivePrivateKey.length > 0) {
      const cleaned = effectivePrivateKey.replace(/\r/g, "").trim() + "\n";
      if (!/BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(cleaned)) {
        return NextResponse.json({ ok: false, error: "Chave privada SSH inválida (esperado cabeçalho BEGIN ... PRIVATE KEY)." }, { status: 400 });
      }
      const customPath = path.join(process.cwd(), "data", "mhost_custom_key");
      fs.writeFileSync(customPath, cleaned, { mode: 0o600 });
      fs.chmodSync(customPath, 0o600);
      try {
        await execFileAsync("ssh-keygen", ["-y", "-P", "", "-f", customPath], { timeout: 5000 });
      } catch {
        return NextResponse.json(
          { ok: false, error: "Esta chave SSH possui senha (passphrase) ou formato inválido. Gere uma chave dedicada sem passphrase (-N \"\") para a migração ou use Usuário + Senha SSH." },
          { status: 400 },
        );
      }
      activeKeyPath = customPath;
    } else if (effectivePassword.length > 0) {
      try {
        await execFileAsync(
          "sshpass",
          [
            "-e",
            "ssh",
            "-o",
            "StrictHostKeyChecking=accept-new",
            "-o",
            "ConnectTimeout=10",
            "-p",
            String(sshPort),
            `${sshUser}@${host}`,
            installCommand,
          ],
          {
            timeout: 20000,
            env: { ...process.env, SSHPASS: effectivePassword },
          }
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Falha na autenticação por senha SSH.";
        return NextResponse.json(
          { ok: false, error: `Não foi possível autenticar via senha SSH: ${msg.slice(0, 180)}` },
          { status: 400 }
        );
      }
    }

    const inventory = await inspectUniversalServer({
      id: "migration-source",
      name: host,
      role: "linux",
      sshAlias: null,
      sshHost: host,
      sshPort,
      sshUser,
      sshIdentityFile: activeKeyPath,
      notes: null,
      createdAt: new Date().toISOString(),
    });

    if (inventory.installed && body.saveProfile !== false) {
      const secretToSave = effectivePrivateKey || effectivePassword || undefined;
      await saveMigrationProfile(ctx.actor, {
        host,
        port: sshPort,
        username: sshUser,
        authMode: effectivePrivateKey ? "key" : effectiveAuthMode,
        secret: secretToSave,
      });
    }

    return NextResponse.json({ ok: inventory.installed, inventory });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Erro ao conectar no Plesk" },
      { status: 400 }
    );
  }
}
