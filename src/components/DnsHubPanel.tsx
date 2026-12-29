"use client";

import { Cloud, Globe, Plus, Server, ShieldCheck, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { PanelRole } from "@/lib/auth";
import { CloudflarePanel } from "./CloudflarePanel";
import { InlineNotice } from "./InlineNotice";

interface LocalRecord {
  id: string;
  record: string;
  type: string;
  value: string;
  priority: string;
  ttl: string;
}

interface LocalDnsState {
  installed: boolean;
  active: boolean;
  port53Open: boolean;
  serverIp: string;
  zoneExists: boolean;
  records: LocalRecord[];
}

export function DnsHubPanel({ domain, owner, effectiveRole = "admin" }: { domain: string; owner: string; effectiveRole?: PanelRole }) {
  const [mode, setMode] = useState<"cloudflare" | "local">("cloudflare");
  const [local, setLocal] = useState<LocalDnsState | null>(null);
  const [type, setType] = useState("A");
  const [record, setRecord] = useState("@");
  const [value, setValue] = useState("");
  const [priority, setPriority] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const loadLocal = useCallback(async () => {
    const res = await fetch(`/api/panel/dns?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}`);
    if (!res.ok) return;
    const j = (await res.json()) as LocalDnsState;
    setLocal(j);
    if (j.serverIp && !value) setValue(j.serverIp);
  }, [owner, domain, value]);

  useEffect(() => {
    if (mode === "local") loadLocal();
  }, [mode, loadLocal]);

  async function callLocal(payload: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, ...payload }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      await loadLocal();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
          <button type="button" onClick={() => setMode("cloudflare")} className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${mode === "cloudflare" ? "bg-orange-500 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
            <Cloud className="h-3.5 w-3.5" />Cloudflare DNS
          </button>
          <button type="button" onClick={() => setMode("local")} className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium ${mode === "local" ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
            <Server className="h-3.5 w-3.5" />DNS Local (BIND9)
          </button>
        </div>
        <span className="text-xs text-slate-500">Domínio selecionado: <strong className="text-slate-800">{domain}</strong></span>
      </div>

      {mode === "cloudflare" ? (
        <CloudflarePanel domain={domain} owner={owner} />
      ) : (
        <div className="space-y-4">
          <InlineNotice message={msg} onClose={() => setMsg(null)} />
          {!local?.installed ? (
            <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <Globe className="h-5 w-5 text-teal-600" />
                {effectiveRole === "admin" ? "Instalar Servidor DNS Local (BIND9)" : "DNS Local (BIND9) não habilitado"}
              </div>
              {effectiveRole === "admin" ? (
                <>
                  <p className="text-sm text-slate-500">
                    Para domínios que não usam Cloudflare, o MHost pode gerenciar zonas DNS autoritativas diretamente neste servidor via BIND9.
                  </p>
                  <button type="button" disabled={busy} onClick={() => callLocal({ action: "install" })} className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2 text-sm font-medium disabled:opacity-50">
                    {busy ? "Instalando BIND9..." : "Instalar BIND9 sob demanda"}
                  </button>
                </>
              ) : (
                <p className="text-sm text-slate-500">
                  O servidor DNS local ainda não foi ativado pelo administrador deste servidor. Utilize a aba <strong>Cloudflare DNS</strong> acima ou solicite a ativação ao administrador.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-1">
                  <div className="text-xs text-slate-500">Serviço BIND9</div>
                  <div className="text-sm font-semibold text-emerald-700">{local.active ? "Ativo (named)" : "Parado"}</div>
                  <div className="text-xs font-mono text-slate-500">IP: {local.serverIp || "—"}</div>
                </div>
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-2">
                  <div className="text-xs text-slate-500">Porta 53 (TCP/UDP)</div>
                  {local.port53Open ? (
                    <div className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><ShieldCheck className="h-4 w-4" />Liberada no Firewall</div>
                  ) : effectiveRole === "admin" ? (
                    <button type="button" disabled={busy} onClick={() => callLocal({ action: "open-port-53" })} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50">Liberar porta 53</button>
                  ) : (
                    <div className="text-xs text-amber-700">Porta 53 aguardando liberação do Admin</div>
                  )}
                </div>
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-2">
                  <div className="text-xs text-slate-500">Zona DNS de {domain}</div>
                  {local.zoneExists ? (
                    <div className="text-xs font-medium text-emerald-700">Zona ativa · {local.records.length} registro(s)</div>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => callLocal({ action: "add-zone", ip: local.serverIp })} className="rounded-lg bg-teal-600 text-white px-3 py-1.5 text-xs font-medium">Criar zona local</button>
                  )}
                </div>
              </div>

              {local.zoneExists && (
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
                  <div className="font-semibold text-sm text-slate-900">Adicionar registro na zona local</div>
                  <div className="grid grid-cols-1 md:grid-cols-6 gap-2 text-xs items-end">
                    <label className="block space-y-1"><span className="text-slate-500 font-medium">Tipo</span><select value={type} onChange={(e) => setType(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"><option>A</option><option>AAAA</option><option>CNAME</option><option>MX</option><option>TXT</option><option>NS</option></select></label>
                    <label className="block space-y-1"><span className="text-slate-500 font-medium">Nome</span><input value={record} onChange={(e) => setRecord(e.target.value)} placeholder="@ ou www" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
                    <label className="md:col-span-2 block space-y-1"><span className="text-slate-500 font-medium">Valor</span><input value={value} onChange={(e) => setValue(e.target.value)} placeholder="IP ou destino" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
                    <label className="block space-y-1"><span className="text-slate-500 font-medium">Prioridade</span><input value={priority} onChange={(e) => setPriority(e.target.value)} placeholder="10 (MX)" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
                    <button type="button" disabled={busy || !value.trim()} onClick={() => callLocal({ action: "add-record", type, record, value, priority })} className="inline-flex items-center justify-center gap-1 rounded-xl bg-teal-600 text-white px-3 py-2 font-medium h-[34px] disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Salvar</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs font-mono">
                    {local.records.map((r) => (
                      <div key={r.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{r.type} · {r.record}</div>
                          <div className="text-slate-500 truncate">{r.value}</div>
                        </div>
                        <button type="button" onClick={() => callLocal({ action: "delete-record", id: r.id })} className="text-rose-500 hover:text-rose-700 shrink-0"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
