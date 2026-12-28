import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ServerRecord } from "./db/schema";

const execFileAsync = promisify(execFile);

export interface SshResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface ServerMetrics {
  online: boolean;
  hostname: string;
  osName: string;
  uptime: string;
  cpuCores: number;
  loadAvg: string;
  ramTotalMb: number;
  ramUsedMb: number;
  diskTotalGb: number;
  diskUsedGb: number;
  diskUsedPct: number;
  pm2Processes: Array<{ name: string; status: string; memoryMb: number }>;
  error?: string;
}

function expandHome(filePath: string) {
  if (filePath.startsWith("~/")) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

export async function runSshCommand(
  server: Pick<
    ServerRecord,
    "sshAlias" | "sshHost" | "sshPort" | "sshUser" | "sshIdentityFile"
  >,
  remoteCommand: string,
  timeoutMs = 20000
): Promise<SshResult> {
  const localHost = process.env.MHOST_LOCAL_HOST?.trim();
  const isLocal =
    server.sshHost === "local" ||
    server.sshHost === "127.0.0.1" ||
    (localHost && server.sshHost === localHost);

  if (isLocal) {
    try {
      const { stdout, stderr } = await execFileAsync(
        "bash",
        ["-c", remoteCommand],
        { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }
      );
      return { stdout, stderr, exitCode: 0 };
    } catch (err: unknown) {
      const e = err as {
        stdout?: string;
        stderr?: string;
        code?: number;
        message?: string;
      };
      return {
        stdout: e.stdout ?? "",
        stderr: e.stderr ?? e.message ?? "Local command failed",
        exitCode: typeof e.code === "number" ? e.code : 1,
      };
    }
  }

  const args: string[] = [
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ConnectTimeout=8",
  ];

  if (server.sshAlias && server.sshAlias.trim().length > 0) {
    args.push(server.sshAlias.trim(), remoteCommand);
  } else {
    if (server.sshPort && server.sshPort !== 22) {
      args.push("-p", String(server.sshPort));
    }
    if (server.sshIdentityFile && server.sshIdentityFile.trim().length > 0) {
      args.push("-i", expandHome(server.sshIdentityFile.trim()));
      args.push("-o", "IdentitiesOnly=yes");
    }
    args.push(`${server.sshUser || "root"}@${server.sshHost}`, remoteCommand);
  }

  try {
    const { stdout, stderr } = await execFileAsync("ssh", args, {
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string;
      stderr?: string;
      code?: number;
      message?: string;
    };
    return {
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "SSH command failed",
      exitCode: typeof e.code === "number" ? e.code : 1,
    };
  }
}

export async function probeServerMetrics(
  server: ServerRecord
): Promise<ServerMetrics> {
  const cmd = [
    'echo "HOST=$(hostname)"',
    'echo "OS=$(grep -E "^PRETTY_NAME=" /etc/os-release | cut -d= -f2 | tr -d \'"\')"',
    'echo "UPTIME=$(uptime -p 2>/dev/null || uptime)"',
    'echo "CORES=$(nproc)"',
    'echo "LOAD=$(cut -d" " -f1-3 /proc/loadavg)"',
    'free -m | awk \'/^Mem:/ {print "RAM="$2","$3}\'',
    'df -BG / | awk \'NR==2 {gsub("G","",$2); gsub("G","",$3); gsub("%","",$5); print "DISK="$2","$3","$5}\'',
  ].join(" ; ");

  const res = await runSshCommand(server, cmd, 12000);
  if (res.exitCode !== 0) {
    return {
      online: false,
      hostname: server.sshHost,
      osName: "Indisponível",
      uptime: "-",
      cpuCores: 0,
      loadAvg: "-",
      ramTotalMb: 0,
      ramUsedMb: 0,
      diskTotalGb: 0,
      diskUsedGb: 0,
      diskUsedPct: 0,
      pm2Processes: [],
      error: res.stderr.trim() || "Falha ao conectar via SSH",
    };
  }

  const kv: Record<string, string> = {};
  for (const line of res.stdout.split("\n")) {
    const idx = line.indexOf("=");
    if (idx > 0) kv[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }

  const [ramTotal, ramUsed] = (kv.RAM ?? "0,0").split(",").map(Number);
  const [diskTotal, diskUsed, diskPct] = (kv.DISK ?? "0,0,0")
    .split(",")
    .map(Number);

  return {
    online: true,
    hostname: kv.HOST || server.sshHost,
    osName: kv.OS || "Linux",
    uptime: kv.UPTIME || "-",
    cpuCores: Number(kv.CORES || 0),
    loadAvg: kv.LOAD || "-",
    ramTotalMb: ramTotal || 0,
    ramUsedMb: ramUsed || 0,
    diskTotalGb: diskTotal || 0,
    diskUsedGb: diskUsed || 0,
    diskUsedPct: diskPct || 0,
    pm2Processes: [],
  };
}
