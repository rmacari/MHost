"use client";

import { ArrowUpCircle, CheckCircle2, Clock, RefreshCw, ShieldAlert, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n/context";
import pkg from "../../package.json";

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
  autoUpdateEnabled?: boolean;
  autoUpdateHour?: number;
  lastCheckAt?: string | null;
  updateAvailable?: boolean;
  remoteCommit?: string | null;
  aptAutoUpdateEnabled?: boolean;
  aptAutoUpdateHour?: number;
  aptLastRunAt?: string | null;
  serverTimezone?: string;
}

interface ConfirmDialog {
  action: "mhost-update" | "apt-upgrade";
  title: string;
  subtitle: string;
  description: string;
  confirmLabel: string;
  tone: "teal" | "dark";
}

function formatCheckTime(iso?: string | null): string {
  if (!iso) return "Ainda não verificada";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function UpdatesCard() {
  const { t } = useI18n();
  const [info, setInfo] = useState<UpdatesState | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "info" | "error"; text: string } | null>(null);
  const [waitingReload, setWaitingReload] = useState(false);
  const [dialog, setDialog] = useState<ConfirmDialog | null>(null);
  const [savingAuto, setSavingAuto] = useState(false);

  useEffect(() => {
    try {
      const savedMsg = window.sessionStorage.getItem("mhost_update_result");
      if (savedMsg) {
        window.sessionStorage.removeItem("mhost_update_result");
        setBanner({ kind: "ok", text: savedMsg });
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDialog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/panel/updates", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as UpdatesState;
        setInfo(data);
        if (waitingReload && !data.mhostUpdateRunning && data.mhostUpdateStatus === "done") {
          try {
            window.sessionStorage.setItem("mhost_return_view", "server");
            window.sessionStorage.setItem(
              "mhost_update_result",
              `MHost atualizado com sucesso para v${data.mhostVersion} (${data.gitCommit})!`,
            );
          } catch {
            // ignore storage errors
          }
          await fetch("/api/panel/updates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mhost-dismiss" }) }).catch(() => {});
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

  async function executeAction(action: string, label: string) {
    setDialog(null);
    setBusy(true);
    setBusyMessage(label);
    setBanner(null);
    try {
      const res = await fetch("/api/panel/updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = await res.json();
      if (!j.ok) {
        setBanner({ kind: "error", text: j.message || j.error || "Falha ao executar operação." });
      } else if (action === "mhost-update") {
        if (j.upToDate) {
          setBanner({ kind: "ok", text: j.message });
        } else {
          setWaitingReload(true);
          setBanner({ kind: "info", text: j.message });
        }
      } else {
        setBanner({ kind: j.upToDate ? "ok" : "info", text: j.message || "Concluído." });
      }
      await load();
    } catch {
      setBanner({ kind: "error", text: "Erro de comunicação ao solicitar atualização. Tente novamente." });
    } finally {
      setBusy(false);
      setBusyMessage(null);
    }
  }

  async function checkAll() {
    setBusy(true);
    setBusyMessage("Verificando atualizações do MHost (GitHub) e pacotes do servidor (APT)...");
    setBanner(null);
    try {
      const [mhostRes] = await Promise.all([
        fetch("/api/panel/updates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "mhost-check" }),
        }).then((r) => r.json()).catch(() => null),
        fetch("/api/panel/updates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "apt-refresh" }),
        }).then((r) => r.json()).catch(() => null),
      ]);
      if (mhostRes?.message) {
        setBanner({ kind: mhostRes.upToDate ? "ok" : "info", text: mhostRes.message });
      } else {
        setBanner({ kind: "ok", text: "Verificação concluída." });
      }
      await load();
    } finally {
      setBusy(false);
      setBusyMessage(null);
    }
  }

  async function saveAutoUpdate(enabled: boolean, hour: number) {
    setSavingAuto(true);
    try {
      const res = await fetch("/api/panel/updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-auto-update", enabled, hour }),
      });
      const j = await res.json();
      setBanner({ kind: j.ok ? "ok" : "error", text: j.message || "Configuração salva." });
      await load();
    } catch {
      setBanner({ kind: "error", text: "Erro ao salvar configuração de Auto-Update." });
    } finally {
      setSavingAuto(false);
    }
  }

  async function saveAptAutoUpdate(enabled: boolean, hour: number) {
    setSavingAuto(true);
    try {
      const res = await fetch("/api/panel/updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-apt-auto-update", enabled, hour }),
      });
      const j = await res.json();
      setBanner({ kind: j.ok ? "ok" : "error", text: j.message || "Configuração salva." });
      await load();
    } catch {
      setBanner({ kind: "error", text: "Erro ao salvar Auto-Update do sistema." });
    } finally {
      setSavingAuto(false);
    }
  }

  const running = Boolean(info?.upgradeRunning);
  const selfRunning = Boolean(info?.mhostUpdateRunning) || waitingReload;

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{t("updates.title")}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Atualizações de segurança dentro da mesma versão LTS (sem troca de versão do sistema operacional e sem reboot automático).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {info?.serverTimezone && (
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-600">
              Fuso do servidor (cron): {info.serverTimezone}
            </span>
          )}
          <button
            type="button"
            disabled={busy || running || selfRunning}
            onClick={checkAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy || running ? "animate-spin" : ""}`} />
            {busy ? t("updates.checking") : t("updates.checkBtn")}
          </button>
        </div>
      </div>

      {/* Banner evidente de verificação em andamento */}
      {busyMessage && (
        <div className="rounded-xl border-2 border-teal-500/60 bg-teal-50 px-4 py-3.5 flex items-center gap-3 shadow-sm">
          <RefreshCw className="h-4 w-4 animate-spin text-teal-600 shrink-0" />
          <div className="text-xs font-semibold text-teal-900">{busyMessage}</div>
        </div>
      )}

      {/* Banner evidente de resultado (sem sair da tela) */}
      {banner && !busyMessage && (
        <div
          className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs font-medium ${
            banner.kind === "ok"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : banner.kind === "error"
                ? "border-rose-300 bg-rose-50 text-rose-900"
                : "border-teal-300 bg-teal-50 text-teal-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.kind === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : banner.kind === "error" ? (
              <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
            ) : (
              <RefreshCw className="h-4 w-4 text-teal-600 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
          >
            <X className="h-3 w-3" />Fechar
          </button>
        </div>
      )}

      {(selfRunning || (info?.mhostUpdateLog && info.mhostUpdateStatus && info.mhostUpdateStatus !== "idle")) && (
        <div className={`rounded-xl border p-4 space-y-2 ${selfRunning ? "border-teal-500/50 bg-teal-50/70" : info?.mhostUpdateStatus === "error" ? "border-rose-300 bg-rose-50/60" : "border-emerald-300 bg-emerald-50/50"}`}>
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
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sm text-slate-900">{t("updates.mhostPanel")}</span>
              <span className={`rounded-full px-2.5 py-0.5 font-mono ${info?.updateAvailable ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}>
                v{info?.mhostVersion ?? pkg.version}{info?.updateAvailable ? " · Nova versão" : ""}
              </span>
            </div>
            <p className="text-slate-500 truncate">
              {info?.gitConnected
                ? `Conectado ao Git (${info.gitCommit}) · Última verificação: ${formatCheckTime(info.lastCheckAt)}`
                : "Instalação local sincronizada (conecte ao GitHub para update 1-clique)."}
            </p>

            {/* Auto-Update & Verificação Diária */}
            {info?.gitConnected && (
              <div className="rounded-xl bg-white border border-slate-200/90 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      disabled={savingAuto}
                      checked={Boolean(info.autoUpdateEnabled)}
                      onChange={(e) => saveAutoUpdate(e.target.checked, info.autoUpdateHour ?? 4)}
                      className="h-4 w-4 rounded accent-teal-600 cursor-pointer"
                    />
                    {t("updates.autoUpdateLabel")}
                  </label>
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{t("updates.dailyAt")}</span>
                    <select
                      disabled={savingAuto}
                      value={info.autoUpdateHour ?? 4}
                      onChange={(e) => saveAutoUpdate(Boolean(info.autoUpdateEnabled), Number(e.target.value))}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  {info.autoUpdateEnabled
                    ? "Verificação diária ativa via cron: aplica e reinicia automaticamente apenas quando houver nova versão."
                    : "Verificação diária ativa: avisa aqui quando houver nova versão, sem reiniciar automaticamente."}
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={busy || running || selfRunning}
            onClick={() =>
              setDialog({
                action: "mhost-update",
                title: "Verificar e atualizar o MHost?",
                subtitle: `github.com/rmacari/MHost · v${info?.mhostVersion ?? pkg.version} (${info?.gitCommit ?? "main"})`,
                description:
                  "O MHost vai consultar o GitHub primeiro. Se já estiver na versão mais recente, nada será reiniciado. Se houver atualização, o build e reinício ocorrerão mantendo você nesta mesma tela.",
                confirmLabel: "Confirmar atualização",
                tone: "teal",
              })
            }
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2 font-medium disabled:opacity-50"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            {selfRunning ? "Atualizando MHost..." : "Atualizar MHost"}
          </button>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-slate-900">{t("updates.systemApt")}</span>
              <span className={`rounded-full px-2.5 py-0.5 font-mono ${info && info.aptUpgradableCount > 0 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
                {info ? (info.aptUpgradableCount > 0 ? `${info.aptUpgradableCount} pendente(s)` : "Atualizado") : "Verificando..."}
              </span>
            </div>
            <p className="text-slate-500 font-mono truncate">
              {info?.aptPackages?.length ? info.aptPackages.slice(0, 6).join(", ") : "Nenhum pacote pendente."}
              {info?.rebootRequired ? " · Reboot recomendado" : ""}
              {info?.aptLastRunAt ? ` · Último auto-update: ${formatCheckTime(info.aptLastRunAt)}` : ""}
            </p>
            <div className="rounded-xl bg-white border border-slate-200/90 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={savingAuto}
                    checked={Boolean(info?.aptAutoUpdateEnabled)}
                    onChange={(e) => saveAptAutoUpdate(e.target.checked, info?.aptAutoUpdateHour ?? 3)}
                    className="h-4 w-4 rounded accent-teal-600 cursor-pointer"
                  />
                  Manter sistema atualizado automaticamente (LTS)
                </label>
                <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{t("updates.dailyAt")}</span>
                  <select
                    disabled={savingAuto}
                    value={info?.aptAutoUpdateHour ?? 3}
                    onChange={(e) => saveAptAutoUpdate(Boolean(info?.aptAutoUpdateEnabled), Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                {info?.aptAutoUpdateEnabled
                  ? "Atualizações de segurança LTS aplicadas automaticamente via cron (sem troca de versão do Ubuntu e sem reboot automático)."
                  : "Ative para manter os pacotes de segurança do servidor atualizados diariamente."}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || running || !info || info.aptUpgradableCount === 0}
            onClick={() =>
              setDialog({
                action: "apt-upgrade",
                title: "Aplicar atualizações do servidor?",
                subtitle: `${info?.aptUpgradableCount ?? 0} pacote(s) pendente(s) na série LTS`,
                description:
                  "Serão aplicadas apenas atualizações de segurança e correções da mesma versão LTS (sem troca de versão do SO e sem reboot automático).",
                confirmLabel: "Aplicar agora",
                tone: "dark",
              })
            }
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white py-2 font-medium disabled:opacity-50"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            {running ? "Atualizando servidor..." : "Aplicar atualizações do servidor"}
          </button>
        </div>
      </div>

      {/* Modal centralizado de confirmação */}
      {dialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setDialog(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${dialog.tone === "teal" ? "bg-teal-50 text-teal-600" : "bg-slate-100 text-slate-800"}`}>
                <ArrowUpCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">{dialog.title}</h3>
                <p className="text-[11px] font-mono text-teal-700 mt-0.5 truncate">{dialog.subtitle}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{dialog.description}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  executeAction(
                    dialog.action,
                    dialog.action === "mhost-update"
                      ? "Verificando atualizações no GitHub..."
                      : "Iniciando atualização de pacotes do servidor...",
                  )
                }
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white ${dialog.tone === "teal" ? "bg-teal-600 hover:bg-teal-700" : "bg-slate-900 hover:bg-slate-800"}`}
              >
                {dialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
