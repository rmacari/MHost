import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { runOnHost } from "@/lib/panel/local-hestia";

const SA_DIR = "/etc/rspamd/local.d/sa-migrated";
const SAFE_CF = /^[a-zA-Z0-9._-]{2,80}\.cf$/;

function validateCfName(raw: string): string | null {
  let name = raw.trim();
  if (!name) return null;
  if (!name.endsWith(".cf")) name += ".cf";
  if (name.includes("..") || name.includes("/") || !SAFE_CF.test(name)) return null;
  return name;
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador do servidor." }, { status: 403 });
  }

  const name = validateCfName(new URL(req.url).searchParams.get("name") || "");
  if (!name) return NextResponse.json({ ok: false, error: "Nome de arquivo .cf inválido." }, { status: 400 });

  const res = await runOnHost(`cat '${SA_DIR}/${name}' 2>/dev/null`, 10000);
  if (res.exitCode !== 0) {
    return NextResponse.json({ ok: false, error: `Arquivo ${name} não encontrado.` }, { status: 404 });
  }
  return NextResponse.json({ ok: true, name, content: res.stdout }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Acesso restrito ao administrador do servidor." }, { status: 403 });
  }

  const body = (await req.json()) as { action?: string; name?: string; content?: string };
  const name = validateCfName(body.name || "");
  if (!name) return NextResponse.json({ ok: false, error: "Nome de arquivo inválido (use letras, números, - ou _ terminando em .cf)." }, { status: 400 });

  if (body.action === "save") {
    const content = typeof body.content === "string" ? body.content.replace(/\r\n/g, "\n") : "";
    if (content.length > 512 * 1024) {
      return NextResponse.json({ ok: false, error: "Arquivo excede o limite de 512 KB." }, { status: 400 });
    }
    const b64 = Buffer.from(content, "utf8").toString("base64");
    const cmd = [
      `mkdir -p '${SA_DIR}'`,
      `TARGET='${SA_DIR}/${name}'`,
      `BK="/tmp/mhost-sa-edit-${Date.now()}.bak"`,
      `HAD_OLD=0; if [ -f "$TARGET" ]; then cp -a "$TARGET" "$BK"; HAD_OLD=1; fi`,
      `echo '${b64}' | base64 -d > "$TARGET"`,
      `chmod 644 "$TARGET"`,
      `printf 'ruleset = "${SA_DIR}/*.cf";\\nalpha = 0.5;\\n' > /etc/rspamd/local.d/spamassassin.conf`,
      `OUT=$(rspamadm configtest 2>&1); RC=$?`,
      `if [ "$RC" -eq 0 ]; then systemctl reload rspamd 2>/dev/null || systemctl restart rspamd 2>/dev/null || true; rm -f "$BK"; echo "OK"; else if [ "$HAD_OLD" -eq 1 ]; then mv "$BK" "$TARGET"; else rm -f "$TARGET"; fi; echo "ERR:$OUT"; exit 1; fi`,
    ].join(" ; ");

    const res = await runOnHost(cmd, 20000);
    const ok = res.exitCode === 0 && res.stdout.includes("OK");
    const errDetail = res.stdout.includes("ERR:") ? res.stdout.split("ERR:")[1].trim().slice(0, 320) : res.stderr.trim().slice(0, 320);
    await recordAudit({ ctx, action: "antispam-cf-save", target: name, detail: ok ? `Arquivo ${name} salvo e validado no Rspamd` : `Erro de sintaxe (rollback aplicado)`, ok });
    return NextResponse.json(
      {
        ok,
        message: ok ? `Arquivo ${name} salvo, validado (rspamadm configtest) e aplicado no Rspamd!` : `Erro de sintaxe — backup restaurado automaticamente: ${errDetail}`,
      },
      { status: ok ? 200 : 400 },
    );
  }

  if (body.action === "delete") {
    const cmd = [
      `rm -f '${SA_DIR}/${name}'`,
      `if ! ls '${SA_DIR}'/*.cf >/dev/null 2>&1; then rm -f /etc/rspamd/local.d/spamassassin.conf; fi`,
      `rspamadm configtest >/dev/null 2>&1 && (systemctl reload rspamd 2>/dev/null || true)`,
    ].join(" && ");
    const res = await runOnHost(cmd, 15000);
    await recordAudit({ ctx, action: "antispam-cf-delete", target: name, detail: `Arquivo ${name} removido`, ok: res.exitCode === 0 });
    return NextResponse.json({
      ok: res.exitCode === 0,
      message: res.exitCode === 0 ? `Arquivo ${name} removido e Rspamd recarregado.` : res.stderr.trim() || "Erro ao remover arquivo.",
    });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
