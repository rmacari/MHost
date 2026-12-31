"use client";

import { Loader2, X } from "lucide-react";
import { useState } from "react";
import type { HostingPackage } from "@/lib/panel/types";

interface PlanModalProps {
  open: boolean;
  initial?: HostingPackage | null;
  busy: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, string>) => Promise<void>;
  onCreated?: (name: string) => void;
}

export function QuickPlanModal({ open, initial, busy, onClose, onSave, onCreated }: PlanModalProps) {
  const isEdit = Boolean(initial);
  const isProtected = initial?.name === "default" || initial?.name === "system";
  const [name, setName] = useState(initial?.name ?? "");
  const [setAsDefault, setSetAsDefault] = useState(Boolean(initial?.isDefault));
  const [planType, setPlanType] = useState<"client" | "reseller">(initial?.planType === "reseller" ? "reseller" : "client");
  const [maxClients, setMaxClients] = useState(initial?.maxClients && initial.maxClients !== "0" ? initial.maxClients : "20");
  const [webDomains, setWebDomains] = useState(initial?.webDomains ?? "1");
  const [databases, setDatabases] = useState(initial?.databases ?? "2");
  const [mailAccounts, setMailAccounts] = useState(initial?.mailAccounts ?? "5");
  const initMailMb = initial?.mailQuotaMb || "500";
  const initMailNum = Number(initMailMb);
  const initMailIsGb = initMailMb !== "unlimited" && !Number.isNaN(initMailNum) && initMailNum >= 1024 && initMailNum % 1024 === 0;
  const [mailQuotaVal, setMailQuotaVal] = useState(
    initMailMb === "unlimited" ? "unlimited" : initMailIsGb ? String(initMailNum / 1024) : initMailMb,
  );
  const [mailQuotaUnit, setMailQuotaUnit] = useState<"GB" | "MB">(initMailIsGb ? "GB" : "MB");
  const initMb = initial?.diskQuotaMb ?? "2048";
  const initNum = Number(initMb);
  const initIsGb = initMb !== "unlimited" && !Number.isNaN(initNum) && initNum >= 1024 && initNum % 1024 === 0;
  const [diskVal, setDiskVal] = useState(initMb === "unlimited" ? "unlimited" : initIsGb ? String(initNum / 1024) : initMb);
  const [diskUnit, setDiskUnit] = useState<"GB" | "MB">(initMb === "unlimited" || initIsGb ? "GB" : "MB");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  if (!open) return null;

  const isWorking = saving || busy;

  function toMbString(rawVal: string, unit: "GB" | "MB"): string | null {
    const v = rawVal.trim().toLowerCase();
    if (v === "unlimited") return "unlimited";
    const n = Number(v.replace(",", "."));
    if (Number.isNaN(n) || n < 0) return null;
    return String(unit === "GB" ? Math.round(n * 1024) : Math.round(n));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || isWorking) return;
    const diskQuotaMb = toMbString(diskVal, diskUnit);
    const mailQuotaMb = toMbString(mailQuotaVal, mailQuotaUnit);
    if (!diskQuotaMb || !mailQuotaMb) {
      setSaveError("Informe valores numéricos válidos (ou 'unlimited') para as cotas.");
      return;
    }
    const cleanName = name.trim();
    setSaveError("");
    setSaving(true);
    try {
      await onSave({
        name: cleanName,
        originalName: initial?.name ?? "",
        setAsDefault: setAsDefault ? "true" : "false",
        planType,
        maxClients: planType === "reseller" ? maxClients : "0",
        webDomains,
        mailDomains: webDomains,
        mailAccounts,
        mailQuotaMb,
        databases,
        diskQuotaMb,
      });
      onCreated?.(cleanName);
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Erro ao salvar plano.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-lg rounded-2xl bg-white border border-slate-200/80 shadow-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{isEdit ? `Editar plano: ${initial?.name}` : "Criar novo plano de hospedagem"}</h3>
            <p className="text-xs text-slate-500">Os campos já digitados na tela atrás permanecem intactos.</p>
          </div>
          <button type="button" disabled={isWorking} onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-3 text-xs">
          {!isProtected && (
            <div className="col-span-2 flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
              <span className="text-slate-600 font-medium">Tipo do plano</span>
              <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5 gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setPlanType("client");
                    if (!isEdit) {
                      setWebDomains("1");
                      setDatabases("2");
                      setMailAccounts("5");
                      setDiskVal("2");
                      setDiskUnit("GB");
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${planType === "client" ? "bg-teal-600 text-white" : "text-slate-600"}`}
                >
                  Plano de Cliente
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlanType("reseller");
                    if (!isEdit) {
                      setMaxClients("20");
                      setWebDomains("50");
                      setDatabases("100");
                      setMailAccounts("20");
                      setDiskVal("50");
                      setDiskUnit("GB");
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${planType === "reseller" ? "bg-indigo-600 text-white" : "text-slate-600"}`}
                >
                  Plano de Revenda
                </button>
              </div>
            </div>
          )}
          <label className={planType === "reseller" ? "block space-y-1" : "col-span-2 block space-y-1"}>
            <span className="text-slate-500 font-medium">Nome do plano</span>
            <input value={name} onChange={(e) => setName(e.target.value)} readOnly={isProtected} placeholder={planType === "reseller" ? "ex: Revenda 50GB" : "ex: Padrao ou pro-5gb"} required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono read-only:bg-slate-50 read-only:text-slate-500" />
            {isProtected && <span className="text-[11px] text-slate-400">Nome reservado pelo sistema — você pode editar todas as cotas abaixo.</span>}
          </label>
          {planType === "reseller" && (
            <label className="block space-y-1">
              <span className="text-indigo-600 font-semibold">Máx. Clientes da Revenda</span>
              <input value={maxClients} onChange={(e) => setMaxClients(e.target.value)} required className="w-full rounded-xl border border-indigo-200 px-3 py-2 font-mono" />
            </label>
          )}
          <label className="block space-y-1">
            <span className="text-slate-500 font-medium">Máx. Domínios</span>
            <input value={webDomains} onChange={(e) => setWebDomains(e.target.value)} required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
          </label>
          <label className="block space-y-1">
            <span className="text-slate-500 font-medium">Bancos de Dados</span>
            <input value={databases} onChange={(e) => setDatabases(e.target.value)} required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
          </label>
          <label className="block space-y-1">
            <span className="text-slate-500 font-medium">Contas de E-mail</span>
            <input value={mailAccounts} onChange={(e) => setMailAccounts(e.target.value)} required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
          </label>
          <label className="block space-y-1">
            <span className="text-slate-500 font-medium">Cota máx. por conta de E-mail</span>
            <div className="flex gap-1">
              <input value={mailQuotaVal} onChange={(e) => setMailQuotaVal(e.target.value)} required className="w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2 font-mono" />
              <select value={mailQuotaUnit} onChange={(e) => setMailQuotaUnit(e.target.value as "GB" | "MB")} className="rounded-xl border border-slate-200 px-2 py-2 font-mono font-semibold text-teal-600 bg-white"><option value="MB">MB</option><option value="GB">GB</option></select>
            </div>
          </label>
          <label className="col-span-2 block space-y-1">
            <span className="text-slate-500 font-medium">Cota de Disco Total</span>
            <div className="flex gap-1">
              <input value={diskVal} onChange={(e) => setDiskVal(e.target.value)} required className="w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2 font-mono" />
              <select value={diskUnit} onChange={(e) => setDiskUnit(e.target.value as "GB" | "MB")} className="rounded-xl border border-slate-200 px-2 py-2 font-mono font-semibold text-teal-600 bg-white"><option value="GB">GB</option><option value="MB">MB</option></select>
            </div>
          </label>
          <label className="col-span-2 flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input type="checkbox" checked={setAsDefault} onChange={(e) => setSetAsDefault(e.target.checked)} className="h-4 w-4 accent-teal-600 cursor-pointer" />
            Definir como meu plano padrão (pré-selecionado ao criar novos clientes e domínios)
          </label>
        </div>
        {isWorking && (
          <div className="flex items-center gap-2.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-800">
            <Loader2 className="h-4 w-4 animate-spin text-teal-600 shrink-0" />
            <span><strong>Salvando plano e aplicando nas contas vinculadas...</strong> Isso pode levar alguns segundos.</span>
          </div>
        )}
        {saveError && !isWorking && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
            {saveError}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" disabled={isWorking} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 disabled:opacity-40">Cancelar</button>
          <button type="submit" disabled={isWorking} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-medium disabled:opacity-60">
            {isWorking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isWorking ? "Salvando..." : isEdit ? "Salvar alterações" : "Salvar e selecionar plano"}
          </button>
        </div>
      </form>
    </div>
  );
}

interface ClientModalProps {
  open: boolean;
  packages: HostingPackage[];
  busy: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, string>) => Promise<void>;
  onOpenNewPlan?: () => void;
  onCreated?: (username: string) => void;
}

export function QuickClientModal({ open, packages, busy, onClose, onSave, onOpenNewPlan, onCreated }: ClientModalProps) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const defaultPkgName = packages.find((p) => p.isDefault)?.name || packages[0]?.name || "";
  const [packageName, setPackageName] = useState(defaultPkgName);
  const effectivePkg = packageName && packages.some((p) => p.name === packageName) ? packageName : defaultPkgName;

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !email.trim() || !password || !effectivePkg) return;
    const clean = username.trim().toLowerCase();
    await onSave({ username: clean, email: email.trim().toLowerCase(), password, packageName: effectivePkg });
    onCreated?.(clean);
    setUsername("");
    setEmail("");
    setPassword("");
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl bg-white border border-slate-200/80 shadow-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Criar novo cliente</h3>
            <p className="text-xs text-slate-500">Os dados já digitados na assinatura continuam intactos.</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 text-xs">
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Usuário da conta</span><input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="ex: empresa1" required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">E-mail de contato</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contato@cliente.com.br" required className="w-full rounded-xl border border-slate-200 px-3 py-2" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Senha da conta</span><input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha forte" required className="w-full rounded-xl border border-slate-200 px-3 py-2" /></label>
          <label className="block space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Plano inicial</span>
              {onOpenNewPlan && (
                <button type="button" onClick={onOpenNewPlan} className="text-[11px] font-semibold text-teal-600 hover:underline">+ Novo plano</button>
              )}
            </div>
            <select
              value={effectivePkg}
              onChange={(e) => {
                if (e.target.value === "__new_plan__" && onOpenNewPlan) { onOpenNewPlan(); return; }
                setPackageName(e.target.value);
              }}
              required
              className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
            >
              {packages.length === 0 && <option value="">Nenhum plano criado — clique em + Novo plano</option>}
              {packages.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              {onOpenNewPlan && <option value="__new_plan__">+ Criar novo plano...</option>}
            </select>
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600">Cancelar</button>
          <button type="submit" disabled={busy || !effectivePkg} className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-medium disabled:opacity-50">Salvar e selecionar cliente</button>
        </div>
      </form>
    </div>
  );
}
