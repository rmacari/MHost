import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";

export async function POST(req: Request) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const body = (await req.json()) as {
    action: string;
    payload: Record<string, string>;
  };

  try {
    const p = body.payload ?? {};
    const owner = safeToken(p.owner || "mhostadmin", "Usuário");
    let cmd = 'export PATH="$PATH:/usr/local/hestia/bin" && ';

    if (body.action === "create-site") {
      const domain = safeToken(p.domain, "Domínio");
      const php = safeToken(p.phpVersion || "8.3", "Versão PHP").replace(".", "_");
      cmd += `v-add-web-domain ${owner} ${domain} && v-change-web-domain-backend-tpl ${owner} ${domain} PHP-${php}`;
    } else if (body.action === "enable-ssl") {
      const domain = safeToken(p.domain, "Domínio");
      cmd += `v-add-letsencrypt-domain ${owner} ${domain}`;
    } else if (body.action === "change-php") {
      const domain = safeToken(p.domain, "Domínio");
      const php = safeToken(p.phpVersion, "Versão PHP").replace(".", "_");
      cmd += `v-change-web-domain-backend-tpl ${owner} ${domain} PHP-${php}`;
    } else if (body.action === "create-database") {
      const dbName = safeToken(p.dbName, "Nome do banco");
      const dbUser = safeToken(p.dbUser, "Usuário do banco");
      const dbPass = safeToken(p.dbPass, "Senha");
      cmd += `v-add-database ${owner} ${dbName} ${dbUser} ${dbPass}`;
    } else if (body.action === "create-mail") {
      const domain = safeToken(p.domain, "Domínio");
      const account = safeToken(p.account, "Conta");
      const password = safeToken(p.password, "Senha");
      cmd += `(v-add-mail-domain ${owner} ${domain} || true) && v-add-mail-account ${owner} ${domain} ${account} ${password}`;
    } else if (body.action === "antispam-rule") {
      const ruleType = p.ruleType === "allow" ? "allow" : "block";
      const target = safeToken(p.target, "Alvo");
      const listFile =
        ruleType === "allow"
          ? "/etc/rspamd/local.d/mhost_whitelist.map"
          : "/etc/rspamd/local.d/mhost_blacklist.map";
      const entry = JSON.stringify({
        type: ruleType,
        target,
        createdAt: new Date().toISOString(),
      });
      cmd = `touch ${listFile} && (grep -qxF '${target}' ${listFile} || echo '${target}' >> ${listFile}) && node -e '
        const fs = require("fs");
        const p = "/etc/rspamd/local.d/mhost-rules.json";
        const arr = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : [];
        arr.unshift(${entry});
        fs.writeFileSync(p, JSON.stringify(arr.slice(0, 100), null, 2));
      ' && systemctl reload rspamd || true`;
    } else {
      return NextResponse.json({ ok: false, error: "Ação desconhecida" }, { status: 400 });
    }

    const res = await runOnHost(cmd, 30000);
    return NextResponse.json({
      ok: res.exitCode === 0,
      message:
        res.exitCode === 0
          ? "Ação concluída com sucesso."
          : res.stderr.trim() || res.stdout.trim() || "Erro ao executar ação.",
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Erro" },
      { status: 400 }
    );
  }
}
