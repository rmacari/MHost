"use client";

import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Eye, Loader2, RefreshCw, ShieldCheck, X, XCircle } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/context";
import type { DatabaseItem, SiteItem } from "@/lib/adapters/types";

interface Props {
  host: string;
  port: number;
  sshUser: string;
  domains: SiteItem[];
  databases: DatabaseItem[];
}

interface AuditRow {
  domain: string;
  owner: string;
  httpCode: string;
  dbError: boolean;
  sslValid: boolean;
  destMb: number;
  srcMb: number | null;
  dbCount: number;
  destTables: number;
  srcTables: number | null;
  status: "ok" | "warn" | "error";
  note: string;
}

interface AuditResponse {
  ok: boolean;
  serverIp: string;
  rspamdOk: boolean;
  summary: { total: number; ok: number; warn: number; error: number };
  rows: AuditRow[];
  hostsBlock: string;
}

const I18N = {
  "pt-BR": {
    title: "Auditoria de Espelho (Origem × Destino)",
    subtitle: "Valida HTTP local, erros de banco/PHP, tamanho dos arquivos, tabelas MariaDB, SSL e Rspamd antes de virar o DNS.",
    runBtn: "Executar Auditoria Agora",
    running: "Auditando sites e bancos...",
    copyHosts: "Copiar bloco /etc/hosts",
    copied: "Bloco /etc/hosts copiado!",
    onlyAlerts: "Mostrar apenas alertas",
    all: "Todos",
    colDom: "Domínio",
    colHttp: "HTTP Local",
    colFiles: "Arquivos (Orig × Dest)",
    colDbs: "Bancos (Tabelas)",
    colStatus: "Status",
    colPreview: "Visual",
    previewBtn: "Visualizar",
    previewTitle: (d: string) => `Comparação Visual — ${d}`,
    previewSub: "Compare a página atual no ar com o novo servidor MHost sem alterar o DNS.",
    liveOrigin: "Servidor Atual (DNS Público)",
    newDest: "Novo Servidor (MHost Local)",
    openNewTab: "Abrir Destino em nova aba",
    close: "Fechar",
    hostsHint: "Cole temporariamente no seu /etc/hosts (Mac/Linux/Windows) para navegar nos sites rodando neste servidor antes de virar o DNS:",
  },
  en: {
    title: "Mirror Audit (Source × Destination)",
    subtitle: "Validates local HTTP, DB/PHP errors, file sizes, MariaDB table counts, SSL, and Rspamd before DNS cutover.",
    runBtn: "Run Audit Now",
    running: "Auditing sites and databases...",
    copyHosts: "Copy /etc/hosts block",
    copied: "/etc/hosts block copied!",
    onlyAlerts: "Alerts only",
    all: "All",
    colDom: "Domain",
    colHttp: "Local HTTP",
    colFiles: "Files (Src × Dest)",
    colDbs: "Databases (Tables)",
    colStatus: "Status",
    colPreview: "Visual",
    previewBtn: "Preview",
    previewTitle: (d: string) => `Visual Comparison — ${d}`,
    previewSub: "Compare the live site with the new MHost server without changing DNS.",
    liveOrigin: "Current Server (Public DNS)",
    newDest: "New Server (Local MHost)",
    openNewTab: "Open Destination in new tab",
    close: "Close",
    hostsHint: "Temporarily paste into your local /etc/hosts to test websites on this server before switching DNS:",
  },
  es: {
    title: "Auditoría de Espejo (Origen × Destino)",
    subtitle: "Valida HTTP local, errores de BD/PHP, tamaño de archivos, tablas MariaDB, SSL y Rspamd antes de cambiar el DNS.",
    runBtn: "Ejecutar Auditoría Ahora",
    running: "Auditando sitios y bases...",
    copyHosts: "Copiar bloque /etc/hosts",
    copied: "¡Bloque /etc/hosts copiado!",
    onlyAlerts: "Solo alertas",
    all: "Todos",
    colDom: "Dominio",
    colHttp: "HTTP Local",
    colFiles: "Archivos (Orig × Dest)",
    colDbs: "Bases (Tablas)",
    colStatus: "Estado",
    colPreview: "Visual",
    previewBtn: "Ver",
    previewTitle: (d: string) => `Comparación Visual — ${d}`,
    previewSub: "Compara el sitio actual en línea con el nuevo servidor MHost sin cambiar el DNS.",
    liveOrigin: "Servidor Actual (DNS Público)",
    newDest: "Nuevo Servidor (MHost Local)",
    openNewTab: "Abrir Destino en nueva pestaña",
    close: "Cerrar",
    hostsHint: "Pega temporalmente en tu /etc/hosts local para probar los sitios en este servidor antes de cambiar el DNS:",
  },
} as const;

function fmtMb(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

export function MigrationAuditCard({ host, port, sshUser, domains, databases }: Props) {
  const { locale } = useI18n();
  const L = I18N[locale] ?? I18N["pt-BR"];
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AuditResponse | null>(null);
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [copied, setCopied] = useState(false);
  const [previewDomain, setPreviewDomain] = useState<string | null>(null);

  async function runAudit() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/panel/migrator/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host,
          port,
          sshUser,
          domains: domains.map((d) => ({ domain: d.domain, docroot: d.docroot })),
          databases: databases.map((d) => ({ name: d.name, domain: d.domain })),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || "Falha ao executar auditoria.");
      } else {
        setResult(j as AuditResponse);
      }
    } catch {
      setError("Erro de rede ao executar auditoria.");
    } finally {
      setLoading(false);
    }
  }

  const visibleRows = result
    ? result.rows.filter((r) => (!onlyAlerts ? true : r.status !== "ok"))
    : [];

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-teal-600" />
            {L.title}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">{L.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {result?.hostsBlock && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(result.hostsBlock);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? L.copied : L.copyHosts}
            </button>
          )}
          <button
            type="button"
            disabled={loading || domains.length === 0}
            onClick={() => void runAudit()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {loading ? L.running : L.runBtn}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">{error}</div>
      )}

      {result && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">Espelho OK</div>
              <div className="text-base font-bold text-emerald-600 mt-0.5">{result.summary.ok} / {result.summary.total}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">Avisos</div>
              <div className="text-base font-bold text-amber-600 mt-0.5">{result.summary.warn}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">Falhas</div>
              <div className="text-base font-bold text-rose-600 mt-0.5">{result.summary.error}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">Rspamd</div>
              <div className={`text-base font-bold mt-0.5 ${result.rspamdOk ? "text-emerald-600" : "text-rose-600"}`}>
                {result.rspamdOk ? "OK" : "Verificar"}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <div className="inline-flex rounded-xl bg-slate-50 border border-slate-200 p-0.5 gap-0.5">
              <button type="button" onClick={() => setOnlyAlerts(false)} className={`rounded-lg px-2.5 py-1 font-semibold ${!onlyAlerts ? "bg-teal-600 text-white" : "text-slate-600"}`}>
                {L.all} ({result.rows.length})
              </button>
              <button type="button" onClick={() => setOnlyAlerts(true)} className={`rounded-lg px-2.5 py-1 font-semibold ${onlyAlerts ? "bg-amber-600 text-white" : "text-slate-600"}`}>
                {L.onlyAlerts} ({result.summary.warn + result.summary.error})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">{L.colDom}</th>
                  <th className="px-3 py-2 font-semibold">{L.colHttp}</th>
                  <th className="px-3 py-2 font-semibold">{L.colFiles}</th>
                  <th className="px-3 py-2 font-semibold">{L.colDbs}</th>
                  <th className="px-3 py-2 font-semibold">{L.colStatus}</th>
                  <th className="px-3 py-2 font-semibold text-right">{L.colPreview}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {visibleRows.map((r) => (
                  <tr key={r.domain}>
                    <td className="px-3 py-2 font-sans">
                      <div className="font-semibold text-slate-900">{r.domain}</div>
                      {r.owner && <div className="text-[10px] text-slate-500">Cliente: {r.owner}</div>}
                    </td>
                    <td className="px-3 py-2">
                      <span className={r.dbError || Number(r.httpCode) >= 500 ? "text-rose-600 font-bold" : "text-slate-700"}>
                        {r.httpCode}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {r.srcMb !== null ? `${fmtMb(r.srcMb)} × ${fmtMb(r.destMb)}` : fmtMb(r.destMb)}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {r.dbCount === 0
                        ? "0 DB"
                        : `${r.dbCount} DB · ${r.destTables}${r.srcTables !== null ? `/${r.srcTables}` : ""} tab.`}
                    </td>
                    <td className="px-3 py-2 font-sans">
                      {r.status === "ok" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />{r.note}
                        </span>
                      ) : r.status === "warn" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                          <AlertTriangle className="h-3 w-3" />{r.note}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          <XCircle className="h-3 w-3" />{r.note}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => setPreviewDomain(r.domain)}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 px-2.5 py-1 text-[11px] font-semibold text-teal-700"
                      >
                        <Eye className="h-3 w-3" />{L.previewBtn}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result.hostsBlock && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500">{L.hostsHint}</p>
              <pre className="rounded-xl bg-slate-900 text-teal-300 p-3 font-mono text-[11px] max-h-36 overflow-auto whitespace-pre">
                {result.hostsBlock}
              </pre>
            </div>
          )}
        </>
      )}

      {previewDomain && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4" onClick={() => setPreviewDomain(null)}>
          <div className="w-full max-w-6xl rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">{L.previewTitle(previewDomain)}</h4>
                <p className="text-xs text-slate-500">{L.previewSub}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/panel/migrator/preview?domain=${encodeURIComponent(previewDomain)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 px-3 py-1.5 text-xs font-semibold text-teal-700"
                >
                  {L.openNewTab} <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDomain(null)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />{L.close}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>{L.liveOrigin}</span>
                  <span className="font-mono text-[11px] text-slate-500">https://{previewDomain}</span>
                </div>
                <iframe
                  src={`https://${previewDomain}`}
                  title={`Origin ${previewDomain}`}
                  className="w-full h-[55vh] bg-white"
                  sandbox="allow-scripts allow-same-origin"
                />
              </div>
              <div className="rounded-xl border border-teal-300 overflow-hidden">
                <div className="bg-teal-50 border-b border-teal-200 px-3 py-2 flex items-center justify-between text-xs font-semibold text-teal-800">
                  <span>{L.newDest}</span>
                  <span className="font-mono text-[11px] text-teal-700">127.0.0.1</span>
                </div>
                <iframe
                  src={`/api/panel/migrator/preview?domain=${encodeURIComponent(previewDomain)}`}
                  title={`Destination ${previewDomain}`}
                  className="w-full h-[55vh] bg-white"
                  sandbox="allow-scripts allow-same-origin"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
