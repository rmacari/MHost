"use client";

import { ArrowRight, ArrowUpDown, Globe, Lock, LogIn, Plus, Search, ShieldAlert, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/context";
import type { PanelRole } from "@/lib/auth";
import type { DomainItem, HostingOverview } from "@/lib/panel/types";
import { ChangePlanModal } from "./ChangePlanModal";
import { QuickClientModal, QuickPlanModal } from "./QuickModals";

interface Props {
  data: HostingOverview;
  effectiveRole: PanelRole;
  clientFilter: string;
  searchQuery: string;
  onClearFilter: () => void;
  onOpenDomain: (item: DomainItem) => void;
  onImpersonate?: (username: string) => Promise<void>;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  onActionResult?: (action: string, payload: Record<string, string>) => Promise<Record<string, unknown>>;
  busy: boolean;
}

export function DomainsView({
  data,
  effectiveRole,
  clientFilter,
  searchQuery,
  onClearFilter,
  onOpenDomain,
  onImpersonate,
  onAction,
  onActionResult,
  busy,
}: Props) {
  const { t } = useI18n();
  const isClient = effectiveRole === "client";
  const [domain, setDomain] = useState("");
  const [owner, setOwner] = useState(clientFilter || data.hostingUser || "mhostadmin");
  const isResellerSelf = effectiveRole === "reseller" && owner === data.hostingUser;
  const needsPackage = !isClient && !isResellerSelf;
  const [packageName, setPackageName] = useState(
    data.packages.find((p) => p.isDefault)?.name || data.packages.find((p) => p.name !== "system")?.name || data.packages[0]?.name || ""
  );
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [deleteSite, setDeleteSite] = useState<DomainItem | null>(null);
  const [planTarget, setPlanTarget] = useState<{ username: string; domain: string; currentPlan: string; domainCount: number } | null>(null);
  const [confirmDomain, setConfirmDomain] = useState("");
  const [verifyInfo, setVerifyInfo] = useState<{ domain: string; verifyHost: string; verifyValue: string; serverIp: string } | null>(null);
  const [resellerFilter, setResellerFilter] = useState("");
  const [localClientFilter, setLocalClientFilter] = useState("");
  const [localSearch, setLocalSearch] = useState("");
  const [showSystemDomains, setShowSystemDomains] = useState(false);
  const panelHost = (data.system.hostname || "").trim().toLowerCase();

  const clientMap = new Map(data.clients.map((c) => [c.username, c]));
  const resellers = data.clients.filter((c) => c.role === "reseller");
  const isSystemSite = (s: DomainItem) => s.owner === "mhostadmin" || s.owner === "admin";
  const systemSitesCount = data.sites.filter(isSystemSite).length;
  const activeClientFilter = clientFilter || localClientFilter;

  const filterableClients = data.clients.filter((c) => {
    if (!showSystemDomains && (c.username === "mhostadmin" || c.username === "admin")) return false;
    if (resellerFilter) return c.resellerOwner === resellerFilter || c.username === resellerFilter;
    return true;
  });

  const visiblePool = data.sites.filter((s) => {
    if (!isClient && !showSystemDomains && !activeClientFilter && isSystemSite(s)) return false;
    return true;
  });

  const filtered = visiblePool.filter((s) => {
    if (activeClientFilter && s.owner !== activeClientFilter) return false;
    if (resellerFilter) {
      const cl = clientMap.get(s.owner);
      if (s.owner !== resellerFilter && cl?.resellerOwner !== resellerFilter) return false;
    }
    const q = (localSearch || searchQuery).toLowerCase().trim();
    if (!q) return true;
    const pkgName = (clientMap.get(s.owner)?.packageName || "").toLowerCase();
    return s.domain.toLowerCase().includes(q) || s.owner.toLowerCase().includes(q) || pkgName.includes(q);
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!domain.trim()) return;
    if (needsPackage && !packageName) return;
    setVerifyInfo(null);
    const cleanDom = domain.trim().toLowerCase();
    const res = onActionResult
      ? await onActionResult("create-site", {
          owner: isClient ? (data.hostingUser || owner) : owner,
          packageName: needsPackage ? packageName : "",
          domain: cleanDom,
          phpVersion: data.system.defaultPhp || "8.3",
        })
      : (await onAction("create-site", {
          owner: isClient ? (data.hostingUser || owner) : owner,
          packageName: needsPackage ? packageName : "",
          domain: cleanDom,
          phpVersion: data.system.defaultPhp || "8.3",
        }), undefined);
    if (res && res.verificationRequired) {
      setVerifyInfo({
        domain: cleanDom,
        verifyHost: String(res.verifyHost || `_mhost-verify.${cleanDom}`),
        verifyValue: String(res.verifyValue || ""),
        serverIp: String(res.serverIp || ""),
      });
      return;
    }
    if (!res || res.ok) setDomain("");
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6">
        <h2 className="text-base font-semibold text-slate-900">{isClient ? t("domains.addTitleClient") : t("domains.addTitleAdmin")}</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          {isClient
            ? `Adicione um domínio dentro das cotas do seu plano atual (PHP padrão: PHP ${data.system.defaultPhp}).`
            : `Vincule o domínio a um cliente e plano (usa automaticamente o PHP padrão do servidor: PHP ${data.system.defaultPhp}).`}
        </p>
        <div className={`mt-4 grid grid-cols-1 gap-3 text-xs items-end ${isClient ? "sm:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4"}`}>
          {!isClient && (
            <label className="block space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Cliente dono</span>
                <button type="button" onClick={() => setClientModalOpen(true)} className="text-[11px] font-semibold text-teal-600 hover:underline">+ Novo</button>
              </div>
              <select
                value={owner}
                onChange={(e) => {
                  if (e.target.value === "__new_client__") { setClientModalOpen(true); return; }
                  setOwner(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
              >
                {data.clients.map((c) => <option key={c.username} value={c.username}>{c.username}</option>)}
                <option value="__new_client__">+ Criar novo cliente...</option>
              </select>
            </label>
          )}

          {needsPackage && (
            <label className="block space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Plano de hospedagem *</span>
                <button type="button" onClick={() => setPlanModalOpen(true)} className="text-[11px] font-semibold text-teal-600 hover:underline">+ Novo</button>
              </div>
              <select
                required
                value={packageName}
                onChange={(e) => {
                  if (e.target.value === "__new_plan__") { setPlanModalOpen(true); return; }
                  setPackageName(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
              >
                <option value="">{data.packages.length === 0 ? "Crie seu primeiro plano (+ Novo)" : "Selecione um plano..."}</option>
                {data.packages.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({p.diskQuotaMb === "unlimited" ? "Ilimitado" : `${Math.round(Number(p.diskQuotaMb) / 1024) || p.diskQuotaMb} GB`})
                  </option>
                ))}
                <option value="__new_plan__">+ Criar novo plano...</option>
              </select>
            </label>
          )}

          <label className={`block space-y-1 ${isClient ? "sm:col-span-2" : ""}`}>
            <span className="text-slate-500 font-medium">Domínio *</span>
            <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="meudominio.com.br" required className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600" />
          </label>

          <button type="submit" disabled={busy || (needsPackage && !packageName)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2 text-sm font-medium h-[38px] disabled:opacity-50">
            <Plus className="h-4 w-4" />{isClient ? t("domains.addBtnClient") : t("domains.addBtnAdmin")}
          </button>
        </div>
      </form>

      {verifyInfo && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-5 space-y-4 text-xs text-amber-950">
          <div className="flex items-center justify-between gap-2">
            <div>
              <strong className="text-sm block">Verificação de posse obrigatória para {verifyInfo.domain}</strong>
              <p className="text-[11px] text-amber-900 mt-0.5">
                Este domínio já existe no DNS público. Para impedir sequestro de domínios de terceiros, comprove posse usando <strong>1 das 3 opções abaixo</strong> e clique em adicionar novamente:
              </p>
            </div>
            <button type="button" onClick={() => setVerifyInfo(null)} className="text-[11px] font-semibold underline text-amber-800 shrink-0">Fechar</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl bg-white border border-amber-200 p-3.5 space-y-2">
              <div className="font-semibold text-slate-900">Opção 1 · Registro TXT (Zero downtime)</div>
              <div className="rounded-lg bg-slate-900 text-slate-100 p-2.5 font-mono text-[11px] space-y-1 break-all">
                <div><span className="text-slate-400">Tipo:</span> TXT</div>
                <div><span className="text-slate-400">Nome:</span> {verifyInfo.verifyHost}</div>
                <div><span className="text-slate-400">Valor:</span> {verifyInfo.verifyValue}</div>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(`${verifyInfo.verifyHost} TXT ${verifyInfo.verifyValue}`)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Copiar registro TXT
              </button>
            </div>

            <div className="rounded-xl bg-white border border-amber-200 p-3.5 space-y-2 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="font-semibold text-slate-900">Opção 2 · Registro A (DNS)</div>
                <p className="text-[11px] text-slate-600">Aponte o registro <strong>A</strong> de <code className="font-mono">{verifyInfo.domain}</code> diretamente para o IP deste servidor:</p>
                <div className="rounded-lg bg-slate-900 text-teal-300 p-2.5 font-mono text-xs text-center font-semibold">
                  {verifyInfo.serverIp || "IP do servidor"}
                </div>
              </div>
              {verifyInfo.serverIp && (
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(verifyInfo.serverIp)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Copiar IP do servidor
                </button>
              )}
            </div>

            <div className="rounded-xl bg-white border border-amber-200 p-3.5 space-y-2 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="font-semibold text-slate-900">Opção 3 · Conta Cloudflare</div>
                <p className="text-[11px] text-slate-600">
                  Conecte seu API Token da Cloudflare na aba <strong>DNS & Zonas</strong>. Se a zona existir na sua conta Cloudflare, a posse é validada automaticamente em 1 segundo!
                </p>
              </div>
              <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 text-center">
                Validação automática via Cloudflare
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Buscar domínio, cliente ou plano..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-8 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-teal-500"
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => setLocalSearch("")}
                title="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {!isClient && effectiveRole === "admin" && resellers.length > 0 && (
            <select
              value={resellerFilter}
              onChange={(e) => { setResellerFilter(e.target.value); setLocalClientFilter(""); }}
              className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 font-semibold text-slate-700"
            >
              <option value="">Revenda: Todas</option>
              {resellers.map((r) => (
                <option key={r.username} value={r.username}>Revenda: {r.username}</option>
              ))}
            </select>
          )}
          {!isClient && (
            <select
              value={activeClientFilter}
              onChange={(e) => {
                if (clientFilter) onClearFilter();
                setLocalClientFilter(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700"
            >
              <option value="">Cliente: Todos ({filterableClients.length})</option>
              {filterableClients.map((c) => (
                <option key={c.username} value={c.username}>Cliente: {c.username}</option>
              ))}
            </select>
          )}
          <span className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-teal-700">
            {filtered.length} / {visiblePool.length} domínios
          </span>
          {(localSearch || resellerFilter || localClientFilter || clientFilter) && (
            <button
              type="button"
              onClick={() => { setLocalSearch(""); setResellerFilter(""); setLocalClientFilter(""); onClearFilter(); }}
              className="text-teal-600 font-semibold hover:underline"
            >
              Limpar filtros
            </button>
          )}
        </div>
        {!isClient && effectiveRole === "admin" && systemSitesCount > 0 && (
          <label className="inline-flex items-center gap-1.5 text-slate-500 cursor-pointer">
            <input type="checkbox" checked={showSystemDomains} onChange={(e) => setShowSystemDomains(e.target.checked)} className="accent-teal-600" />
            Mostrar domínios do painel ({systemSitesCount})
          </label>
        )}
      </div>

      {clientFilter && (
        <div className="flex items-center justify-between rounded-xl bg-teal-50 border border-teal-200/80 px-4 py-2.5 text-sm text-teal-800">
          <span>Filtrando assinaturas do cliente <strong>{clientFilter}</strong></span>
          <button type="button" onClick={onClearFilter} className="text-xs font-medium underline">Mostrar todos</button>
        </div>
      )}

      {filtered.length === 0 && (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">Nenhum domínio encontrado{searchQuery ? ` para "${searchQuery}"` : ""}.</p>
          {(searchQuery || clientFilter) && <button type="button" onClick={onClearFilter} className="text-xs font-medium text-teal-600 hover:underline">Limpar filtros</button>}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((site) => (
          <div key={`${site.owner}-${site.domain}`} onClick={() => onOpenDomain(site)} className="cursor-pointer rounded-2xl bg-white border border-slate-200/80 hover:border-teal-500 shadow-sm p-5 space-y-4 transition-colors">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <span className="h-10 w-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0"><Globe className="h-5 w-5" /></span>
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-900 truncate">{site.domain}</h3>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                    {(() => {
                      const c = clientMap.get(site.owner);
                      return (
                        <>
                          {c?.resellerOwner && (
                            <span className="rounded-full bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 text-[10px] font-semibold text-indigo-700">
                              Rev: {c.resellerOwner}
                            </span>
                          )}
                          <span className="truncate">
                            Cliente: <strong className="text-slate-700">{site.owner}</strong>
                            {c?.packageName ? <> · Plano: <strong className="text-slate-700">{c.packageName}</strong></> : null}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
              {site.ssl ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 shrink-0"><Lock className="h-3 w-3" />SSL</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 shrink-0"><ShieldAlert className="h-3 w-3" />Sem SSL</span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 p-2"><div className="text-slate-500">PHP</div><div className="font-semibold text-slate-900 mt-0.5">{site.phpVersion}</div></div>
              <div className="rounded-xl bg-slate-50 p-2"><div className="text-slate-500">E-mails</div><div className="font-semibold text-slate-900 mt-0.5">{site.mailCount}</div></div>
              <div className="rounded-xl bg-slate-50 p-2"><div className="text-slate-500">Bancos</div><div className="font-semibold text-slate-900 mt-0.5">{site.dbCount}</div></div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 space-y-2 text-xs font-medium">
              <div className="flex items-center justify-between">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${site.suspended ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
                  {site.suspended ? t("common.suspended") : t("common.active")}
                </span>
                <span className="inline-flex items-center gap-1 text-teal-600 font-semibold">{t("domains.manage")}<ArrowRight className="h-3.5 w-3.5" /></span>
              </div>
              {(!isClient || site.domain.toLowerCase() !== panelHost) && (
                <div className="grid grid-cols-3 gap-1.5">
                  {!isClient && !(effectiveRole === "reseller" && site.owner === data.hostingUser) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        const c = clientMap.get(site.owner);
                        setPlanTarget({
                          username: site.owner,
                          domain: site.domain,
                          currentPlan: c?.packageName || "default",
                          domainCount: c?.webDomains ?? 1,
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      <ArrowUpDown className="h-3 w-3" />Plano
                    </button>
                  )}
                  {onImpersonate && !isClient && site.owner !== data.hostingUser && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onImpersonate(site.owner);
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-50"
                    >
                      <LogIn className="h-3 w-3" />Acessar
                    </button>
                  )}
                  {site.domain.toLowerCase() !== panelHost && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDomain("");
                        setDeleteSite(site);
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />{t("common.delete")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {planTarget && (
        <ChangePlanModal
          open
          username={planTarget.username}
          domainLabel={planTarget.domain}
          domainCount={planTarget.domainCount}
          currentPlan={planTarget.currentPlan}
          packages={data.packages}
          busy={busy}
          onClose={() => setPlanTarget(null)}
          onApply={async (pkg) => {
            await onAction("change-plan", { username: planTarget.username, packageName: pkg });
          }}
        />
      )}

      {deleteSite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setDeleteSite(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-rose-200 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-rose-700">Apagar domínio {deleteSite.domain}?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Esta ação remove permanentemente o site <strong>{deleteSite.domain}</strong> (cliente <strong>{deleteSite.owner}</strong>), seus arquivos web, zona DNS local e caixas de e-mail vinculadas.
            </p>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-500">Digite <strong className="font-mono text-slate-900">{deleteSite.domain}</strong> para confirmar:</span>
              <input
                value={confirmDomain}
                onChange={(e) => setConfirmDomain(e.target.value)}
                placeholder={deleteSite.domain}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-rose-500"
              />
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => setDeleteSite(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || confirmDomain.trim() !== deleteSite.domain}
                onClick={async () => {
                  const target = deleteSite;
                  setDeleteSite(null);
                  await onAction("delete-domain", { owner: target.owner, domain: target.domain });
                }}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-40"
              >
                Apagar permanentemente
              </button>
            </div>
          </div>
        </div>
      )}

      {clientModalOpen && (
        <QuickClientModal
          open={clientModalOpen}
          packages={data.packages}
          busy={busy}
          onClose={() => setClientModalOpen(false)}
          onOpenNewPlan={() => setPlanModalOpen(true)}
          onSave={(payload) => onAction("create-client", payload)}
          onCreated={(u) => setOwner(u)}
        />
      )}

      {planModalOpen && (
        <QuickPlanModal
          open={planModalOpen}
          busy={busy}
          onClose={() => setPlanModalOpen(false)}
          onSave={(payload) => onAction("pkg-save", payload)}
          onCreated={(p) => setPackageName(p)}
        />
      )}
    </div>
  );
}
