"use client";

import { ArrowRight, CheckCircle2, KeyRound, Lock, Play, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/context";
import type { PanelInventory } from "@/lib/adapters/types";
import type { HostingOverview } from "@/lib/panel/types";
import { useDialog } from "./DialogProvider";
import { MigrationAuditCard } from "./MigrationAuditCard";
import { MigrationCutoverCard } from "./MigrationCutoverCard";
import { MigrationFreezeCard } from "./MigrationFreezeCard";

interface SavedProfile {
  host: string;
  port: number;
  username: string;
  authMode: "key" | "password";
  hasSecret: boolean;
  updatedAt: string;
}

const PREFS_KEY = "mhost_migrator_prefs_v1";

interface Props {
  data: HostingOverview;
  onDone?: () => void;
}

export function UniversalMigratorView({ data, onDone }: Props) {
  const { confirm } = useDialog();
  const { locale } = useI18n();
  const autoScrollLabel =
    locale === "en" ? "Auto-scroll" : locale === "es" ? "Desplazamiento automático" : "Auto rolagem";
  const [autoScroll, setAutoScroll] = useState(true);
  const [creatingReseller, setCreatingReseller] = useState(false);
  const logPreRef = useRef<HTMLPreElement | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [authMode, setAuthMode] = useState<"password" | "key">("key");
  const [host, setHost] = useState("");
  const [sshUser, setSshUser] = useState("root");
  const [port, setPort] = useState("22");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [saveProfile, setSaveProfile] = useState(true);
  const [savedProfile, setSavedProfile] = useState<SavedProfile | null>(null);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const [inventory, setInventory] = useState<PanelInventory | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [migMode, setMigMode] = useState<"reseller-per-site" | "preserve" | "single">("reseller-per-site");
  const [resellerUser, setResellerUser] = useState("");
  const defaultResellerPlan =
    data.packages.find((p) => p.planType === "reseller")?.name ||
    data.packages.find((p) => p.name === "default")?.name ||
    data.packages[0]?.name ||
    "default";
  const [resellerPlan, setResellerPlan] = useState(defaultResellerPlan);
  const [includePlans, setIncludePlans] = useState(false);
  const [planStrategy, setPlanStrategy] = useState<"copy" | "target">("target");
  const defaultMHostPlan =
    data.packages.find((p) => p.isDefault && p.planType !== "reseller")?.name ||
    data.packages.find((p) => p.isDefault)?.name ||
    data.packages.find((p) => p.name !== "system" && p.planType !== "reseller")?.name ||
    data.packages[0]?.name ||
    "default";
  const [targetPlan, setTargetPlan] = useState(defaultMHostPlan);
  const [includeAccounts, setIncludeAccounts] = useState(true);
  const [includeFiles, setIncludeFiles] = useState(true);
  const [includeDbs, setIncludeDbs] = useState(true);
  const [includeMails, setIncludeMails] = useState(true);
  const [includeAntiSpam, setIncludeAntiSpam] = useState(true);
  const [targetUser, setTargetUser] = useState(data.hostingUser || "mhostadmin");
  const [cutoverMode, setCutoverMode] = useState<"test" | "real">("test");
  const [originFrozen, setOriginFrozen] = useState(false);

  const [jobId, setJobId] = useState<string | null>(null);
  const [jobState, setJobState] = useState<{ state: string; percent: number; step: string; log: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSavedProfile = useCallback(async () => {
    try {
      const res = await fetch("/api/panel/migrator/profile", { cache: "no-store" });
      if (res.ok) {
        const j = (await res.json()) as { profile?: SavedProfile | null };
        if (j.profile) {
          setSavedProfile(j.profile);
          setHost((prev) => prev || j.profile!.host);
          setSshUser((prev) => (prev && prev !== "root" ? prev : j.profile!.username));
          setPort((prev) => (prev && prev !== "22" ? prev : String(j.profile!.port || 22)));
          setAuthMode(j.profile.authMode);
        } else {
          setSavedProfile(null);
        }
      }
    } catch {
      // ignore network error
    }
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw) as Record<string, unknown>;
        if (typeof p.host === "string" && p.host) setHost(p.host);
        if (typeof p.sshUser === "string" && p.sshUser) setSshUser(p.sshUser);
        if (typeof p.port === "string" && p.port) setPort(p.port);
        if (p.authMode === "key" || p.authMode === "password") setAuthMode(p.authMode);
        if (p.migMode === "reseller-per-site" || p.migMode === "preserve" || p.migMode === "single") setMigMode(p.migMode);
        if (typeof p.resellerUser === "string" && p.resellerUser) setResellerUser(p.resellerUser);
        if (typeof p.resellerPlan === "string" && p.resellerPlan) setResellerPlan(p.resellerPlan);
        if (typeof p.targetUser === "string" && p.targetUser) setTargetUser(p.targetUser);
        if (typeof p.includePlans === "boolean") setIncludePlans(p.includePlans);
        if (p.planStrategy === "copy" || p.planStrategy === "target") setPlanStrategy(p.planStrategy);
        if (typeof p.targetPlan === "string" && p.targetPlan) setTargetPlan(p.targetPlan);
        if (typeof p.includeAccounts === "boolean") setIncludeAccounts(p.includeAccounts);
        if (typeof p.includeFiles === "boolean") setIncludeFiles(p.includeFiles);
        if (typeof p.includeDbs === "boolean") setIncludeDbs(p.includeDbs);
        if (typeof p.includeMails === "boolean") setIncludeMails(p.includeMails);
        if (typeof p.includeAntiSpam === "boolean") setIncludeAntiSpam(p.includeAntiSpam);
        if (typeof p.saveProfile === "boolean") setSaveProfile(p.saveProfile);
      }
    } catch {
      // ignore storage errors
    } finally {
      setPrefsLoaded(true);
    }
    loadSavedProfile();
  }, [loadSavedProfile]);

  useEffect(() => {
    if (!prefsLoaded) return;
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          host,
          sshUser,
          port,
          authMode,
          migMode,
          resellerUser,
          resellerPlan,
          targetUser,
          includePlans,
          planStrategy,
          targetPlan,
          includeAccounts,
          includeFiles,
          includeDbs,
          includeMails,
          includeAntiSpam,
          saveProfile,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [
    prefsLoaded,
    host,
    sshUser,
    port,
    authMode,
    migMode,
    resellerUser,
    resellerPlan,
    targetUser,
    includePlans,
    planStrategy,
    targetPlan,
    includeAccounts,
    includeFiles,
    includeDbs,
    includeMails,
    includeAntiSpam,
    saveProfile,
  ]);

  useEffect(() => {
    if (!jobId || jobState?.state === "completed" || jobState?.state === "failed") return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/panel/migrator/run?jobId=${encodeURIComponent(jobId)}`);
      if (!res.ok) return;
      const j = await res.json();
      setJobState(j);
      if (j.state === "completed") {
        setStep(4);
        onDone?.();
      } else if (j.state === "failed") {
        onDone?.();
      }
    }, 2000);
    return () => clearInterval(t);
  }, [jobId, jobState?.state, onDone]);

  useEffect(() => {
    if (autoScroll && logPreRef.current) {
      logPreRef.current.scrollTop = logPreRef.current.scrollHeight;
    }
  }, [autoScroll, jobState?.log]);

  async function connectNow(useSaved = false) {
    const targetHost = (useSaved && savedProfile ? savedProfile.host : host).trim();
    const targetSshUser = (useSaved && savedProfile ? savedProfile.username : sshUser).trim() || "root";
    const targetPort = Number(useSaved && savedProfile ? savedProfile.port : port) || 22;
    const mode = useSaved && savedProfile ? savedProfile.authMode : authMode;
    if (!targetHost) return;
    setLoading(true);
    setError(null);
    try {
      const hasTypedSecret = mode === "password" ? password.length > 0 : privateKey.trim().length > 0;
      const res = await fetch("/api/panel/migrator/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: targetHost,
          user: targetSshUser,
          port: targetPort,
          authMode: mode,
          password: mode === "password" ? password : "",
          privateKey: mode === "key" ? privateKey : "",
          useSavedProfile: useSaved || (!hasTypedSecret && Boolean(savedProfile?.hasSecret)),
          saveProfile,
        }),
      });
      const j = await res.json();
      setPassword("");
      setPrivateKey("");
      if (!res.ok || !j.ok) {
        setError(j.error || j.inventory?.notes?.[0] || "Falha ao conectar no servidor de origem.");
      } else {
        setHost(targetHost);
        setSshUser(targetSshUser);
        setPort(String(targetPort));
        setInventory(j.inventory);
        const existingSet = new Set(data.sites.map((s) => s.domain.toLowerCase()));
        const pendingFirst = (j.inventory.sites ?? []).filter((s: { domain: string }) => !existingSet.has(s.domain.toLowerCase()));
        const initialPick = pendingFirst.length > 0 ? pendingFirst.slice(0, 1) : (j.inventory.sites ?? []).slice(0, 1);
        setSelected(initialPick.map((s: { domain: string }) => s.domain));
        setStep(2);
        await loadSavedProfile();
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    await connectNow(false);
  }

  async function handleDeleteSavedProfile() {
    setLoading(true);
    try {
      await fetch("/api/panel/migrator/profile", { method: "DELETE" });
      setSavedProfile(null);
    } finally {
      setLoading(false);
    }
  }

  async function executeMigration(domainsToRun: string[], isSync = false) {
    if (!inventory || domainsToRun.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/panel/migrator/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: host.trim(),
          port: Number(port),
          sshUser: sshUser.trim(),
          sourceType: inventory.sourceType,
          mode: migMode,
          targetUser,
          resellerUser: migMode === "reseller-per-site" ? (resellerUser.trim() || inventory.accounts?.[0]?.username || "revenda") : undefined,
          resellerPlan: migMode === "reseller-per-site" ? resellerPlan : undefined,
          includePlans: isSync || migMode === "reseller-per-site" ? false : (planStrategy === "copy" && includePlans),
          targetPlan: isSync ? "" : (migMode === "reseller-per-site" || planStrategy === "target" ? targetPlan : ""),
          includeAccounts: isSync ? false : includeAccounts,
          includeFiles,
          includeDbs,
          includeMails,
          includeAntiSpam: isSync ? false : Boolean((inventory.rspamdRulesCount || inventory.spamAssassinFiles?.length) && includeAntiSpam),
          plans: isSync ? [] : (inventory.plans ?? []),
          accounts: isSync ? [] : (inventory.accounts ?? []),
          domains: inventory.sites.filter((s) => domainsToRun.includes(s.domain)),
          databases: inventory.databases.filter((d) => domainsToRun.includes(d.domain)),
          mails: inventory.mails.filter((m) => domainsToRun.includes(m.domain)),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || "Falha ao iniciar migração.");
      } else {
        setJobId(j.jobId);
        setJobState({
          state: "running",
          percent: 5,
          step: isSync ? `Sincronizando ${domainsToRun[0]}...` : "Iniciando migração...",
          log: "",
        });
        setStep(3);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRunMigration() {
    await executeMigration(selected, false);
  }

  async function handleSyncDomain(domainName: string) {
    const ok = await confirm({
      title: `Sincronizar ${domainName}?`,
      message: "Vai atualizar arquivos, bancos e e-mails deste domínio a partir do servidor de origem sem recriar a conta nem alterar o plano.",
      confirmLabel: "Sincronizar agora",
      tone: "teal",
    });
    if (!ok) return;
    await executeMigration([domainName], true);
  }

  const toggle = (d: string) =>
    setSelected((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));

  const localMigratedSites = data.sites
    .filter((d) => d.owner !== "mhostadmin")
    .map((d) => ({
      domain: d.domain,
      owner: d.owner,
      phpVersion: d.phpVersion || "8.3",
      docroot: "",
      sslEnabled: d.ssl,
      status: "active" as const,
    }));
  const auditDomains = inventory
    ? inventory.sites
    : localMigratedSites;
  const auditDatabases = inventory
    ? inventory.databases
    : [];
  const effectiveAuditHost = (inventory ? host.trim() : "") || (savedProfile?.hasSecret ? savedProfile.host : "");
  const effectiveAuditPort = Number(inventory ? port : (savedProfile?.port || port)) || 22;
  const effectiveAuditUser = (inventory ? sshUser.trim() : "") || savedProfile?.username || sshUser.trim() || "root";
  const canOpenAudit = auditDomains.length > 0;

  return (
    <div className="space-y-6">
      {/* Stepper */}
      <div className="flex flex-wrap gap-2 text-xs">
        {[
          { n: 1 as const, label: "1. Conectar Servidor" },
          { n: 2 as const, label: "2. Ambiente & Sites" },
          { n: 3 as const, label: "3. Migração ao Vivo" },
          { n: 4 as const, label: "4. Auditoria & DNS" },
        ].map((s) => (
          <button key={s.n} type="button" onClick={() => { if (s.n === 1 || (s.n === 2 && inventory) || (s.n === 3 && jobId) || (s.n === 4 && canOpenAudit)) setStep(s.n); }}
            className={`rounded-xl px-3.5 py-2 font-medium ${step === s.n ? "bg-teal-600 text-white" : s.n === 4 && canOpenAudit ? "bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100" : "bg-white border border-slate-200 text-slate-500"}`}>
            {s.label}
          </button>
        ))}
      </div>

      {error && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {/* STEP 1 */}
      {step === 1 && (
        <form onSubmit={handleConnect} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Conectar ao servidor de origem</h2>
              <p className="text-xs text-slate-500 mt-0.5">O MHost identifica automaticamente o painel ou servidor Linux instalado e adapta toda a migração.</p>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {["Plesk", "cPanel / WHM", "DirectAdmin", "CyberPanel", "Linux sem painel"].map((b) => (
                <span key={b} className="rounded-full bg-slate-100 text-slate-600 px-2.5 py-0.5">{b}</span>
              ))}
            </div>
          </div>
          {localMigratedSites.length > 0 && (
            <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="h-4 w-4 text-indigo-600 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">
                    Já existem {localMigratedSites.length} site(s) migrado(s) neste servidor
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Abra direto a Auditoria de Espelho, corrigir permissões (403) e o Comparador Visual sem rodar a migração de novo.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 font-semibold shrink-0"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Auditar & Comparar ({localMigratedSites.length})
              </button>
            </div>
          )}
          {savedProfile?.hasSecret && (
            <div className="rounded-xl bg-teal-50/80 border border-teal-300/80 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Lock className="h-4 w-4 text-teal-600 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-2">
                    <span className="font-mono">{savedProfile.host}:{savedProfile.port}</span>
                    <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[11px] font-mono">
                      {savedProfile.username} · {savedProfile.authMode === "key" ? "Chave SSH salva (AES-256)" : "Senha salva (AES-256)"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Credencial criptografada no servidor — não precisa colar novamente para migrar os próximos sites.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => connectNow(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 font-semibold disabled:opacity-50"
                >
                  {loading ? "Conectando..." : "Usar & Mapear agora"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleDeleteSavedProfile}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />Apagar chave salva
                </button>
              </div>
            </div>
          )}

          <div className="flex gap-2 text-xs">
            <button type="button" onClick={() => setAuthMode("password")} className={`rounded-xl px-3.5 py-1.5 font-medium ${authMode === "password" ? "bg-teal-50 text-teal-700" : "border border-slate-200 text-slate-500"}`}>Usuário + Senha SSH (Mais fácil)</button>
            <button type="button" onClick={() => setAuthMode("key")} className={`rounded-xl px-3.5 py-1.5 font-medium ${authMode === "key" ? "bg-teal-50 text-teal-700" : "border border-slate-200 text-slate-500"}`}>Chave SSH (Avançado)</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-end">
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Host ou IP do servidor</span><input value={host} onChange={(e) => setHost(e.target.value)} placeholder="servidor.seudominio.com" required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Usuário SSH</span><input value={sshUser} onChange={(e) => setSshUser(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            {authMode === "password" ? (
              <label className="block space-y-1"><span className="text-slate-500 font-medium">Senha SSH {savedProfile?.hasSecret ? "(deixe vazio para usar salva)" : ""}</span><input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={savedProfile?.hasSecret ? "Usando credencial salva..." : "••••••••"} required={!savedProfile?.hasSecret} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            ) : (
              <label className="block space-y-1"><span className="text-slate-500 font-medium">Porta SSH</span><input value={port} onChange={(e) => setPort(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            )}
            <button type="submit" disabled={loading} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 font-medium h-[34px] disabled:opacity-50">
              {loading ? "Conectando..." : "Conectar e Analisar"}<ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {authMode === "key" && (
            <label className="block space-y-1.5 text-xs">
              <span className="text-slate-500 font-medium inline-flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-teal-600" />
                Cole sua chave privada SSH (.pem / id_ed25519 / id_rsa)
                {savedProfile?.hasSecret && <span className="text-teal-600 font-normal">(opcional — deixe vazio para reutilizar a chave salva)</span>}
              </span>
              <textarea
                rows={4}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                required={!savedProfile?.hasSecret}
                placeholder={savedProfile?.hasSecret ? "Chave SSH criptografada já salva — clique em 'Usar & Mapear agora' ou cole aqui apenas para substituir." : "-----BEGIN OPENSSH PRIVATE KEY-----\n...\n-----END OPENSSH PRIVATE KEY-----"}
                className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs"
              />
            </label>
          )}

          <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200/90 px-3.5 py-2.5 text-xs cursor-pointer">
            <span className="inline-flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={saveProfile}
                onChange={(e) => setSaveProfile(e.target.checked)}
                className="h-4 w-4 rounded accent-teal-600 cursor-pointer"
              />
              Salvar conexão e chave SSH criptografadas (AES-256-GCM) para próximas migrações
            </span>
            <span className="text-[11px] text-slate-400">Você pode apagar em 1 clique ao concluir</span>
          </label>
        </form>
      )}

      {/* STEP 2 */}
      {step === 2 && inventory && (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-5">
          <div className="rounded-xl bg-teal-600/15 border border-teal-500/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-teal-600 text-white px-2.5 py-0.5 font-semibold">
                Detectado: {inventory.sourceLabel || inventory.panelVersion}
              </span>
              {inventory.osName && <span className="font-mono text-slate-700">{inventory.osName}</span>}
            </div>
            <span className="text-teal-600 font-semibold">Estratégia adaptada automaticamente</span>
          </div>

          {(() => {
            const existingSet = new Set(data.sites.map((s) => s.domain.toLowerCase()));
            const pendingSites = inventory.sites.filter((s) => !existingSet.has(s.domain.toLowerCase()));
            const alreadyMigratedCount = inventory.sites.length - pendingSites.length;
            const selDbs = inventory.databases.filter((d) => selected.includes(d.domain)).length;
            const selMails = inventory.mails.filter((m) => selected.includes(m.domain)).length;
            return (
              <>
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="text-slate-900 font-semibold">
                      Será migrado agora: <span className="text-teal-600">{selected.length} de {inventory.sites.length} site(s)</span> · {selDbs} banco(s) · {selMails} e-mail(s)
                      {alreadyMigratedCount > 0 && <span className="ml-2 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-semibold">✓ {alreadyMigratedCount} já migrado(s)</span>}
                    </div>
                    <p className="text-[11px] text-slate-500">Apenas os domínios marcados abaixo serão copiados nesta execução (você pode re-marcar sites já migrados para re-sincronizar).</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {alreadyMigratedCount > 0 && pendingSites.length > 0 && (
                      <button type="button" onClick={() => setSelected(pendingSites.map((s) => s.domain))} className="rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 font-semibold text-teal-700 hover:bg-teal-100">
                        Selecionar pendentes ({pendingSites.length})
                      </button>
                    )}
                    <button type="button" onClick={() => setSelected(inventory.sites.map((s) => s.domain))} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
                      Selecionar todos ({inventory.sites.length})
                    </button>
                    <button type="button" onClick={() => setSelected([])} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
                      Desmarcar todos
                    </button>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="text-xs font-bold text-slate-700">Escolha o tipo desta migração:</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setCutoverMode("test")}
                      className={`text-left rounded-xl border-2 p-3.5 transition-colors ${
                        cutoverMode === "test"
                          ? "border-teal-500 bg-teal-50"
                          : "border-slate-200 bg-slate-50 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                        <span>🧪 Migração de Teste</span>
                        <span className="rounded-full bg-emerald-100 text-emerald-700 px-2 py-0.5 text-[10px] font-bold">Origem no ar</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                        Copia arquivos, bancos e e-mails sem pausar o servidor de origem. Ideal para testar e validar no Comparador Visual antes da virada.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCutoverMode("real")}
                      className={`text-left rounded-xl border-2 p-3.5 transition-colors ${
                        cutoverMode === "real"
                          ? "border-sky-500 bg-sky-50"
                          : "border-slate-200 bg-slate-50 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                        <span>🚀 Virada Real (Zero-Perda)</span>
                        <span className="rounded-full bg-sky-100 text-sky-700 px-2 py-0.5 text-[10px] font-bold">Congela origem</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                        Congela sites (503), MariaDB (read-only), Dovecot e ativa SMTP Relay na origem <strong>antes de copiar</strong>, garantindo zero perda de dados.
                      </p>
                    </button>
                  </div>
                  {cutoverMode === "real" && effectiveAuditHost && (
                    <MigrationFreezeCard
                      sshHost={effectiveAuditHost}
                      sshPort={effectiveAuditPort}
                      sshUser={effectiveAuditUser}
                      domains={selected.length > 0 ? selected : inventory.sites.map((s) => s.domain)}
                      onFrozenChange={setOriginFrozen}
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-4 text-xs text-slate-600">
                    {Boolean(inventory.accounts?.length) && (
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeAccounts} onChange={(e) => setIncludeAccounts(e.target.checked)} className="accent-teal-600" />Revendas & clientes ({inventory.accounts?.length})</label>
                    )}
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeFiles} onChange={(e) => setIncludeFiles(e.target.checked)} className="accent-teal-600" />Arquivos</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeDbs} onChange={(e) => setIncludeDbs(e.target.checked)} className="accent-teal-600" />Bancos ({selDbs} selecionados)</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeMails} onChange={(e) => setIncludeMails(e.target.checked)} className="accent-teal-600" />E-mails ({selMails} selecionados)</label>
                    {Boolean(inventory.rspamdRulesCount || inventory.spamAssassinFiles?.length) && (
                      <label className="flex items-center gap-1.5 font-medium text-emerald-700" title={(inventory.spamAssassinFiles ?? []).join(", ")}>
                        <input type="checkbox" checked={includeAntiSpam} onChange={(e) => setIncludeAntiSpam(e.target.checked)} className="accent-emerald-600" />
                        Regras Anti-Spam (Rspamd{inventory.spamAssassinFiles?.length ? ` + ${inventory.spamAssassinFiles.length} arquivos SpamAssassin .cf` : ` · ${inventory.rspamdRulesCount}`})
                      </label>
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-0.5 gap-0.5">
                      <button type="button" onClick={() => setMigMode("reseller-per-site")} className={`rounded-lg px-2.5 py-1 font-semibold ${migMode === "reseller-per-site" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}>
                        Revenda + 1 Cliente por Site
                      </button>
                      <button type="button" onClick={() => setMigMode("preserve")} className={`rounded-lg px-2.5 py-1 font-medium ${migMode === "preserve" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}>
                        Preservar estrutura da origem
                      </button>
                      <button type="button" onClick={() => setMigMode("single")} className={`rounded-lg px-2.5 py-1 font-medium ${migMode === "single" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}>
                        Conta única
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" disabled={loading || auditDomains.length === 0} onClick={() => setStep(4)} className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-3.5 py-2 font-semibold disabled:opacity-50">
                        <ShieldCheck className="h-3.5 w-3.5" />Auditar todos ({auditDomains.length})
                      </button>
                      <button
                        type="button"
                        disabled={loading || selected.length === 0 || (cutoverMode === "real" && !originFrozen)}
                        onClick={handleRunMigration}
                        title={cutoverMode === "real" && !originFrozen ? "Congele a origem acima antes de iniciar a Virada Real" : undefined}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${
                          cutoverMode === "real" && originFrozen
                            ? "bg-sky-600 hover:bg-sky-700"
                            : "bg-teal-600 hover:bg-teal-700"
                        }`}
                      >
                        <Play className="h-3.5 w-3.5" />
                        {cutoverMode === "real" && !originFrozen
                          ? "🔒 Congele a origem para liberar"
                          : cutoverMode === "real"
                            ? `🚀 Iniciar Virada Real (${selected.length} site(s))`
                            : `🧪 Migrar Teste (${selected.length} site(s))`}
                      </button>
                    </div>
                  </div>

                  {migMode === "reseller-per-site" ? (() => {
                    const existingResellers = data.clients
                      .filter((c) => c.role === "reseller" && c.username !== "mhostadmin")
                      .map((c) => c.username);
                    const originResellers = [...new Set((inventory.accounts ?? []).map((a) => a.username).filter(Boolean))]
                      .filter((u) => !existingResellers.includes(u));
                    const activeReseller = resellerUser || existingResellers[0] || originResellers[0] || "";
                    const inKnownList = existingResellers.includes(activeReseller) || originResellers.includes(activeReseller);
                    const showNewInput = creatingReseller || (!inKnownList && (existingResellers.length > 0 || originResellers.length > 0));
                    return (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-200/70">
                      <label className="flex items-center gap-1.5 font-medium text-slate-600">
                        Revenda dona:
                        <select
                          value={showNewInput ? "__new__" : activeReseller}
                          onChange={(e) => {
                            if (e.target.value === "__new__") {
                              setCreatingReseller(true);
                              setResellerUser("");
                            } else {
                              setCreatingReseller(false);
                              setResellerUser(e.target.value);
                            }
                          }}
                          className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 font-semibold text-slate-900"
                        >
                          {existingResellers.length > 0 && (
                            <optgroup label="Revendas existentes neste servidor">
                              {existingResellers.map((r) => (
                                <option key={r} value={r}>{r} (existente)</option>
                              ))}
                            </optgroup>
                          )}
                          {originResellers.length > 0 && (
                            <optgroup label="Detectada no servidor de origem">
                              {originResellers.map((r) => (
                                <option key={r} value={r}>{r} (criar da origem)</option>
                              ))}
                            </optgroup>
                          )}
                          <option value="__new__">+ Criar nova revenda...</option>
                        </select>
                      </label>
                      {showNewInput && (
                        <input
                          value={resellerUser}
                          onChange={(e) => setResellerUser(e.target.value.replace(/[^a-zA-Z0-9._-]/g, ""))}
                          placeholder="nova_revenda"
                          className="w-36 rounded-xl border border-indigo-300 bg-white px-2.5 py-1.5 font-mono font-semibold text-slate-900"
                        />
                      )}
                      <label className="flex items-center gap-1.5 font-medium text-slate-600">
                        Plano da Revenda:
                        <select value={resellerPlan} onChange={(e) => setResellerPlan(e.target.value)} className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 font-semibold text-slate-800">
                          {data.packages.filter((p) => p.name !== "system").map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.name}{p.planType === "reseller" ? " (Revenda)" : ""} · {p.diskQuotaMb === "unlimited" ? "∞" : `${p.diskQuotaMb} MB`}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-1.5 font-medium text-slate-600">
                        Plano de cada Cliente:
                        <select value={targetPlan} onChange={(e) => setTargetPlan(e.target.value)} className="rounded-xl border border-teal-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800">
                          {data.packages.filter((p) => p.name !== "system").map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.name} ({p.webDomains === "unlimited" ? "∞" : p.webDomains} dom · {p.diskQuotaMb === "unlimited" ? "∞" : `${p.diskQuotaMb} MB`})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    );
                  })() : (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70">
                      <span className="font-semibold text-slate-700">Planos:</span>
                      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                        {Boolean(inventory.plans?.length) && (
                          <button
                            type="button"
                            onClick={() => { setPlanStrategy("copy"); setIncludePlans(true); }}
                            className={`rounded-lg px-2.5 py-1 font-medium ${planStrategy === "copy" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}
                          >
                            Copiar da origem ({inventory.plans?.length})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => { setPlanStrategy("target"); setIncludePlans(false); }}
                          className={`rounded-lg px-2.5 py-1 font-medium ${planStrategy === "target" || !inventory.plans?.length ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"}`}
                        >
                          Usar plano padrão do MHost
                        </button>
                      </div>
                      {(planStrategy === "target" || !inventory.plans?.length) && (
                        <select value={targetPlan} onChange={(e) => setTargetPlan(e.target.value)} className="rounded-xl border border-teal-300 bg-white px-3 py-1.5 font-semibold text-slate-800">
                          {data.packages.filter((p) => p.name !== "system").map((p) => (
                            <option key={p.name} value={p.name}>
                              Plano: {p.name} ({p.diskQuotaMb === "unlimited" ? "∞" : `${p.diskQuotaMb} MB`})
                            </option>
                          ))}
                        </select>
                      )}
                      {migMode === "single" && (
                        <select value={targetUser} onChange={(e) => setTargetUser(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-1.5 bg-white">
                          {data.clients.map((c) => <option key={c.username} value={c.username}>Conta destino: {c.username}</option>)}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              </>
            );
          })()}

          {migMode === "preserve" && planStrategy === "copy" && (inventory.plans?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Planos detectados que serão recriados</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                {(inventory.plans ?? []).slice(0, 9).map((pl) => (
                  <div key={pl.safeName} className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
                    <div className="flex justify-between gap-2 font-semibold text-slate-900"><span className="truncate">{pl.safeName}</span><span className="text-[10px] text-indigo-600 shrink-0">{pl.ownerReseller ? `Revenda: ${pl.ownerReseller}` : "Global"}</span></div>
                    <div className="font-mono text-[11px] text-slate-500">Disco: {pl.diskQuotaMb === "unlimited" ? "∞" : `${pl.diskQuotaMb} MB`} · Dom: {pl.webDomains} · DB: {pl.databases}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto">
            {inventory.sites.map((s) => {
              const alreadyHere = data.sites.some((ex) => ex.domain.toLowerCase() === s.domain.toLowerCase());
              const dbCount = inventory.databases.filter((d) => d.domain === s.domain).length;
              const mailCount = inventory.mails.filter((m) => m.domain === s.domain).length;
              const active = selected.includes(s.domain);
              return (
                <label key={s.domain} className={`cursor-pointer rounded-xl border p-3.5 space-y-1 text-xs ${active ? "border-2 border-teal-500 bg-teal-600/15" : alreadyHere ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200"}`}>
                  <div className="flex items-center justify-between gap-2 font-mono font-semibold">
                    <span className="flex items-center gap-2 truncate"><input type="checkbox" checked={active} onChange={() => toggle(s.domain)} className="accent-teal-600" /><span className="truncate">{s.domain}</span></span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {alreadyHere && <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 font-sans text-[10px] font-semibold">✓ Já migrado</span>}
                      <span className="text-teal-600">PHP {s.phpVersion}</span>
                    </div>
                  </div>
                  {migMode === "reseller-per-site" ? (
                    <div className="text-[11px] text-slate-600 pl-5 truncate">
                      Revenda: <strong>{resellerUser || inventory.accounts?.[0]?.username || "revenda"}</strong> → Cliente: <strong>{s.sysUser || s.owner}</strong> · Plano: <strong>{targetPlan}</strong>
                    </div>
                  ) : (s.accountUser || s.planName) && (
                    <div className="text-[11px] text-slate-600 pl-5 truncate">
                      {s.resellerOwner ? `Revenda: ${s.resellerOwner} → ` : ""}{s.accountUser || s.owner} · Plano: <strong>{s.planName || "default"}</strong>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pl-5 pt-0.5">
                    <span className="text-slate-500">{dbCount} bancos · {mailCount} e-mails</span>
                    {alreadyHere && (
                      <button
                        type="button"
                        disabled={loading || (cutoverMode === "real" && !originFrozen)}
                        title={cutoverMode === "real" && !originFrozen ? "Congele a origem antes de sincronizar em Virada Real" : undefined}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleSyncDomain(s.domain);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-white hover:bg-teal-50 px-2 py-0.5 font-sans text-[11px] font-semibold text-teal-700 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" />Sincronizar
                      </button>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 3 */}
      {step === 3 && jobState && (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-slate-900">{jobState.step}</span>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => setAutoScroll(e.target.checked)}
                  className="accent-teal-600 h-3.5 w-3.5"
                />
                {autoScrollLabel}
              </label>
              <span className="font-mono font-semibold text-teal-600">{jobState.percent}%</span>
            </div>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${jobState.state === "failed" ? "bg-rose-500" : "bg-teal-600"}`} style={{ width: `${jobState.percent}%` }} />
          </div>
          <pre ref={logPreRef} className="rounded-xl bg-slate-900 text-slate-200 p-4 font-mono text-xs max-h-72 overflow-auto whitespace-pre-wrap">{jobState.log || "Aguardando saída..."}</pre>
        </div>
      )}

      {/* STEP 4 */}
      {step === 4 && (
        <div className="space-y-4">
          {jobState?.state === "completed" ? (
            <div className="rounded-2xl bg-white border border-emerald-500/40 shadow-sm p-6 space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 font-semibold">
                <CheckCircle2 className="h-5 w-5" />Migração concluída com sucesso!
              </div>
              <p className="text-sm text-slate-500">Os domínios selecionados já aparecem em <strong>Assinaturas & Domínios</strong>. Teste o funcionamento neste servidor antes de confirmar a virada de DNS na Cloudflare abaixo.</p>
              <div className="flex flex-wrap gap-2 text-xs">
                <button type="button" onClick={handleRunMigration} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 font-medium"><RefreshCw className="h-3.5 w-3.5" />Re-sincronizar delta</button>
                <button type="button" onClick={() => setStep(2)} className="rounded-xl bg-teal-600 text-white px-4 py-2 font-medium">Migrar mais domínios</button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-indigo-200 shadow-sm p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-indigo-700 font-semibold text-sm">
                  <ShieldCheck className="h-4 w-4" />Auditoria, Comparador Visual & Virada de DNS ({auditDomains.length} site(s))
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {effectiveAuditHost
                    ? `Comparação automática Origem (${effectiveAuditHost}) × este servidor MHost — sem precisar reconectar ou re-migrar.`
                    : "Auditando os sites hospedados neste servidor. Conecte um servidor de origem no Passo 1 para habilitar a comparação Origem × Destino."}
                </p>
              </div>
              <button type="button" onClick={() => setStep(inventory ? 2 : 1)} className="rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3.5 py-1.5 text-xs font-semibold">
                {inventory ? "Voltar para Ambiente & Sites" : "Voltar para Conectar Servidor"}
              </button>
            </div>
          )}
          {auditDomains.length > 0 && (
            <MigrationAuditCard
              host={effectiveAuditHost}
              port={effectiveAuditPort}
              sshUser={effectiveAuditUser}
              domains={auditDomains}
              databases={auditDatabases}
            />
          )}
          {auditDomains.length > 0 && effectiveAuditHost && (
            <MigrationFreezeCard
              sshHost={effectiveAuditHost}
              sshPort={effectiveAuditPort}
              sshUser={effectiveAuditUser}
              domains={auditDomains.map((d) => d.domain)}
            />
          )}
          {auditDomains.length > 0 && (
            <MigrationCutoverCard migratedDomains={auditDomains.map((d) => d.domain)} originHost={effectiveAuditHost} />
          )}
        </div>
      )}
    </div>
  );
}
