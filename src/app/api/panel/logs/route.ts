import fs from "node:fs";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { db, ensureDatabase } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import { runOnHost } from "@/lib/panel/local-hestia";
import { canAccessOwner, getAllowedOwners } from "@/lib/rbac";

const SAFE_DOMAIN = /^[a-z0-9.-]{3,120}$/i;
const ADMIN_SOURCES: Record<string, (n: number) => string> = {
  mhost: (n) => `journalctl -u mhost.service -n ${n} --no-pager 2>&1 || true`,
  web: (n) => `tail -n ${n} /var/log/nginx/error.log /var/log/apache2/error.log 2>/dev/null || echo "Sem logs web registrados."`,
  mail: (n) => `tail -n ${n} /var/log/exim4/mainlog /var/log/rspamd/rspamd.log 2>/dev/null || echo "Sem logs de e-mail registrados."`,
  security: (n) => `tail -n ${n} /var/log/fail2ban.log /var/log/auth.log 2>/dev/null || echo "Sem logs de segurança registrados."`,
  db: (n) => `tail -n ${n} /var/log/mysql/error.log /var/log/mariadb/mariadb.log 2>/dev/null || echo "Sem logs MariaDB registrados."`,
  apt: (n) => `tail -n ${n} /tmp/mhost-apt-upgrade.log /var/log/apt/history.log 2>/dev/null || echo "Sem logs de atualização registrados."`,
};

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const source = (url.searchParams.get("source") || "audit").trim();
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  const rawLines = Number(url.searchParams.get("lines") || 150);
  const lines = Number.isFinite(rawLines) ? Math.min(500, Math.max(20, Math.floor(rawLines))) : 150;

  if (source === "audit") {
    await ensureDatabase();
    const all = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(300);
    const allowed = await getAllowedOwners(ctx);
    const filtered = all.filter((row) => {
      if (allowed !== null && !allowed.has(row.effectiveUser) && !allowed.has(row.actor)) return false;
      if (!q) return true;
      return `${row.actor} ${row.effectiveUser} ${row.action} ${row.target} ${row.detail} ${row.ip}`.toLowerCase().includes(q);
    });
    return NextResponse.json({ source: "audit", entries: filtered.slice(0, lines) });
  }

  if (source === "domain-access" || source === "domain-error") {
    const domain = (url.searchParams.get("domain") || "").trim().toLowerCase();
    const owner = (url.searchParams.get("owner") || "").trim();
    if (
      !SAFE_DOMAIN.test(domain) ||
      domain.includes("..") ||
      domain.startsWith(".") ||
      domain.endsWith(".") ||
      !/^[a-zA-Z0-9._-]{1,32}$/.test(owner)
    ) {
      return NextResponse.json({ error: "Domínio ou cliente inválido." }, { status: 400 });
    }
    if (!(await canAccessOwner(ctx, owner))) {
      return NextResponse.json({ error: "Sem permissão para visualizar logs deste domínio." }, { status: 403 });
    }
    if (!fs.existsSync(`/home/${owner}/web/${domain}`) && !fs.existsSync(`/home/${owner}/conf/web/${domain}`)) {
      return NextResponse.json({ error: "Este domínio não pertence ao cliente informado." }, { status: 403 });
    }
    const suffix = source === "domain-error" ? ".error.log" : ".log";
    const cmd = `tail -n ${lines} /var/log/nginx/domains/${domain}${suffix} /var/log/apache2/domains/${domain}${suffix} 2>/dev/null || echo "Nenhum registro encontrado para ${domain}."`;
    const res = await runOnHost(cmd, 15000);
    const outLines = (res.stdout || res.stderr || "").split("\n").filter((l) => (!q ? true : l.toLowerCase().includes(q)));
    return NextResponse.json({ source, domain, content: outLines.join("\n") });
  }

  const builder = ADMIN_SOURCES[source];
  if (!builder) return NextResponse.json({ error: "Fonte de log desconhecida." }, { status: 400 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Logs globais do servidor são restritos ao administrador." }, { status: 403 });
  }

  const res = await runOnHost(builder(lines), 15000);
  const outLines = (res.stdout || res.stderr || "").split("\n").filter((l) => (!q ? true : l.toLowerCase().includes(q)));
  return NextResponse.json({ source, content: outLines.join("\n") });
}
