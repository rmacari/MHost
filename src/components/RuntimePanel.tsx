"use client";

import { Box, Download, Play, RotateCw, Square, Terminal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { InlineNotice } from "./InlineNotice";

import type { PanelRole } from "@/lib/auth";

interface Props {
  mode: "pm2" | "docker";
  defaultCwd: string;
  effectiveRole?: PanelRole;
}

export function RuntimePanel({ mode, defaultCwd, effectiveRole = "admin" }: Props) {
  const [pm2Installed, setPm2Installed] = useState(false);
  const [dockerInstalled, setDockerInstalled] = useState(false);
  const [pm2Apps, setPm2Apps] = useState<Array<{ name: string; status: string; memoryMb: number; cpu: number }>>([]);
  const [containers, setContainers] = useState<Array<{ id: string; name: string; image: string; state: string; status: string; ports: string }>>([]);
  const [name, setName] = useState("");
  const [script, setScript] = useState("dist/index.js");
  const [cwd, setCwd] = useState(defaultCwd);
  const [image, setImage] = useState("redis:7-alpine");
  const [portMap, setPortMap] = useState("6380:6379");
  const [logs, setLogs] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/panel/runtime");
    if (!res.ok) return;
    const j = await res.json();
    setPm2Installed(Boolean(j.pm2Installed));
    setDockerInstalled(Boolean(j.dockerInstalled));
    setPm2Apps(j.pm2Apps || []);
    setContainers(j.containers || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function callRuntime(payload: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/runtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ engine: mode, ...payload }),
      });
      const j = await res.json();
      if (j.logs !== undefined) setLogs(j.logs);
      else setMsg(j.message || j.error || "Concluído.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const installed = mode === "pm2" ? pm2Installed : dockerInstalled;

  if (!installed) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <Box className="h-5 w-5 text-teal-600" />
          {mode === "pm2" ? "PM2 (Node.js) ainda não instalado" : "Docker Engine ainda não instalado"}
        </div>
        <p className="text-sm text-slate-500">
          Módulo opcional sob demanda — instale apenas se quiser rodar {mode === "pm2" ? "apps/workers Node.js" : "containers Docker"} neste servidor.
        </p>
        {effectiveRole === "admin" ? (
          <button type="button" disabled={busy} onClick={() => callRuntime({ action: "install" })} className="inline-flex items-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-medium disabled:opacity-50">
            <Download className="h-4 w-4" />
            {busy ? "Instalando..." : mode === "pm2" ? "Instalar PM2 global" : "Instalar Docker Engine"}
          </button>
        ) : (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-600">
            Este módulo global ainda não foi habilitado pelo administrador do servidor. Solicite a ativação ao suporte para criar apps {mode === "pm2" ? "Node.js/PM2" : "Docker"}.
          </div>
        )}
        <InlineNotice message={msg} onClose={() => setMsg(null)} mono />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <InlineNotice message={msg} onClose={() => setMsg(null)} mono />

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
        <div className="font-semibold text-sm text-slate-900">
          {mode === "pm2" ? "Iniciar novo App / Worker Node.js (PM2)" : "Subir novo Container Docker"}
        </div>
        {mode === "pm2" ? (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs items-end">
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Nome do App</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="nome-app" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Diretório (CWD)</span><input value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="/home/cliente/web/..." className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Arquivo de entrada</span><input value={script} onChange={(e) => setScript(e.target.value)} placeholder="dist/index.js" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <button type="button" disabled={busy || !name.trim()} onClick={() => { callRuntime({ action: "start", name, cwd, script }); setName(""); }} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 text-white px-4 py-2 font-medium h-[34px] disabled:opacity-50"><Play className="h-3.5 w-3.5" />Iniciar</button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs items-end">
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Nome do Container</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="nome-container" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Imagem Docker</span><input value={image} onChange={(e) => setImage(e.target.value)} placeholder="imagem:tag" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Porta (host:container)</span><input value={portMap} onChange={(e) => setPortMap(e.target.value)} placeholder="6380:6379" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <button type="button" disabled={busy || !name.trim()} onClick={() => { callRuntime({ action: "run", name, image, portMap }); setName(""); }} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 text-white px-4 py-2 font-medium h-[34px] disabled:opacity-50"><Play className="h-3.5 w-3.5" />Subir container</button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {mode === "pm2"
          ? pm2Apps.map((a) => (
              <div key={a.name} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3 text-xs">
                <div className="flex justify-between items-center">
                  <div><div className="font-semibold font-mono text-sm">{a.name}</div><div className="text-slate-500 font-mono">{a.memoryMb} MB RAM · {a.cpu}% CPU</div></div>
                  <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 font-medium">{a.status}</span>
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "restart", name: a.name })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5"><RotateCw className="h-3 w-3" />Reiniciar</button>
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "stop", name: a.name })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5"><Square className="h-3 w-3" />Parar</button>
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "logs", name: a.name })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5"><Terminal className="h-3 w-3" />Logs</button>
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "delete", name: a.name })} className="rounded-lg border border-rose-200 text-rose-600 px-2.5 py-1.5"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
            ))
          : containers.map((c) => (
              <div key={c.id} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3 text-xs">
                <div className="flex justify-between items-center">
                  <div className="min-w-0"><div className="font-semibold font-mono text-sm truncate">{c.name}</div><div className="text-slate-500 font-mono truncate">{c.image} · {c.status}</div></div>
                  <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 font-medium shrink-0">{c.state}</span>
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "restart", name: c.name })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5"><RotateCw className="h-3 w-3" />Reiniciar</button>
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "stop", name: c.name })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5"><Square className="h-3 w-3" />Parar</button>
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "logs", name: c.name })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5"><Terminal className="h-3 w-3" />Logs</button>
                  <button type="button" disabled={busy} onClick={() => callRuntime({ action: "rm", name: c.name })} className="rounded-lg border border-rose-200 text-rose-600 px-2.5 py-1.5"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
            ))}
      </div>

      {logs !== null && (
        <pre className="rounded-2xl bg-slate-900 text-slate-200 p-4 font-mono text-xs max-h-64 overflow-auto whitespace-pre-wrap">{logs || "Sem logs."}</pre>
      )}
    </div>
  );
}
