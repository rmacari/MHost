"use client";

import { CheckCircle2, LayoutGrid, List, Pencil, Plus, RotateCw, Star, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import type { HostingOverview, HostingPackage } from "@/lib/panel/types";
import { QuickPlanModal } from "./QuickModals";
import { useDialog } from "./DialogProvider";
import { UpdatesCard } from "./UpdatesCard";

interface ActionProps {
  data: HostingOverview;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  busy: boolean;
}

function formatDiskQuota(mbRaw: string): string {
  if (!mbRaw || mbRaw === "unlimited") return "Ilimitado";
  const mb = Number(mbRaw);
  if (Number.isNaN(mb)) return mbRaw;
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${mb} MB`;
}

export function PlansView({ data, onAction, busy }: ActionProps) {
  const { confirm } = useDialog();
  const [query, setQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | "global" | "reseller">("all");
  const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
  const [modalOpen, setModalOpen] = useState(false);
  const [editPkg, setEditPkg] = useState<HostingPackage | null>(null);

  const hasBothScopes = data.packages.some((p) => (p.owner || "admin") === "admin") && data.packages.some((p) => (p.owner || "admin") !== "admin");
  const globalCount = data.packages.filter((p) => (p.owner || "admin") === "admin").length;
  const resellerCount = data.packages.length - globalCount;

  const filtered = data.packages.filter((p) => {
    const isGlobal = (p.owner || "admin") === "admin";
    if (scopeFilter === "global" && !isGlobal) return false;
    if (scopeFilter === "reseller" && isGlobal) return false;
    return !query.trim() || p.name.toLowerCase().includes(query.toLowerCase().trim()) || (p.owner || "").toLowerCase().includes(query.toLowerCase().trim());
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-slate-500">
            {data.packages.length} plano(s) configurado(s)
          </p>
          {hasBothScopes && (
            <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 text-[11px]">
              <button type="button" onClick={() => setScopeFilter("all")} className={`rounded-lg px-2.5 py-1 font-medium ${scopeFilter === "all" ? "bg-teal-600 text-white" : "text-slate-600"}`}>Todos ({data.packages.length})</button>
              <button type="button" onClick={() => setScopeFilter("global")} className={`rounded-lg px-2.5 py-1 font-medium ${scopeFilter === "global" ? "bg-teal-600 text-white" : "text-slate-600"}`}>Globais ({globalCount})</button>
              <button type="button" onClick={() => setScopeFilter("reseller")} className={`rounded-lg px-2.5 py-1 font-medium ${scopeFilter === "reseller" ? "bg-teal-600 text-white" : "text-slate-600"}`}>Revendas ({resellerCount})</button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar plano..." className="rounded-xl bg-white border border-slate-200 px-3 py-2 w-44" />
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5">
            <button type="button" onClick={() => setViewMode("cards")} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${viewMode === "cards" ? "bg-teal-600 text-white" : "text-slate-500"}`}><LayoutGrid className="h-3.5 w-3.5" />Cards</button>
            <button type="button" onClick={() => setViewMode("list")} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${viewMode === "list" ? "bg-teal-600 text-white" : "text-slate-500"}`}><List className="h-3.5 w-3.5" />Lista</button>
          </div>
          <button type="button" onClick={() => { setEditPkg(null); setModalOpen(true); }} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 font-medium">
            <Plus className="h-3.5 w-3.5" />Novo plano
          </button>
        </div>
      </div>

      {viewMode === "cards" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 text-xs">
          {filtered.map((pkg) => {
            const isProtected = pkg.name === "default" || pkg.name === "system";
            const isGlobal = (pkg.owner || "admin") === "admin";
            return (
              <div key={pkg.name} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-sm text-slate-900 truncate block">{pkg.name}</span>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${isGlobal ? "bg-slate-100 text-slate-600" : "bg-indigo-50 text-indigo-700"}`}>
                        {isProtected ? "Sistema (Global)" : isGlobal ? "Global (Servidor)" : `Revenda: ${pkg.owner}`}
                      </span>
                      {pkg.planType === "reseller" && (
                        <span className="inline-block rounded-full bg-indigo-600 text-white px-2 py-0.5 text-[10px] font-semibold">
                          Plano Revenda{pkg.maxClients && pkg.maxClients !== "0" ? ` · ${pkg.maxClients === "unlimited" ? "∞" : pkg.maxClients} cli` : ""}
                        </span>
                      )}
                      {pkg.isDefault && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-600 text-white px-2 py-0.5 text-[10px] font-semibold">
                          <Star className="h-2.5 w-2.5" />Padrão
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-teal-600 shrink-0">{formatDiskQuota(pkg.diskQuotaMb)}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {pkg.webDomains === "unlimited" ? "∞" : pkg.webDomains} dom · {pkg.mailAccounts === "unlimited" ? "∞" : (pkg.mailAccounts || pkg.mailDomains)} e-mails{pkg.mailQuotaMb ? ` (${formatDiskQuota(pkg.mailQuotaMb)}/conta)` : ""} · {pkg.databases === "unlimited" ? "∞" : pkg.databases} DB · {formatDiskQuota(pkg.diskQuotaMb)}
                </div>
                <div className="flex gap-1.5 pt-1">
                  <button type="button" onClick={() => { setEditPkg(pkg); setModalOpen(true); }} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 font-medium text-slate-700 hover:bg-slate-50"><Pencil className="h-3 w-3" />Editar</button>
                  {!pkg.isDefault && (
                    <button type="button" disabled={busy} onClick={() => onAction("pkg-set-default", { name: pkg.name })} title="Definir como plano padrão" className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 text-teal-700 px-2.5 py-1.5 font-medium hover:bg-teal-100 disabled:opacity-50"><Star className="h-3 w-3" />Padrão</button>
                  )}
                  {!isProtected && (
                    <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Remover plano "${pkg.name}"?`, message: "Esta ação remove o plano de hospedagem do servidor.", confirmLabel: "Remover plano", tone: "danger" })) onAction("pkg-delete", { name: pkg.name }); }} className="rounded-lg border border-rose-200 text-rose-600 px-2.5 py-1.5 hover:bg-rose-50 disabled:opacity-50"><Trash2 className="h-3 w-3" /></button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm overflow-x-auto text-xs">
          <table className="w-full text-left">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr><th className="px-4 py-2.5 font-medium">Plano</th><th className="px-4 py-2.5 font-medium">Escopo / Dono</th><th className="px-4 py-2.5 font-medium">Disco</th><th className="px-4 py-2.5 font-medium">Domínios</th><th className="px-4 py-2.5 font-medium">Contas E-mail</th><th className="px-4 py-2.5 font-medium">Bancos</th><th className="px-4 py-2.5 text-right font-medium">Ações</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {filtered.map((pkg) => {
                const isProtected = pkg.name === "default" || pkg.name === "system";
                const isGlobal = (pkg.owner || "admin") === "admin";
                return (
                  <tr key={pkg.name}>
                    <td className="px-4 py-2.5 font-sans font-semibold text-slate-900">{pkg.name}</td>
                    <td className="px-4 py-2.5 font-sans">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${isGlobal ? "bg-slate-100 text-slate-600" : "bg-indigo-50 text-indigo-700"}`}>
                        {isProtected ? "Sistema" : isGlobal ? "Global" : `Revenda: ${pkg.owner}`}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-teal-600">{formatDiskQuota(pkg.diskQuotaMb)}</td>
                    <td className="px-4 py-2.5">{pkg.webDomains}</td>
                    <td className="px-4 py-2.5">{pkg.mailAccounts || pkg.mailDomains}{pkg.mailQuotaMb ? ` (${formatDiskQuota(pkg.mailQuotaMb)})` : ""}</td>
                    <td className="px-4 py-2.5">{pkg.databases}</td>
                    <td className="px-4 py-2.5 text-right font-sans">
                      <button type="button" onClick={() => { setEditPkg(pkg); setModalOpen(true); }} className="text-teal-600 hover:underline mr-3">Editar</button>
                      {!pkg.isDefault && <button type="button" disabled={busy} onClick={() => onAction("pkg-set-default", { name: pkg.name })} className="text-indigo-600 hover:underline mr-3">Tornar padrão</button>}
                      {!isProtected && <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Remover plano "${pkg.name}"?`, message: "Esta ação remove o plano de hospedagem do servidor.", confirmLabel: "Remover plano", tone: "danger" })) onAction("pkg-delete", { name: pkg.name }); }} className="text-rose-600 hover:underline">Remover</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <QuickPlanModal
          open={modalOpen}
          initial={editPkg}
          busy={busy}
          onClose={() => setModalOpen(false)}
          onSave={(payload) => onAction("pkg-save", payload)}
        />
      )}
    </div>
  );
}

const INSTALLABLE_PHP = ["8.0", "8.1", "8.2", "8.3", "8.4", "8.5"];

export function ServerToolsView({ data, onAction, busy }: ActionProps) {
  const { confirm } = useDialog();
  const [newPhp, setNewPhp] = useState("8.4");
  const usedPhps = new Set(data.sites.map((s) => s.phpVersion));

  return (
    <div className="space-y-6">
      <UpdatesCard />

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Gerenciador de Versões PHP-FPM</h2>
            <p className="text-xs text-slate-500 mt-0.5">Padrão atual: <strong className="font-mono text-teal-600">PHP {data.system.defaultPhp}</strong> ({data.system.phpVersions.length} instaladas).</p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <select value={newPhp} onChange={(e) => setNewPhp(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-1.5 font-mono bg-white">
              {INSTALLABLE_PHP.filter((v) => !data.system.phpVersions.includes(v)).map((v) => <option key={v} value={v}>PHP {v}</option>)}
              {INSTALLABLE_PHP.every((v) => data.system.phpVersions.includes(v)) && <option value="8.4">Todas 8.x instaladas</option>}
            </select>
            <button type="button" disabled={busy || data.system.phpVersions.includes(newPhp)} onClick={() => onAction("php-install", { version: newPhp })} className="inline-flex items-center gap-1 rounded-xl bg-teal-600 text-white px-3.5 py-1.5 font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Instalar PHP</button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          {data.system.phpVersions.map((ver) => {
            const isDef = ver === data.system.defaultPhp;
            const inUse = usedPhps.has(ver);
            return (
              <div key={ver} className={`rounded-xl border p-3 space-y-2.5 ${isDef ? "border-teal-500 bg-teal-50/50" : "border-slate-200"}`}>
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-sm text-slate-900">PHP {ver}</span>
                  {isDef ? <span className="inline-flex items-center gap-1 rounded-full bg-teal-600 text-white px-2 py-0.5 text-[10px] font-medium"><Star className="h-2.5 w-2.5" />Padrão</span> : inUse ? <span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px] font-medium">Em uso</span> : <span className="text-[10px] text-slate-400">Sem uso</span>}
                </div>
                {!isDef && (
                  <div className="flex gap-1.5">
                    <button type="button" disabled={busy} onClick={() => onAction("php-default", { version: ver })} className="flex-1 rounded-lg border border-slate-200 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Padrão</button>
                    <button type="button" disabled={busy || inUse} onClick={async () => { if (await confirm({ title: `Remover PHP ${ver}?`, message: "Esta versão do PHP-FPM será removida permanentemente do servidor (leva cerca de 15–25s).", confirmLabel: "Remover PHP", tone: "danger" })) onAction("php-delete", { version: ver }); }} title={inUse ? "Em uso por site ativo" : `Remover PHP ${ver}`} className="rounded-lg border border-rose-200 text-rose-600 px-2 py-1 hover:bg-rose-50 disabled:opacity-40"><Trash2 className="h-3 w-3" /></button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {data.services.map((svc) => (
          <div key={svc.id} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div><p className="font-semibold text-slate-900 text-sm">{svc.label}</p><p className="text-xs text-slate-500 mt-0.5">{svc.description}</p></div>
              {svc.active ? <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> : <XCircle className="h-4 w-4 text-rose-600 shrink-0" />}
            </div>
            <button type="button" disabled={busy} onClick={() => onAction("restart-service", { unit: svc.unit })} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RotateCw className="h-3 w-3" />Reiniciar {svc.label}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
