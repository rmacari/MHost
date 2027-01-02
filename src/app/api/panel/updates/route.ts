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
const AUTO_STATE_FILE = "/opt/mhost/data/auto-update-state.json";
const AUTO_CRON_FILE = "/etc/cron.d/mhost-auto-update";
const APT_AUTO_STATE_FILE = "/opt/mhost/data/apt-auto-update.json";
const APT_AUTO_CRON_FILE = "/etc/cron.d/mhost-apt-auto-update";

function parseAptAutoState(raw: string): { enabled: boolean; hour: number; lastRunAt: string | null } {
  try {
    const p = JSON.parse(raw) as { enabled?: boolean; hour?: number; lastRunAt?: string };
    const hour = typeof p.hour === "number" && Number.isInteger(p.hour) && p.hour >= 0 && p.hour <= 23 ? p.hour : 3;
    return { enabled: Boolean(p.enabled), hour, lastRunAt: typeof p.lastRunAt === "string" ? p.lastRunAt : null };
  } catch {
    return { enabled: false, hour: 3, lastRunAt: null };
  }
}

interface AutoUpdateState {
  enabled: boolean;
  hour: number;
  lastCheckAt: string | null;
  updateAvailable: boolean;
  localCommit?: string;
  remoteCommit?: string;
  lastResult?: string;
}

function parseAutoState(raw: string): AutoUpdateState {
  try {
    const parsed = JSON.parse(raw) as Partial<AutoUpdateState>;
    const hour = typeof parsed.hour === "number" && Number.isInteger(parsed.hour) && parsed.hour >= 0 && parsed.hour <= 23 ? parsed.hour : 4;
    return {
      enabled: Boolean(parsed.enabled),
      hour,
      lastCheckAt: typeof parsed.lastCheckAt === "string" ? parsed.lastCheckAt : null,
      updateAvailable: Boolean(parsed.updateAvailable),
      localCommit: parsed.localCommit,
      remoteCommit: parsed.remoteCommit,
      lastResult: parsed.lastResult,
    };
  } catch {
    return { enabled: false, hour: 4, lastCheckAt: null, updateAvailable: false };
  }
}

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
    `echo "===AUTO_STATE==="; cat ${AUTO_STATE_FILE} 2>/dev/null || echo "{}"`,
    `echo "===APT_AUTO==="; cat ${APT_AUTO_STATE_FILE} 2>/dev/null || echo "{}"`,
    `echo "===TZ==="; timedatectl show -p Timezone --value 2>/dev/null || date +%Z`,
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
  const selfLog = (out.split("===SELF_LOG===")[1]?.split("===AUTO_STATE===")[0] || "").trim();
  const autoState = parseAutoState((out.split("===AUTO_STATE===")[1]?.split("===APT_AUTO===")[0] || "{}").trim());
  const aptAuto = parseAptAutoState((out.split("===APT_AUTO===")[1]?.split("===TZ===")[0] || "{}").trim());
  const serverTimezone = (out.split("===TZ===")[1] || "").trim().split("\n")[0]?.trim() || "UTC";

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
      autoUpdateEnabled: autoState.enabled,
      autoUpdateHour: autoState.hour,
      lastCheckAt: autoState.lastCheckAt,
      updateAvailable: Boolean(autoState.updateAvailable && (!autoState.remoteCommit || autoState.remoteCommit !== gitCommit)),
      remoteCommit: autoState.remoteCommit || null,
      aptAutoUpdateEnabled: aptAuto.enabled,
      aptAutoUpdateHour: aptAuto.hour,
      aptLastRunAt: aptAuto.lastRunAt,
      serverTimezone,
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

  const body = (await req.json().catch(() => ({}))) as { action?: string; enabled?: boolean; hour?: number };

  if (body.action === "set-apt-auto-update") {
    const enabled = Boolean(body.enabled);
    const hour = typeof body.hour === "number" && Number.isInteger(body.hour) && body.hour >= 0 && body.hour <= 23 ? body.hour : 3;
    const curRes = await runOnHost(`cat ${APT_AUTO_STATE_FILE} 2>/dev/null || echo "{}"`, 5000);
    const prevApt = parseAptAutoState(curRes.stdout.trim());
    const b64 = Buffer.from(JSON.stringify({ enabled, hour, lastRunAt: prevApt.lastRunAt }, null, 2), "utf8").toString("base64");
    const aptCmd = `flock -n /tmp/mhost-apt-auto.lock bash -c 'DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get update -qq && DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get dist-upgrade -y -o APT::Get::Always-Include-Phased-Updates=true -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" && DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get autoremove -y -qq && node -e "const fs=require(\\"fs\\"),p=\\"${APT_AUTO_STATE_FILE}\\";let d={enabled:true,hour:${hour}};try{d=JSON.parse(fs.readFileSync(p,\\"utf8\\"))}catch{};d.lastRunAt=new Date().toISOString();fs.writeFileSync(p,JSON.stringify(d,null,2))"' > ${LOG_FILE} 2>&1`;
    const cronContent = `SHELL=/bin/bash\nPATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin\n0 ${hour} * * * root ${aptCmd}\n`;
    const cronB64 = Buffer.from(cronContent, "utf8").toString("base64");
    const saveCmd = enabled
      ? `mkdir -p /opt/mhost/data && echo '${b64}' | base64 -d > ${APT_AUTO_STATE_FILE} && chmod 600 ${APT_AUTO_STATE_FILE} && echo '${cronB64}' | base64 -d > ${APT_AUTO_CRON_FILE} && chmod 644 ${APT_AUTO_CRON_FILE}`
      : `mkdir -p /opt/mhost/data && echo '${b64}' | base64 -d > ${APT_AUTO_STATE_FILE} && chmod 600 ${APT_AUTO_STATE_FILE} && rm -f ${APT_AUTO_CRON_FILE}`;
    const res = await runOnHost(saveCmd, 10000);
    await recordAudit({
      ctx,
      action: "apt-auto-update-config",
      target: "sistema",
      detail: `Auto-Update APT ${enabled ? "ativado" : "desativado"} (diário às ${String(hour).padStart(2, "0")}:00)`,
      ok: res.exitCode === 0,
    });
    return NextResponse.json({
      ok: res.exitCode === 0,
      message: res.exitCode === 0
        ? `Auto-Update do Sistema (APT) ${enabled ? `ativado · diário às ${String(hour).padStart(2, "0")}:00` : "desativado"}.`
        : res.stderr.trim() || "Erro ao salvar configuração de Auto-Update do sistema.",
    });
  }

  if (body.action === "set-auto-update") {
    const enabled = Boolean(body.enabled);
    const hour = typeof body.hour === "number" && Number.isInteger(body.hour) && body.hour >= 0 && body.hour <= 23 ? body.hour : 4;
    const curRes = await runOnHost(`cat ${AUTO_STATE_FILE} 2>/dev/null || echo "{}"`, 5000);
    const prev = parseAutoState(curRes.stdout.trim());
    const nextState: AutoUpdateState = { ...prev, enabled, hour };
    const b64 = Buffer.from(JSON.stringify(nextState, null, 2), "utf8").toString("base64");
    const cronLine = `SHELL=/bin/bash\nPATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin\n0 ${hour} * * * root /opt/mhost/scripts/mhost-auto-update.sh >/dev/null 2>&1\n`;
    const cronB64 = Buffer.from(cronLine, "utf8").toString("base64");
    const saveCmd = [
      `mkdir -p /opt/mhost/data`,
      `echo '${b64}' | base64 -d > ${AUTO_STATE_FILE}`,
      `chmod 600 ${AUTO_STATE_FILE}`,
      `chmod +x /opt/mhost/scripts/mhost-auto-update.sh 2>/dev/null || true`,
      `echo '${cronB64}' | base64 -d > ${AUTO_CRON_FILE}`,
      `chmod 644 ${AUTO_CRON_FILE}`,
    ].join(" && ");
    const res = await runOnHost(saveCmd, 10000);
    await recordAudit({
      ctx,
      action: "mhost-auto-update-config",
      target: "mhost",
      detail: `Auto-Update ${enabled ? "ativado" : "desativado"} (verificação diária às ${String(hour).padStart(2, "0")}:00)`,
      ok: res.exitCode === 0,
    });
    return NextResponse.json({
      ok: res.exitCode === 0,
      autoUpdateEnabled: enabled,
      autoUpdateHour: hour,
      message: res.exitCode === 0
        ? `Auto-Update ${enabled ? "ativado" : "desativado"} · verificação diária agendada às ${String(hour).padStart(2, "0")}:00.`
        : res.stderr.trim() || "Erro ao salvar configuração de Auto-Update.",
    });
  }

  if (body.action === "mhost-check") {
    const checkCmd = [
      '[ -d /opt/mhost/.git ] || { echo "NO_GIT"; exit 0; }',
      'git -C /opt/mhost fetch origin main --tags >/dev/null 2>&1 || { echo "FETCH_ERR"; exit 0; }',
      'L=$(git -C /opt/mhost rev-parse HEAD); R=$(git -C /opt/mhost rev-parse origin/main)',
      'LS=$(git -C /opt/mhost rev-parse --short HEAD); RS=$(git -C /opt/mhost rev-parse --short origin/main)',
      'if [ "$L" = "$R" ]; then echo "UP_TO_DATE|$LS|$RS"; else echo "UPDATE_AVAIL|$LS|$RS"; fi',
    ].join(" ; ");
    const res = await runOnHost(checkCmd, 20000);
    const out = res.stdout.trim();
    if (out.includes("NO_GIT")) {
      return NextResponse.json({ ok: false, message: "Repositório Git não configurado em /opt/mhost." }, { status: 400 });
    }
    if (out.includes("FETCH_ERR")) {
      return NextResponse.json({ ok: false, message: "Não foi possível consultar o GitHub agora. Tente novamente." }, { status: 502 });
    }
    const [flag, localCommit = "", remoteCommit = ""] = out.split("|");
    const upToDate = flag === "UP_TO_DATE";
    const curRes = await runOnHost(`cat ${AUTO_STATE_FILE} 2>/dev/null || echo "{}"`, 5000);
    const prev = parseAutoState(curRes.stdout.trim());
    const nextState: AutoUpdateState = {
      ...prev,
      lastCheckAt: new Date().toISOString(),
      updateAvailable: !upToDate,
      localCommit,
      remoteCommit,
      lastResult: upToDate ? "up-to-date" : "update-available",
    };
    const b64 = Buffer.from(JSON.stringify(nextState, null, 2), "utf8").toString("base64");
    await runOnHost(`mkdir -p /opt/mhost/data && echo '${b64}' | base64 -d > ${AUTO_STATE_FILE} && chmod 600 ${AUTO_STATE_FILE}`, 5000);
    return NextResponse.json({
      ok: true,
      upToDate,
      localCommit,
      remoteCommit,
      message: upToDate
        ? `Seu MHost já está na versão mais recente (v${getMHostVersion()} · ${localCommit}).`
        : `Nova versão disponível no GitHub (${localCommit} → ${remoteCommit}). Clique em "Atualizar MHost" para aplicar.`,
    });
  }

  if (body.action === "apt-dismiss") {
    await runOnHost(`echo idle > ${STATUS_FILE}`, 5000);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "mhost-dismiss") {
    const curRes = await runOnHost(
      `echo idle > ${SELF_STATUS_FILE}; CUR=$(cd /opt/mhost && git rev-parse --short HEAD 2>/dev/null || echo ""); echo "$CUR"`,
      5000,
    );
    const curCommit = curRes.stdout.trim().split("\n").pop()?.trim() || "";
    const stateRes = await runOnHost(`cat ${AUTO_STATE_FILE} 2>/dev/null || echo "{}"`, 5000);
    const prev = parseAutoState(stateRes.stdout.trim());
    const nextState: AutoUpdateState = {
      ...prev,
      updateAvailable: false,
      localCommit: curCommit || prev.localCommit,
      remoteCommit: curCommit || prev.remoteCommit,
      lastCheckAt: new Date().toISOString(),
      lastResult: "up-to-date",
    };
    const b64 = Buffer.from(JSON.stringify(nextState, null, 2), "utf8").toString("base64");
    await runOnHost(`mkdir -p /opt/mhost/data && echo '${b64}' | base64 -d > ${AUTO_STATE_FILE} && chmod 600 ${AUTO_STATE_FILE}`, 5000);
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
      `nohup bash -c 'set -o pipefail; { echo ">>> Atualizando listas APT..."; DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get update; echo ">>> Aplicando atualizações de segurança da série LTS (sem troca de versão do SO e sem reboot automático)..."; DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get dist-upgrade -y -o APT::Get::Always-Include-Phased-Updates=true -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold"; DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get autoremove -y -qq || true; } > ${LOG_FILE} 2>&1 && echo done > ${STATUS_FILE} || echo error > ${STATUS_FILE}' >/dev/null 2>&1 &`,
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

    // Verifica antes se há commit novo no GitHub para evitar rebuild/restart desnecessário
    const preCheck = await runOnHost(
      'git -C /opt/mhost fetch origin main --tags >/dev/null 2>&1 || { echo "FETCH_ERR"; exit 0; }; L=$(git -C /opt/mhost rev-parse HEAD); R=$(git -C /opt/mhost rev-parse origin/main); LS=$(git -C /opt/mhost rev-parse --short HEAD); RS=$(git -C /opt/mhost rev-parse --short origin/main); if [ "$L" = "$R" ]; then echo "UP_TO_DATE|$LS|$RS"; else echo "UPDATE_AVAIL|$LS|$RS"; fi',
      20000,
    );
    const preOut = preCheck.stdout.trim();
    if (preOut.includes("FETCH_ERR")) {
      return NextResponse.json({ ok: false, message: "Não foi possível consultar o GitHub para verificar atualizações." }, { status: 502 });
    }
    if (preOut.startsWith("UP_TO_DATE|")) {
      const [, localCommit = ""] = preOut.split("|");
      const curRes = await runOnHost(`cat ${AUTO_STATE_FILE} 2>/dev/null || echo "{}"`, 5000);
      const prev = parseAutoState(curRes.stdout.trim());
      const nextState: AutoUpdateState = { ...prev, lastCheckAt: new Date().toISOString(), updateAvailable: false, localCommit, remoteCommit: localCommit, lastResult: "up-to-date" };
      const b64 = Buffer.from(JSON.stringify(nextState, null, 2), "utf8").toString("base64");
      await runOnHost(`mkdir -p /opt/mhost/data && echo '${b64}' | base64 -d > ${AUTO_STATE_FILE} && chmod 600 ${AUTO_STATE_FILE}`, 5000);
      return NextResponse.json({
        ok: true,
        upToDate: true,
        running: false,
        message: `Seu MHost já está na versão mais recente (v${getMHostVersion()} · ${localCommit}). Nenhuma reinicialização foi necessária.`,
      });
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
      upToDate: false,
      running: res.exitCode === 0,
      message: res.exitCode === 0 ? "Nova versão encontrada! Atualizando MHost em segundo plano..." : res.stderr.trim() || "Erro ao iniciar atualização.",
    });
  }

  return NextResponse.json({ ok: false, error: "Ação desconhecida." }, { status: 400 });
}
