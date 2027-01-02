"use client";

import { AlertTriangle, Calendar, CheckCircle2, Loader2, RefreshCw, Search, Shield, ShieldAlert, ShieldCheck, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { DomainWafRules, DomainWafState, WafMode, WebShieldJailId, WebShieldState } from "@/lib/panel/web-shield";
import { useDialog } from "./DialogProvider";

type TabId = "jails" | "waf" | "clamav";

export function WebShieldSection() {
  const { confirm } = useDialog();
  const [state, setState] = useState<WebShieldState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("jails");
  const [domainQuery, setDomainQuery] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/panel/web-shield", { cache: "no-store" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Falha ao carregar MHost Web Shield.");
      }
      const data = (await res.json()) as WebShieldState;
      setState(data);
    } catch (err) {
      setFeedback({ tone: "err", text: err instanceof Error ? err.message : "Erro ao carregar Web Shield." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const isScanRunning = state?.scan.status === "running";

  useEffect(() => {
    if (!isScanRunning) return;
    let cancelled = false;
    let inFlight = false;
    const timer = setInterval(() => {
      if (inFlight || cancelled) return;
      inFlight = true;
      void fetch("/api/panel/web-shield", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: WebShieldState | null) => {
          if (!cancelled && data) setState(data);
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isScanRunning]);

  async function runAction(key: string, payload: Record<string, unknown>) {
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await fetch("/api/panel/web-shield", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = (await res.json().catch(() => ({}))) as { message?: string; error?: string; state?: WebShieldState };
      if (!res.ok) throw new Error(j.error || "Falha ao executar ação.");
      if (j.state) setState(j.state);
      if (j.message) setFeedback({ tone: "ok", text: j.message });
    } catch (err) {
      setFeedback({ tone: "err", text: err instanceof Error ? err.message : "Erro ao executar ação." });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleEnableRecommended() {
    const ok = await confirm({
      title: "Ativar Proteção Recomendada do MHost Web Shield?",
      message:
        "Ativa as 3 jails Fail2ban Web (com proteção Cloudflare), aplica Nginx WAF seguro por domínio (mantendo XML-RPC em sites com Jetpack e modo Monitor em Nextcloud/Dolibarr/EspoCRM) e ativa a varredura semanal do ClamAV.",
      confirmLabel: "Ativar agora",
      tone: "dark",
    });
    if (ok) {
      await runAction("enable-recommended", { action: "enable-recommended" });
    }
  }

  async function handleToggleJail(jailId: WebShieldJailId, nextEnabled: boolean) {
    await runAction(`jail:${jailId}`, { action: "toggle-jail", jailId, enabled: nextEnabled });
  }

  async function handleSetDomainWaf(d: DomainWafState, mode: WafMode, rules: DomainWafRules) {
    await runAction(`waf:${d.owner}/${d.domain}`, {
      action: "set-domain-waf",
      owner: d.owner,
      domain: d.domain,
      mode,
      rules,
    });
  }

  const activeJails = state?.jails.filter((j) => j.enabled).length ?? 0;
  const totalBanned = state?.jails.reduce((acc, j) => acc + j.currentlyBanned, 0) ?? 0;
  const protectedDomains = state?.domains.filter((d) => d.mode !== "off").length ?? 0;
  const totalDomains = state?.domains.length ?? 0;
  const activeFindings = state?.scan.findings.filter((f) => !f.whitelisted) ?? [];
  const filteredDomains = (state?.domains ?? []).filter((d) => {
    const q = domainQuery.trim().toLowerCase();
    if (!q) return true;
    return d.domain.toLowerCase().includes(q) || d.owner.toLowerCase().includes(q) || d.stack.join(" ").toLowerCase().includes(q);
  });

  return (
    <div className="rounded-2xl bg-white border border-teal-500/40 shadow-sm p-5 space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-teal-600" />
            <h2 className="font-semibold text-sm text-slate-900">MHost Web Shield — Proteção HTTP/HTTPS em 3 Camadas</h2>
            <span className="rounded-full bg-teal-50 text-teal-700 px-2.5 py-0.5 text-[11px] font-semibold">Fail2ban + WAF + ClamAV</span>
          </div>
          <p className="text-xs text-slate-500">
            Protege sites WordPress, Laravel, CRM e PHP contra força bruta, scanners, exploits e malware sem quebrar Elementor, Jetpack ou Nextcloud.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || busyKey !== null}
            onClick={() => void loadState()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3 py-2 text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Atualizar
          </button>
          <button
            type="button"
            disabled={loading || busyKey !== null}
            onClick={() => void handleEnableRecommended()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {busyKey === "enable-recommended" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
            Ativar Proteção Recomendada
          </button>
        </div>
      </div>

      {feedback && (
        <div className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${feedback.tone === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}>
          {feedback.tone === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Cards de resumo das 3 camadas */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>CAMADA 1 · FAIL2BAN WEB</span>
            <span className={`rounded-full px-2 py-0.5 ${activeJails > 0 ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
              {activeJails}/3 ativas
            </span>
          </div>
          <div className="text-lg font-bold text-slate-900">{totalBanned} IP(s) banido(s)</div>
          <p className="text-[11px] text-slate-500">
            {state?.cloudflareRealIpActive ? "Cloudflare Real-IP detectado e protegido." : "Proteção de loopback e whitelist ativa."}
          </p>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>CAMADA 2 · NGINX WAF LEVE</span>
            <span className={`rounded-full px-2 py-0.5 ${protectedDomains > 0 ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
              {protectedDomains}/{totalDomains} domínios
            </span>
          </div>
          <div className="text-lg font-bold text-slate-900">4 Regras Seguras</div>
          <p className="text-[11px] text-slate-500">Sem inspeção de POST body · Jetpack detectado automaticamente.</p>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>CAMADA 3 · CLAMAV WEB SCAN</span>
            <span className={`rounded-full px-2 py-0.5 ${isScanRunning ? "bg-teal-50 text-teal-700" : activeFindings.length > 0 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
              {isScanRunning ? "Escaneando..." : activeFindings.length > 0 ? `${activeFindings.length} alerta(s)` : "Limpo"}
            </span>
          </div>
          <div className="text-lg font-bold text-slate-900">{state?.clamavActive ? "clamdscan ativo" : "clamscan"}</div>
          <p className="text-[11px] text-slate-500">
            {state?.scan.scheduleEnabled ? "Agendamento semanal ativo (Dom 03:30)." : "Agendamento semanal desativado."}
          </p>
        </div>
      </div>

      {/* Abas */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "jails" as TabId, label: `1. Fail2ban Web Jails (${activeJails}/3)` },
          { id: "waf" as TabId, label: `2. Nginx WAF por Domínio (${totalDomains})` },
          { id: "clamav" as TabId, label: `3. ClamAV Malware Scanner (${activeFindings.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === item.id ? "bg-teal-600 text-white" : "bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && !state ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />Carregando estado real do MHost Web Shield...
        </div>
      ) : (
        <>
          {/* ABA 1: FAIL2BAN WEB JAILS */}
          {tab === "jails" && state && (
            <div className="space-y-3">
              <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900 flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Anti-Bloqueio Cloudflare:</strong> todas as faixas IPv4/IPv6 da Cloudflare, Automattic/Jetpack, loopback e sua Whitelist entram automaticamente no <code className="font-mono">ignoreip</code> das jails web.
                </span>
              </div>
              {state.jails.map((jail) => (
                <div key={jail.id} className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">{jail.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${jail.enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
                        {jail.enabled ? `Ativa · ${jail.currentlyBanned} banido(s)` : "Inativa"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">{jail.description}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleToggleJail(jail.id, !jail.enabled)}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                      jail.enabled ? "bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100" : "bg-emerald-600 text-white hover:bg-emerald-700"
                    }`}
                  >
                    {busyKey === `jail:${jail.id}` ? "Aplicando..." : jail.enabled ? "Desativar" : "Ativar"}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* ABA 2: NGINX WAF POR DOMÍNIO */}
          {tab === "waf" && state && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  Preserva <code className="font-mono">/.well-known/</code>, <code className="font-mono">/wp-json/</code>, <code className="font-mono">admin-ajax.php</code> e regras customizadas (<code className="font-mono">nginx.ssl.conf_security</code>).
                </p>
                <div className="relative min-w-56">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={domainQuery}
                    onChange={(e) => setDomainQuery(e.target.value)}
                    placeholder="Filtrar domínio ou stack..."
                    className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500 uppercase">
                      <th className="py-2 pr-3">Domínio</th>
                      <th className="py-2 pr-3">Stack</th>
                      <th className="py-2 pr-3">Modo WAF</th>
                      <th className="py-2 pr-3">XML-RPC</th>
                      <th className="py-2 pr-3">PHP Uploads</th>
                      <th className="py-2">Sensíveis / SQLi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDomains.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                          Nenhum domínio encontrado para este filtro.
                        </td>
                      </tr>
                    ) : (
                      filteredDomains.map((d) => {
                        const isRowBusy = busyKey === `waf:${d.owner}/${d.domain}`;
                        return (
                          <tr key={`${d.owner}/${d.domain}`}>
                            <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                              <span className="inline-flex items-center gap-1.5">
                                {d.domain}
                                {isRowBusy && <Loader2 className="h-3 w-3 animate-spin text-teal-600" />}
                              </span>
                              <div className="text-[10px] font-sans font-normal text-slate-400">{d.owner}</div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="flex flex-wrap gap-1">
                                {d.stack.map((s) => (
                                  <span
                                    key={s}
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      s === "Jetpack"
                                        ? "bg-amber-50 text-amber-700"
                                        : s === "Painel MHost"
                                          ? "bg-slate-200 text-slate-700"
                                          : "bg-indigo-50 text-indigo-700"
                                    }`}
                                  >
                                    {s}
                                  </span>
                                ))}
                                {d.hasCustomSecurity && (
                                  <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold bg-teal-50 text-teal-700">+security</span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
                                {(["off", "monitor", "block"] as WafMode[]).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    disabled={busyKey !== null}
                                    onClick={() => void handleSetDomainWaf(d, m, d.rules)}
                                    className={`px-2 py-1 text-[11px] font-semibold disabled:opacity-50 ${
                                      d.mode === m
                                        ? m === "block"
                                          ? "bg-emerald-600 text-white"
                                          : m === "monitor"
                                            ? "bg-amber-500 text-white"
                                            : "bg-slate-700 text-white"
                                        : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                                    }`}
                                  >
                                    {m === "off" ? "Off" : m === "monitor" ? "Monitor" : "Bloquear"}
                                  </button>
                                ))}
                              </div>
                            </td>
                          <td className="py-2.5 pr-3">
                            <button
                              type="button"
                              disabled={busyKey !== null || d.mode === "off"}
                              onClick={() => void handleSetDomainWaf(d, d.mode, { ...d.rules, blockXmlRpc: !d.rules.blockXmlRpc })}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
                                d.rules.blockXmlRpc ? "bg-emerald-50 text-emerald-700" : d.hasJetpack ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {d.rules.blockXmlRpc ? "Bloqueado" : d.hasJetpack ? "Liberado (Jetpack)" : "Liberado"}
                            </button>
                          </td>
                          <td className="py-2.5 pr-3">
                            <button
                              type="button"
                              disabled={busyKey !== null || d.mode === "off"}
                              onClick={() => void handleSetDomainWaf(d, d.mode, { ...d.rules, phpInUploads: !d.rules.phpInUploads })}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
                                d.rules.phpInUploads ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {d.rules.phpInUploads ? "Bloqueado" : "Liberado"}
                            </button>
                          </td>
                          <td className="py-2.5">
                            <button
                              type="button"
                              disabled={busyKey !== null || d.mode === "off"}
                              onClick={() =>
                                void handleSetDomainWaf(d, d.mode, {
                                  ...d.rules,
                                  sensitiveFiles: !d.rules.sensitiveFiles,
                                  sqliTraversal: !d.rules.sensitiveFiles,
                                })
                              }
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
                                d.rules.sensitiveFiles ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {d.rules.sensitiveFiles ? "Ativo" : "Inativo"}
                            </button>
                          </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ABA 3: CLAMAV MALWARE SCANNER */}
          {tab === "clamav" && state && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500">
                  Última varredura:{" "}
                  <strong className="text-slate-900">
                    {state.scan.lastRunAt ? new Date(state.scan.lastRunAt).toLocaleString("pt-BR") : "Ainda não executada"}
                  </strong>{" "}
                  ({state.scan.scannedDomains} domínios)
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void runAction("schedule", { action: "toggle-scan-schedule", enabled: !state.scan.scheduleEnabled })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    {state.scan.scheduleEnabled ? "Semanal (Dom 03:30): Ativo" : "Ativar Scan Semanal"}
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null || isScanRunning}
                    onClick={() => void runAction("run-scan", { action: "run-scan" })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    {busyKey === "run-scan" || isScanRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                    {busyKey === "run-scan" || isScanRunning ? "Escaneando em segundo plano..." : "Escanear Agora"}
                  </button>
                </div>
              </div>

              {state.scan.error && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span><strong>Aviso do ClamAV:</strong> {state.scan.error}</span>
                </div>
              )}

              {activeFindings.length === 0 ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Nenhum arquivo malicioso ou PHP suspeito em uploads pendente de revisão.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500 uppercase">
                        <th className="py-2 pr-3">Domínio</th>
                        <th className="py-2 pr-3">Arquivo</th>
                        <th className="py-2 pr-3">Detecção</th>
                        <th className="py-2">Ação Segura</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeFindings.map((f) => (
                        <tr key={f.id}>
                          <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{f.domain}</td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600 break-all">{f.relativePath}</td>
                          <td className="py-2.5 pr-3">
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${f.severity === "high" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>
                              {f.signature}
                            </span>
                          </td>
                          <td className="py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                disabled={busyKey !== null || isScanRunning}
                                onClick={async () => {
                                  if (await confirm({
                                    title: "Mover arquivo para Quarentena?",
                                    message: `O arquivo ${f.relativePath} será movido para /var/lib/mhost/quarantine/ com permissão 000 (não será apagado).`,
                                    confirmLabel: "Mover p/ Quarentena",
                                    tone: "danger",
                                  })) {
                                    await runAction(`q:${f.id}`, { action: "quarantine-file", fullPath: f.fullPath });
                                  }
                                }}
                                className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                              >
                                Quarentena
                              </button>
                              <button
                                type="button"
                                disabled={busyKey !== null || isScanRunning}
                                onClick={() => void runAction(`w:${f.id}`, { action: "whitelist-finding", fullPath: f.fullPath })}
                                className="rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-2.5 py-1 text-[11px] font-medium disabled:opacity-50"
                              >
                                Ignorar
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
