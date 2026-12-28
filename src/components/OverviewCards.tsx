"use client";

import {
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  HardDrive,
  Mail,
  MemoryStick,
  Plus,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { HostingOverview } from "@/lib/panel/local-hestia";

interface Props {
  data: HostingOverview;
  onNavigate: (tab: "sites" | "mails" | "databases" | "antispam") => void;
}

export function OverviewCards({ data, onNavigate }: Props) {
  const activeServices = data.services.filter((s) => s.active).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">Processador</span>
            <span className="h-9 w-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <Cpu className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold text-slate-900">
            {data.system.cpuCores} vCPUs
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Carga média: {data.system.loadAvg}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">Memória RAM</span>
            <span className="h-9 w-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <MemoryStick className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold text-slate-900">
            {data.system.ramUsedGb} GB{" "}
            <span className="text-sm font-normal text-slate-400">
              / {data.system.ramTotalGb} GB
            </span>
          </p>
          <div className="mt-2.5 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-500"
              style={{ width: `${Math.min(data.system.ramPct, 100)}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">Armazenamento</span>
            <span className="h-9 w-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <HardDrive className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold text-slate-900">
            {data.system.diskUsedGb} GB{" "}
            <span className="text-sm font-normal text-slate-400">
              / {data.system.diskTotalGb} GB
            </span>
          </p>
          <div className="mt-2.5 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-sky-500"
              style={{ width: `${Math.min(data.system.diskPct, 100)}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">Serviços ativos</span>
            <span className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold text-slate-900">
            {activeServices} de {data.services.length}
          </p>
          <p className="mt-1 text-xs text-emerald-600 font-medium">
            {data.system.uptime}
          </p>
        </div>
      </div>

      <div>
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          Ações rápidas
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              tab: "sites" as const,
              title: "Gerenciar Sites",
              desc: `${data.sites.length} site(s) hospedado(s)`,
              icon: <Globe className="h-5 w-5" />,
              color: "bg-teal-50 text-teal-600",
            },
            {
              tab: "mails" as const,
              title: "Contas de E-mail",
              desc: `${data.mails.length} caixa(s) ativa(s)`,
              icon: <Mail className="h-5 w-5" />,
              color: "bg-indigo-50 text-indigo-600",
            },
            {
              tab: "databases" as const,
              title: "Bancos de Dados",
              desc: `${data.databases.length} banco(s) MariaDB`,
              icon: <Database className="h-5 w-5" />,
              color: "bg-amber-50 text-amber-600",
            },
            {
              tab: "antispam" as const,
              title: "Anti-Spam e Bloqueios",
              desc: "Rspamd + regras personalizadas",
              icon: <ShieldCheck className="h-5 w-5" />,
              color: "bg-emerald-50 text-emerald-600",
            },
          ].map((item) => (
            <button
              key={item.tab}
              type="button"
              onClick={() => onNavigate(item.tab)}
              className="text-left rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 hover:border-teal-500/60 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className={`h-10 w-10 rounded-xl flex items-center justify-center ${item.color}`}>
                  {item.icon}
                </span>
                <Plus className="h-4 w-4 text-slate-400" />
              </div>
              <h3 className="mt-4 font-semibold text-slate-900">{item.title}</h3>
              <p className="mt-1 text-sm text-slate-500">{item.desc}</p>
            </button>
          ))}
        </div>
      </div>

      <div>
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          Saúde dos serviços do servidor
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.services.map((svc) => (
            <div
              key={svc.id}
              className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 flex items-center justify-between"
            >
              <div>
                <p className="font-medium text-slate-900 text-sm">{svc.label}</p>
                <p className="text-xs text-slate-500 mt-0.5">{svc.description}</p>
              </div>
              {svc.active ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Online
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700">
                  <XCircle className="h-3.5 w-3.5" />
                  Parado
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
