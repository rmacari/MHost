"use client";

import { HardDrive, LogIn, PauseCircle, PlayCircle, Plus, UserCheck, Users } from "lucide-react";
import { useState } from "react";
import type { PanelRole } from "@/lib/auth";
import type { HostingOverview } from "@/lib/panel/types";
import { QuickPlanModal } from "./QuickModals";

interface Props {
  data: HostingOverview;
  effectiveRole: PanelRole;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  onSelectClient: (username: string) => void;
  onImpersonate: (username: string) => Promise<void>;
  busy: boolean;
}

export function ClientsView({ data, effectiveRole, onAction, onSelectClient, onImpersonate, busy }: Props) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountRole, setAccountRole] = useState<"client" | "reseller">("client");
  const [resellerOwner, setResellerOwner] = useState("");
  const [packageName, setPackageName] = useState(
    data.packages[0]?.name || "default"
  );
  const [planModalOpen, setPlanModalOpen] = useState(false);

  const resellers = data.clients.filter((c) => c.role === "reseller");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !email.trim() || !password) return;
    await onAction("create-client", {
      username: username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      password,
      packageName,
      role: effectiveRole === "admin" ? accountRole : "client",
      resellerOwner: effectiveRole === "admin" && accountRole === "client" ? resellerOwner : "",
    });
    setUsername("");
    setEmail("");
    setPassword("");
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Novo cliente / conta de revenda
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Cada cliente recebe um ambiente isolado com seus próprios domínios, e-mails, bancos e cota.
        </p>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-6 gap-3 text-xs items-end">
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Usuário da conta</span><input name="new-client-user" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="ex: empresa1" required className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">E-mail de contato</span><input name="new-client-email" autoComplete="off" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contato@cliente.com.br" required className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Senha da conta</span><input name="new-client-pass" autoComplete="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha forte" required className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-teal-600" /></label>
          {effectiveRole === "admin" && (
            <label className="block space-y-1">
              <span className="text-slate-500 font-medium">Perfil de acesso</span>
              <select value={accountRole} onChange={(e) => setAccountRole(e.target.value as "client" | "reseller")} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white">
                <option value="client">Cliente</option>
                <option value="reseller">Revenda (Sub-root)</option>
              </select>
            </label>
          )}
          <label className="block space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Plano de hospedagem</span>
              <button type="button" onClick={() => setPlanModalOpen(true)} className="text-[11px] font-semibold text-teal-600 hover:underline">+ Novo</button>
            </div>
            <select
              value={packageName}
              onChange={(e) => {
                if (e.target.value === "__new_plan__") { setPlanModalOpen(true); return; }
                setPackageName(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white"
            >
              {data.packages.map((pkg) => (<option key={pkg.name} value={pkg.name}>{pkg.name}</option>))}
              <option value="__new_plan__">+ Criar novo plano...</option>
            </select>
          </label>
          <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-sm font-medium h-[38px] disabled:opacity-50"><Plus className="h-4 w-4" />{accountRole === "reseller" && effectiveRole === "admin" ? "Criar revenda" : "Criar cliente"}</button>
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

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {data.clients.map((client) => {
          const isAdmin = client.username === "mhostadmin" || client.username === "admin";
          return (
            <div
              key={client.username}
              className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 flex flex-col justify-between gap-4"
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
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium shrink-0 ${
                      client.suspended
                        ? "bg-rose-50 text-rose-700"
                        : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {client.suspended ? "Suspenso" : "Ativo"}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Domínios</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{client.webDomains}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Bancos</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{client.databases}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-slate-500">Disco</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{client.diskUsedMb} MB</div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onImpersonate(client.username)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2 text-xs font-medium disabled:opacity-50"
                >
                  <LogIn className="h-3.5 w-3.5" />Acessar conta
                </button>
                <button
                  type="button"
                  onClick={() => onSelectClient(client.username)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Sites
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAction("backup-client", { username: client.username })}
                  title="Gerar backup da conta"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                >
                  <HardDrive className="h-3.5 w-3.5" />
                </button>
                {!isAdmin && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onAction(
                        client.suspended ? "unsuspend-client" : "suspend-client",
                        { username: client.username }
                      )
                    }
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    {client.suspended ? (
                      <PlayCircle className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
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
