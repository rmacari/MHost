"use client";

import { Cloud, Search, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CloudflareAccountCard } from "./CloudflareAccountCard";
import { useDialog } from "./DialogProvider";
import { InlineNotice } from "./InlineNotice";

interface CfZone {
  id: string;
  name: string;
  status: string;
}

interface PlannedChange {
  zone: string;
  type: "A" | "TXT";
  name: string;
  oldValue: string;
  newValue: string;
  proxied: boolean | null;
  action: "update" | "create";
}

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

export function MigrationCutoverCard({
  migratedDomains,
  originHost,
}: {
  migratedDomains: string[];
  originHost?: string;
}) {
  const { confirm } = useDialog();
  const [connected, setConnected] = useState(false);
  const [serverIp, setServerIp] = useState("");
  const [oldIp, setOldIp] = useState(() => (originHost && IPV4_RE.test(originHost.trim()) ? originHost.trim() : ""));
  const [zones, setZones] = useState<CfZone[]>([]);
  const [picked, setPicked] = useState<string[]>(migratedDomains);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [singleBusy, setSingleBusy] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [plannedChanges, setPlannedChanges] = useState<PlannedChange[]>([]);
  const [preservedCount, setPreservedCount] = useState<number | null>(null);
  const [results, setResults] = useState<Array<{ domain: string; ok: boolean; detail: string }>>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null);
  const [completedDomains, setCompletedDomains] = useState<string[]>([]);
  const [cutoverSummary, setCutoverSummary] = useState<string | null>(null);

  useEffect(() => {
    if (originHost && IPV4_RE.test(originHost.trim()) && !oldIp) {
      setOldIp(originHost.trim());
    }
  }, [originHost, oldIp]);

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

  async function runCutover(dryRun: boolean) {
    if (!dryRun && !confirmed) return;
    const targets = picked.filter(hasZone);
    if (targets.length === 0) return;
    if (dryRun) {
      setSimulating(true);
      setMsg(null);
      try {
        const res = await fetch("/api/panel/cloudflare/account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "bulk-cutover",
            domains: picked,
            oldIp: oldIp.trim(),
            dryRun: true,
            confirmed: false,
          }),
        });
        const j = await res.json();
        setMsg(j.message || j.error || "Simulação concluída.");
        if (Array.isArray(j.plannedChanges)) setPlannedChanges(j.plannedChanges);
        if (typeof j.preservedCount === "number") setPreservedCount(j.preservedCount);
        if (Array.isArray(j.results)) setResults(j.results);
      } finally {
        setSimulating(false);
      }
      return;
    }

    setBusy(true);
    setMsg(null);
    setCutoverSummary(null);
    setResults([]);
    const allChanges: PlannedChange[] = [];
    const allResults: Array<{ domain: string; ok: boolean; detail: string }> = [];
    const newlyDone: string[] = [];
    let totalPreserved = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        const dom = targets[i];
        setProgress({ done: i, total: targets.length, current: dom });
        const res = await fetch("/api/panel/cloudflare/account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "bulk-cutover",
            domains: [dom],
            oldIp: oldIp.trim(),
            dryRun: false,
            confirmed: true,
          }),
        });
        const j = await res.json();
        if (Array.isArray(j.plannedChanges)) allChanges.push(...j.plannedChanges);
        if (typeof j.preservedCount === "number") totalPreserved += j.preservedCount;
        if (Array.isArray(j.results)) {
          allResults.push(...j.results);
          if (j.results.every((r: { ok: boolean }) => r.ok)) newlyDone.push(dom);
        } else if (j.ok) {
          newlyDone.push(dom);
        }
        setResults([...allResults]);
        setCompletedDomains((prev) => Array.from(new Set([...prev, ...newlyDone])));
        setProgress({ done: i + 1, total: targets.length, current: dom });
      }
      setPlannedChanges(allChanges);
      setPreservedCount(totalPreserved);
      setPicked((prev) => prev.filter((d) => !newlyDone.includes(d)));
      setConfirmed(false);
      const summary = `Virada concluída: ${newlyDone.length} de ${targets.length} domínio(s) apontados para ${serverIp || "este servidor"} (${allChanges.length} registro(s) A/TXT atualizados).`;
      setCutoverSummary(summary);
      setMsg(summary);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function runSingleCutover(dom: string) {
    const ok = await confirm({
      title: `Virar DNS de ${dom} na Cloudflare?`,
      message: `${oldIp.trim() || "IP atual"} → ${serverIp || "IP deste servidor"}. Todos os registros A (${oldIp.trim() || "do domínio"}) e TXT (SPF) da zona de ${dom} serão apontados para ${serverIp || "este servidor"}. Registros externos, MX e DKIM permanecem intactos.`,
      confirmLabel: `Virar ${dom} agora`,
      tone: "teal",
    });
    if (!ok) return;
    setSingleBusy(dom);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/cloudflare/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk-cutover",
          domains: [dom],
          oldIp: oldIp.trim(),
          dryRun: false,
          confirmed: true,
        }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (Array.isArray(j.plannedChanges)) setPlannedChanges(j.plannedChanges);
      if (typeof j.preservedCount === "number") setPreservedCount(j.preservedCount);
      if (Array.isArray(j.results)) {
        setResults(j.results);
        if (j.results.every((r: { ok: boolean }) => r.ok)) {
          setCompletedDomains((prev) => Array.from(new Set([...prev, dom])));
          setPicked((prev) => prev.filter((d) => d !== dom));
        }
      }
    } finally {
      setSingleBusy(null);
    }
  }

  const eligibleCount = picked.filter(hasZone).length;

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
                Virada Inteligente de DNS na Cloudflare (Cutover Completo)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Substitui todos os registros <strong>A</strong> (raiz, www, mail, webmail, ftp, subdomínios) e <strong>TXT (SPF ip4:)</strong> que apontam para o IP antigo, preservando registros externos.
              </p>
            </div>
            {serverIp && (
              <span className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-mono font-semibold text-emerald-700">
                Novo IP: {serverIp}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label className="font-semibold text-slate-700">IP antigo (origem):</label>
              <input
                value={oldIp}
                onChange={(e) => setOldIp(e.target.value)}
                placeholder="ex: 168.227.239.37"
                className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900"
              />
              <span className="text-slate-400">→</span>
              <span className="font-mono font-semibold text-teal-700">{serverIp || "IP deste servidor"}</span>
            </div>
            <button
              type="button"
              disabled={simulating || busy || eligibleCount === 0}
              onClick={() => void runCutover(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-3.5 py-1.5 font-semibold disabled:opacity-40"
            >
              <Search className="h-3.5 w-3.5" />
              {simulating ? "Simulando na Cloudflare..." : "Simular alterações (Dry-Run)"}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              Domínios na lista ({eligibleCount} selecionado(s) com Zona Cloudflare)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPicked(migratedDomains.filter(hasZone))}
                className="rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
              >
                Marcar todos
              </button>
              <button
                type="button"
                onClick={() => setPicked([])}
                className="rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
              >
                Desmarcar todos
              </button>
            </div>
          </div>

          <div className="space-y-1.5 text-xs font-mono max-h-56 overflow-auto pr-1">
            {migratedDomains.map((dom) => {
              const found = hasZone(dom);
              return (
                <label key={dom} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2 cursor-pointer">
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <input type="checkbox" disabled={!found} checked={found && picked.includes(dom)} onChange={() => toggle(dom)} className="accent-teal-600" />
                    {dom}
                  </span>
                  <span className="text-slate-500 text-[11px]">
                    {oldIp.trim() ? `Todos A (${oldIp.trim()}) + SPF → ${serverIp || "novo IP"}` : `A → ${serverIp || "IP deste servidor"}`}
                  </span>
                  <span className="flex items-center gap-2 font-sans">
                    {completedDomains.includes(dom) ? (
                      <span className="rounded-full bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        ✓ Virado
                      </span>
                    ) : progress?.current === dom ? (
                      <span className="rounded-full bg-sky-50 border border-sky-200 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
                        Alterando...
                      </span>
                    ) : (
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] ${found ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {found ? "Zona Cloudflare OK" : "Fora desta conta"}
                      </span>
                    )}
                    {found && (
                      <button
                        type="button"
                        disabled={busy || simulating || singleBusy !== null}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void runSingleCutover(dom);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 px-2.5 py-0.5 text-[11px] font-semibold text-orange-700 disabled:opacity-40"
                      >
                        <Cloud className="h-3 w-3" />
                        {singleBusy === dom ? "Virando..." : "Virar só este"}
                      </button>
                    )}
                  </span>
                </label>
              );
            })}
          </div>

          {plannedChanges.length > 0 && (
            <div className="rounded-xl border border-indigo-200 bg-slate-50 overflow-hidden">
              <div className="px-3.5 py-2 border-b border-indigo-200 bg-indigo-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-indigo-900">
                  Registros mapeados ({plannedChanges.length} a atualizar)
                </span>
                {preservedCount !== null && (
                  <span className="rounded-full bg-white border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                    {preservedCount} registro(s) externo(s) preservado(s)
                  </span>
                )}
              </div>
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className="bg-white border-b border-slate-200 text-slate-500 font-sans">
                    <tr>
                      <th className="px-3 py-1.5 font-semibold">Registro</th>
                      <th className="px-3 py-1.5 font-semibold">Tipo</th>
                      <th className="px-3 py-1.5 font-semibold">Valor Atual</th>
                      <th className="px-3 py-1.5 font-semibold">Novo Valor</th>
                      <th className="px-3 py-1.5 font-semibold">Proxy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {plannedChanges.map((c, idx) => (
                      <tr key={`${c.type}-${c.name}-${idx}`}>
                        <td className="px-3 py-1.5 font-semibold text-slate-900">{c.name}</td>
                        <td className="px-3 py-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.type === "TXT" ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"}`}>
                            {c.type}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-rose-600 max-w-[200px] truncate" title={c.oldValue}>{c.oldValue}</td>
                        <td className="px-3 py-1.5 text-emerald-700 max-w-[220px] truncate" title={c.newValue}>{c.newValue}</td>
                        <td className="px-3 py-1.5 font-sans text-slate-500">
                          {c.proxied === null ? "—" : c.proxied ? "Proxied" : "DNS Only"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {progress && (
            <div className="rounded-xl border border-sky-300 bg-sky-50 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 font-semibold text-sky-900">
                <span>Alterando DNS na Cloudflare: <code className="font-mono">{progress.current}</code></span>
                <span className="font-mono">{progress.done} / {progress.total} ({Math.round((progress.done / Math.max(1, progress.total)) * 100)}%)</span>
              </div>
              <div className="h-2 w-full rounded-full bg-sky-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-sky-600 transition-all"
                  style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {cutoverSummary && eligibleCount === 0 && !busy && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-900 font-semibold">
              ✓ {cutoverSummary}
            </div>
          )}

          <div className="rounded-xl bg-amber-50 border border-amber-300/70 p-4 space-y-3 text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer text-amber-900">
              <input type="checkbox" checked={confirmed} disabled={busy || eligibleCount === 0} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-amber-600" />
              <span>
                <strong>Confirmação obrigatória:</strong> revisei os sites na Auditoria (e na simulação acima) e autorizo atualizar os registros <code>A</code> e <code>TXT (SPF)</code> do IP antigo para <code>{serverIp || "este servidor"}</code> na Cloudflare.
              </span>
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-amber-800/80 inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" />Registros externos, MX e DKIM permanecem intactos; mail/ftp ficam DNS Only.
              </span>
              <button
                type="button"
                disabled={busy || simulating || !confirmed || eligibleCount === 0}
                onClick={() => void runCutover(false)}
                className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 font-semibold disabled:opacity-40"
              >
                {busy && progress
                  ? `Alterando DNS (${progress.done}/${progress.total})...`
                  : eligibleCount === 0 && completedDomains.length > 0
                    ? "✓ DNS já virado"
                    : `Alterar DNS na Cloudflare agora (${eligibleCount})`}
              </button>
            </div>
          </div>

          <InlineNotice message={msg} onClose={() => setMsg(null)} />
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
