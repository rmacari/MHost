"use client";

import { ArrowRight, CheckCircle2, KeyRound, Play, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { PanelInventory } from "@/lib/adapters/types";
import type { HostingOverview } from "@/lib/panel/types";
import { MigrationCutoverCard } from "./MigrationCutoverCard";

interface Props {
  data: HostingOverview;
  onDone?: () => void;
}

export function UniversalMigratorView({ data, onDone }: Props) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [authMode, setAuthMode] = useState<"password" | "key">("password");
  const [host, setHost] = useState("");
  const [sshUser, setSshUser] = useState("root");
  const [port, setPort] = useState("22");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");

  const [inventory, setInventory] = useState<PanelInventory | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [migMode, setMigMode] = useState<"preserve" | "single">("preserve");
  const [includePlans, setIncludePlans] = useState(true);
  const [includeAccounts, setIncludeAccounts] = useState(true);
  const [includeFiles, setIncludeFiles] = useState(true);
  const [includeDbs, setIncludeDbs] = useState(true);
  const [includeMails, setIncludeMails] = useState(true);
  const [includeAntiSpam, setIncludeAntiSpam] = useState(true);
  const [targetUser, setTargetUser] = useState(data.hostingUser || "mhostadmin");

  const [jobId, setJobId] = useState<string | null>(null);
  const [jobState, setJobState] = useState<{ state: string; percent: number; step: string; log: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      }
    }, 2000);
    return () => clearInterval(t);
  }, [jobId, jobState?.state, onDone]);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    if (!host.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/panel/migrator/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: host.trim(),
          user: sshUser.trim(),
          port: Number(port),
          password: authMode === "password" ? password : "",
          privateKey: authMode === "key" ? privateKey : "",
        }),
      });
      const j = await res.json();
      setPassword("");
      setPrivateKey("");
      if (!res.ok || !j.ok) {
        setError(j.error || j.inventory?.notes?.[0] || "Falha ao conectar no servidor de origem.");
      } else {
        setInventory(j.inventory);
        setSelected((j.inventory.sites ?? []).slice(0, 1).map((s: { domain: string }) => s.domain));
        setStep(2);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRunMigration() {
    if (!inventory || selected.length === 0) return;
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
          mode: (inventory.accounts?.length || inventory.plans?.length) ? migMode : "single",
          targetUser,
          includePlans,
          includeAccounts,
          includeFiles,
          includeDbs,
          includeMails,
          includeAntiSpam: Boolean(inventory.rspamdRulesCount && includeAntiSpam),
          plans: inventory.plans ?? [],
          accounts: inventory.accounts ?? [],
          domains: inventory.sites.filter((s) => selected.includes(s.domain)),
          databases: inventory.databases.filter((d) => selected.includes(d.domain)),
          mails: inventory.mails.filter((m) => selected.includes(m.domain)),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || "Falha ao iniciar migração.");
      } else {
        setJobId(j.jobId);
        setJobState({ state: "running", percent: 5, step: "Iniciando migração...", log: "" });
        setStep(3);
      }
    } finally {
      setLoading(false);
    }
  }

  const toggle = (d: string) =>
    setSelected((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));

  return (
    <div className="space-y-6">
      {/* Stepper */}
      <div className="flex flex-wrap gap-2 text-xs">
        {[
          { n: 1 as const, label: "1. Conectar Servidor" },
          { n: 2 as const, label: "2. Ambiente & Sites" },
          { n: 3 as const, label: "3. Migração ao Vivo" },
          { n: 4 as const, label: "4. Concluir & DNS" },
        ].map((s) => (
          <button key={s.n} type="button" onClick={() => { if (s.n === 1 || (s.n === 2 && inventory) || (s.n >= 3 && jobId)) setStep(s.n); }}
            className={`rounded-xl px-3.5 py-2 font-medium ${step === s.n ? "bg-teal-600 text-white" : "bg-white border border-slate-200 text-slate-500"}`}>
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
          <div className="flex gap-2 text-xs">
            <button type="button" onClick={() => setAuthMode("password")} className={`rounded-xl px-3.5 py-1.5 font-medium ${authMode === "password" ? "bg-teal-50 text-teal-700" : "border border-slate-200 text-slate-500"}`}>Usuário + Senha SSH (Mais fácil)</button>
            <button type="button" onClick={() => setAuthMode("key")} className={`rounded-xl px-3.5 py-1.5 font-medium ${authMode === "key" ? "bg-teal-50 text-teal-700" : "border border-slate-200 text-slate-500"}`}>Chave SSH (Avançado)</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-end">
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Host ou IP do servidor</span><input value={host} onChange={(e) => setHost(e.target.value)} placeholder="servidor.seudominio.com" required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Usuário SSH</span><input value={sshUser} onChange={(e) => setSshUser(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            {authMode === "password" ? (
              <label className="block space-y-1"><span className="text-slate-500 font-medium">Senha SSH (uso único)</span><input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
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
              </span>
              <textarea
                rows={5}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                required
                placeholder={"-----BEGIN OPENSSH PRIVATE KEY-----\n...\n-----END OPENSSH PRIVATE KEY-----"}
                className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs"
              />
              <span className="text-[11px] text-slate-400">
                Salva com permissão restrita (chmod 600) apenas para conectar e migrar deste servidor.
              </span>
            </label>
          )}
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
            const selDbs = inventory.databases.filter((d) => selected.includes(d.domain)).length;
            const selMails = inventory.mails.filter((m) => selected.includes(m.domain)).length;
            return (
              <>
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="text-slate-900 font-semibold">
                      Será migrado agora: <span className="text-teal-600">{selected.length} de {inventory.sites.length} site(s)</span> · {selDbs} banco(s) · {selMails} e-mail(s)
                    </div>
                    <p className="text-[11px] text-slate-500">Apenas os domínios marcados abaixo serão copiados nesta execução.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setSelected(inventory.sites.map((s) => s.domain))} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
                      Selecionar todos ({inventory.sites.length})
                    </button>
                    <button type="button" onClick={() => setSelected([])} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
                      Desmarcar todos
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-4 text-xs text-slate-600">
                    {Boolean(inventory.plans?.length) && (
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={includePlans} onChange={(e) => setIncludePlans(e.target.checked)} className="accent-teal-600" />Planos & cotas ({inventory.plans?.length})</label>
                    )}
                    {Boolean(inventory.accounts?.length) && (
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeAccounts} onChange={(e) => setIncludeAccounts(e.target.checked)} className="accent-teal-600" />Revendas & clientes ({inventory.accounts?.length})</label>
                    )}
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeFiles} onChange={(e) => setIncludeFiles(e.target.checked)} className="accent-teal-600" />Arquivos</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeDbs} onChange={(e) => setIncludeDbs(e.target.checked)} className="accent-teal-600" />Bancos ({selDbs} selecionados)</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeMails} onChange={(e) => setIncludeMails(e.target.checked)} className="accent-teal-600" />E-mails ({selMails} selecionados)</label>
                    {Boolean(inventory.rspamdRulesCount) && (
                      <label className="flex items-center gap-1.5 font-medium text-emerald-700"><input type="checkbox" checked={includeAntiSpam} onChange={(e) => setIncludeAntiSpam(e.target.checked)} className="accent-emerald-600" />Regras Anti-Spam (Rspamd · {inventory.rspamdRulesCount})</label>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {(inventory.plans?.length || inventory.accounts?.length) ? (
                      <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                        <button type="button" onClick={() => setMigMode("preserve")} className={`rounded-lg px-2.5 py-1 font-medium ${migMode === "preserve" ? "bg-teal-600 text-white" : "text-slate-600"}`}>Preservar estrutura</button>
                        <button type="button" onClick={() => setMigMode("single")} className={`rounded-lg px-2.5 py-1 font-medium ${migMode === "single" ? "bg-teal-600 text-white" : "text-slate-600"}`}>Conta única (Admin/Cliente)</button>
                      </div>
                    ) : null}
                    {migMode === "single" || (!inventory.plans?.length && !inventory.accounts?.length) ? (
                      <select value={targetUser} onChange={(e) => setTargetUser(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 bg-white">
                        {data.clients.map((c) => <option key={c.username} value={c.username}>Conta destino: {c.username}</option>)}
                      </select>
                    ) : null}
                    <button type="button" disabled={loading || selected.length === 0} onClick={handleRunMigration} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 font-medium disabled:opacity-50">
                      <Play className="h-3.5 w-3.5" />Migrar {selected.length} site(s)
                    </button>
                  </div>
                </div>
              </>
            );
          })()}

          {migMode === "preserve" && (inventory.plans?.length ?? 0) > 0 && (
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
              const dbCount = inventory.databases.filter((d) => d.domain === s.domain).length;
              const mailCount = inventory.mails.filter((m) => m.domain === s.domain).length;
              const active = selected.includes(s.domain);
              return (
                <label key={s.domain} className={`cursor-pointer rounded-xl border p-3.5 space-y-1 text-xs ${active ? "border-2 border-teal-500 bg-teal-600/15" : "border-slate-200"}`}>
                  <div className="flex items-center justify-between gap-2 font-mono font-semibold">
                    <span className="flex items-center gap-2 truncate"><input type="checkbox" checked={active} onChange={() => toggle(s.domain)} className="accent-teal-600" /><span className="truncate">{s.domain}</span></span>
                    <span className="text-teal-600 shrink-0">PHP {s.phpVersion}</span>
                  </div>
                  {(s.accountUser || s.planName) && (
                    <div className="text-[11px] text-slate-600 pl-5 truncate">
                      {s.resellerOwner ? `Revenda: ${s.resellerOwner} → ` : ""}{s.accountUser || s.owner} · Plano: <strong>{s.planName || "default"}</strong>
                    </div>
                  )}
                  <div className="text-slate-500 pl-5">{dbCount} bancos · {mailCount} e-mails</div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 3 */}
      {step === 3 && jobState && (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold text-slate-900">{jobState.step}</span>
            <span className="font-mono font-semibold text-teal-600">{jobState.percent}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full transition-all ${jobState.state === "failed" ? "bg-rose-500" : "bg-teal-600"}`} style={{ width: `${jobState.percent}%` }} />
          </div>
          <pre className="rounded-xl bg-slate-900 text-slate-200 p-4 font-mono text-xs max-h-72 overflow-auto whitespace-pre-wrap">{jobState.log || "Aguardando saída..."}</pre>
        </div>
      )}

      {/* STEP 4 */}
      {step === 4 && (
        <div className="space-y-4">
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
          {jobState?.state === "completed" && selected.length > 0 && (
            <MigrationCutoverCard migratedDomains={selected} />
          )}
        </div>
      )}
    </div>
  );
}
