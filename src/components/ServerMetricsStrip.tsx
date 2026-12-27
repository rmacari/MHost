"use client";

import type { ServerMetrics } from "@/lib/ssh";

interface Props {
  metrics: ServerMetrics | null;
  loading: boolean;
}

export function ServerMetricsStrip({ metrics, loading }: Props) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-20 rounded-lg border border-[#DCE3DF] bg-white p-4 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (!metrics) return null;

  const ramPct =
    metrics.ramTotalMb > 0
      ? Math.round((metrics.ramUsedMb / metrics.ramTotalMb) * 100)
      : 0;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div className="rounded-lg border border-[#DCE3DF] bg-white p-4">
        <div className="flex items-center justify-between text-xs text-[#52605B]">
          <span>Conexão SSH</span>
          <span
            className={`inline-flex items-center gap-1.5 font-medium ${
              metrics.online ? "text-[#0E7C66]" : "text-[#C2410C]"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                metrics.online ? "bg-[#0E7C66]" : "bg-[#C2410C]"
              }`}
            />
            {metrics.online ? "Online" : "Offline"}
          </span>
        </div>
        <p className="mt-2 font-mono text-sm font-medium truncate">
          {metrics.hostname}
        </p>
        <p className="mt-0.5 text-xs text-[#52605B] truncate">{metrics.osName}</p>
      </div>

      <div className="rounded-lg border border-[#DCE3DF] bg-white p-4">
        <div className="text-xs text-[#52605B]">Processador e carga</div>
        <p className="mt-2 text-lg font-semibold tabular-nums">
          {metrics.cpuCores || "—"} vCPUs
        </p>
        <p className="mt-0.5 font-mono text-xs text-[#52605B]">
          Load {metrics.loadAvg}
        </p>
      </div>

      <div className="rounded-lg border border-[#DCE3DF] bg-white p-4">
        <div className="flex items-center justify-between text-xs text-[#52605B]">
          <span>Memória RAM</span>
          <span className="font-mono">{ramPct}%</span>
        </div>
        <p className="mt-2 text-lg font-semibold tabular-nums">
          {(metrics.ramUsedMb / 1024).toFixed(1)} /{" "}
          {(metrics.ramTotalMb / 1024).toFixed(1)} GB
        </p>
        <div className="mt-2 h-1.5 w-full rounded-full bg-[#E8EEEC] overflow-hidden">
          <div
            className="h-full bg-[#0E7C66] rounded-full"
            style={{ width: `${Math.min(ramPct, 100)}%` }}
          />
        </div>
      </div>

      <div className="rounded-lg border border-[#DCE3DF] bg-white p-4">
        <div className="flex items-center justify-between text-xs text-[#52605B]">
          <span>Disco raiz (/)</span>
          <span className="font-mono">{metrics.diskUsedPct}%</span>
        </div>
        <p className="mt-2 text-lg font-semibold tabular-nums">
          {metrics.diskUsedGb} / {metrics.diskTotalGb} GB
        </p>
        <div className="mt-2 h-1.5 w-full rounded-full bg-[#E8EEEC] overflow-hidden">
          <div
            className="h-full bg-[#0E7C66] rounded-full"
            style={{ width: `${Math.min(metrics.diskUsedPct, 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}
