"use client";

import { Cloud, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CloudflareAccountCard } from "./CloudflareAccountCard";

interface CfZone {
  id: string;
  name: string;
  status: string;
}

export function MigrationCutoverCard({ migratedDomains }: { migratedDomains: string[] }) {
  const [connected, setConnected] = useState(false);
  const [serverIp, setServerIp] = useState("");
  const [zones, setZones] = useState<CfZone[]>([]);
  const [picked, setPicked] = useState<string[]>(migratedDomains);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ domain: string; ok: boolean; detail: string }>>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/panel/cloudflare/account");
    if (!res.ok) return;
    const j = await res.json();
    setConnected(Boolean(j.connected));
    setServerIp(j.serverIp || "");
    setZones(j.zones || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const hasZone = (dom: string) => {
    const lower = dom.toLowerCase();
    return zones.some((z) => lower === z.name.toLowerCase() || lower.endsWith(`.${z.name.toLowerCase()}`));
  };

  const toggle = (d: string) =>
    setPicked((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));

  async function applyCutover() {
    if (!confirmed || picked.length === 0) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/cloudflare/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk-cutover", domains: picked, confirmed: true }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (Array.isArray(j.results)) setResults(j.results);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {!connected ? (
        <CloudflareAccountCard onChanged={load} />
      ) : (
        <div className="rounded-2xl bg-white border border-teal-500/40 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                <Cloud className="h-4 w-4 text-orange-500" />
                Virada de DNS na Cloudflare (Cutover Seguro)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Os IPs só serão alterados após sua verificação e confirmação explícita abaixo.
              </p>
            </div>
            {serverIp && (
              <span className="rounded-xl bg-slate-100 px-3 py-1 text-xs font-mono text-teal-700">
                Novo IP: {serverIp}
              </span>
            )}
          </div>

          <div className="space-y-2 text-xs font-mono">
            {migratedDomains.map((dom) => {
              const found = hasZone(dom);
              return (
                <label key={dom} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer">
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <input type="checkbox" disabled={!found} checked={found && picked.includes(dom)} onChange={() => toggle(dom)} className="accent-teal-600" />
                    {dom}
                  </span>
                  <span className="text-slate-500">A (@ e www) → {serverIp || "IP deste servidor"}</span>
                  <span className={`rounded-full px-2.5 py-0.5 font-sans text-[11px] ${found ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                    {found ? "Zona Cloudflare OK" : "Fora desta conta"}
                  </span>
                </label>
              );
            })}
          </div>

          <div className="rounded-xl bg-amber-50 border border-amber-300/70 p-4 space-y-3 text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer text-amber-900">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-amber-600" />
              <span>
                <strong>Confirmação obrigatória:</strong> Já verifiquei que os arquivos, bancos e funcionamento dos sites migrados estão OK neste servidor e autorizo atualizar os registros <code>A (@ e www)</code> na Cloudflare.
              </span>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-amber-800/80 inline-flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5" />MX, TXT, SPF, DKIM e Proxy são preservados.</span>
              <button
                type="button"
                disabled={busy || !confirmed || picked.filter(hasZone).length === 0}
                onClick={applyCutover}
                className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 font-semibold disabled:opacity-40"
              >
                {busy ? "Alterando DNS..." : `Alterar IP na Cloudflare agora (${picked.filter(hasZone).length})`}
              </button>
            </div>
          </div>

          {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">{msg}</div>}
          {results.length > 0 && (
            <div className="space-y-1 text-xs font-mono">
              {results.map((r) => (
                <div key={r.domain} className={r.ok ? "text-emerald-700" : "text-rose-600"}>
                  {r.ok ? "✓" : "✕"} {r.domain}: {r.detail}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
