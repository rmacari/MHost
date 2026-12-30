"use client";

import { useState } from "react";
import type { LiveMetrics, MetricPoint, MetricsRange } from "@/lib/panel/metrics-collector";

type MetricKey = "cpu" | "mem" | "net" | "disk";

const METRIC_META: Record<MetricKey, { label: string; unit: string; minCeiling: number }> = {
  cpu: { label: "CPU", unit: "%", minCeiling: 20 },
  mem: { label: "Memória Real", unit: "%", minCeiling: 100 },
  net: { label: "Rede (RX/TX)", unit: " Mbps", minCeiling: 10 },
  disk: { label: "Disco (I/O)", unit: " MB/s", minCeiling: 20 },
};

function DonutGauge({
  pct,
  label,
  sub,
}: {
  pct: number;
  label: string;
  sub: string;
}) {
  const safePct = Math.min(100, Math.max(0, Number.isFinite(pct) ? Math.round(pct) : 0));
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safePct / 100) * circumference;
  const ringColor =
    safePct >= 88 ? "#ef4444" : safePct >= 72 ? "#f59e0b" : "#0d9488";

  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative h-28 w-28">
        <svg viewBox="0 0 100 100" className="h-28 w-28 -rotate-90">
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-slate-200"
            strokeWidth="8.5"
          />
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth="8.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ transition: "stroke-dashoffset 0.5s ease" }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center font-mono text-xl font-bold text-slate-900">
          {safePct}%
        </div>
      </div>
      <div className="mt-2 text-xs font-semibold text-slate-800">{label}</div>
      <div className="mt-0.5 font-mono text-[11px] text-slate-500">{sub}</div>
    </div>
  );
}

export function LiveGaugesCard({
  live,
  fallback,
  online,
}: {
  live: LiveMetrics | null;
  fallback: {
    cpuCores: number;
    loadAvg: string;
    ramPct: number;
    ramUsedGb: number;
    ramTotalGb: number;
    diskPct: number;
    diskUsedGb: number;
    diskTotalGb: number;
  };
  online: boolean;
}) {
  const cpuPct = live ? live.cpuPct : Math.min(100, Math.round((Number(fallback.loadAvg.split("/")[0] || 0) / Math.max(1, fallback.cpuCores)) * 100));
  const loadFirst = (live?.loadAvg || fallback.loadAvg).split("/")[0]?.trim() || "0.00";
  const cores = live?.cpuCores || fallback.cpuCores;
  const ramPct = live ? live.ramPct : fallback.ramPct;
  const ramUsed = live ? live.ramUsedGb : fallback.ramUsedGb;
  const ramTotal = live ? live.ramTotalGb : fallback.ramTotalGb;
  const diskPct = live ? live.diskPct : fallback.diskPct;
  const diskUsed = live ? live.diskUsedGb : fallback.diskUsedGb;
  const diskTotal = live ? live.diskTotalGb : fallback.diskTotalGb;

  return (
    <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm font-bold text-teal-600">Status ao vivo</h3>
          <div className="mt-1.5 h-0.5 w-8 rounded-full bg-teal-600" />
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            online ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${online ? "bg-emerald-500 animate-pulse" : "bg-rose-500"}`} />
          {online ? "Ao vivo · 5s" : "Offline"}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-3 py-1">
        <DonutGauge pct={cpuPct} label="CPU" sub={`Load ${loadFirst} · ${cores} vCPU`} />
        <DonutGauge pct={ramPct} label="Memória Real" sub={`${ramUsed} / ${ramTotal} GB`} />
        <DonutGauge pct={diskPct} label="Disco NVMe" sub={`${diskUsed} / ${diskTotal} GB`} />
      </div>
    </div>
  );
}

function formatTs(ts: number, range: MetricsRange): string {
  const d = new Date(ts * 1000);
  if (range === "7d") {
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}h`;
  }
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function HistoricalUsageCard({
  series,
  range,
  onRangeChange,
  loading,
}: {
  series: MetricPoint[];
  range: MetricsRange;
  onRangeChange: (r: MetricsRange) => void;
  loading: boolean;
}) {
  const [metric, setMetric] = useState<MetricKey>("cpu");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const cfg = METRIC_META[metric];
  const values = series.map((p) => {
    if (metric === "cpu") return p.cpuPct;
    if (metric === "mem") return p.ramPct;
    if (metric === "net") return p.netMbps;
    return p.diskIoMbs;
  });

  const W = 1000;
  const H = 225;
  const padL = 58;
  const padR = 18;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const rawMax = values.length > 0 ? Math.max(...values) : 0;
  const maxVal = Math.max(cfg.minCeiling, Math.ceil(rawMax * 1.15));
  const safeDenom = Math.max(1, values.length - 1);

  const pts = values.map((v, i) => ({
    x: padL + (values.length === 1 ? plotW / 2 : (i / safeDenom) * plotW),
    y: padT + plotH - (Math.min(maxVal, Math.max(0, v)) / maxVal) * plotH,
    v,
    label: formatTs(series[i].ts, range),
  }));

  const lineD = pts.length >= 2
    ? pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
    : "";
  const areaD = pts.length >= 2
    ? `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
    : "";

  const currentVal = values.length > 0 ? values[values.length - 1] : 0;
  const avgVal = values.length > 0 ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)) : 0;
  const peakVal = values.length > 0 ? Math.max(...values) : 0;
  const activePt = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : null;
  const xStep = Math.max(1, Math.floor(pts.length / 6));

  return (
    <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-teal-600">Uso histórico</h3>
          <div className="mt-1.5 h-0.5 w-8 rounded-full bg-teal-600" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1.5">
            {(["cpu", "mem", "net", "disk"] as MetricKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setMetric(key)}
                className={`rounded-full px-3 py-1 text-xs font-semibold border transition-colors ${
                  metric === key
                    ? "bg-teal-600 border-teal-600 text-white"
                    : "bg-slate-50 border-slate-200 text-slate-600 hover:border-teal-400"
                }`}
              >
                {key === "cpu" ? "CPU" : key === "mem" ? "Memória" : key === "net" ? "Rede" : "Disco (IO)"}
              </button>
            ))}
          </div>
          <select
            value={range}
            onChange={(e) => onRangeChange(e.target.value as MetricsRange)}
            className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700"
          >
            <option value="1h">Última hora</option>
            <option value="24h">24 horas</option>
            <option value="7d">7 dias</option>
          </select>
        </div>
      </div>

      <div className="relative h-56 w-full">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-full w-full overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            if (pts.length === 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
            let best = 0;
            let bestDist = Infinity;
            for (let i = 0; i < pts.length; i++) {
              const d = Math.abs(pts[i].x - relX);
              if (d < bestDist) {
                bestDist = d;
                best = i;
              }
            }
            setHoverIdx(best);
          }}
        >
          <defs>
            <linearGradient id="mhostHistGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0d9488" stopOpacity="0.30" />
              <stop offset="100%" stopColor="#0d9488" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {[0, 1, 2, 3, 4].map((s) => {
            const y = padT + (plotH * s) / 4;
            const v = Math.round(maxVal * (1 - s / 4));
            return (
              <g key={s}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" className="text-slate-200" strokeWidth="1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fill="currentColor" className="text-slate-400 font-mono" fontSize="11">
                  {v}{cfg.unit}
                </text>
              </g>
            );
          })}

          {pts.map((p, i) =>
            i % xStep === 0 ? (
              <text key={i} x={p.x} y={H - 6} textAnchor="middle" fill="currentColor" className="text-slate-400 font-mono" fontSize="11">
                {p.label}
              </text>
            ) : null
          )}

          {areaD && <path d={areaD} fill="url(#mhostHistGrad)" />}
          {lineD && <path d={lineD} fill="none" stroke="#0d9488" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
          {pts.length === 1 && <circle cx={pts[0].x} cy={pts[0].y} r="5" fill="#0d9488" />}

          {activePt && (
            <>
              <line x1={activePt.x} y1={padT} x2={activePt.x} y2={padT + plotH} stroke="#0d9488" strokeDasharray="4 4" strokeWidth="1.2" />
              <circle cx={activePt.x} cy={activePt.y} r="5" fill="#ffffff" stroke="#0d9488" strokeWidth="2.5" />
            </>
          )}
        </svg>

        {activePt && (
          <div
            className="pointer-events-none absolute top-2 rounded-xl border border-teal-500 bg-white px-3 py-1.5 text-xs shadow-md"
            style={{ left: `min(calc(100% - 140px), max(12px, ${(activePt.x / W) * 100}%))` }}
          >
            <div className="text-[11px] text-slate-500">{cfg.label} · {activePt.label}</div>
            <div className="font-mono text-sm font-bold text-teal-600">{activePt.v}{cfg.unit}</div>
          </div>
        )}

        {pts.length < 2 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-500">
              {loading ? "Carregando telemetria..." : "Coletando amostras iniciais (1 ponto/min)..."}
            </span>
          </div>
        )}
      </div>

      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex flex-wrap gap-4 font-mono">
          <span>Atual: <strong className="text-slate-900">{currentVal}{cfg.unit}</strong></span>
          <span>Média: <strong className="text-slate-900">{avgVal}{cfg.unit}</strong></span>
          <span>Pico: <strong className="text-slate-900">{peakVal}{cfg.unit}</strong></span>
        </div>
        <span className="text-[11px]">Coleta nativa Linux (/proc) a cada 1 min · Retenção 7 dias</span>
      </div>
    </div>
  );
}
