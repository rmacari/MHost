"use client";

import { ArrowRightLeft, FileText, Flame, Globe, GripVertical, HardDrive, Lock, Pencil, RotateCcw, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { useEffect, useState } from "react";
import type { DomainItem, HostingOverview } from "@/lib/panel/types";
import { ChangeHostnameModal } from "./ChangeHostnameModal";

const PRESET_LABELS: Record<string, string> = {
  webhosting: "Webhosting Padrão",
  "web-only": "Somente Web & Apps",
  "cloudflare-only": "Blindagem Cloudflare",
  "under-attack": "Modo Sob Ataque",
  custom: "Personalizado",
};

type SectionId = "kpis" | "quick" | "summary" | "services" | "noc";
const DEFAULT_ORDER: SectionId[] = ["kpis", "quick", "summary", "services", "noc"];
const ORDER_KEY = "mhost_dashboard_order_v1";

interface Props {
  data: HostingOverview;
  onJump: (view: "clients" | "domains" | "firewall" | "server" | "plans" | "migrate" | "logs" | "antispam") => void;
  onOpenDomain?: (item: DomainItem) => void;
}

export function OverviewSnapshot({ data, onJump, onOpenDomain }: Props) {
  const [order, setOrder] = useState<SectionId[]>(DEFAULT_ORDER);
  const [dragging, setDragging] = useState<SectionId | null>(null);
  const [dragOver, setDragOver] = useState<SectionId | null>(null);
  const [hostnameModalOpen, setHostnameModalOpen] = useState(false);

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
  const activeClients = data.clients.filter((c) => !c.suspended).length;
  const suspendedClients = data.clients.length - activeClients;
  const sslCount = data.sites.filter((s) => s.ssl).length;
  const freeDiskGb = Math.max(0, data.system.diskTotalGb - data.system.diskUsedGb);
  const presetLabel = PRESET_LABELS[data.firewallPreset] || "Personalizado";
  const topClients = [...data.clients].sort((a, b) => b.diskUsedMb - a.diskUsedMb || b.webDomains - a.webDomains).slice(0, 4);
  const customSpamCount = (data.antispamCustomFiles ?? []).length;
  const customSpamRules = (data.antispamCustomFiles ?? []).reduce((acc, f) => acc + f.rulesCount, 0);

  const renderSection = (id: SectionId) => {
    if (id === "kpis") {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
            <div className="text-xs text-slate-500">CPU & Load (1m / 5m / 15m)</div>
            <div className="mt-2 text-2xl font-semibold font-mono text-slate-900">{data.system.cpuCores} vCPUs</div>
            <div className="mt-1.5 text-xs font-mono text-emerald-600">{data.system.loadAvg}</div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-500">Memória RAM</span>
              <span className="font-mono text-slate-600">{data.system.ramPct}%</span>
            </div>
            <div className="mt-2 text-2xl font-semibold font-mono text-slate-900">
              {data.system.ramUsedGb} <span className="text-sm font-normal text-slate-400">/ {data.system.ramTotalGb} GB</span>
            </div>
            <div className="mt-2.5 h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.min(data.system.ramPct, 100)}%` }} />
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">Swap: {data.system.swapUsedMb} MB usados</div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-500">Disco NVMe (/)</span>
              <span className="font-mono text-slate-600">{data.system.diskPct}%</span>
            </div>
            <div className="mt-2 text-2xl font-semibold font-mono text-slate-900">
              {data.system.diskUsedGb} <span className="text-sm font-normal text-slate-400">/ {data.system.diskTotalGb} GB</span>
            </div>
            <div className="mt-2.5 h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-teal-600 rounded-full" style={{ width: `${Math.min(data.system.diskPct, 100)}%` }} />
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">{freeDiskGb} GB livres</div>
          </div>

          <button type="button" onClick={() => onJump("server")} className="text-left rounded-2xl bg-white border border-slate-200/80 hover:border-teal-500 shadow-sm p-5">
            <div className="text-xs text-slate-500">Saúde dos Serviços</div>
            <div className={`mt-2 text-2xl font-semibold font-mono ${activeServices === data.services.length ? "text-emerald-600" : "text-amber-600"}`}>
              {activeServices} / {data.services.length}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">
              {activeServices === data.services.length ? "Todos os serviços operando" : "Clique para verificar serviços"}
            </div>
          </button>
        </div>
      );
    }

    if (id === "quick") {
      return (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-slate-600">Ações rápidas</span>
          <div className="flex flex-wrap gap-2 text-xs">
            <button type="button" onClick={() => onJump("clients")} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 font-medium"><Users className="h-3.5 w-3.5" />Clientes & Revendas</button>
            <button type="button" onClick={() => onJump("domains")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"><Globe className="h-3.5 w-3.5 text-teal-600" />Assinaturas & Domínios</button>
            <button type="button" onClick={() => onJump("migrate")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"><ArrowRightLeft className="h-3.5 w-3.5 text-indigo-600" />Migrar Servidor</button>
            <button type="button" onClick={() => onJump("firewall")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"><Flame className="h-3.5 w-3.5 text-rose-500" />Firewall & Fail2ban</button>
            <button type="button" onClick={() => onJump("server")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"><HardDrive className="h-3.5 w-3.5 text-slate-600" />Atualizações & PHP</button>
            <button type="button" onClick={() => onJump("logs")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"><FileText className="h-3.5 w-3.5 text-slate-600" />Logs & Auditoria</button>
          </div>
        </div>
      );
    }

    if (id === "summary") {
      return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-sm text-slate-900">Identidade do Servidor</div>
              <button
                type="button"
                onClick={() => setHostnameModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-100"
              >
                <Pencil className="h-3 w-3" />Alterar hostname
              </button>
            </div>
            <div className="space-y-2 font-mono">
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Hostname</span><span className="truncate">{data.system.hostname}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Sistema</span><span className="truncate">{data.system.osName}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Kernel</span><span>{data.system.kernel}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Uptime</span><span className="truncate">{data.system.uptime}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">PHP Padrão</span><span className="text-teal-600">PHP {data.system.defaultPhp} ({data.system.phpVersions.length} inst.)</span></div>
            </div>
          </div>

          <button type="button" onClick={() => onJump("firewall")} className="text-left rounded-2xl bg-white border border-slate-200/80 hover:border-teal-500 shadow-sm p-5 space-y-3">
            <div className="font-semibold text-sm text-slate-900">Segurança & Proteção</div>
            <div className="space-y-2 font-mono">
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Perfil Firewall</span><span className="text-emerald-600 font-sans font-medium">{presetLabel}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Regras iptables</span><span>{data.firewallRules.length} regras</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Whitelist Admin</span><span className="text-teal-600">{data.whitelistIps.length} IP(s)</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">IPs Banidos</span><span>{data.fail2banBans.length} banido(s)</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Anti-Spam / AV</span><span className="text-emerald-600">Rspamd + ClamAV</span></div>
            </div>
          </button>

          <button type="button" onClick={() => onJump("domains")} className="text-left rounded-2xl bg-white border border-slate-200/80 hover:border-teal-500 shadow-sm p-5 space-y-3">
            <div className="font-semibold text-sm text-slate-900">Resumo da Revenda</div>
            <div className="space-y-2 font-mono">
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Clientes / Contas</span><span>{activeClients} ativos · {suspendedClients} susp.</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Assinaturas</span><span>{data.sites.length} ({sslCount} SSL)</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Contas de E-mail</span><span>{data.mails.length} caixas</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Bancos MariaDB</span><span>{data.databases.length} bancos</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500 font-sans">Planos</span><span>{data.packages.length} pacotes</span></div>
            </div>
          </button>
        </div>
      );
    }

    if (id === "services") {
      return (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
          <div className="flex justify-between items-center">
            <span className="font-semibold text-sm text-slate-900">Serviços do Servidor</span>
            <button type="button" onClick={() => onJump("server")} className="text-xs text-teal-600 hover:underline">Gerenciar serviços & PHP</button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs font-mono">
            {data.services.map((svc) => (
              <div
                key={svc.id}
                className={`rounded-xl border px-3 py-2 text-center truncate ${
                  svc.active ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"
                }`}
              >
                ● {svc.label}
              </div>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900">Domínios & Saúde SSL</span>
            <button type="button" onClick={() => onJump("domains")} className="text-teal-600 font-medium hover:underline">Ver todos ({data.sites.length})</button>
          </div>
          <div className="divide-y divide-slate-100">
            {data.sites.slice(0, 6).map((s) => (
              <div
                key={`${s.owner}-${s.domain}`}
                onClick={() => onOpenDomain?.(s)}
                className="py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50/80 rounded-lg px-1.5 -mx-1.5"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-slate-900">{s.domain}</span>
                  <span className="text-slate-400 ml-2">· {s.owner}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11px] text-slate-500">PHP {s.phpVersion}</span>
                  {s.ssl ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px] font-semibold"><Lock className="h-2.5 w-2.5" />SSL</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-700 px-2 py-0.5 text-[10px] font-semibold"><ShieldAlert className="h-2.5 w-2.5" />Sem SSL</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">Top Contas (Domínios & Disco)</span>
              <button type="button" onClick={() => onJump("clients")} className="text-teal-600 font-medium hover:underline">Gerenciar contas</button>
            </div>
            <div className="divide-y divide-slate-100">
              {topClients.map((c) => (
                <div key={c.username} className="py-1.5 flex items-center justify-between gap-2">
                  <span><strong className="text-slate-900">{c.username}</strong> <span className="text-slate-400">({c.packageName})</span></span>
                  <span className="font-mono text-slate-600">{c.webDomains} dom · {c.databases} DB · {c.diskUsedMb} MB</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900 flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-teal-600" />Segurança & Anti-Spam</span>
            <button type="button" onClick={() => onJump("antispam")} className="text-teal-600 font-medium hover:underline">Anti-Spam</button>
          </div>
          <div className="divide-y divide-slate-100">
            <div className="py-2 flex justify-between"><span className="text-slate-500">Assinaturas ClamAV</span><span className="font-mono text-slate-800">{data.antispamConfig.clamavLastUpdate}</span></div>
            <div className="py-2 flex justify-between"><span className="text-slate-500">Regras SpamAssassin (.cf)</span><span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[11px] font-semibold">{customSpamCount} arq · {customSpamRules} regra(s)</span></div>
            <div className="py-2 flex justify-between"><span className="text-slate-500">Lista Negra / Branca</span><span className="font-mono text-slate-800">{data.antispamRules.length} regra(s)</span></div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">Últimos IPs Banidos (Fail2ban)</span>
              <button type="button" onClick={() => onJump("firewall")} className="text-teal-600 font-medium hover:underline">Firewall ({data.fail2banBans.length})</button>
            </div>
            {data.fail2banBans.length === 0 ? (
              <p className="text-slate-400">Nenhum IP banido no momento.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.fail2banBans.slice(0, 5).map((b, idx) => (
                  <div key={`${b.ip}-${idx}`} className="py-1.5 flex items-center justify-between gap-2 font-mono">
                    <span className="text-slate-800">{b.ip}</span>
                    <span className="rounded-full bg-rose-50 text-rose-700 px-2 py-0.5 text-[10px] font-semibold">{b.chain}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1"><GripVertical className="h-3.5 w-3.5" />Arraste os blocos para reorganizar sua Visão Geral</span>
        {isCustomOrder && (
          <button type="button" onClick={() => commitOrder(DEFAULT_ORDER)} className="inline-flex items-center gap-1 text-teal-600 font-medium hover:underline">
            <RotateCcw className="h-3 w-3" />Restaurar ordem padrão
          </button>
        )}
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
          className={`group relative rounded-2xl transition-all cursor-grab active:cursor-grabbing ${
            dragging === secId ? "opacity-50" : ""
          } ${dragOver === secId && dragging !== secId ? "ring-2 ring-teal-500/70 ring-offset-2" : ""}`}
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
