import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const owner = safeToken(url.searchParams.get("owner") || "", "Cliente");
  const domain = safeToken(url.searchParams.get("domain") || "", "Domínio");
  if (!(await canAccessOwner(ctx, owner))) {
    return NextResponse.json({ error: "Sem permissão para acessar este domínio." }, { status: 403 });
  }
  const base = `/home/${owner}/web/${domain}/public_html`;

  const cmd = [
    `if [ -f "${base}/artisan" ]; then DIR="${base}"; elif [ -f "/home/${owner}/web/${domain}/laravel/artisan" ]; then DIR="/home/${owner}/web/${domain}/laravel"; else DIR=""; fi`,
    'echo "===DIR===$DIR"',
    'if [ -n "$DIR" ]; then',
    `  echo "===VER===$(su -s /bin/bash '${owner}' -c "php '$DIR/artisan' --version" 2>/dev/null || echo Laravel)"`,
    '  echo "===ENV==="; cat "$DIR/.env" 2>/dev/null | head -n 80',
    '  echo "===LOG==="; tail -n 60 "$DIR/storage/logs/laravel.log" 2>/dev/null || echo "Sem logs ainda."',
    "fi",
  ].join("\n");

  const res = await runOnHost(cmd, 15000);
  const out = res.stdout;
  const dirMatch = out.match(/===DIR===(.*)/);
  const dir = dirMatch?.[1]?.trim() || "";
  if (!dir) return NextResponse.json({ detected: false });

  const verMatch = out.match(/===VER===(.*)/);
  const envPart = out.split("===ENV===")[1]?.split("===LOG===")[0]?.trim() || "";
  const logPart = out.split("===LOG===")[1]?.trim() || "";

  return NextResponse.json({
    detected: true,
    path: dir,
    version: verMatch?.[1]?.trim() || "Laravel",
    envContent: envPart,
    logTail: logPart,
  });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const body = (await req.json()) as {
    owner: string;
    domain: string;
    action: string;
    envContent?: string;
  };

  try {
    const owner = safeToken(body.owner, "Cliente");
    if (!(await canAccessOwner(ctx, owner))) {
      return NextResponse.json({ ok: false, error: "Sem permissão para gerenciar Laravel desta conta." }, { status: 403 });
    }
    const domain = safeToken(body.domain, "Domínio");
    const base = `/home/${owner}/web/${domain}/public_html`;

    let cmd = "";
    if (body.action === "install") {
      cmd = [
        'export PATH="$PATH:/usr/local/hestia/bin"',
        `su -s /bin/bash ${owner} -c "cd /home/${owner}/web/${domain} && rm -rf public_html/* && composer create-project --prefer-dist laravel/laravel public_html --no-interaction"`,
        `v-change-web-domain-docroot ${owner} ${domain} ${domain} /public || true`,
      ].join(" && ");
    } else if (body.action === "save-env") {
      const b64 = Buffer.from(body.envContent ?? "", "utf8").toString("base64");
      cmd = `DIR="${base}"; [ -f "/home/${owner}/web/${domain}/laravel/artisan" ] && DIR="/home/${owner}/web/${domain}/laravel"; if [ -L "$DIR/.env" ]; then echo "Arquivo .env é symlink (bloqueado)." >&2; exit 1; fi; cp -f "$DIR/.env" "$DIR/.env.mhost.bak" 2>/dev/null || true; echo "${b64}" | base64 -d > "$DIR/.env" && chown ${owner}:${owner} "$DIR/.env" && chmod 600 "$DIR/.env"`;
    } else {
      const allowed: Record<string, string> = {
        migrate: "php artisan migrate --force",
        optimize: "php artisan optimize:clear && php artisan config:cache && php artisan route:cache",
        clear: "php artisan optimize:clear",
        storage: "php artisan storage:link",
        composer: "composer install --no-dev --optimize-autoloader --no-interaction",
        down: "php artisan down",
        up: "php artisan up",
      };
      const artisanCmd = allowed[body.action];
      if (!artisanCmd) return NextResponse.json({ ok: false, error: "Comando Laravel não permitido." }, { status: 400 });
      cmd = `DIR="${base}"; [ -f "/home/${owner}/web/${domain}/laravel/artisan" ] && DIR="/home/${owner}/web/${domain}/laravel"; su -s /bin/bash ${owner} -c "cd '$DIR' && ${artisanCmd}"`;
    }

    const res = await runOnHost(cmd, 120000);
    return NextResponse.json({
      ok: res.exitCode === 0,
      message: (res.stdout || res.stderr || "Executado.").trim().slice(0, 600),
    });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro Laravel" }, { status: 400 });
  }
}
