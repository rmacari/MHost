"use client";

import { ArrowUpCircle, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

interface UpdatesState {
  mhostVersion: string;
  gitCommit: string;
  gitConnected: boolean;
  aptUpgradableCount: number;
  aptPackages: string[];
  rebootRequired: boolean;
  upgradeRunning?: boolean;
  upgradeStatus?: string;
  upgradeLog?: string;
  mhostUpdateRunning?: boolean;
  mhostUpdateStatus?: string;
  mhostUpdateLog?: string;
}

export function UpdatesCard() {
  const [info, setInfo] = useState<UpdatesState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [waitingReload, setWaitingReload] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/panel/updates", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as UpdatesState;
        setInfo(data);
        if (waitingReload && !data.mhostUpdateRunning && data.mhostUpdateStatus === "done") {
          window.location.reload();
        }
      }
    } catch {
      // server restarting — keep polling until back online
    }
  }, [waitingReload]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!info?.upgradeRunning && !info?.mhostUpdateRunning && !waitingReload) return;
    const t = setInterval(() => { load(); }, 2500);
    return () => clearInterval(t);
  }, [info?.upgradeRunning, info?.mhostUpdateRunning, waitingReload, load]);

  async function run(action: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (action === "mhost-update" && j.ok) setWaitingReload(true);
      await load();
    } catch {
      setMsg("Erro de comunicação ao solicitar atualização. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  const running = Boolean(info?.upgradeRunning);
  const selfRunning = Boolean(info?.mhostUpdateRunning) || waitingReload;

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Central de Atualizações (MHost & Servidor)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Atualizações de segurança dentro da mesma versão LTS (sem troca de versão do sistema operacional e sem reboot automático).
          </p>
        </div>
        <button type="button" disabled={busy || running} onClick={() => run("apt-refresh")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${busy || running ? "animate-spin" : ""}`} />Verificar atualizações
        </button>
      </div>

      {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">{msg}</div>}

      {(selfRunning || (info?.mhostUpdateLog && info.mhostUpdateStatus && info.mhostUpdateStatus !== "idle")) && (
        <div className={`rounded-xl border p-4 space-y-2 ${selfRunning ? "border-teal-500/40 bg-teal-50/60" : info?.mhostUpdateStatus === "error" ? "border-rose-300 bg-rose-50/60" : "border-emerald-300 bg-emerald-50/50"}`}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 flex items-center gap-2">
              {selfRunning && <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-600" />}
              {selfRunning ? "Atualizando painel MHost (GitHub → Build → Reinício)..." : info?.mhostUpdateStatus === "error" ? "Atualização do MHost encerrou com erro" : "MHost atualizado com sucesso!"}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-slate-500">{selfRunning ? "Em andamento" : info?.mhostUpdateStatus}</span>
              {!selfRunning && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/panel/updates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mhost-dismiss" }) });
                    setInfo((prev) => (prev ? { ...prev, mhostUpdateStatus: "idle", mhostUpdateLog: "" } : prev));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  <X className="h-3 w-3" />Fechar
                </button>
              )}
            </div>
          </div>
          {info?.mhostUpdateLog && (
            <pre className="rounded-lg bg-slate-900 text-slate-200 p-3 text-[11px] font-mono overflow-x-auto max-h-44 overflow-y-auto leading-relaxed">
              {info.mhostUpdateLog}
            </pre>
          )}
        </div>
      )}

      {(running || (info?.upgradeLog && info.upgradeStatus && info.upgradeStatus !== "idle")) && (
        <div className={`rounded-xl border p-4 space-y-2 ${running ? "border-teal-500/40 bg-teal-50/60" : info?.upgradeStatus === "error" ? "border-rose-300 bg-rose-50/60" : "border-emerald-300 bg-emerald-50/50"}`}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 flex items-center gap-2">
              {running && <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-600" />}
              {running ? "Aplicando atualizações do servidor em segundo plano..." : info?.upgradeStatus === "error" ? "Última atualização encerrou com erro" : "Última atualização concluída"}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-slate-500">{running ? "Em andamento" : info?.upgradeStatus}</span>
              {!running && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/panel/updates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "apt-dismiss" }) });
                    setInfo((prev) => (prev ? { ...prev, upgradeStatus: "idle", upgradeLog: "" } : prev));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                  title="Fechar log"
                >
                  <X className="h-3 w-3" />Fechar
                </button>
              )}
            </div>
          </div>
          {info?.upgradeLog && (
            <pre className="rounded-lg bg-slate-900 text-slate-200 p-3 text-[11px] font-mono overflow-x-auto max-h-44 overflow-y-auto leading-relaxed">
              {info.upgradeLog}
            </pre>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900">Painel MHost</span>
            <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 font-mono">v{info?.mhostVersion ?? "1.2.0"}</span>
          </div>
          <p className="text-slate-500">
            {info?.gitConnected ? `Conectado ao Git (${info.gitCommit})` : "Instalação local sincronizada (conecte ao GitHub para update 1-clique)."}
          </p>
          <button type="button" disabled={busy || running || selfRunning} onClick={() => run("mhost-update", "Atualizar e reiniciar o painel MHost agora?")} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2 font-medium disabled:opacity-50">
            <ArrowUpCircle className="h-3.5 w-3.5" />{selfRunning ? "Atualizando MHost..." : "Atualizar MHost"}
          </button>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900">Sistema & Serviços (APT)</span>
            <span className={`rounded-full px-2.5 py-0.5 font-mono ${info && info.aptUpgradableCount > 0 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
              {info ? (info.aptUpgradableCount > 0 ? `${info.aptUpgradableCount} pendente(s)` : "Atualizado") : "Verificando..."}
            </span>
          </div>
          <p className="text-slate-500 font-mono truncate">
            {info?.aptPackages?.length ? info.aptPackages.slice(0, 6).join(", ") : "Nenhum pacote pendente."}
            {info?.rebootRequired ? " · Reboot recomendado" : ""}
          </p>
          <button type="button" disabled={busy || running || !info || info.aptUpgradableCount === 0} onClick={() => run("apt-upgrade", `Aplicar ${info?.aptUpgradableCount} atualização(ões) de segurança do servidor agora?`)} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white py-2 font-medium disabled:opacity-50">
            <ArrowUpCircle className="h-3.5 w-3.5" />{running ? "Atualizando servidor..." : "Aplicar atualizações do servidor"}
          </button>
        </div>
      </div>
    </div>
  );
}
