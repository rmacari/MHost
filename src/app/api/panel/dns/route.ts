import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { canAccessDomain, canAccessOwner } from "@/lib/rbac";

const execFileAsync = promisify(execFile);
const ALLOWED_TYPES = new Set(["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SRV"]);
const SAFE_USER = /^[a-z0-9._-]{1,40}$/i;
const SAFE_DOMAIN = /^[a-z0-9.-]{3,120}$/i;
const SAFE_RECORD = /^[a-z0-9._@*-]{1,120}$/i;
const SAFE_ID = /^[0-9]{1,8}$/;

async function runBin(bin: string, args: string[], timeout = 60000) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout,
      env: { ...process.env, DEBIAN_FRONTEND: "noninteractive" },
    });
    return { ok: true, out: (stdout || stderr || "").trim() };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, out: (e.stderr || e.stdout || e.message || "Erro").trim() };
  }
}

async function detectPublicIp(): Promise<string> {
  const r = await runBin("curl", ["-4s", "--max-time", "5", "https://api.ipify.org"], 8000);
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(r.out) ? r.out : "";
}

async function bindStatus() {
  const check = await runBin("bash", ["-lc", "command -v named >/dev/null && echo installed || echo missing"]);
  const installed = check.out.includes("installed");
  let active = false;
  if (installed) {
    const st = await runBin("bash", ["-lc", "systemctl is-active named 2>/dev/null || systemctl is-active bind9 2>/dev/null || echo inactive"]);
    active = st.out.trim() === "active";
  }
  const port53 = await runBin("bash", ["-lc", "/usr/local/hestia/bin/v-list-firewall plain 2>/dev/null | grep -E '\\s53\\s' | head -n 1 || true"]);
  return { installed, active, port53Open: Boolean(port53.out.trim()) };
}

export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const url = new URL(req.url);
  const owner = url.searchParams.get("owner")?.trim() || "";
  const domain = url.searchParams.get("domain")?.trim().toLowerCase() || "";
  if (owner && !(await canAccessOwner(ctx, owner))) {
    return NextResponse.json({ error: "Sem permissão para este domínio." }, { status: 403 });
  }
  if (domain && !(await canAccessDomain(ctx, domain))) {
    return NextResponse.json({ error: "Sem permissão para acessar DNS deste domínio." }, { status: 403 });
  }
  const [st, serverIp] = await Promise.all([bindStatus(), detectPublicIp()]);

  if (!st.installed || !owner || !domain || !SAFE_USER.test(owner) || !SAFE_DOMAIN.test(domain)) {
    return NextResponse.json({ ...st, serverIp, zoneExists: false, records: [] });
  }

  const list = await runBin("/usr/local/hestia/bin/v-list-dns-records", [owner, domain, "json"], 15000);
  if (!list.ok || !list.out.startsWith("{")) {
    return NextResponse.json({ ...st, serverIp, zoneExists: false, records: [] });
  }

  let raw: Record<string, Record<string, string>> = {};
  try {
    raw = JSON.parse(list.out) as Record<string, Record<string, string>>;
  } catch {
    return NextResponse.json({ ...st, serverIp, zoneExists: false, records: [] });
  }
  const records = Object.entries(raw).map(([id, r]) => ({
    id,
    record: r.RECORD || "@",
    type: r.TYPE || "A",
    value: r.VALUE || "",
    priority: r.PRIORITY || "",
    ttl: r.TTL || "14400",
  }));
  return NextResponse.json({ ...st, serverIp, zoneExists: true, records });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "");
  const owner = String(body.owner || "").trim();
  const domain = String(body.domain || "").trim().toLowerCase();

  if (action === "install" || action === "open-port-53") {
    if (ctx.effectiveRole !== "admin") {
      return NextResponse.json({ ok: false, error: "Ação restrita ao administrador do servidor." }, { status: 403 });
    }
  } else if (domain && !(await canAccessDomain(ctx, domain))) {
    return NextResponse.json({ ok: false, error: "Sem permissão para alterar DNS deste domínio." }, { status: 403 });
  }
  if (action === "install") {
    const r = await runBin(
      "bash",
      ["-lc", "apt-get update -qq && apt-get install -y bind9 bind9utils && systemctl enable --now named 2>/dev/null || systemctl enable --now bind9"],
      180000,
    );
    return NextResponse.json({ ok: r.ok, message: r.ok ? "Servidor DNS Local (BIND9) instalado e ativo!" : r.out });
  }

  if (action === "open-port-53") {
    const r1 = await runBin("/usr/local/hestia/bin/v-add-firewall-rule", ["ACCEPT", "0.0.0.0/0", "53", "UDP", "MHOST_DNS_UDP"]);
    const r2 = await runBin("/usr/local/hestia/bin/v-add-firewall-rule", ["ACCEPT", "0.0.0.0/0", "53", "TCP", "MHOST_DNS_TCP"]);
    return NextResponse.json({ ok: r1.ok || r2.ok, message: r1.ok || r2.ok ? "Porta 53 (TCP/UDP) liberada no firewall." : r1.out || r2.out });
  }

  if (!SAFE_USER.test(owner) || !SAFE_DOMAIN.test(domain) || domain.includes("..")) {
    return NextResponse.json({ ok: false, error: "Cliente ou domínio inválido." }, { status: 400 });
  }
  if (!(await canAccessOwner(ctx, owner))) {
    return NextResponse.json({ ok: false, error: "Sem permissão para gerenciar DNS desta conta." }, { status: 403 });
  }

  if (action === "add-zone") {
    const ip = String(body.ip || "").trim() || (await detectPublicIp());
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      return NextResponse.json({ ok: false, error: "IP público do servidor inválido." }, { status: 400 });
    }
    const r = await runBin("/usr/local/hestia/bin/v-add-dns-domain", [owner, domain, ip]);
    return NextResponse.json({ ok: r.ok, message: r.ok ? `Zona DNS local criada para ${domain} (${ip}).` : r.out });
  }

  if (action === "add-record") {
    const type = String(body.type || "A").toUpperCase();
    const record = String(body.record || "@").trim();
    const value = String(body.value || "").trim();
    const priority = String(body.priority || "").trim();
    if (!ALLOWED_TYPES.has(type) || !SAFE_RECORD.test(record) || !value || value.length > 500) {
      return NextResponse.json({ ok: false, error: "Registro DNS inválido." }, { status: 400 });
    }
    const args = [owner, domain, record, type, value];
    if (priority && /^\d{1,5}$/.test(priority)) args.push(priority);
    const r = await runBin("/usr/local/hestia/bin/v-add-dns-record", args);
    return NextResponse.json({ ok: r.ok, message: r.ok ? `Registro ${type} (${record}) adicionado na zona local.` : r.out });
  }

  if (action === "delete-record") {
    const id = String(body.id || "").trim();
    if (!SAFE_ID.test(id)) return NextResponse.json({ ok: false, error: "ID de registro inválido." }, { status: 400 });
    const r = await runBin("/usr/local/hestia/bin/v-delete-dns-record", [owner, domain, id]);
    return NextResponse.json({ ok: r.ok, message: r.ok ? "Registro removido da zona local." : r.out });
  }

  return NextResponse.json({ ok: false, error: "Ação DNS não suportada." }, { status: 400 });
}
