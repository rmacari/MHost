"use client";

import { ArrowRightLeft, FileText, Flame, Globe, GripVertical, Pencil, RotateCcw, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { PanelRole } from "@/lib/auth";
import type { LiveMetrics, MetricPoint, MetricsRange } from "@/lib/panel/metrics-collector";
import type { DomainItem, HostingOverview } from "@/lib/panel/types";
import { ChangeHostnameModal } from "./ChangeHostnameModal";
import { HistoricalUsageCard, LiveGaugesCard } from "./OverviewCharts";
import { QuotaAlertsCard } from "./QuotaAlertsCard";

const PRESET_LABELS: Record<string, string> = {
  webhosting: "Webhosting Padrão",
  "web-only": "Somente Web & Apps",
  "cloudflare-only": "Blindagem Cloudflare",
  "under-attack": "Modo Sob Ataque",
  custom: "Personalizado",
};

type SectionId = "hero" | "quotas" | "history" | "hosting" | "noc";
const DEFAULT_ORDER: SectionId[] = ["hero", "quotas", "history", "hosting", "noc"];
const ORDER_KEY = "mhost_dashboard_order_v3";

interface Props {
  data: HostingOverview;
  effectiveRole?: PanelRole;
  onJump: (view: "clients" | "domains" | "firewall" | "server" | "plans" | "migrate" | "logs" | "antispam") => void;
  onOpenDomain?: (item: DomainItem) => void;
  onAction?: (action: string, payload: Record<string, string>) => Promise<void>;
  busy?: boolean;
}

export function OverviewSnapshot({ data, effectiveRole = "admin", onJump, onOpenDomain, onAction, busy = false }: Props) {
  const [order, setOrder] = useState<SectionId[]>(DEFAULT_ORDER);
  const [dragging, setDragging] = useState<SectionId | null>(null);
  const [dragOver, setDragOver] = useState<SectionId | null>(null);
  const [hostnameModalOpen, setHostnameModalOpen] = useState(false);

  const [range, setRange] = useState<MetricsRange>("1h");
  const [live, setLive] = useState<LiveMetrics | null>(null);
  const [series, setSeries] = useState<MetricPoint[]>([]);
  const [metricsLoading, setMetricsLoading] = useState(true);

  const fetchMetrics = useCallback(async (targetRange: MetricsRange) => {
    try {
      const res = await fetch(`/api/panel/metrics?range=${targetRange}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { live?: LiveMetrics; series?: MetricPoint[] };
      if (json.live) setLive(json.live);
      if (Array.isArray(json.series)) setSeries(json.series);
    } catch {
      // ignore transient network errors
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMetrics(range);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchMetrics(range);
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [fetchMetrics, range]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(ORDER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SectionId[];
        const valid = parsed.filter((id) => DEFAULT_ORDER.includes(id));
        const missing = DEFAULT_ORDER.filter((id) => !valid.includes(id));
        if (valid.length > 0) setOrder([...valid, ...missing]);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function commitOrder(next: SectionId[]) {
    setOrder(next);
    try {
      window.localStorage.setItem(ORDER_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  function handleDrop(targetId: SectionId) {
    if (!dragging || dragging === targetId) {
      setDragging(null);
      setDragOver(null);
      return;
    }
    const next = [...order];
    const fromIdx = next.indexOf(dragging);
    const toIdx = next.indexOf(targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, dragging);
      commitOrder(next);
    }
    setDragging(null);
    setDragOver(null);
  }

  const isCustomOrder = order.some((id, idx) => id !== DEFAULT_ORDER[idx]);
  const activeServices = data.services.filter((s) => s.active).length;
  const sslCount = data.sites.filter((s) => s.ssl).length;
  const presetLabel = PRESET_LABELS[data.firewallPreset] || "Personalizado";
  const topClients = [...data.clients]
    .sort((a, b) => b.diskUsedMb - a.diskUsedMb || b.webDomains - a.webDomains)
    .slice(0, 5);
  const maxClientDisk = Math.max(1, ...topClients.map((c) => c.diskUsedMb));
  const totalClientsDiskMb = Math.max(1, data.clients.reduce((acc, c) => acc + c.diskUsedMb, 0));
  const customSpamCount = (data.antispamCustomFiles ?? []).length;
  const customSpamRules = (data.antispamCustomFiles ?? []).reduce((acc, f) => acc + f.rulesCount, 0);

  const formatMb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

  const renderSection = (id: SectionId) => {
    if (id === "hero") {
      return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-teal-600">Ações rápidas & Resumo</h3>
                <div className="mt-1.5 h-0.5 w-8 rounded-full bg-teal-600" />
              </div>
              <span className="font-mono text-[11px] text-slate-500">Uptime: {data.system.uptime}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <button type="button" onClick={() => onJump("domains")} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-500 transition-colors">
                <Globe className="h-4 w-4 text-teal-600 shrink-0" /> Domínios
              </button>
              <button type="button" onClick={() => onJump("clients")} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-500 transition-colors">
                <Users className="h-4 w-4 text-teal-600 shrink-0" /> Clientes
              </button>
              <button type="button" onClick={() => onJump("migrate")} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-500 transition-colors">
                <ArrowRightLeft className="h-4 w-4 text-teal-600 shrink-0" /> Migração
              </button>
              <button type="button" onClick={() => onJump("antispam")} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-500 transition-colors">
                <ShieldAlert className="h-4 w-4 text-teal-600 shrink-0" /> Anti-Spam
              </button>
              <button type="button" onClick={() => onJump("firewall")} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-500 transition-colors">
                <Flame className="h-4 w-4 text-teal-600 shrink-0" /> Firewall
              </button>
              <button type="button" onClick={() => onJump("logs")} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-500 transition-colors">
                <FileText className="h-4 w-4 text-teal-600 shrink-0" /> Logs
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div><div className="text-[11px] text-slate-500">Domínios</div><div className="font-mono text-sm font-bold text-slate-900">{data.sites.length}</div></div>
              <div><div className="text-[11px] text-slate-500">Contas</div><div className="font-mono text-sm font-bold text-slate-900">{data.clients.length}</div></div>
              <div><div className="text-[11px] text-slate-500">E-mails</div><div className="font-mono text-sm font-bold text-slate-900">{data.mails.length}</div></div>
              <div><div className="text-[11px] text-slate-500">Bancos DB</div><div className="font-mono text-sm font-bold text-slate-900">{data.databases.length}</div></div>
            </div>
          </div>

          <LiveGaugesCard
            live={live}
            online={data.online}
            fallback={{
              cpuCores: data.system.cpuCores,
              loadAvg: data.system.loadAvg,
              ramPct: data.system.ramPct,
              ramUsedGb: data.system.ramUsedGb,
              ramTotalGb: data.system.ramTotalGb,
              diskPct: data.system.diskPct,
              diskUsedGb: data.system.diskUsedGb,
              diskTotalGb: data.system.diskTotalGb,
            }}
          />
        </div>
      );
    }

    if (id === "quotas") {
      return (
        <QuotaAlertsCard
          data={data}
          effectiveRole={effectiveRole}
          onOpenDomain={onOpenDomain}
          onAction={onAction}
          busy={busy}
        />
      );
    }

    if (id === "history") {
      return (
        <HistoricalUsageCard
          series={series}
          range={range}
          onRangeChange={(next) => {
            setRange(next);
            setMetricsLoading(true);
          }}
          loading={metricsLoading}
        />
      );
    }

    if (id === "hosting") {
      return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-teal-600">Top Clientes por Disco</h3>
                <div className="mt-1.5 h-0.5 w-8 rounded-full bg-teal-600" />
              </div>
              <button type="button" onClick={() => onJump("clients")} className="text-xs font-semibold text-teal-600 hover:underline">
                Gerenciar contas
              </button>
            </div>
            {topClients.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhuma conta cadastrada ainda.</p>
            ) : (
              <div className="space-y-3">
                {topClients.map((c) => {
                  const barPct = Math.max(4, Math.round((c.diskUsedMb / maxClientDisk) * 100));
                  const sharePct = Math.round((c.diskUsedMb / totalClientsDiskMb) * 100);
                  return (
                    <button
                      key={c.username}
                      type="button"
                      onClick={() => onJump("clients")}
                      className="w-full text-left group"
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-slate-700 group-hover:text-teal-600 transition-colors">
                          <strong className="text-slate-900">{c.username}</strong>{" "}
                          <span className="text-slate-400">· {c.webDomains} dom · {c.databases} DB</span>
                        </span>
                        <span className="font-mono text-slate-600">{formatMb(c.diskUsedMb)} ({sharePct}%)</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${barPct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-teal-600">Serviços & Infraestrutura</h3>
                <div className="mt-1.5 h-0.5 w-8 rounded-full bg-teal-600" />
              </div>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${activeServices === data.services.length ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                <span className={`h-2 w-2 rounded-full ${activeServices === data.services.length ? "bg-emerald-500" : "bg-rose-500"}`} />
                {activeServices}/{data.services.length} ativos
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
              {data.services.map((svc) => (
                <div
                  key={svc.id}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold ${
                    svc.active
                      ? "border-slate-200 bg-slate-50 text-slate-800"
                      : "border-rose-300 bg-rose-50 text-rose-700"
                  }`}
                >
                  <span className="truncate">{svc.label}</span>
                  <span className={`h-2 w-2 rounded-full shrink-0 ${svc.active ? "bg-emerald-500" : "bg-rose-500"}`} />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[11px] text-slate-500">SSL Ativos</div>
                <div className="font-mono text-sm font-bold text-emerald-600">{sslCount} / {data.sites.length}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[11px] text-slate-500">Firewall</div>
                <div className="text-xs font-bold text-slate-900 truncate mt-0.5">{presetLabel}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[11px] text-slate-500">Anti-Spam</div>
                <div className="text-xs font-bold text-slate-900 truncate mt-0.5">{customSpamRules} regra(s)</div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
        <div className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-teal-600" /> Segurança & Anti-Spam
            </span>
            <button type="button" onClick={() => onJump("antispam")} className="text-teal-600 font-medium hover:underline">
              Anti-Spam
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            <div className="py-2 flex justify-between"><span className="text-slate-500">Assinaturas ClamAV</span><span className="font-mono text-slate-800">{data.antispamConfig.clamavLastUpdate}</span></div>
            <div className="py-2 flex justify-between"><span className="text-slate-500">Regras SpamAssassin (.cf)</span><span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[11px] font-semibold">{customSpamCount} arq · {customSpamRules} regra(s)</span></div>
            <div className="py-2 flex justify-between"><span className="text-slate-500">Lista Negra / Branca</span><span className="font-mono text-slate-800">{data.antispamRules.length} regra(s)</span></div>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900">Últimos IPs Banidos (Fail2ban)</span>
            <button type="button" onClick={() => onJump("firewall")} className="text-teal-600 font-medium hover:underline">
              Firewall ({data.fail2banBans.length})
            </button>
          </div>
          {data.fail2banBans.length === 0 ? (
            <p className="text-slate-400">Nenhum IP banido no momento.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.fail2banBans.slice(0, 5).map((b, idx) => (
                <div key={`${b.ip}-${idx}`} className="py-1.5 flex items-center justify-between gap-2 font-mono">
                  <span className="text-slate-800">{b.ip}</span>
                  <span className="rounded-full bg-rose-50 text-rose-700 px-2 py-0.5 text-[10px] font-semibold">
                    {b.serviceLabel || b.chain}{b.chain.toUpperCase() === "RECIDIVE" && b.banCount && b.banCount > 1 ? ` · ${b.banCount}×` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold font-mono text-slate-900">{data.system.hostname}</h2>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${data.online ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              <span className={`h-2 w-2 rounded-full ${data.online ? "bg-emerald-500" : "bg-rose-500"}`} />
              {data.online ? "Online" : "Offline"}
            </span>
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">
            {data.system.cpuCores} vCPU · {data.system.ramTotalGb} GB RAM · {data.system.diskTotalGb} GB Disco · {data.system.osName}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHostnameModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-500 transition-colors"
          >
            <Pencil className="h-3.5 w-3.5 text-teal-600" /> Editar Hostname
          </button>
          {isCustomOrder && (
            <button
              type="button"
              onClick={() => commitOrder(DEFAULT_ORDER)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-teal-600 hover:border-teal-500"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Restaurar ordem
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <GripVertical className="h-3.5 w-3.5" /> Arraste os blocos para reorganizar sua Visão Geral
        </span>
      </div>

      {order.map((secId) => (
        <div
          key={secId}
          draggable
          onDragStart={() => setDragging(secId)}
          onDragOver={(e) => {
            e.preventDefault();
            if (dragOver !== secId) setDragOver(secId);
          }}
          onDragLeave={() => {
            if (dragOver === secId) setDragOver(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            handleDrop(secId);
          }}
          onDragEnd={() => {
            setDragging(null);
            setDragOver(null);
          }}
          className={`rounded-2xl transition-all cursor-grab active:cursor-grabbing ${
            dragging === secId ? "opacity-50" : ""
          } ${dragOver === secId && dragging !== secId ? "ring-2 ring-teal-500 ring-offset-2" : ""}`}
        >
          {renderSection(secId)}
        </div>
      ))}

      <ChangeHostnameModal
        open={hostnameModalOpen}
        currentHostname={data.system.hostname}
        onClose={() => setHostnameModalOpen(false)}
      />
    </div>
  );
}
