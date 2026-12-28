"use client";

import { Download, Play, Save, Terminal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

export function LaravelPanel({ owner, domain }: { owner: string; domain: string }) {
  const [detected, setDetected] = useState(false);
  const [version, setVersion] = useState("");
  const [path, setPath] = useState("");
  const [envContent, setEnvContent] = useState("");
  const [logTail, setLogTail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/panel/laravel?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}`);
    if (!res.ok) return;
    const j = await res.json();
    setDetected(Boolean(j.detected));
    setVersion(j.version || "");
    setPath(j.path || "");
    setEnvContent(j.envContent || "");
    setLogTail(j.logTail || "");
  }, [owner, domain]);

  useEffect(() => { load(); }, [load]);

  async function runLaravel(action: string, extra?: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/laravel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, action, ...extra }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {msg && <div className="rounded-xl bg-slate-100 border border-slate-200 px-4 py-2.5 text-xs font-mono text-slate-700 whitespace-pre-wrap">{msg}</div>}

      {!detected ? (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-3">
          <h3 className="font-semibold text-slate-900">Nenhum projeto Laravel detectado em {domain}</h3>
          <p className="text-sm text-slate-500">
            Você pode instalar um projeto Laravel limpo via Composer agora (o Document Root será ajustado automaticamente para <span className="font-mono">/public</span>).
          </p>
          <button type="button" disabled={busy} onClick={() => runLaravel("install")} className="inline-flex items-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-medium disabled:opacity-50">
            <Download className="h-4 w-4" />
            {busy ? "Instalando Laravel..." : "Instalar Laravel neste domínio"}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-sm text-slate-900">{version}</span>
                <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 text-xs font-medium">Detectado</span>
              </div>
              <p className="text-xs font-mono text-slate-500">{path}</p>
              <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                {[
                  { id: "migrate", label: "artisan migrate --force" },
                  { id: "optimize", label: "optimize & cache" },
                  { id: "clear", label: "optimize:clear" },
                  { id: "storage", label: "storage:link" },
                  { id: "composer", label: "composer install" },
                  { id: "down", label: "Modo manutenção (down)" },
                ].map((c) => (
                  <button key={c.id} type="button" disabled={busy} onClick={() => runLaravel(c.id)} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 px-2 font-mono hover:border-teal-500 disabled:opacity-50">
                    <Play className="h-3 w-3 text-teal-600" />{c.label}
                  </button>
                ))}
              </div>
              <button type="button" disabled={busy} onClick={() => runLaravel("up")} className="w-full rounded-xl bg-emerald-600 text-white py-2 text-xs font-medium disabled:opacity-50">
                Sair do modo manutenção (artisan up)
              </button>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                <Terminal className="h-4 w-4 text-teal-600" />Últimos logs (laravel.log)
              </div>
              <pre className="rounded-xl bg-slate-900 text-slate-200 p-3 text-[11px] font-mono max-h-56 overflow-auto whitespace-pre-wrap">
                {logTail || "Sem logs."}
              </pre>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-slate-900">Variáveis de ambiente (.env)</span>
              <button type="button" disabled={busy} onClick={() => runLaravel("save-env", { envContent })} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 text-white px-4 py-1.5 text-xs font-medium disabled:opacity-50">
                <Save className="h-3.5 w-3.5" />Salvar .env (com backup)
              </button>
            </div>
            <textarea rows={7} value={envContent} onChange={(e) => setEnvContent(e.target.value)} className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs" />
          </div>
        </>
      )}
    </div>
  );
}
