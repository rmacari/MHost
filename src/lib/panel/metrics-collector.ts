import fs from "node:fs";
import os from "node:os";
import { ensureDatabase, sqliteClient } from "@/lib/db";

export type MetricsRange = "1h" | "24h" | "7d";

export interface LiveMetrics {
  cpuPct: number;
  cpuCores: number;
  loadAvg: string;
  ramPct: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskPct: number;
  diskUsedGb: number;
  diskTotalGb: number;
  netMbps: number;
  diskIoMbs: number;
  collectedAt: number;
}

export interface MetricPoint {
  ts: number;
  cpuPct: number;
  ramPct: number;
  netMbps: number;
  diskIoMbs: number;
}

interface RawCounters {
  tsMs: number;
  cpuTotal: number;
  cpuIdle: number;
  netBytes: number;
  diskSectors: number;
}

interface CollectorGlobal {
  prev?: RawCounters;
  lastLive?: LiveMetrics;
  timer?: ReturnType<typeof setInterval>;
  lastPersistTs?: number;
}

const g = globalThis as unknown as { __mhostMetrics?: CollectorGlobal };
if (!g.__mhostMetrics) g.__mhostMetrics = {};
const state = g.__mhostMetrics;

function readProcCpu(): { total: number; idle: number } | null {
  try {
    const first = fs.readFileSync("/proc/stat", "utf8").split("\n")[0] || "";
    const parts = first.trim().split(/\s+/).slice(1).map(Number);
    if (parts.length < 4 || parts.some(Number.isNaN)) return null;
    const idle = (parts[3] || 0) + (parts[4] || 0);
    const total = parts.reduce((a, b) => a + b, 0);
    return { total, idle };
  } catch {
    return null;
  }
}

function readProcMem(): { totalGb: number; usedGb: number; pct: number } {
  try {
    const raw = fs.readFileSync("/proc/meminfo", "utf8");
    const getKb = (key: string) => {
      const m = raw.match(new RegExp(`^${key}:\\s+(\\d+)`, "m"));
      return m ? Number(m[1]) : 0;
    };
    const totalKb = getKb("MemTotal");
    const availKb = getKb("MemAvailable") || getKb("MemFree") + getKb("Buffers") + getKb("Cached");
    if (totalKb > 0) {
      const usedKb = Math.max(0, totalKb - availKb);
      return {
        totalGb: Number((totalKb / 1048576).toFixed(1)),
        usedGb: Number((usedKb / 1048576).toFixed(1)),
        pct: Math.min(100, Math.max(0, Math.round((usedKb / totalKb) * 100))),
      };
    }
  } catch {
    // fallback below
  }
  const total = os.totalmem();
  const used = Math.max(0, total - os.freemem());
  return {
    totalGb: Number((total / 1073741824).toFixed(1)),
    usedGb: Number((used / 1073741824).toFixed(1)),
    pct: total > 0 ? Math.round((used / total) * 100) : 0,
  };
}

function readDiskRoot(): { totalGb: number; usedGb: number; pct: number } {
  try {
    const st = fs.statfsSync("/");
    const total = Number(st.blocks) * Number(st.bsize);
    const free = Number(st.bavail) * Number(st.bsize);
    const used = Math.max(0, total - free);
    return {
      totalGb: Number((total / 1073741824).toFixed(1)),
      usedGb: Number((used / 1073741824).toFixed(1)),
      pct: total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0,
    };
  } catch {
    return { totalGb: 0, usedGb: 0, pct: 0 };
  }
}

function readProcNetBytes(): number {
  try {
    const lines = fs.readFileSync("/proc/net/dev", "utf8").split("\n").slice(2);
    let total = 0;
    for (const line of lines) {
      const idx = line.indexOf(":");
      if (idx < 0) continue;
      const iface = line.slice(0, idx).trim();
      if (!iface || iface === "lo" || iface.startsWith("docker") || iface.startsWith("veth")) continue;
      const cols = line.slice(idx + 1).trim().split(/\s+/).map(Number);
      if (cols.length >= 9) total += (cols[0] || 0) + (cols[8] || 0);
    }
    return total;
  } catch {
    return 0;
  }
}

function readProcDiskSectors(): number {
  try {
    const lines = fs.readFileSync("/proc/diskstats", "utf8").split("\n");
    let total = 0;
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 10) continue;
      const name = cols[2] || "";
      if (!/^(sd[a-z]|vd[a-z]|nvme\d+n\d+|xvd[a-z])$/.test(name)) continue;
      total += (Number(cols[5]) || 0) + (Number(cols[9]) || 0);
    }
    return total;
  } catch {
    return 0;
  }
}

export function sampleLiveMetrics(): LiveMetrics {
  const nowMs = Date.now();
  const cpuCores = Math.max(1, os.cpus().length);
  const loads = os.loadavg();
  const loadAvg = loads.map((v) => v.toFixed(2)).join(" / ");
  const mem = readProcMem();
  const disk = readDiskRoot();
  const cpuRaw = readProcCpu();
  const netBytes = readProcNetBytes();
  const diskSectors = readProcDiskSectors();

  let cpuPct = Math.min(100, Math.round((loads[0] / cpuCores) * 100));
  let netMbps = 0;
  let diskIoMbs = 0;

  if (state.prev && nowMs > state.prev.tsMs + 500) {
    const dtSec = (nowMs - state.prev.tsMs) / 1000;
    if (cpuRaw && state.prev.cpuTotal > 0) {
      const dTotal = Math.max(0, cpuRaw.total - state.prev.cpuTotal);
      const dIdle = Math.max(0, cpuRaw.idle - state.prev.cpuIdle);
      if (dTotal > 0) {
        cpuPct = Math.min(100, Math.max(0, Math.round(((dTotal - dIdle) / dTotal) * 100)));
      }
    }
    const dNet = Math.max(0, netBytes - state.prev.netBytes);
    netMbps = Number(((dNet * 8) / (dtSec * 1_000_000)).toFixed(2));
    const dSec = Math.max(0, diskSectors - state.prev.diskSectors);
    diskIoMbs = Number(((dSec * 512) / (dtSec * 1_048_576)).toFixed(2));
  }

  state.prev = {
    tsMs: nowMs,
    cpuTotal: cpuRaw?.total || 0,
    cpuIdle: cpuRaw?.idle || 0,
    netBytes,
    diskSectors,
  };

  const live: LiveMetrics = {
    cpuPct,
    cpuCores,
    loadAvg,
    ramPct: mem.pct,
    ramUsedGb: mem.usedGb,
    ramTotalGb: mem.totalGb,
    diskPct: disk.pct,
    diskUsedGb: disk.usedGb,
    diskTotalGb: disk.totalGb,
    netMbps,
    diskIoMbs,
    collectedAt: Math.floor(nowMs / 1000),
  };
  state.lastLive = live;
  return live;
}

async function persistSample(live: LiveMetrics) {
  await ensureDatabase();
  const ts = live.collectedAt;
  if (state.lastPersistTs && ts - state.lastPersistTs < 50) return;
  state.lastPersistTs = ts;

  await sqliteClient.execute({
    sql: `INSERT OR REPLACE INTO server_metrics (ts, cpu_pct, ram_pct, ram_used_gb, disk_pct, net_mbps, disk_io_mbs)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [ts, live.cpuPct, live.ramPct, live.ramUsedGb, live.diskPct, live.netMbps, live.diskIoMbs],
  });

  // Auto-prune older than 7 days
  const cutoff = ts - 7 * 86400;
  await sqliteClient.execute({
    sql: "DELETE FROM server_metrics WHERE ts < ?",
    args: [cutoff],
  });
}

export function ensureMetricsCollector() {
  if (state.timer) return;
  // Take initial baseline sample immediately
  const first = sampleLiveMetrics();
  void persistSample(first).catch(() => {});
  state.timer = setInterval(() => {
    const sample = sampleLiveMetrics();
    void persistSample(sample).catch(() => {});
  }, 60_000);
  if (typeof state.timer.unref === "function") {
    state.timer.unref();
  }
}

export async function getMetricsSnapshot(range: MetricsRange): Promise<{
  live: LiveMetrics;
  series: MetricPoint[];
  range: MetricsRange;
}> {
  ensureMetricsCollector();
  const live = sampleLiveMetrics();
  // Persist if no point saved in the last 55s
  await persistSample(live).catch(() => {});

  const nowSec = live.collectedAt;
  const windowSec = range === "7d" ? 7 * 86400 : range === "24h" ? 86400 : 3600;
  const bucketSec = range === "7d" ? 7200 : range === "24h" ? 900 : 60;
  const since = nowSec - windowSec;

  await ensureDatabase();
  const res = await sqliteClient.execute({
    sql: `SELECT
            CAST((ts / ?) * ? AS INTEGER) AS bucket_ts,
            ROUND(AVG(cpu_pct), 1) AS cpu_pct,
            ROUND(AVG(ram_pct), 1) AS ram_pct,
            ROUND(AVG(net_mbps), 2) AS net_mbps,
            ROUND(AVG(disk_io_mbs), 2) AS disk_io_mbs
          FROM server_metrics
          WHERE ts >= ?
          GROUP BY bucket_ts
          ORDER BY bucket_ts ASC`,
    args: [bucketSec, bucketSec, since],
  });

  const series: MetricPoint[] = res.rows.map((r) => ({
    ts: Number(r.bucket_ts || 0),
    cpuPct: Number(r.cpu_pct || 0),
    ramPct: Number(r.ram_pct || 0),
    netMbps: Number(r.net_mbps || 0),
    diskIoMbs: Number(r.disk_io_mbs || 0),
  }));

  return { live, series, range };
}
