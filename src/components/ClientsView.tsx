"use client";

import { ArrowUpDown, Globe, HardDrive, LogIn, PauseCircle, PlayCircle, Plus, Trash2, UserCheck, Users } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/context";
import type { PanelRole } from "@/lib/auth";
import type { HostingOverview } from "@/lib/panel/types";
import { ChangePlanModal } from "./ChangePlanModal";
import { QuickPlanModal } from "./QuickModals";

interface Props {
  data: HostingOverview;
  effectiveRole: PanelRole;
  effectiveUser?: string;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  onSelectClient: (username: string) => void;
  onImpersonate: (username: string) => Promise<void>;
  busy: boolean;
}

export function ClientsView({ data, effectiveRole, effectiveUser = "", onAction, onSelectClient, onImpersonate, busy }: Props) {
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [initialDomain, setInitialDomain] = useState("");
  const [accountRole, setAccountRole] = useState<"client" | "reseller">("client");
  const [resellerOwner, setResellerOwner] = useState("");
  const defaultPkgName = data.packages.find((p) => p.isDefault)?.name || data.packages[0]?.name || "";
  const [packageName, setPackageName] = useState(defaultPkgName);
  const effectivePkg = packageName && data.packages.some((p) => p.name === packageName) ? packageName : defaultPkgName;
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [changePlanClient, setChangePlanClient] = useState<{ username: string; currentPlan: string; domainCount: number } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ username: string; role: string; webDomains: number; databases: number } | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "resellers" | "direct">("all");
  const [filterReseller, setFilterReseller] = useState("");
  const [showSystemAccount, setShowSystemAccount] = useState(false);

  const resellers = data.clients.filter((c) => c.role === "reseller");
  const isSysAcct = (u: string) => u === "mhostadmin" || u === "admin";
  const baseClients = effectiveRole === "reseller"
    ? data.clients.filter((c) => c.username !== effectiveUser)
    : data.clients.filter((c) => showSystemAccount || !isSysAcct(c.username));

  const visibleClients = effectiveRole === "admin"
    ? baseClients.filter((c) => {
        if (filterReseller) return c.resellerOwner === filterReseller;
        if (filterMode === "resellers") return c.role === "reseller";
        if (filterMode === "direct") return c.role !== "reseller" && !c.resellerOwner;
        return true;
      })
    : baseClients;

  const directCount = data.clients.filter((c) => !isSysAcct(c.username) && c.role !== "reseller" && !c.resellerOwner).length;
  const nonSysTotal = data.clients.filter((c) => !isSysAcct(c.username)).length;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !email.trim() || !password || !effectivePkg) return;
    await onAction("create-client", {
      username: username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      password,
      packageName: effectivePkg,
      initialDomain: initialDomain.trim().toLowerCase(),
      role: effectiveRole === "admin" ? accountRole : "client",
      resellerOwner: effectiveRole === "admin" && accountRole === "client" ? resellerOwner : "",
    });
    setUsername("");
    setEmail("");
    setPassword("");
    setInitialDomain("");
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6"
      >
        <h2 className="text-base font-semibold text-slate-900">
          {effectiveRole === "reseller" ? "Novo cliente" : "Novo cliente / conta de revenda"}
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Cada cliente recebe um ambiente isolado com seus próprios domínios, e-mails, bancos e cota.
        </p>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-6 gap-3 text-xs items-end">
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Usuário da conta</span><input name="new-client-user" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="ex: empresa1" required className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">E-mail de contato</span><input name="new-client-email" autoComplete="off" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contato@cliente.com.br" required className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Senha da conta</span><input name="new-client-pass" autoComplete="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha forte" required className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600" /></label>
          {effectiveRole === "admin" ? (
            <label className="block space-y-1">
              <span className="text-slate-500 font-medium">Perfil de acesso</span>
              <select value={accountRole} onChange={(e) => setAccountRole(e.target.value as "client" | "reseller")} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white">
                <option value="client">Cliente</option>
                <option value="reseller">Revenda (Sub-root)</option>
              </select>
            </label>
          ) : (
            <label className="block space-y-1">
              <span className="text-slate-500 font-medium">Domínio inicial (opcional)</span>
              <input name="new-client-dom" autoComplete="off" value={initialDomain} onChange={(e) => setInitialDomain(e.target.value)} placeholder="cliente.com.br" className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-mono outline-none focus:border-teal-600" />
            </label>
          )}
          <label className="block space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Plano de hospedagem</span>
              <button type="button" onClick={() => setPlanModalOpen(true)} className="text-[11px] font-semibold text-teal-600 hover:underline">+ Novo</button>
            </div>
            <select
              value={effectivePkg}
              required
              onChange={(e) => {
                if (e.target.value === "__new_plan__") { setPlanModalOpen(true); return; }
                setPackageName(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
            >
              {data.packages.length === 0 && <option value="">Crie um plano (+ Novo)</option>}
              {data.packages.map((pkg) => (<option key={pkg.name} value={pkg.name}>{pkg.name}</option>))}
              <option value="__new_plan__">+ Criar novo plano...</option>
            </select>
          </label>
          <button type="submit" disabled={busy || !effectivePkg} className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-sm font-medium h-[38px] disabled:opacity-50"><Plus className="h-4 w-4" />{accountRole === "reseller" && effectiveRole === "admin" ? "Criar revenda" : "Criar cliente"}</button>
        </div>
        {effectiveRole === "admin" && accountRole === "client" && resellers.length > 0 && (
          <div className="mt-3 max-w-xs text-xs">
            <label className="block space-y-1">
              <span className="text-slate-500 font-medium">Vincular à revenda (opcional)</span>
              <select value={resellerOwner} onChange={(e) => setResellerOwner(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-1.5 bg-white">
                <option value="">Cliente direto do Admin</option>
                {resellers.map((r) => <option key={r.username} value={r.username}>Revenda: {r.username}</option>)}
              </select>
            </label>
          </div>
        )}
      </form>

      {effectiveRole === "admin" && (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="inline-flex flex-wrap rounded-xl bg-slate-50 border border-slate-200 p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => { setFilterMode("all"); setFilterReseller(""); }}
              className={`rounded-lg px-3 py-1.5 font-semibold ${!filterReseller && filterMode === "all" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}
            >
              Todos ({nonSysTotal})
            </button>
            <button
              type="button"
              onClick={() => { setFilterMode("resellers"); setFilterReseller(""); }}
              className={`rounded-lg px-3 py-1.5 font-semibold ${!filterReseller && filterMode === "resellers" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}
            >
              Somente Revendas ({resellers.length})
            </button>
            <button
              type="button"
              onClick={() => { setFilterMode("direct"); setFilterReseller(""); }}
              className={`rounded-lg px-3 py-1.5 font-semibold ${!filterReseller && filterMode === "direct" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}
            >
              Clientes diretos ({directCount})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {resellers.length > 0 && (
              <select
                value={filterReseller}
                onChange={(e) => setFilterReseller(e.target.value)}
                className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 font-semibold text-slate-700"
              >
                <option value="">Filtrar por revenda: Todas</option>
                {resellers.map((r) => {
                  const cnt = data.clients.filter((c) => c.resellerOwner === r.username).length;
                  return (
                    <option key={r.username} value={r.username}>
                      Clientes de {r.username} ({cnt})
                    </option>
                  );
                })}
              </select>
            )}
            <label className="inline-flex items-center gap-1.5 text-slate-500 cursor-pointer">
              <input type="checkbox" checked={showSystemAccount} onChange={(e) => setShowSystemAccount(e.target.checked)} className="accent-teal-600" />
              Mostrar sistema (mhostadmin)
            </label>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {visibleClients.map((client) => {
          const isAdmin = client.username === "mhostadmin" || client.username === "admin";
          const isSelf = effectiveRole === "reseller" && client.username === data.hostingUser;
          const canMutate = !isAdmin && !isSelf;
          const pkg = data.packages.find((p) => p.name === client.packageName);
          const parseLim = (v?: string) => (!v || v === "unlimited" ? Number.POSITIVE_INFINITY : Number(v) || 0);
          const maxDom = parseLim(pkg?.webDomains);
          const maxDb = parseLim(pkg?.databases);
          const maxDisk = parseLim(pkg?.diskQuotaMb);
          const overDom = Number.isFinite(maxDom) && maxDom > 0 && client.webDomains > maxDom ? client.webDomains - maxDom : 0;
          const overDb = Number.isFinite(maxDb) && maxDb > 0 && client.databases > maxDb ? client.databases - maxDb : 0;
          const overDiskMb = Number.isFinite(maxDisk) && maxDisk > 0 && client.diskUsedMb > maxDisk ? client.diskUsedMb - maxDisk : 0;
          const isOverQuota = !isAdmin && (overDom > 0 || overDb > 0 || overDiskMb > 0);
          const fmtMb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);
          return (
            <div
              key={client.username}
              className={`rounded-2xl bg-white border shadow-sm p-5 flex flex-col justify-between gap-4 ${isOverQuota ? "border-rose-300" : "border-slate-200/80"}`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-10 w-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                      {isAdmin ? <UserCheck className="h-5 w-5" /> : <Users className="h-5 w-5" />}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-900 truncate flex items-center gap-1.5">
                        {client.username}
                        {client.role === "reseller" && (
                          <span className="rounded-full bg-indigo-50 text-indigo-700 px-2 py-0.5 text-[10px] font-semibold">Revenda</span>
                        )}
                      </h3>
                      <p className="text-xs text-slate-500 truncate">
                        Plano: {client.packageName}{client.resellerOwner ? ` · Revenda: ${client.resellerOwner}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        client.suspended
                          ? "bg-rose-50 text-rose-700"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {client.suspended ? t("common.suspended") : t("common.active")}
                    </span>
                    {isOverQuota && (
                      <span className="rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        ⚠ Cota excedida
                      </span>
                    )}
                  </div>
                </div>

                {effectiveRole === "admin" && !isAdmin && (
                  <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-1.5 text-[11px]">
                    <span className="text-slate-500 font-medium">Perfil da conta</span>
                    <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5 gap-0.5">
                      <button
                        type="button"
                        disabled={busy || client.role !== "reseller"}
                        onClick={() => onAction("set-account-role", { username: client.username, role: "client" })}
                        className={`rounded-md px-2.5 py-0.5 font-semibold transition-colors ${
                          client.role !== "reseller" ? "bg-white text-teal-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {t("roles.client")}
                      </button>
                      <button
                        type="button"
                        disabled={busy || client.role === "reseller"}
                        onClick={() => onAction("set-account-role", { username: client.username, role: "reseller" })}
                        className={`rounded-md px-2.5 py-0.5 font-semibold transition-colors ${
                          client.role === "reseller" ? "bg-white text-teal-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {t("roles.reseller")}
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <div className={`rounded-xl p-2.5 ${overDom > 0 ? "bg-rose-50 border border-rose-200" : "bg-slate-50"}`}>
                    <div className="text-slate-500">Domínios</div>
                    <div className={`font-semibold mt-0.5 ${overDom > 0 ? "text-rose-700" : "text-slate-900"}`}>
                      {client.webDomains}{overDom > 0 ? ` (-${overDom})` : ""}
                    </div>
                  </div>
                  <div className={`rounded-xl p-2.5 ${overDb > 0 ? "bg-rose-50 border border-rose-200" : "bg-slate-50"}`}>
                    <div className="text-slate-500">Bancos</div>
                    <div className={`font-semibold mt-0.5 ${overDb > 0 ? "text-rose-700" : "text-slate-900"}`}>
                      {client.databases}{overDb > 0 ? ` (-${overDb})` : ""}
                    </div>
                  </div>
                  <div className={`rounded-xl p-2.5 ${overDiskMb > 0 ? "bg-rose-50 border border-rose-200" : "bg-slate-50"}`}>
                    <div className="text-slate-500">Disco</div>
                    <div className={`font-semibold mt-0.5 ${overDiskMb > 0 ? "text-rose-700" : "text-slate-900"}`}>
                      {fmtMb(client.diskUsedMb)}
                    </div>
                  </div>
                </div>
                {isOverQuota && (
                  <div className="mt-2.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] text-rose-700">
                    Saldo negativo:{" "}
                    <strong>
                      {[
                        overDiskMb > 0 ? `-${fmtMb(overDiskMb)} disco` : "",
                        overDom > 0 ? `-${overDom} dom.` : "",
                        overDb > 0 ? `-${overDb} bancos` : "",
                      ].filter(Boolean).join(" · ")}
                    </strong>
                    . Faça upgrade de plano ou remova recursos excedentes.
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                {effectiveRole === "admin" && client.role === "reseller" && (() => {
                  const subCount = data.clients.filter((c) => c.resellerOwner === client.username).length;
                  return subCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setFilterReseller(client.username)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 py-1.5 text-xs font-semibold"
                    >
                      <Users className="h-3.5 w-3.5" />Ver {subCount} cliente(s) desta revenda
                    </button>
                  ) : null;
                })()}
                {!isSelf && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onImpersonate(client.username)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    <LogIn className="h-3.5 w-3.5" />{t("clients.accessAccount")}
                  </button>
                )}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectClient(client.username)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Globe className="h-3 w-3 text-slate-500" />{t("clients.sites")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onAction("backup-client", { username: client.username })}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <HardDrive className="h-3 w-3 text-slate-500" />{t("clients.backup")}
                  </button>
                  {canMutate && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setChangePlanClient({
                          username: client.username,
                          currentPlan: client.packageName || "default",
                          domainCount: client.webDomains,
                        })
                      }
                      className="col-span-2 inline-flex items-center justify-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      <ArrowUpDown className="h-3 w-3" />Up / Downgrade de Plano
                    </button>
                  )}
                  {canMutate && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onAction(
                          client.suspended ? "unsuspend-client" : "suspend-client",
                          { username: client.username }
                        )
                      }
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-medium disabled:opacity-50 ${
                        client.suspended
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                      }`}
                    >
                      {client.suspended ? (
                        <><PlayCircle className="h-3 w-3" />{t("clients.unsuspend")}</>
                      ) : (
                        <><PauseCircle className="h-3 w-3" />{t("clients.suspend")}</>
                      )}
                    </button>
                  )}
                  {canMutate && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setConfirmText("");
                        setDeleteTarget({
                          username: client.username,
                          role: client.role === "reseller" ? "revenda" : "cliente",
                          webDomains: client.webDomains,
                          databases: client.databases,
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />{t("common.delete")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-rose-200 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-rose-700">
              Apagar {deleteTarget.role} {deleteTarget.username}?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Esta ação remove permanentemente a conta <strong>{deleteTarget.username}</strong>, todos os seus{" "}
              <strong>{deleteTarget.webDomains} domínio(s)</strong>, <strong>{deleteTarget.databases} banco(s) de dados</strong>, arquivos e contas de e-mail.
            </p>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-500">Digite <strong className="font-mono text-slate-900">{deleteTarget.username}</strong> para confirmar:</span>
              <input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={deleteTarget.username}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-rose-500"
              />
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || confirmText.trim() !== deleteTarget.username}
                onClick={async () => {
                  const target = deleteTarget.username;
                  setDeleteTarget(null);
                  await onAction("delete-client", { username: target });
                }}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-40"
              >
                Apagar permanentemente
              </button>
            </div>
          </div>
        </div>
      )}
      {changePlanClient && (
        <ChangePlanModal
          open
          username={changePlanClient.username}
          domainCount={changePlanClient.domainCount}
          currentPlan={changePlanClient.currentPlan}
          packages={data.packages}
          busy={busy}
          onClose={() => setChangePlanClient(null)}
          onApply={async (pkg) => {
            await onAction("change-plan", { username: changePlanClient.username, packageName: pkg });
          }}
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
