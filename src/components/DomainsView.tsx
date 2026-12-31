"use client";

import { AlertTriangle, ArrowRight, ArrowUpDown, ChevronDown, ChevronRight, Globe, LayoutGrid, List, Lock, LogIn, Plus, Search, ShieldAlert, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/context";
import type { PanelRole } from "@/lib/auth";
import { computeQuotaAlerts } from "@/lib/panel/quota-alerts";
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
  const [onlyQuotaAlert, setOnlyQuotaAlert] = useState(false);
  const [showSystemDomains, setShowSystemDomains] = useState(false);
  const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const panelHost = (data.system.hostname || "").trim().toLowerCase();

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("mhost_domains_view_v1");
      if (saved === "list" || saved === "cards") setViewMode(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  function changeViewMode(next: "cards" | "list") {
    setViewMode(next);
    try {
      window.localStorage.setItem("mhost_domains_view_v1", next);
    } catch {
      // ignore
    }
  }

  function toggleGroupExpand(key: string) {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const quotaAlertMap = new Map(computeQuotaAlerts(data, 80).map((a) => [a.client.username, a]));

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

  const quotaAlertDomainsCount = visiblePool.filter((s) => quotaAlertMap.has(s.owner)).length;

  const activeQuery = (localSearch || searchQuery).toLowerCase().trim();

  // Group subdomains under their parent domain when owned by the same user
  const allByOwner = new Map<string, DomainItem[]>();
  for (const s of visiblePool) {
    const arr = allByOwner.get(s.owner) || [];
    arr.push(s);
    allByOwner.set(s.owner, arr);
  }

  interface DomainGroup {
    parent: DomainItem;
    subs: DomainItem[];
  }

  const allGroups: DomainGroup[] = [];
  for (const [, ownerSites] of allByOwner) {
    const sorted = [...ownerSites].sort((a, b) => a.domain.length - b.domain.length || a.domain.localeCompare(b.domain));
    const groupMap = new Map<string, DomainGroup>();
    for (const s of sorted) {
      const domLower = s.domain.toLowerCase();
      let parentKey = "";
      for (const existingKey of groupMap.keys()) {
        if (domLower.endsWith(`.${existingKey}`)) {
          if (!parentKey || existingKey.length < parentKey.length) parentKey = existingKey;
        }
      }
      if (parentKey) {
        groupMap.get(parentKey)!.subs.push(s);
      } else {
        groupMap.set(domLower, { parent: s, subs: [] });
      }
    }
    for (const grp of groupMap.values()) {
      grp.subs.sort((a, b) => a.domain.localeCompare(b.domain));
      allGroups.push(grp);
    }
  }

  const filteredGroups = allGroups
    .filter((grp) => {
      const s = grp.parent;
      if (onlyQuotaAlert && !quotaAlertMap.has(s.owner)) return false;
      if (activeClientFilter && s.owner !== activeClientFilter) return false;
      if (resellerFilter) {
        const cl = clientMap.get(s.owner);
        if (s.owner !== resellerFilter && cl?.resellerOwner !== resellerFilter) return false;
      }
      if (!activeQuery) return true;
      const pkgName = (clientMap.get(s.owner)?.packageName || "").toLowerCase();
      if (s.domain.toLowerCase().includes(activeQuery) || s.owner.toLowerCase().includes(activeQuery) || pkgName.includes(activeQuery)) {
        return true;
      }
      return grp.subs.some((sub) => sub.domain.toLowerCase().includes(activeQuery));
    })
    .sort((a, b) => {
      if (onlyQuotaAlert) {
        const diff = (quotaAlertMap.get(b.parent.owner)?.maxPct || 0) - (quotaAlertMap.get(a.parent.owner)?.maxPct || 0);
        if (diff !== 0) return diff;
      }
      return a.parent.domain.localeCompare(b.parent.domain);
    });

  const filtered = filteredGroups.flatMap((g) => [g.parent, ...g.subs]);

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
          {quotaAlertDomainsCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyQuotaAlert((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold transition-colors ${
                onlyQuotaAlert
                  ? "border-amber-600 bg-amber-600 text-white"
                  : "border-amber-300 bg-amber-50 text-amber-700 hover:border-amber-500"
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Perto / Acima do plano ({quotaAlertDomainsCount})
            </button>
          )}
          <span className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-teal-700">
            {filtered.length} / {visiblePool.length} domínios
          </span>
          {(onlyQuotaAlert || localSearch || resellerFilter || localClientFilter || clientFilter) && (
            <button
              type="button"
              onClick={() => { setOnlyQuotaAlert(false); setLocalSearch(""); setResellerFilter(""); setLocalClientFilter(""); onClearFilter(); }}
              className="text-teal-600 font-semibold hover:underline"
            >
              Limpar filtros
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isClient && effectiveRole === "admin" && systemSitesCount > 0 && (
            <label className="inline-flex items-center gap-1.5 text-slate-500 cursor-pointer">
              <input type="checkbox" checked={showSystemDomains} onChange={(e) => setShowSystemDomains(e.target.checked)} className="accent-teal-600" />
              Mostrar domínios do painel ({systemSitesCount})
            </label>
          )}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => changeViewMode("cards")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                viewMode === "cards" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />Cards
            </button>
            <button
              type="button"
              onClick={() => changeViewMode("list")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                viewMode === "list" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List className="h-3.5 w-3.5" />Lista
            </button>
          </div>
        </div>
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

      <div className={viewMode === "cards" ? "grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch" : "space-y-2.5"}>
        {filteredGroups.map((grp) => {
          const site = grp.parent;
          const c = clientMap.get(site.owner);
          const alert = quotaAlertMap.get(site.owner);
          const grpKey = `${site.owner}-${site.domain}`;
          const matchedSub = Boolean(activeQuery && grp.subs.some((s) => s.domain.toLowerCase().includes(activeQuery)));
          const isExpanded = matchedSub || Boolean(expandedGroups[grpKey]);
          const fmtMb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1).replace(".", ",")} GB` : `${Math.round(mb)} MB`);
          const diskUsed = c?.diskUsedMb ?? 0;
          const diskQuota = c?.diskQuotaMb && c.diskQuotaMb !== "unlimited" ? Number(c.diskQuotaMb) || 0 : 0;
          const diskPct = diskQuota > 0 ? Math.round((diskUsed / diskQuota) * 100) : Math.min(100, diskUsed > 0 ? 15 : 0);
          const diskBarCls = diskQuota > 0 && diskPct >= 100 ? "bg-rose-500" : diskQuota > 0 && diskPct >= 80 ? "bg-amber-500" : "bg-teal-500";
          const totalMails = site.mailCount + grp.subs.reduce((acc, s) => acc + s.mailCount, 0);
          const canPlan = !isClient && !(effectiveRole === "reseller" && site.owner === data.hostingUser);
          const canImp = Boolean(onImpersonate && !isClient && site.owner !== data.hostingUser);
          const canDel = site.domain.toLowerCase() !== panelHost && (!isClient || site.domain.toLowerCase() !== panelHost);
          const cardStatus = alert ? (alert.isCritical ? "over" : "warn") : "ok";

          return (
            <div
              key={grpKey}
              data-domain-card={viewMode === "cards" ? "true" : undefined}
              data-card-status={viewMode === "cards" ? cardStatus : undefined}
              className={`rounded-2xl bg-white border border-slate-200 hover:border-teal-500 shadow-sm transition-colors overflow-hidden ${
                viewMode === "cards" ? "flex flex-col justify-between" : ""
              }`}
            >
              <div
                onClick={() => onOpenDomain(site)}
                className={`cursor-pointer ${
                  viewMode === "cards"
                    ? "p-4 sm:p-5 flex-1 flex flex-col gap-3"
                    : "px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
                }`}
              >
                <div className={`flex items-center gap-3 min-w-0 ${viewMode === "list" ? "flex-1 min-w-[240px]" : ""}`}>
                  <span className="h-9 w-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                    <Globe className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="font-bold text-sm text-slate-900 truncate">{site.domain}</h3>
                        {viewMode === "list" && grp.subs.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); toggleGroupExpand(grpKey); }}
                            className="inline-flex items-center gap-0.5 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 shrink-0"
                          >
                            {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                            {grp.subs.length} sub
                          </button>
                        )}
                      </div>
                      {site.ssl ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                          <Lock className="h-3 w-3" />SSL
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 shrink-0">
                          <ShieldAlert className="h-3 w-3" />Sem SSL
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <strong className="font-mono text-slate-800">{site.owner}</strong>
                      {c?.packageName && (
                        <>
                          <span>·</span>
                          <strong className="font-mono text-teal-600">{c.packageName}</strong>
                        </>
                      )}
                      {c?.resellerOwner && (
                        <>
                          <span>·</span>
                          <span className="text-indigo-600 font-medium">{c.resellerOwner}</span>
                        </>
                      )}
                      {site.suspended && (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">{t("common.suspended")}</span>
                      )}
                      {alert && (() => {
                        const top = alert.metrics[0];
                        const shortLabel =
                          top?.key === "mails" ? "E-mails" : top?.key === "disk" ? "Disco" : top?.key === "domains" ? "Domínios" : top?.key === "dbs" ? "Bancos" : "Plano";
                        return (
                          <span
                            title={top ? `${top.label}: ${top.usedLabel} / ${top.limitLabel} (${top.pct}%)` : undefined}
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              alert.isCritical ? "border-rose-200 bg-rose-50 text-rose-700" : "border-amber-200 bg-amber-50 text-amber-700"
                            }`}
                          >
                            ⚠ {shortLabel} {alert.maxPct}%
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <div className={viewMode === "cards" ? "space-y-2 pt-2 border-t border-slate-100" : "flex flex-wrap items-center gap-4 min-w-[240px]"}>
                  <div className="min-w-[140px] flex-1">
                    <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                      <span>Disco</span>
                      <span className="font-mono">{fmtMb(diskUsed)} / {diskQuota > 0 ? fmtMb(diskQuota) : "Ilimitado"}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div className={`h-full rounded-full ${diskBarCls}`} style={{ width: `${Math.min(100, diskPct)}%` }} />
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 whitespace-nowrap">
                    PHP <strong className="text-slate-900">{site.phpVersion}</strong> · <strong className="text-slate-900">{totalMails}</strong> e-mails · <strong className="text-slate-900">{site.dbCount}</strong> DBs
                  </div>
                </div>

                {viewMode === "cards" && grp.subs.length > 0 && (
                  <div className="space-y-1.5 pt-2.5 border-t border-dashed border-slate-200">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Subdomínios ({grp.subs.length})
                    </div>
                    {grp.subs.map((sub) => {
                      const hl = Boolean(activeQuery && sub.domain.toLowerCase().includes(activeQuery));
                      return (
                        <div
                          key={`${sub.owner}-${sub.domain}`}
                          onClick={(e) => { e.stopPropagation(); onOpenDomain(sub); }}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                            hl
                              ? "border-teal-400 bg-teal-50 text-teal-800"
                              : "border-slate-200 bg-slate-50 text-slate-800 hover:border-teal-500"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0 font-mono text-[11.5px] font-semibold">
                            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${sub.ssl ? "bg-emerald-500" : "bg-amber-500"}`} />
                            <span className="truncate">{sub.domain}</span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10.5px] text-slate-500 font-mono">PHP {sub.phpVersion} →</span>
                            {sub.domain.toLowerCase() !== panelHost && (
                              <button
                                type="button"
                                disabled={busy}
                                title="Apagar subdomínio"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDomain("");
                                  setDeleteSite(sub);
                                }}
                                className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className={`flex items-center justify-between gap-2 ${viewMode === "cards" ? "pt-3 border-t border-slate-100 mt-auto" : ""}`}>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onOpenDomain(site); }}
                    className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {t("domains.manage")}<ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <div className="flex items-center gap-1.5">
                    {canPlan && (
                      <button
                        type="button"
                        disabled={busy}
                        title="Alterar plano"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPlanTarget({
                            username: site.owner,
                            domain: site.domain,
                            currentPlan: c?.packageName || "default",
                            domainCount: c?.webDomains ?? 1,
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-teal-500 disabled:opacity-50"
                      >
                        <ArrowUpDown className="h-3 w-3" />Plano
                      </button>
                    )}
                    {canImp && (
                      <button
                        type="button"
                        disabled={busy}
                        title="Acessar como cliente"
                        onClick={(e) => {
                          e.stopPropagation();
                          onImpersonate?.(site.owner);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-teal-500 disabled:opacity-50"
                      >
                        <LogIn className="h-3 w-3" />
                      </button>
                    )}
                    {canDel && (
                      <button
                        type="button"
                        disabled={busy}
                        title={t("common.delete")}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDomain("");
                          setDeleteSite(site);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-500 hover:border-rose-300 hover:text-rose-600 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {viewMode === "list" && isExpanded && grp.subs.length > 0 && (
                <div className="border-t border-slate-100 bg-slate-50 px-4 py-2 pl-10 space-y-1.5">
                  {grp.subs.map((sub) => {
                    const hl = Boolean(activeQuery && sub.domain.toLowerCase().includes(activeQuery));
                    return (
                      <div
                        key={`${sub.owner}-${sub.domain}`}
                        onClick={() => onOpenDomain(sub)}
                        className={`cursor-pointer flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                          hl ? "border-teal-400 bg-teal-50" : "border-transparent hover:border-slate-200 hover:bg-white"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-slate-400">↳</span>
                          <span className="font-mono font-semibold text-slate-800 truncate">{sub.domain}</span>
                          {sub.ssl && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              <Lock className="h-2.5 w-2.5" />SSL
                            </span>
                          )}
                          <span className="text-[11px] text-slate-500">PHP {sub.phpVersion}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-teal-600">{t("domains.manage")} →</span>
                          {sub.domain.toLowerCase() !== panelHost && (
                            <button
                              type="button"
                              disabled={busy}
                              title="Apagar subdomínio"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDomain("");
                                setDeleteSite(sub);
                              }}
                              className="rounded p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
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
