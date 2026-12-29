"use client";

import { Cloud, ExternalLink, Flame, Pencil, Plus, RefreshCw, Server, ShieldAlert, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { InlineNotice } from "./InlineNotice";

interface CfRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  proxied: boolean;
  ttl: number;
}

export function CloudflarePanel({ domain, owner }: { domain: string; owner: string }) {
  const [connected, setConnected] = useState(false);
  const [zoneName, setZoneName] = useState("");
  const [devMode, setDevMode] = useState(false);
  const [underAttack, setUnderAttack] = useState(false);
  const [records, setRecords] = useState<CfRecord[]>([]);
  const [apiToken, setApiToken] = useState("");
  const [type, setType] = useState("A");
  const [name, setName] = useState("@");
  const [content, setContent] = useState("");
  const [proxied, setProxied] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/panel/cloudflare?domain=${encodeURIComponent(domain)}`);
    if (!res.ok) return;
    const j = await res.json();
    setConnected(Boolean(j.connected));
    setZoneName(j.zoneName || "");
    setDevMode(Boolean(j.developmentMode));
    setUnderAttack(Boolean(j.underAttack));
    setRecords(j.records || []);
  }, [domain]);

  useEffect(() => { load(); }, [load]);

  async function callCf(payload: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/cloudflare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain, owner, ...payload }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) await load();
    } finally {
      setBusy(false);
    }
  }

  if (!connected) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <Cloud className="h-5 w-5 text-orange-500" />
          Conectar domínio {domain} à Cloudflare
        </div>
        <p className="text-sm text-slate-500">
          Informe um API Token da Cloudflare com permissão de DNS/Cache para a zona deste domínio. O token é salvo criptografado (AES-256-GCM) no servidor.
        </p>
        <div className="flex flex-wrap gap-2">
          <input type="password" autoComplete="new-password" name="cf-api-token" value={apiToken} onChange={(e) => setApiToken(e.target.value)} placeholder="Cloudflare API Token" className="flex-1 min-w-64 rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-mono" />
          <button type="button" disabled={busy || !apiToken.trim()} onClick={() => callCf({ action: "connect", apiToken })} className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-5 py-2 text-sm font-medium disabled:opacity-50">
            Conectar Cloudflare
          </button>
        </div>
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
          <span>
            Precisa de um token só para <strong>{domain}</strong>? Crie com <code>Zone:Read</code> + <code>DNS:Edit</code> + <code>Zone Settings:Edit</code> + <code>Cache Purge</code> (em <em>Zone Resources → Specific zone</em>).
          </span>
          <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-orange-500/10 text-orange-600 hover:bg-orange-500/20 px-2.5 py-1 font-semibold shrink-0">
            Criar token na Cloudflare <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        <InlineNotice message={msg} onClose={() => setMsg(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-2">
          <div className="flex justify-between text-xs"><span className="text-slate-500">Zona conectada</span><span className="text-emerald-600 font-medium">Ativa</span></div>
          <div className="font-semibold text-slate-900">{zoneName}</div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={busy} onClick={() => callCf({ action: "point-to-server" })} className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-2.5 py-1 text-[11px] font-medium disabled:opacity-50"><Server className="h-3 w-3" />Apontar p/ este servidor</button>
            <button type="button" disabled={busy} onClick={() => callCf({ action: "disconnect" })} className="text-xs text-rose-600 hover:underline">Desconectar</button>
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
          <div className="font-semibold text-sm text-slate-900">Cache & Desenvolvimento</div>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => callCf({ action: "purge-cache" })} className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-orange-500 text-white py-2 text-xs font-medium"><RefreshCw className="h-3.5 w-3.5" />Purge Cache</button>
            <button type="button" disabled={busy} onClick={() => callCf({ action: "toggle-dev", enabled: !devMode })} className="flex-1 rounded-xl border border-slate-200 py-2 text-xs font-medium">Dev: {devMode ? "ON" : "OFF"}</button>
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
          <div className="font-semibold text-sm text-slate-900 flex items-center gap-1.5"><Flame className="h-4 w-4 text-amber-500" />Proteção DDoS</div>
          <button type="button" disabled={busy} onClick={() => callCf({ action: "toggle-attack", enabled: !underAttack })} className={`w-full inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium ${underAttack ? "bg-rose-600 text-white" : "border border-amber-300 bg-amber-50 text-amber-800"}`}>
            <ShieldAlert className="h-3.5 w-3.5" />{underAttack ? "Desativar Under Attack" : "Ativar Under Attack"}
          </button>
        </div>
      </div>

      <InlineNotice message={msg} onClose={() => setMsg(null)} />

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="font-semibold text-sm text-slate-900">{editingId ? "Editar registro DNS" : "Adicionar registro DNS"}</div>
          {editingId && (
            <button type="button" onClick={() => { setEditingId(null); setName("@"); setContent(""); setType("A"); setProxied(true); }} className="text-xs text-slate-500 hover:text-slate-700">Cancelar edição</button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-6 gap-2 text-xs items-end">
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Tipo</span><select value={type} onChange={(e) => setType(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"><option>A</option><option>AAAA</option><option>CNAME</option><option>MX</option><option>TXT</option></select></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Nome</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="@ ou sub" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <label className="md:col-span-2 block space-y-1"><span className="text-slate-500 font-medium">Destino (IP ou host)</span><input value={content} onChange={(e) => setContent(e.target.value)} placeholder="IP ou destino" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <label className="flex items-center gap-1.5 px-2 h-[34px]"><input type="checkbox" checked={proxied} onChange={(e) => setProxied(e.target.checked)} className="accent-orange-500" />Proxy</label>
          <button type="button" disabled={busy || !content.trim()} onClick={() => { callCf({ action: editingId ? "update-record" : "create-record", recordId: editingId ?? undefined, type, name, content, proxied }); setEditingId(null); setContent(""); }} className="inline-flex items-center justify-center gap-1 rounded-xl bg-teal-600 text-white px-3 py-2 font-medium h-[34px] disabled:opacity-50"><Plus className="h-3.5 w-3.5" />{editingId ? "Atualizar" : "Salvar"}</button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs font-mono">
          {records.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 truncate">{r.type} · {r.name}</div>
                <div className="text-slate-500 truncate">{r.content} {r.proxied ? "· Proxy ON" : ""}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button type="button" title="Editar" onClick={() => { setEditingId(r.id); setType(r.type); setName(r.name); setContent(r.content); setProxied(r.proxied); }} className="text-slate-500 hover:text-teal-600"><Pencil className="h-3.5 w-3.5" /></button>
                <button type="button" title="Remover" disabled={busy} onClick={() => callCf({ action: "delete-record", recordId: r.id })} className="text-rose-500 hover:text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
