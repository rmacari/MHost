import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth";
import { dispatchNotification } from "@/lib/notify";
import { runOnHost } from "@/lib/panel/local-hestia";

const STATUS_FILE = "/tmp/mhost-apt-upgrade.status";
const LOG_FILE = "/tmp/mhost-apt-upgrade.log";
const SELF_STATUS_FILE = "/tmp/mhost-self-update.status";
const SELF_LOG_FILE = "/tmp/mhost-self-update.log";

function getMHostVersion(): string {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"),
    ) as { version?: string };
    return pkg.version || "1.2.0";
  } catch {
    return "1.2.0";
  }
}

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador do servidor." }, { status: 403 });
  }

  const cmd = [
    'echo "===APT==="; apt list --upgradable 2>/dev/null | grep -v "^Listing" | cut -d/ -f1 | head -n 40',
    'echo "===APT_COUNT==="; apt list --upgradable 2>/dev/null | grep -c upgradable || true',
    'echo "===REBOOT==="; test -f /var/run/reboot-required && echo "yes" || echo "no"',
    'echo "===GIT==="; if [ -d /opt/mhost/.git ]; then git -C /opt/mhost rev-parse --short HEAD 2>/dev/null; else echo "local"; fi',
    `echo "===UPG_STATUS==="; cat ${STATUS_FILE} 2>/dev/null || echo "idle"`,
    `echo "===UPG_LOG==="; tail -n 25 ${LOG_FILE} 2>/dev/null || true`,
    `echo "===SELF_STATUS==="; cat ${SELF_STATUS_FILE} 2>/dev/null || echo "idle"`,
    `echo "===SELF_LOG==="; tail -n 25 ${SELF_LOG_FILE} 2>/dev/null || true`,
  ].join(" ; ");

  const res = await runOnHost(cmd, 20000);
  const out = res.stdout;
  const pkgs = (out.split("===APT===")[1]?.split("===APT_COUNT===")[0] || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const countStr = out.split("===APT_COUNT===")[1]?.split("===REBOOT===")[0]?.trim() || "0";
  const rebootRequired = (out.split("===REBOOT===")[1]?.split("===GIT===")[0] || "").includes("yes");
  const gitCommit = (out.split("===GIT===")[1]?.split("===UPG_STATUS===")[0] || "local").trim();
  const upgradeStatus = (out.split("===UPG_STATUS===")[1]?.split("===UPG_LOG===")[0] || "idle").trim();
  const upgradeLog = (out.split("===UPG_LOG===")[1]?.split("===SELF_STATUS===")[0] || "").trim();
  const selfStatus = (out.split("===SELF_STATUS===")[1]?.split("===SELF_LOG===")[0] || "idle").trim();
  const selfLog = (out.split("===SELF_LOG===")[1] || "").trim();

  return NextResponse.json(
    {
      mhostVersion: getMHostVersion(),
      gitCommit,
      gitConnected: gitCommit !== "local",
      aptUpgradableCount: Number(countStr) || pkgs.length,
      aptPackages: pkgs,
      rebootRequired,
      upgradeRunning: upgradeStatus === "running",
      upgradeStatus,
      upgradeLog,
      mhostUpdateRunning: selfStatus === "running" || selfStatus === "restarting",
      mhostUpdateStatus: selfStatus,
      mhostUpdateLog: selfLog,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador do servidor." }, { status: 403 });
  }

  const body = (await req.json()) as { action?: string };

  if (body.action === "apt-dismiss") {
    await runOnHost(`echo idle > ${STATUS_FILE}`, 5000);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "mhost-dismiss") {
    await runOnHost(`echo idle > ${SELF_STATUS_FILE}`, 5000);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "apt-refresh") {
    const res = await runOnHost("DEBIAN_FRONTEND=noninteractive apt-get update -qq", 60000);
    return NextResponse.json({
      ok: res.exitCode === 0,
      message: res.exitCode === 0 ? "Lista de pacotes atualizada." : res.stderr.trim() || "Erro ao atualizar lista APT.",
    });
  }

  if (body.action === "apt-upgrade") {
    const lockCheck = await runOnHost(
      `if [ "$(cat ${STATUS_FILE} 2>/dev/null)" = "running" ] || pgrep -x apt-get >/dev/null || pgrep -x dpkg >/dev/null; then echo BUSY; else echo FREE; fi`,
      10000,
    );
    if (lockCheck.stdout.includes("BUSY")) {
      return NextResponse.json({ ok: true, running: true, message: "Já existe uma atualização do sistema em andamento." });
    }

    const bgCmd = [
      `echo running > ${STATUS_FILE}`,
      `rm -f ${LOG_FILE}`,
      `nohup bash -c 'set -o pipefail; { echo ">>> Atualizando listas APT..."; DEBIAN_FRONTEND=noninteractive apt-get update; echo ">>> Aplicando atualizações de segurança da série LTS (sem troca de versão do SO e sem remoção de pacotes)..."; DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --with-new-pkgs -o APT::Get::Always-Include-Phased-Updates=true -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold"; } > ${LOG_FILE} 2>&1 && echo done > ${STATUS_FILE} || echo error > ${STATUS_FILE}' >/dev/null 2>&1 &`,
    ].join(" && ");

    const res = await runOnHost(bgCmd, 15000);
    await recordAudit({ ctx, action: "apt-upgrade", target: "sistema", detail: "Atualização de segurança LTS iniciada", ok: res.exitCode === 0 });
    await dispatchNotification({ owner: ctx.effective, eventKey: "updates", level: "info", title: "Atualização do servidor iniciada", body: "As atualizações de segurança da série LTS estão sendo aplicadas em segundo plano." });
    return NextResponse.json({
      ok: res.exitCode === 0,
      running: res.exitCode === 0,
      message: res.exitCode === 0 ? "Atualização iniciada em segundo plano. Acompanhe o progresso abaixo." : res.stderr.trim() || "Erro ao iniciar atualização.",
    });
  }

  if (body.action === "mhost-update") {
    const checkGit = await runOnHost('[ -d /opt/mhost/.git ] && echo OK || echo NO', 5000);
    if (!checkGit.stdout.includes("OK")) {
      return NextResponse.json({ ok: false, message: "Repositório Git não configurado em /opt/mhost." }, { status: 400 });
    }
    const lock = await runOnHost(`cat ${SELF_STATUS_FILE} 2>/dev/null || echo idle`, 5000);
    if (lock.stdout.trim() === "running" || lock.stdout.trim() === "restarting") {
      return NextResponse.json({ ok: true, running: true, message: "Atualização do MHost já está em andamento." });
    }

    const bgUpdate = [
      `echo running > ${SELF_STATUS_FILE}`,
      `rm -f ${SELF_LOG_FILE}`,
      `nohup bash -c 'set -e; { echo ">>> [1/4] Baixando atualizações do GitHub..."; cd /opt/mhost; git fetch origin main --tags; git pull --ff-only origin main; echo ">>> [2/4] Atualizando dependências..."; (pnpm install --no-frozen-lockfile --ignore-scripts || true); echo ">>> [3/4] Compilando nova versão do MHost (Next.js)..."; ./node_modules/.bin/next build; echo ">>> [4/4] Reiniciando serviço mhost.service..."; echo restarting > ${SELF_STATUS_FILE}; sleep 1; echo done > ${SELF_STATUS_FILE}; systemctl restart mhost.service; } > ${SELF_LOG_FILE} 2>&1 || { echo ">>> Erro na atualização do MHost" >> ${SELF_LOG_FILE}; echo error > ${SELF_STATUS_FILE}; }' >/dev/null 2>&1 &`,
    ].join(" && ");

    const res = await runOnHost(bgUpdate, 15000);
    await recordAudit({ ctx, action: "mhost-update", target: "mhost", detail: "Atualização 1-clique iniciada", ok: res.exitCode === 0 });
    return NextResponse.json({
      ok: res.exitCode === 0,
      running: res.exitCode === 0,
      message: res.exitCode === 0 ? "Atualização do MHost iniciada! Acompanhe o progresso abaixo." : res.stderr.trim() || "Erro ao iniciar atualização.",
    });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
