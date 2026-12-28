"use client";

import { Download, FileText, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { PanelRole } from "@/lib/auth";

interface AuditEntry {
  id: string;
  actor: string;
  effectiveUser: string;
  role: string;
  action: string;
  target: string;
  detail: string;
  ip: string;
  ok: number;
  createdAt: string;
}

interface Props {
  effectiveRole: PanelRole;
  domain?: string;
  owner?: string;
}

const SERVER_TABS = [
  { id: "audit", label: "Auditoria de Ações" },
  { id: "mhost", label: "Painel MHost" },
  { id: "web", label: "Web (Nginx/Apache)" },
  { id: "mail", label: "E-mail & Anti-Spam" },
  { id: "security", label: "Segurança (Fail2ban/SSH)" },
  { id: "db", label: "MariaDB" },
  { id: "apt", label: "Atualizações (APT)" },
];

const DOMAIN_TABS = [
  { id: "domain-error", label: "Error Log" },
  { id: "domain-access", label: "Access Log" },
];

export function LogsView({ effectiveRole, domain, owner }: Props) {
  const isDomainMode = Boolean(domain && owner);
  const tabs = isDomainMode ? DOMAIN_TABS : effectiveRole === "admin" ? SERVER_TABS : [SERVER_TABS[0]];
  const [source, setSource] = useState(tabs[0].id);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState(150);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [content, setContent] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ source, lines: String(lines) });
      if (query.trim()) qs.set("q", query.trim());
      if (domain && owner) {
        qs.set("domain", domain);
        qs.set("owner", owner);
      }
      const res = await fetch(`/api/panel/logs?${qs.toString()}`);
      if (!res.ok) return;
      const j = await res.json();
      if (source === "audit") setEntries(j.entries || []);
      else setContent(j.content || "");
    } finally {
      setLoading(false);
    }
  }, [source, lines, query, domain, owner]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [autoRefresh, load]);

  function downloadLog() {
    const text =
      source === "audit"
        ? entries.map((e) => `${e.createdAt} | ${e.actor}->${e.effectiveUser} (${e.role}) | ${e.action} | ${e.target} | ${e.detail} | ${e.ip} | ${e.ok ? "OK" : "ERR"}`).join("\n")
        : content;
    const blob = new Blob([text || "Sem registros."], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `mhost-${source}-${domain || "server"}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <FileText className="h-4 w-4 text-teal-600" />
            {isDomainMode ? `Logs do domínio ${domain}` : "Central de Logs & Auditoria"}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isDomainMode ? "Consulte erros e acessos deste site em tempo real." : "Auditoria de ações do painel e logs de serviços do servidor."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar texto..." className="rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 w-44" />
          </div>
          <select value={lines} onChange={(e) => setLines(Number(e.target.value))} className="rounded-xl border border-slate-200 px-2.5 py-1.5 bg-white">
            <option value={50}>50 linhas</option>
            <option value={150}>150 linhas</option>
            <option value={300}>300 linhas</option>
          </select>
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 cursor-pointer">
            <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} className="accent-teal-600" />Auto (5s)
          </label>
          <button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Atualizar
          </button>
          <button type="button" onClick={downloadLog} className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 font-medium">
            <Download className="h-3.5 w-3.5" />Baixar
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setSource(t.id)} className={`rounded-xl px-3.5 py-1.5 font-medium ${source === t.id ? "bg-teal-600 text-white" : "bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {source === "audit" ? (
        <div className="rounded-xl border border-slate-200 overflow-x-auto text-xs">
          <table className="w-full text-left">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2">Data/Hora</th>
                <th className="px-3 py-2">Usuário</th>
                <th className="px-3 py-2">Ação</th>
                <th className="px-3 py-2">Alvo</th>
                <th className="px-3 py-2">Detalhe</th>
                <th className="px-3 py-2">IP</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {entries.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400 font-sans">Nenhum evento de auditoria registrado ainda.</td></tr>
              ) : (
                entries.map((e) => (
                  <tr key={e.id}>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{new Date(e.createdAt).toLocaleString("pt-BR")}</td>
                    <td className="px-3 py-2 text-slate-900 whitespace-nowrap">{e.actor === e.effectiveUser ? e.actor : `${e.actor} → ${e.effectiveUser}`}</td>
                    <td className="px-3 py-2 text-teal-700 font-semibold whitespace-nowrap">{e.action}</td>
                    <td className="px-3 py-2 text-slate-700 max-w-44 truncate">{e.target}</td>
                    <td className="px-3 py-2 text-slate-500 font-sans max-w-60 truncate">{e.detail}</td>
                    <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{e.ip || "—"}</td>
                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 font-sans text-[11px] ${e.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{e.ok ? "OK" : "Erro"}</span></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <pre className="rounded-xl bg-slate-900 text-slate-200 p-4 font-mono text-xs max-h-[460px] overflow-auto whitespace-pre-wrap leading-relaxed">
          {content || "Nenhum registro encontrado."}
        </pre>
      )}
    </div>
  );
}
