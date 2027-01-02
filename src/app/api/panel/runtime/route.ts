import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { runOnHost, safeToken } from "@/lib/panel/local-hestia";
import { canAccessOwner } from "@/lib/rbac";

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Gerenciamento de PM2 e Docker é restrito ao administrador do servidor." }, { status: 403 });
  }

  const cmd = [
    'echo "===PM2_BIN===$(command -v pm2 || echo missing)"',
    'echo "===PM2_LIST==="; (pm2 jlist 2>/dev/null || echo "[]")',
    'echo "===DOCKER_BIN===$(command -v docker || echo missing)"',
    'echo "===DOCKER_PS==="; (docker ps -a --format "{{json .}}" 2>/dev/null || true)',
  ].join(" ; ");

  const res = await runOnHost(cmd, 15000);
  const out = res.stdout;
  const pm2Installed = !out.includes("===PM2_BIN===missing");
  const dockerInstalled = !out.includes("===DOCKER_BIN===missing");

  let pm2Apps: Array<{ name: string; status: string; memoryMb: number; cpu: number }> = [];
  try {
    const raw = out.split("===PM2_LIST===")[1]?.split("===DOCKER_BIN===")[0]?.trim() || "[]";
    const parsed = JSON.parse(raw) as Array<{
      name?: string;
      pm2_env?: { status?: string };
      monit?: { memory?: number; cpu?: number };
    }>;
    pm2Apps = parsed.map((p) => ({
      name: p.name || "app",
      status: p.pm2_env?.status || "unknown",
      memoryMb: Math.round((p.monit?.memory || 0) / 1024 / 1024),
      cpu: p.monit?.cpu || 0,
    }));
  } catch {
    pm2Apps = [];
  }

  const dockerLines = (out.split("===DOCKER_PS===")[1] || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("{"));
  const containers = dockerLines.map((line) => {
    try {
      const c = JSON.parse(line) as { ID?: string; Names?: string; Image?: string; State?: string; Status?: string; Ports?: string };
      return {
        id: c.ID || "",
        name: c.Names || "",
        image: c.Image || "",
        state: c.State || "",
        status: c.Status || "",
        ports: c.Ports || "",
      };
    } catch {
      return null;
    }
  }).filter(Boolean);

  return NextResponse.json({ pm2Installed, pm2Apps, dockerInstalled, containers });
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (ctx.effectiveRole !== "admin") {
    return NextResponse.json({ ok: false, error: "Gerenciamento de PM2 e Docker é restrito ao administrador do servidor." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    engine?: "pm2" | "docker";
    action?: string;
    name?: string;
    script?: string;
    cwd?: string;
    image?: string;
    portMap?: string;
  };

  try {
    let cmd = "";
    if (body.engine === "pm2") {
      if (body.action === "install") {
        cmd = "npm install -g pm2";
      } else if (body.action === "start") {
        const name = safeToken(body.name || "", "Nome do app");
        const script = (body.script || "").trim();
        const cwd = (body.cwd || "").trim();
        if (!/^\/home\/[a-zA-Z0-9._/-]+$/.test(cwd) || cwd.includes("..") || !/^[a-zA-Z0-9._/-]+$/.test(script) || script.includes("..")) {
          return NextResponse.json({ ok: false, error: "Diretório deve começar com /home/ e script sem caracteres especiais." }, { status: 400 });
        }
        const cwdOwner = cwd.split("/")[2] || "";
        if (!(await canAccessOwner(ctx, cwdOwner))) {
          return NextResponse.json({ ok: false, error: "Sem permissão para rodar app neste diretório." }, { status: 403 });
        }
        cmd = `cd "${cwd}" && pm2 start "${script}" --name "${name}" && pm2 save`;
      } else if (body.action && ["restart", "stop", "delete"].includes(body.action)) {
        const name = safeToken(body.name || "", "Nome do app");
        cmd = `pm2 ${body.action} "${name}" && pm2 save`;
      } else if (body.action === "logs") {
        const name = safeToken(body.name || "", "Nome do app");
        const res = await runOnHost(`pm2 logs "${name}" --nostream --lines 50 2>&1`, 15000);
        return NextResponse.json({ ok: true, logs: res.stdout || res.stderr });
      }
    } else if (body.engine === "docker") {
      if (body.action === "install") {
        cmd = "curl -fsSL https://get.docker.com | sh && systemctl enable --now docker";
      } else if (body.action === "run") {
        const name = safeToken(body.name || "", "Nome do container");
        const image = safeToken(body.image || "", "Imagem Docker");
        const portMap = body.portMap ? `-p 127.0.0.1:${safeToken(body.portMap, "Porta")}` : "";
        cmd = `docker run -d --restart unless-stopped --name "${name}" ${portMap} "${image}"`;
      } else if (body.action && ["start", "stop", "restart", "rm"].includes(body.action)) {
        const name = safeToken(body.name || "", "Container");
        cmd = body.action === "rm" ? `docker rm -f "${name}"` : `docker ${body.action} "${name}"`;
      } else if (body.action === "logs") {
        const name = safeToken(body.name || "", "Container");
        const res = await runOnHost(`docker logs --tail 60 "${name}" 2>&1`, 15000);
        return NextResponse.json({ ok: true, logs: res.stdout || res.stderr });
      }
    }

    if (!cmd) return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
    const res = await runOnHost(cmd, 120000);
    return NextResponse.json({ ok: res.exitCode === 0, message: (res.stdout || res.stderr || "Concluído.").trim().slice(0, 500) });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Erro" }, { status: 400 });
  }
}
