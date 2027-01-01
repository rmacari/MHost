"use client";

import { Loader2, RefreshCw, RotateCcw, Snowflake } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDialog } from "./DialogProvider";

interface Props {
  sshHost: string;
  sshPort: number;
  sshUser: string;
  domains: string[];
  onFrozenChange?: (frozen: boolean) => void;
}

export function MigrationFreezeCard({ sshHost, sshPort, sshUser, domains, onFrozenChange }: Props) {
  const dialog = useDialog();
  const onFrozenChangeRef = useRef(onFrozenChange);
  useEffect(() => {
    onFrozenChangeRef.current = onFrozenChange;
  }, [onFrozenChange]);
  const [frozen, setFrozen] = useState(false);
  const [targetIp, setTargetIp] = useState("");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [web503, setWeb503] = useState(true);
  const [dbReadOnly, setDbReadOnly] = useState(true);
  const [stopDovecot, setStopDovecot] = useState(true);
  const [smtpEnabled, setSmtpEnabled] = useState(true);
  const [smtpMode, setSmtpMode] = useState<"relay" | "hold">("relay");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [log, setLog] = useState("");
  const [error, setError] = useState("");

  const checkStatus = useCallback(async () => {
    if (!sshHost.trim()) return;
    setChecking(true);
    setError("");
    try {
      const res = await fetch("/api/panel/migrator/freeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "status", host: sshHost, port: sshPort, sshUser }),
      });
      const json = await res.json();
      if (json.ok) {
        const isF = Boolean(json.frozen);
        setFrozen(isF);
        onFrozenChangeRef.current?.(isF);
        if (json.targetIp) setTargetIp(json.targetIp);
      }
    } catch {
      // silent status check
    } finally {
      setChecking(false);
    }
  }, [sshHost, sshPort, sshUser]);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    if (!frozen) {
      setElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [frozen]);

  async function runFreeze() {
    const ok = await dialog.confirm({
      title: "Ativar Modo Congelamento na origem?",
      message: `Isso aplicará as proteções selecionadas em ${sshHost} (${domains.length} domínio(s)) com backup automático em /root/mhost-freeze-backup/ para rollback em 1 clique.`,
      confirmLabel: "Ativar Congelamento",
      cancelLabel: "Cancelar",
      tone: "teal",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/panel/migrator/freeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "freeze",
          host: sshHost,
          port: sshPort,
          sshUser,
          domains,
          options: {
            web503,
            dbReadOnly,
            stopDovecot,
            smtpAction: smtpEnabled ? smtpMode : "none",
          },
        }),
      });
      const json = await res.json();
      if (json.log) setLog(json.log);
      if (json.targetIp) setTargetIp(json.targetIp);
      if (json.ok) {
        setFrozen(true);
        onFrozenChange?.(true);
      } else {
        setError(json.error || "Falha ao ativar congelamento.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro de rede ao congelar origem.");
    } finally {
      setBusy(false);
    }
  }

  async function runUnfreeze() {
    const ok = await dialog.confirm({
      title: "Abortar / Descongelar origem (Rollback)?",
      message: `Isso restaurará os .htaccess originais, MariaDB (read_only=OFF), Dovecot e SMTP em ${sshHost}. Use somente se precisar cancelar a virada ou voltar o DNS para a origem.`,
      confirmLabel: "Sim, descongelar origem",
      cancelLabel: "Cancelar",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/panel/migrator/freeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unfreeze", host: sshHost, port: sshPort, sshUser }),
      });
      const json = await res.json();
      if (json.log) setLog(json.log);
      if (json.ok) {
        setFrozen(false);
        onFrozenChange?.(false);
      } else {
        setError(json.error || "Falha ao reverter congelamento.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro de rede ao descongelar origem.");
    } finally {
      setBusy(false);
    }
  }

  if (!sshHost.trim()) return null;

  const timerLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  return (
    <div className={`rounded-2xl bg-white border shadow-sm p-5 space-y-4 ${frozen ? "border-sky-400" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Snowflake className="h-4 w-4 text-sky-600" />
            Modo Congelamento — Janela de Virada Zero-Perda
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Impede alterações em sites, bancos e e-mails na origem (<strong className="font-mono text-slate-700">{sshHost}</strong>) durante o rsync final e a virada de DNS.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              frozen ? "border-sky-300 bg-sky-50 text-sky-700" : "border-slate-200 bg-slate-50 text-slate-500"
            }`}
          >
            {frozen ? "🧊 Origem CONGELADA" : "○ Origem normal"}
          </span>
          <button
            type="button"
            disabled={checking || busy}
            onClick={() => void checkStatus()}
            title="Reverificar status na origem"
            className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 hover:border-teal-500 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <div className={`rounded-xl border px-3 py-2 flex items-center gap-2 font-semibold ${frozen ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-sky-300 bg-sky-50 text-sky-700"}`}>
          <span className="h-5 w-5 rounded-full border border-current flex items-center justify-center text-[10px] font-bold shrink-0">1</span>
          Congelar Origem
        </div>
        <div className={`rounded-xl border px-3 py-2 flex items-center gap-2 font-semibold ${frozen ? "border-sky-300 bg-sky-50 text-sky-700" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
          <span className="h-5 w-5 rounded-full border border-current flex items-center justify-center text-[10px] font-bold shrink-0">2</span>
          Rsync + DB Final
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center gap-2 text-slate-500">
          <span className="h-5 w-5 rounded-full border border-current flex items-center justify-center text-[10px] font-bold shrink-0">3</span>
          Virar DNS Cloudflare
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center gap-2 text-slate-500">
          <span className="h-5 w-5 rounded-full border border-current flex items-center justify-center text-[10px] font-bold shrink-0">4</span>
          Origem em Standby (24–48h)
        </div>
      </div>

      {frozen && (
        <div className="rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
          <div>
            <strong>Origem congelada com segurança</strong> — backup salvo em <code className="font-mono">/root/mhost-freeze-backup/</code>.
            <div className="text-[11px] opacity-85 mt-0.5">Agora rode o Sync Final e depois vire o DNS no card do Cloudflare abaixo.</div>
          </div>
          <span className="font-mono font-bold text-sm">{timerLabel}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <label className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" checked={web503} disabled={busy || frozen} onChange={(e) => setWeb503(e.target.checked)} className="mt-0.5 h-4 w-4 accent-sky-600" />
          <div>
            <div className="font-bold text-slate-900">Web em Manutenção (HTTP 503)</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Ativa tela 503 (<code>Retry-After: 120</code>, libera <code>/.well-known/</code>) nos domínios selecionados na origem.</div>
          </div>
        </label>

        <label className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" checked={dbReadOnly} disabled={busy || frozen} onChange={(e) => setDbReadOnly(e.target.checked)} className="mt-0.5 h-4 w-4 accent-sky-600" />
          <div>
            <div className="font-bold text-slate-900">MariaDB em Somente Leitura</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Aplica <code>SET GLOBAL read_only = ON</code> na origem (impede gravações; <code>mysqldump</code> continua lendo normal).</div>
          </div>
        </label>

        <label className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" checked={stopDovecot} disabled={busy || frozen} onChange={(e) => setStopDovecot(e.target.checked)} className="mt-0.5 h-4 w-4 accent-sky-600" />
          <div>
            <div className="font-bold text-slate-900">Pausar IMAP / POP3 na Origem (Dovecot)</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Impede clientes de mexer nas caixas antigas durante o rsync final do Maildir.</div>
          </div>
        </label>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start gap-2.5">
          <input type="checkbox" checked={smtpEnabled} disabled={busy || frozen} onChange={(e) => setSmtpEnabled(e.target.checked)} className="mt-0.5 h-4 w-4 accent-sky-600 cursor-pointer" />
          <div className="flex-1 min-w-0">
            <div className="font-bold text-slate-900">E-mail de Entrada na Origem (Porta 25)</div>
            <select
              value={smtpMode}
              disabled={busy || frozen || !smtpEnabled}
              onChange={(e) => setSmtpMode(e.target.value as "relay" | "hold")}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-800 disabled:opacity-50"
            >
              <option value="relay">Encaminhar (SMTP Relay) → {targetIp || "Novo Servidor"} (Zero perda)</option>
              <option value="hold">Reter na fila temporariamente (451 / Hold)</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 font-medium">{error}</div>
      )}

      {log && (
        <pre className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-700 overflow-x-auto max-h-40 whitespace-pre-wrap">
          {log}
        </pre>
      )}

      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] text-slate-500">
          Após virar o DNS com sucesso, deixe a origem em standby por 24–48h. Use <strong>Rollback</strong> só se precisar abortar a virada.
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {!frozen ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runFreeze()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Snowflake className="h-3.5 w-3.5" />}
              {busy ? "Congelando origem..." : "Ativar Congelamento na Origem"}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runUnfreeze()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 px-4 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
              {busy ? "Revertendo..." : "Abortar / Descongelar Origem (Rollback)"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
