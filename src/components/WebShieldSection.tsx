"use client";

import { AlertTriangle, Calendar, CheckCircle2, Clock, Loader2, RefreshCw, RotateCcw, Save, Search, Shield, ShieldAlert, ShieldCheck, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { DomainWafRules, DomainWafState, Fail2banTimingConfig, ScanScheduleConfig, ScanScheduleFrequency, WafMode, WebShieldJailId, WebShieldState } from "@/lib/panel/web-shield";
import { useDialog } from "./DialogProvider";

type TabId = "jails" | "waf" | "clamav" | "timings";

const BAN_OPTIONS_SHORT = [
  { label: "10 minutos", sec: 600 },
  { label: "30 minutos", sec: 1800 },
  { label: "1 hora", sec: 3600 },
  { label: "2 horas", sec: 7200 },
  { label: "6 horas", sec: 21600 },
  { label: "12 horas", sec: 43200 },
  { label: "24 horas", sec: 86400 },
  { label: "7 dias", sec: 604800 },
];

const BAN_OPTIONS_LONG = [
  { label: "24 horas", sec: 86400 },
  { label: "3 dias", sec: 259200 },
  { label: "7 dias", sec: 604800 },
  { label: "10 dias", sec: 864000 },
  { label: "30 dias", sec: 2592000 },
];

function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

const WEEKDAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const SCAN_TIMES = [
  { label: "00:00", hour: 0, minute: 0 },
  { label: "01:00", hour: 1, minute: 0 },
  { label: "02:00", hour: 2, minute: 0 },
  { label: "03:00", hour: 3, minute: 0 },
  { label: "03:30 (Recomendado)", hour: 3, minute: 30 },
  { label: "04:00", hour: 4, minute: 0 },
  { label: "05:00", hour: 5, minute: 0 },
  { label: "06:00", hour: 6, minute: 0 },
  { label: "23:00", hour: 23, minute: 0 },
];

function formatScheduleSummary(s?: ScanScheduleConfig): string {
  if (!s || s.frequency === "off") return "Desligado";
  const hm = `${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}`;
  if (s.frequency === "daily") return `Diário (${hm})`;
  if (s.frequency === "weekly") return `Semanal (${WEEKDAYS_SHORT[s.dayOfWeek] || "Dom"} ${hm})`;
  if (s.frequency === "biweekly") return `Quinzenal (dias 1 e 15 às ${hm})`;
  return `Mensal (dia 1 às ${hm})`;
}

function formatScheduleCron(s?: ScanScheduleConfig): string {
  if (!s || s.frequency === "off") return "desativado";
  if (s.frequency === "daily") return `${s.minute} ${s.hour} * * *`;
  if (s.frequency === "weekly") return `${s.minute} ${s.hour} * * ${s.dayOfWeek}`;
  if (s.frequency === "biweekly") return `${s.minute} ${s.hour} 1,15 * *`;
  return `${s.minute} ${s.hour} 1 * *`;
}

export function WebShieldSection() {
  const { confirm } = useDialog();
  const [state, setState] = useState<WebShieldState | null>(null);
  const [timingsForm, setTimingsForm] = useState<Fail2banTimingConfig | null>(null);
  const [scheduleForm, setScheduleForm] = useState<ScanScheduleConfig | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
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
      if (data.banTimings) setTimingsForm(data.banTimings);
      if (data.scanSchedule) setScheduleForm(data.scanSchedule);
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
  const scanStartedAt = state?.scan.startedAt || null;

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
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isScanRunning]);

  useEffect(() => {
    if (!isScanRunning || !scanStartedAt) {
      setElapsedSec(0);
      return;
    }
    const updateElapsed = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - new Date(scanStartedAt).getTime()) / 1000)));
    };
    updateElapsed();
    const t = setInterval(updateElapsed, 1000);
    return () => clearInterval(t);
  }, [isScanRunning, scanStartedAt]);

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
      if (j.state) {
        setState(j.state);
        if (j.state.banTimings) setTimingsForm(j.state.banTimings);
        if (j.state.scanSchedule) setScheduleForm(j.state.scanSchedule);
      }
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
  const eligibleDomains = (state?.domains ?? []).filter((d) => d.owner !== "mhostadmin");
  const panelDomainsCount = (state?.domains.length ?? 0) - eligibleDomains.length;
  const protectedEligible = eligibleDomains.filter((d) => d.mode !== "off").length;
  const protectedDomains = state?.domains.filter((d) => d.mode !== "off").length ?? 0;
  const totalDomains = state?.domains.length ?? 0;
  const shieldStatus: "active" | "partial" | "off" =
    state &&
    activeJails === 3 &&
    protectedEligible === eligibleDomains.length &&
    Boolean(state.scan.scheduleEnabled)
      ? "active"
      : activeJails > 0 || protectedDomains > 0 || Boolean(state?.scan.scheduleEnabled)
        ? "partial"
        : "off";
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
          {shieldStatus === "active" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-1.5 text-xs font-semibold">
              <CheckCircle2 className="h-3.5 w-3.5" />Proteção Recomendada Ativa
            </span>
          )}
          {shieldStatus === "partial" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 px-3 py-1.5 text-xs font-semibold">
              <AlertTriangle className="h-3.5 w-3.5" />Proteção Parcial
            </span>
          )}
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
            className={
              shieldStatus === "active"
                ? "inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3 py-2 text-xs font-medium disabled:opacity-50"
                : shieldStatus === "partial"
                  ? "inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                  : "inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            }
          >
            {busyKey === "enable-recommended" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
            {shieldStatus === "active" ? "Reaplicar" : shieldStatus === "partial" ? "Completar Proteção" : "Ativar Proteção Recomendada"}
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
            <span className={`rounded-full px-2 py-0.5 ${protectedEligible > 0 ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
              {protectedEligible}/{eligibleDomains.length} sites{panelDomainsCount > 0 ? ` (+${panelDomainsCount} painel)` : ""}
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
            {state?.scan.scheduleEnabled ? `Agendamento: ${formatScheduleSummary(state.scanSchedule)}` : "Agendamento automático desativado."}
          </p>
        </div>
      </div>

      {/* Abas */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "jails" as TabId, label: `1. Fail2ban Web Jails (${activeJails}/3)` },
          { id: "waf" as TabId, label: `2. Nginx WAF por Domínio (${totalDomains})` },
          { id: "clamav" as TabId, label: `3. ClamAV Malware Scanner (${activeFindings.length})` },
          { id: "timings" as TabId, label: "4. Tempos de Ban (Fail2ban)" },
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
                    disabled={busyKey !== null || isScanRunning}
                    onClick={() => void runAction("run-scan", { action: "run-scan" })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    {busyKey === "run-scan" || isScanRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                    {busyKey === "run-scan" || isScanRunning ? "Escaneando em segundo plano..." : "Escanear Agora"}
                  </button>
                </div>
              </div>

              {scheduleForm && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Calendar className="h-3.5 w-3.5 text-teal-600" />
                      <span className="font-semibold text-slate-900">Agendamento Automático da Varredura</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${scheduleForm.frequency === "off" ? "bg-slate-200 text-slate-600" : "bg-emerald-50 text-emerald-700"}`}>
                        {scheduleForm.frequency === "off" ? "Desligado" : `Ativo · ${formatScheduleSummary(scheduleForm)}`}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">{formatScheduleCron(scheduleForm)}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 items-end">
                    <label className="space-y-1">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase">Frequência</span>
                      <select
                        value={scheduleForm.frequency}
                        onChange={(e) => setScheduleForm({ ...scheduleForm, frequency: e.target.value as ScanScheduleFrequency })}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="weekly">1x por semana (Padrão)</option>
                        <option value="daily">Diário (1x por dia)</option>
                        <option value="biweekly">Quinzenal (dias 1 e 15)</option>
                        <option value="monthly">Mensal (dia 1)</option>
                        <option value="off">Desligado</option>
                      </select>
                    </label>
                    {scheduleForm.frequency === "weekly" && (
                      <label className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-500 uppercase">Dia da Semana</span>
                        <select
                          value={scheduleForm.dayOfWeek}
                          onChange={(e) => setScheduleForm({ ...scheduleForm, dayOfWeek: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {WEEKDAYS.map((day, idx) => (
                            <option key={day} value={idx}>{day}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {scheduleForm.frequency !== "off" && (
                      <label className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-500 uppercase">Horário</span>
                        <select
                          value={`${scheduleForm.hour}:${scheduleForm.minute}`}
                          onChange={(e) => {
                            const [h, m] = e.target.value.split(":").map(Number);
                            setScheduleForm({ ...scheduleForm, hour: h, minute: m });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {SCAN_TIMES.map((t) => (
                            <option key={t.label} value={`${t.hour}:${t.minute}`}>{t.label}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => void runAction("save-schedule", { action: "save-scan-schedule", schedule: scheduleForm })}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 text-xs font-semibold h-[32px] disabled:opacity-50"
                    >
                      {busyKey === "save-schedule" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      Salvar Agendamento
                    </button>
                  </div>
                </div>
              )}

              {isScanRunning && (
                <div className="rounded-xl bg-slate-50 border border-teal-500/40 p-4 space-y-3">
                  {(() => {
                    const cur = state.scan.progressCurrent ?? 0;
                    const tot = state.scan.progressTotal ?? totalDomains;
                    const pct = tot > 0 ? Math.min(100, Math.round((cur / tot) * 100)) : 0;
                    const stepLabel =
                      state.scan.currentStep === "uploads"
                        ? "Heurística uploads/*.php"
                        : state.scan.currentStep === "clamav"
                          ? `ClamAV (${state.scan.engine})`
                          : "Preparando...";
                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
                            <span className="font-semibold text-slate-900">
                              {state.scan.currentDomain ? (
                                <>Analisando <code className="font-mono text-teal-600">{state.scan.currentDomain}</code></>
                              ) : (
                                "Iniciando varredura..."
                              )}
                            </span>
                          </div>
                          <span className="font-mono font-bold text-teal-600">{pct}%</span>
                        </div>
                        <div className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden">
                          <div className="h-full rounded-full bg-teal-600 transition-all duration-300" style={{ width: `${Math.max(4, pct)}%` }} />
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
                          <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                            <div className="text-slate-400 uppercase text-[10px]">Progresso</div>
                            <div className="font-mono font-semibold text-slate-900">{cur} / {tot} domínios</div>
                          </div>
                          <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                            <div className="text-slate-400 uppercase text-[10px]">Etapa Atual</div>
                            <div className="font-semibold text-slate-900 truncate">{stepLabel}</div>
                          </div>
                          <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                            <div className="text-slate-400 uppercase text-[10px]">Alertas Parciais</div>
                            <div className={`font-semibold ${activeFindings.length > 0 ? "text-amber-600" : "text-slate-900"}`}>{activeFindings.length} encontrado(s)</div>
                          </div>
                          <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                            <div className="text-slate-400 uppercase text-[10px]">Tempo Decorrido</div>
                            <div className="font-mono font-semibold text-slate-900">{formatElapsed(elapsedSec)}</div>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {state.scan.error && !isScanRunning && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span><strong>Aviso do ClamAV:</strong> {state.scan.error}</span>
                </div>
              )}

              {!isScanRunning && activeFindings.length === 0 ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Nenhum arquivo malicioso ou PHP suspeito em uploads pendente de revisão.
                </div>
              ) : activeFindings.length > 0 ? (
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
              ) : null}
            </div>
          )}

          {/* ABA 4: TEMPOS DE BAN (FAIL2BAN) */}
          {tab === "timings" && state && timingsForm && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <Clock className="h-4 w-4 text-teal-600" />
                    Tempos de Bloqueio (Fail2ban)
                  </div>
                  <p className="text-xs text-slate-500">
                    Ajusta duração do ban e nº de tentativas sem alterar <code className="font-mono">jail.local</code> do HestiaCP (validado com <code className="font-mono">fail2ban-client -t</code> + rollback).
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void runAction("reset-timings", { action: "reset-ban-timings" })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />Restaurar Padrão
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void runAction("save-timings", { action: "save-ban-timings", timings: timingsForm })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    {busyKey === "save-timings" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Salvar Tempos de Ban
                  </button>
                </div>
              </div>

              {state.underAttackActive && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>O perfil <strong>Modo Sob Ataque</strong> está ativo e sobrescreve o padrão global para 24h / 3 tentativas até você trocar o perfil de firewall.</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {[
                  { title: "Serviços Padrão", badge: "SSH · Mail · FTP · Painel", desc: "Aplica-se a ssh, exim, dovecot, vsftpd, hestia e phpmyadmin.", banKey: "defaultBanSec" as const, retryKey: "defaultMaxRetry" as const, opts: BAN_OPTIONS_SHORT, min: 2, max: 50 },
                  { title: "Reincidentes (Recidive)", badge: "Ban Longo", desc: "IP com múltiplos bans em 24h recebe bloqueio prolongado.", banKey: "recidiveBanSec" as const, retryKey: "recidiveMaxRetry" as const, opts: BAN_OPTIONS_LONG, min: 2, max: 20 },
                  { title: "mhost-wp-login", badge: "Web Shield", desc: "Força bruta em POST /wp-login.php (falhas 200 em 5 min).", banKey: "wpLoginBanSec" as const, retryKey: "wpLoginMaxRetry" as const, opts: BAN_OPTIONS_SHORT, min: 3, max: 50 },
                  { title: "mhost-xmlrpc-flood", badge: "Web Shield", desc: "Flood em POST /xmlrpc.php (em 2 min; preserva Jetpack).", banKey: "xmlrpcBanSec" as const, retryKey: "xmlrpcMaxRetry" as const, opts: BAN_OPTIONS_SHORT, min: 5, max: 100 },
                  { title: "mhost-web-scanner", badge: "Web Shield", desc: "Robôs varrendo /.env, /.git/, backups e exploits (10 min).", banKey: "scannerBanSec" as const, retryKey: "scannerMaxRetry" as const, opts: BAN_OPTIONS_SHORT, min: 2, max: 50 },
                ].map((item) => (
                  <div key={item.banKey} className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{item.title}</span>
                      <span className="rounded-full bg-teal-50 text-teal-700 px-2 py-0.5 text-[10px] font-semibold">{item.badge}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">{item.desc}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-500 uppercase">Duração</span>
                        <select
                          value={timingsForm[item.banKey]}
                          onChange={(e) => setTimingsForm({ ...timingsForm, [item.banKey]: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                        >
                          {item.opts.map((o) => (
                            <option key={o.sec} value={o.sec}>{o.label}</option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-500 uppercase">Tentativas</span>
                        <input
                          type="number"
                          min={item.min}
                          max={item.max}
                          value={timingsForm[item.retryKey]}
                          onChange={(e) => setTimingsForm({ ...timingsForm, [item.retryKey]: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
