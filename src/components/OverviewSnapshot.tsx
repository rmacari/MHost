"use client";

import type { HostingOverview } from "@/lib/panel/types";

const PRESET_LABELS: Record<string, string> = {
  webhosting: "Webhosting Padrão",
  "web-only": "Somente Web & Apps",
  "cloudflare-only": "Blindagem Cloudflare",
  "under-attack": "Modo Sob Ataque",
  custom: "Personalizado",
};

interface Props {
  data: HostingOverview;
  onJump: (view: "clients" | "domains" | "firewall" | "server" | "plans") => void;
}

export function OverviewSnapshot({ data, onJump }: Props) {
  const activeServices = data.services.filter((s) => s.active).length;
  const activeClients = data.clients.filter((c) => !c.suspended).length;
  const suspendedClients = data.clients.length - activeClients;
  const sslCount = data.sites.filter((s) => s.ssl).length;
  const freeDiskGb = Math.max(0, data.system.diskTotalGb - data.system.diskUsedGb);
  const presetLabel = PRESET_LABELS[data.firewallPreset] || "Personalizado";

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
          <div className="text-xs text-slate-500">CPU & Load (1m / 5m / 15m)</div>
          <div className="mt-2 text-2xl font-semibold font-mono text-slate-900">
            {data.system.cpuCores} vCPUs
          </div>
          <div className="mt-1.5 text-xs font-mono text-emerald-600">
            {data.system.loadAvg}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
          <div className="flex justify-between text-xs">
            <span className="text-slate-500">Memória RAM</span>
            <span className="font-mono text-slate-600">{data.system.ramPct}%</span>
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono text-slate-900">
            {data.system.ramUsedGb}{" "}
            <span className="text-sm font-normal text-slate-400">
              / {data.system.ramTotalGb} GB
            </span>
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.min(data.system.ramPct, 100)}%` }} />
          </div>
          <div className="mt-1 text-[11px] font-mono text-slate-500">
            Swap: {data.system.swapUsedMb} MB usados
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
          <div className="flex justify-between text-xs">
            <span className="text-slate-500">Disco NVMe (/)</span>
            <span className="font-mono text-slate-600">{data.system.diskPct}%</span>
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono text-slate-900">
            {data.system.diskUsedGb}{" "}
            <span className="text-sm font-normal text-slate-400">
              / {data.system.diskTotalGb} GB
            </span>
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-teal-600 rounded-full" style={{ width: `${Math.min(data.system.diskPct, 100)}%` }} />
          </div>
          <div className="mt-1 text-[11px] font-mono text-slate-500">
            {freeDiskGb} GB livres
          </div>
        </div>

        <button
          type="button"
          onClick={() => onJump("server")}
          className="text-left rounded-2xl bg-white border border-slate-200/80 hover:border-teal-500 shadow-sm p-5"
        >
          <div className="text-xs text-slate-500">Saúde dos Serviços</div>
          <div className={`mt-2 text-2xl font-semibold font-mono ${activeServices === data.services.length ? "text-emerald-600" : "text-amber-600"}`}>
            {activeServices} / {data.services.length}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {activeServices === data.services.length ? "Todos os serviços operando" : "Clique para verificar serviços"}
          </div>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
          <div className="font-semibold text-sm text-slate-900">Identidade do Servidor</div>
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
                svc.active
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : "bg-rose-50 border-rose-200 text-rose-700"
              }`}
            >
              ● {svc.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
