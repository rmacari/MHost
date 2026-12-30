"use client";

import { AlertTriangle, CheckCircle2, Copy, Download, ExternalLink, Eye, Loader2, RefreshCw, ShieldCheck, Wrench, X, XCircle } from "lucide-react";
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
  destFiles: number;
  srcFiles: number | null;
  destMailCount: number;
  srcMailCount: number | null;
  destMailMb: number;
  srcMailMb: number | null;
  destMailMsgs?: number;
  srcMailMsgs?: number | null;
  dbCount: number;
  destTables: number;
  srcTables: number | null;
  destDbMb: number;
  srcDbMb: number | null;
  status: "ok" | "warn" | "error";
  note: string;
}

interface AuditTotals {
  files: { destCount: number; srcCount: number | null; destMb: number; srcMb: number | null };
  mails: { destCount: number; srcCount: number | null; destMb: number; srcMb: number | null };
  dbs: { count: number; destTables: number; srcTables: number | null; destMb: number; srcMb: number | null };
}

interface AuditResponse {
  ok: boolean;
  serverIp: string;
  rspamdOk: boolean;
  summary: { total: number; ok: number; warn: number; error: number };
  totals?: AuditTotals;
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
    colHttp: "HTTP",
    colFiles: "Arquivos (Qtd · MB)",
    colMails: "E-mails (Contas · MB)",
    colDbs: "Bancos (DB · Tab · MB)",
    colStatus: "Status",
    colPreview: "Visual",
    noMail: "— Sem e-mail",
    filesUnit: "arq.",
    mailUnit: "contas",
    previewBtn: "Visualizar",
    repairRowBtn: "Reparar",
    repairingRow: "Reparando...",
    previewTitle: (d: string) => `Comparação Visual — ${d}`,
    previewSub: "Compare a página atual no ar com o novo servidor MHost sem alterar o DNS.",
    liveOrigin: "Servidor Atual (DNS Público)",
    newDest: "Novo Servidor (MHost Local)",
    openNewTab: "Abrir Destino em nova aba",
    close: "Fechar",
    fixPermsBtn: (n: number) => `Corrigir permissões (${n} com 403)`,
    fixingPerms: "Corrigindo permissões...",
    noDb: "— Sem DB",
    localTestTitle: "Testar navegação completa no seu computador antes de virar o DNS",
    localTestBadge: "Opcional · Windows & Mac/Linux",
    localTestDesc: "A Auditoria e o botão Visualizar acima já testam tudo sem mexer no seu computador. Use os scripts abaixo apenas se quiser navegar no site inteiro (ex.: login em /wp-admin) pelo navegador apontando temporariamente para este servidor.",
    winTitle: "Windows (10 / 11)",
    winDesc: "Atualiza automaticamente o arquivo hosts do Windows (pede permissão de Administrador) e executa ipconfig /flushdns.",
    unixTitle: "macOS / Linux",
    unixDesc: "Atualiza apenas o bloco # MHOST-PREVIEW em /etc/hosts (pede senha sudo) e limpa o cache DNS do sistema.",
    dlEnableWin: "Baixar Ativar (.bat)",
    dlRevertWin: "Baixar Reverter (.bat)",
    dlEnableUnix: "Baixar Ativar (.command)",
    dlRevertUnix: "Baixar Reverter (.command)",
    manualHint: "Prefere editar manualmente?",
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
    colHttp: "HTTP",
    colFiles: "Files (Qty · MB)",
    colMails: "Emails (Accts · MB)",
    colDbs: "Databases (DB · Tab · MB)",
    colStatus: "Status",
    colPreview: "Visual",
    noMail: "— No email",
    filesUnit: "files",
    mailUnit: "accts",
    previewBtn: "Preview",
    repairRowBtn: "Repair",
    repairingRow: "Repairing...",
    previewTitle: (d: string) => `Visual Comparison — ${d}`,
    previewSub: "Compare the live site with the new MHost server without changing DNS.",
    liveOrigin: "Current Server (Public DNS)",
    newDest: "New Server (Local MHost)",
    openNewTab: "Open Destination in new tab",
    close: "Close",
    fixPermsBtn: (n: number) => `Fix permissions (${n} with 403)`,
    fixingPerms: "Fixing permissions...",
    noDb: "— No DB",
    localTestTitle: "Test full browsing on your computer before switching DNS",
    localTestBadge: "Optional · Windows & Mac/Linux",
    localTestDesc: "The Audit and Preview buttons above already test everything without touching your computer. Use the scripts below only if you want to browse full pages (e.g. /wp-admin login) from your browser pointed temporarily to this server.",
    winTitle: "Windows (10 / 11)",
    winDesc: "Automatically updates Windows hosts file (prompts for Administrator) and runs ipconfig /flushdns.",
    unixTitle: "macOS / Linux",
    unixDesc: "Updates only the # MHOST-PREVIEW block in /etc/hosts (prompts for sudo) and flushes system DNS cache.",
    dlEnableWin: "Download Enable (.bat)",
    dlRevertWin: "Download Revert (.bat)",
    dlEnableUnix: "Download Enable (.command)",
    dlRevertUnix: "Download Revert (.command)",
    manualHint: "Prefer editing manually?",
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
    colHttp: "HTTP",
    colFiles: "Archivos (Cant · MB)",
    colMails: "Correos (Ctas · MB)",
    colDbs: "Bases (BD · Tab · MB)",
    colStatus: "Estado",
    colPreview: "Visual",
    noMail: "— Sin correo",
    filesUnit: "arch.",
    mailUnit: "ctas",
    previewBtn: "Ver",
    repairRowBtn: "Reparar",
    repairingRow: "Reparando...",
    previewTitle: (d: string) => `Comparación Visual — ${d}`,
    previewSub: "Compara el sitio actual en línea con el nuevo servidor MHost sin cambiar el DNS.",
    liveOrigin: "Servidor Actual (DNS Público)",
    newDest: "Nuevo Servidor (MHost Local)",
    openNewTab: "Abrir Destino en nueva pestaña",
    close: "Cerrar",
    fixPermsBtn: (n: number) => `Corregir permisos (${n} con 403)`,
    fixingPerms: "Corrigiendo permisos...",
    noDb: "— Sin BD",
    localTestTitle: "Probar navegación completa en tu equipo antes de cambiar el DNS",
    localTestBadge: "Opcional · Windows & Mac/Linux",
    localTestDesc: "La Auditoría y el botón Ver ya prueban todo sin tocar tu equipo. Usa los scripts de abajo solo si quieres navegar el sitio completo (ej. acceso a /wp-admin) desde tu navegador apuntando temporalmente a este servidor.",
    winTitle: "Windows (10 / 11)",
    winDesc: "Actualiza automáticamente el archivo hosts de Windows (solicita Administrador) y ejecuta ipconfig /flushdns.",
    unixTitle: "macOS / Linux",
    unixDesc: "Actualiza solo el bloque # MHOST-PREVIEW en /etc/hosts (solicita sudo) y limpia la caché DNS.",
    dlEnableWin: "Descargar Activar (.bat)",
    dlRevertWin: "Descargar Revertir (.bat)",
    dlEnableUnix: "Descargar Activar (.command)",
    dlRevertUnix: "Descargar Revertir (.command)",
    manualHint: "¿Prefieres editar manualmente?",
    hostsHint: "Pega temporalmente en tu /etc/hosts local para probar los sitios en este servidor antes de cambiar el DNS:",
  },
} as const;

function fmtMb(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildWindowsHostsBat(hostsBlock: string, mode: "enable" | "revert"): string {
  const cleanLines = hostsBlock
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const appendCmds =
    mode === "enable"
      ? [
          "echo # MHOST-PREVIEW-START>> \"%HOSTS%\"",
          ...cleanLines.map((l) => `echo ${l}>> "%HOSTS%"`),
          "echo # MHOST-PREVIEW-END>> \"%HOSTS%\"",
        ]
      : [];
  const lines = [
    "@echo off",
    "chcp 65001 >nul",
    "net session >nul 2>&1 || (powershell -NoProfile -Command \"Start-Process -FilePath '%~f0' -Verb RunAs\" & exit /b)",
    "set \"HOSTS=%SystemRoot%\\System32\\drivers\\etc\\hosts\"",
    "powershell -NoProfile -Command \"$p=$env:HOSTS; $c=Get-Content -Raw $p; $c=[regex]::Replace($c,'(?ms)^# MHOST-PREVIEW-START.*?# MHOST-PREVIEW-END\\r?\\n?',''); Set-Content -NoNewline -Path $p -Value $c\"",
    ...appendCmds,
    "ipconfig /flushdns >nul",
    mode === "enable"
      ? "echo [OK] Preview MHost ATIVADO no Windows! Reabra o navegador para testar."
      : "echo [OK] Preview MHost REVERTIDO no Windows! DNS voltou ao normal.",
    "pause",
  ];
  return lines.join("\r\n") + "\r\n";
}

function buildUnixHostsCommand(hostsBlock: string, mode: "enable" | "revert"): string {
  const cleanLines = hostsBlock
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const lines = [
    "#!/usr/bin/env bash",
    "set -e",
    "echo 'Atualizando /etc/hosts (MHost Preview)...'",
    "TMP_H=\"$(mktemp)\"",
    "awk '/^# MHOST-PREVIEW-START/{skip=1;next} /^# MHOST-PREVIEW-END/{skip=0;next} !skip' /etc/hosts > \"$TMP_H\"",
    ...(mode === "enable"
      ? [
          "cat <<'EOF' >> \"$TMP_H\"",
          "# MHOST-PREVIEW-START",
          ...cleanLines,
          "# MHOST-PREVIEW-END",
          "EOF",
        ]
      : []),
    "sudo cp \"$TMP_H\" /etc/hosts && rm -f \"$TMP_H\"",
    "if command -v dscacheutil >/dev/null 2>&1; then dscacheutil -flushcache 2>/dev/null || true; sudo killall -HUP mDNSResponder 2>/dev/null || true; elif command -v resolvectl >/dev/null 2>&1; then sudo resolvectl flush-caches 2>/dev/null || true; fi",
    mode === "enable"
      ? "echo '[OK] Preview MHost ATIVADO! Pode testar seus sites no navegador.'"
      : "echo '[OK] Preview MHost REVERTIDO! DNS voltou ao normal.'",
  ];
  return lines.join("\n") + "\n";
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
  const [fixingPerms, setFixingPerms] = useState(false);
  const [fixingDomain, setFixingDomain] = useState<string | null>(null);

  const count403 = result ? result.rows.filter((r) => r.httpCode === "403").length : 0;

  async function handleFixSingle(dom: string, is403: boolean) {
    setFixingDomain(dom);
    setError(null);
    try {
      const res = await fetch("/api/panel/migrator/fix-perms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domains: [dom],
          domains403: is403 ? [dom] : [],
          host,
          port,
          sshUser,
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || `Falha ao reparar ${dom}.`);
      } else {
        const targetSite = domains.find((d) => d.domain === dom) ?? { domain: dom, docroot: "" };
        const targetDbs = databases.filter((d) => d.domain === dom);
        const aRes = await fetch("/api/panel/migrator/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            host,
            port,
            sshUser,
            domains: [{ domain: targetSite.domain, docroot: targetSite.docroot }],
            databases: targetDbs.map((d) => ({ name: d.name, domain: d.domain })),
          }),
        });
        const aJson = (await aRes.json().catch(() => null)) as AuditResponse | null;
        if (aRes.ok && aJson?.ok && aJson.rows?.[0]) {
          const updatedRow = aJson.rows[0];
          setResult((prev) => {
            if (!prev) return prev;
            const nextRows = prev.rows.map((r) => (r.domain === dom ? updatedRow : r));
            return {
              ...prev,
              rows: nextRows,
              summary: {
                total: nextRows.length,
                ok: nextRows.filter((r) => r.status === "ok").length,
                warn: nextRows.filter((r) => r.status === "warn").length,
                error: nextRows.filter((r) => r.status === "error").length,
              },
            };
          });
        }
      }
    } catch {
      setError(`Erro de rede ao reparar ${dom}.`);
    } finally {
      setFixingDomain(null);
    }
  }

  async function handleFixPerms() {
    if (!result) return;
    const list = domains.map((d) => d.domain);
    const domains403 = result.rows.filter((r) => r.httpCode === "403").map((r) => r.domain);
    if (list.length === 0) return;
    setFixingPerms(true);
    setError(null);
    try {
      const res = await fetch("/api/panel/migrator/fix-perms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domains: list, domains403, host, port, sshUser }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || "Falha ao corrigir permissões.");
      } else {
        await runAudit();
      }
    } catch {
      setError("Erro de rede ao corrigir permissões.");
    } finally {
      setFixingPerms(false);
    }
  }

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
          {result && (
            <button
              type="button"
              disabled={fixingPerms || loading}
              onClick={() => void handleFixPerms()}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold disabled:opacity-50 ${
                count403 > 0
                  ? "border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800"
                  : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
              }`}
            >
              {fixingPerms ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wrench className="h-3.5 w-3.5" />}
              {fixingPerms ? L.fixingPerms : count403 > 0 ? L.fixPermsBtn(count403) : "Reparar permissões / DB / index"}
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
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">Espelho OK</div>
              <div className="text-base font-bold text-emerald-600 mt-0.5">{result.summary.ok} / {result.summary.total}</div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                Avisos: {result.summary.warn} · Falhas: {result.summary.error} · Rspamd: <span className={result.rspamdOk ? "text-emerald-600 font-bold" : "text-rose-600 font-bold"}>{result.rspamdOk ? "OK" : "Erro"}</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">Arquivos {result.totals?.files.srcMb !== null && result.totals?.files.srcMb !== undefined ? "(Orig × Dest)" : "(Destino)"}</div>
              <div className="text-base font-bold text-slate-900 mt-0.5 font-mono">
                {result.totals?.files.srcMb !== null && result.totals?.files.srcMb !== undefined
                  ? `${fmtMb(result.totals.files.srcMb)} / ${fmtMb(result.totals.files.destMb)}`
                  : fmtMb(result.totals?.files.destMb ?? 0)}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                {result.totals?.files.srcCount !== null && result.totals?.files.srcCount !== undefined
                  ? `${result.totals.files.srcCount.toLocaleString()} × ${result.totals.files.destCount.toLocaleString()} ${L.filesUnit}`
                  : `${(result.totals?.files.destCount ?? 0).toLocaleString()} ${L.filesUnit}`}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">E-mails {result.totals?.mails.srcCount !== null && result.totals?.mails.srcCount !== undefined ? "(Orig × Dest)" : "(Destino)"}</div>
              <div className="text-base font-bold text-slate-900 mt-0.5 font-mono">
                {result.totals?.mails.srcMb !== null && result.totals?.mails.srcMb !== undefined
                  ? `${fmtMb(result.totals.mails.srcMb)} / ${fmtMb(result.totals.mails.destMb)}`
                  : fmtMb(result.totals?.mails.destMb ?? 0)}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                {result.totals?.mails.srcCount !== null && result.totals?.mails.srcCount !== undefined
                  ? `${result.totals.mails.srcCount} × ${result.totals.mails.destCount} ${L.mailUnit}`
                  : `${result.totals?.mails.destCount ?? 0} ${L.mailUnit}`}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-slate-500">Bancos {result.totals?.dbs.srcMb !== null && result.totals?.dbs.srcMb !== undefined ? "(Orig × Dest)" : "(Destino)"}</div>
              <div className="text-base font-bold text-slate-900 mt-0.5 font-mono">
                {result.totals?.dbs.srcMb !== null && result.totals?.dbs.srcMb !== undefined
                  ? `${fmtMb(result.totals.dbs.srcMb)} / ${fmtMb(result.totals.dbs.destMb)}`
                  : fmtMb(result.totals?.dbs.destMb ?? 0)}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                {result.totals?.dbs.count ?? 0} DB · {result.totals?.dbs.destTables ?? 0}{result.totals?.dbs.srcTables !== null && result.totals?.dbs.srcTables !== undefined ? `/${result.totals.dbs.srcTables}` : ""} tab.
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
                  <th className="px-3 py-2 font-semibold">{L.colMails}</th>
                  <th className="px-3 py-2 font-semibold">{L.colDbs}</th>
                  <th className="px-3 py-2 font-semibold">{L.colStatus}</th>
                  <th className="px-3 py-2 font-semibold text-right">{L.colPreview}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {visibleRows.map((r) => {
                  const codeNum = Number(r.httpCode) || 0;
                  const httpOk = codeNum >= 200 && codeNum < 400 && !r.dbError;
                  const httpWarn = codeNum === 403 || codeNum === 401;
                  const filesDiff =
                    (r.srcMb !== null && r.srcMb > 5 && Math.abs(r.destMb - r.srcMb) / Math.max(1, r.srcMb) > 0.15) ||
                    (r.srcFiles !== null && r.srcFiles > 20 && Math.abs(r.destFiles - r.srcFiles) / Math.max(1, r.srcFiles) > 0.1);
                  const hasMail = r.destMailCount > 0 || (r.srcMailCount ?? 0) > 0 || r.destMailMb > 0 || (r.srcMailMb ?? 0) > 0;
                  const mailDiff =
                    (r.srcMailCount !== null && r.destMailCount !== r.srcMailCount) ||
                    (r.srcMailMsgs !== null && r.srcMailMsgs !== undefined && r.srcMailMsgs > 0 && (r.destMailMsgs ?? 0) < r.srcMailMsgs) ||
                    (r.srcMailMb !== null && r.srcMailMb > 5 && Math.abs(r.destMailMb - r.srcMailMb) / Math.max(1, r.srcMailMb) > 0.15);
                  const dbMismatch =
                    r.dbError || (r.dbCount > 0 && r.srcTables !== null && r.destTables < r.srcTables);
                  return (
                  <tr key={r.domain}>
                    <td className="px-3 py-2 font-sans">
                      <div className="font-semibold text-slate-900">{r.domain}</div>
                      {r.owner && <div className="text-[10px] text-slate-500">Cliente: {r.owner}</div>}
                    </td>
                    <td className="px-3 py-2">
                      {httpOk ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />{r.httpCode}
                        </span>
                      ) : httpWarn ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                          <AlertTriangle className="h-3 w-3" />{r.httpCode}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          <XCircle className="h-3 w-3" />{r.dbError ? "DB" : r.httpCode}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-col gap-0.5">
                        <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${filesDiff ? "bg-amber-50 border-amber-200 text-amber-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
                          {filesDiff ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                          {r.srcMb !== null ? `${fmtMb(r.srcMb)} / ${fmtMb(r.destMb)}` : fmtMb(r.destMb)}
                        </span>
                        <span className="text-[10px] text-slate-500 pl-1">
                          {r.srcFiles !== null
                            ? `${r.srcFiles.toLocaleString()} / ${r.destFiles.toLocaleString()} ${L.filesUnit}`
                            : `${r.destFiles.toLocaleString()} ${L.filesUnit}`}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {!hasMail ? (
                        <span className="inline-flex items-center rounded-full bg-slate-50 border border-slate-200 px-2 py-0.5 text-[10px] font-sans font-medium text-slate-500">
                          {L.noMail}
                        </span>
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${mailDiff ? "bg-amber-50 border-amber-200 text-amber-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
                            {mailDiff ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                            {r.srcMailCount !== null ? `${r.destMailCount}/${r.srcMailCount} ${L.mailUnit}` : `${r.destMailCount} ${L.mailUnit}`}
                          </span>
                          <span className="text-[10px] text-slate-500 pl-1">
                            {r.srcMailMb !== null ? `${fmtMb(r.srcMailMb)} / ${fmtMb(r.destMailMb)}` : fmtMb(r.destMailMb)}
                            {(r.destMailMsgs !== undefined || r.srcMailMsgs !== undefined) && ((r.destMailMsgs ?? 0) > 0 || (r.srcMailMsgs ?? 0) > 0)
                              ? ` · ${r.srcMailMsgs !== null && r.srcMailMsgs !== undefined ? `${(r.destMailMsgs ?? 0).toLocaleString()}/${r.srcMailMsgs.toLocaleString()}` : (r.destMailMsgs ?? 0).toLocaleString()} msgs`
                              : ""}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {r.dbCount === 0 ? (
                        <span className="inline-flex items-center rounded-full bg-slate-50 border border-slate-200 px-2 py-0.5 text-[10px] font-sans font-medium text-slate-500">
                          {L.noDb}
                        </span>
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${dbMismatch ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
                            {dbMismatch ? <XCircle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                            {r.dbCount} DB · {r.destTables}{r.srcTables !== null ? `/${r.srcTables}` : ""} tab.
                          </span>
                          <span className="text-[10px] text-slate-500 pl-1">
                            {r.srcDbMb !== null ? `${fmtMb(r.srcDbMb)} / ${fmtMb(r.destDbMb)}` : fmtMb(r.destDbMb)}
                          </span>
                        </div>
                      )}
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
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {r.status !== "ok" && (
                          <button
                            type="button"
                            disabled={fixingPerms || loading || fixingDomain !== null}
                            onClick={() => void handleFixSingle(r.domain, r.httpCode === "403")}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 disabled:opacity-50"
                          >
                            {fixingDomain === r.domain ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wrench className="h-3 w-3" />}
                            {fixingDomain === r.domain ? L.repairingRow : L.repairRowBtn}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewDomain(r.domain)}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 px-2.5 py-1 text-[11px] font-semibold text-teal-700"
                        >
                          <Eye className="h-3 w-3" />{L.previewBtn}
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {result.hostsBlock && (
            <details className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
                <span>{L.localTestTitle}</span>
                <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[10px] font-bold text-teal-700">
                  {L.localTestBadge}
                </span>
              </summary>
              <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">{L.localTestDesc}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <div className="font-bold text-slate-900">{L.winTitle}</div>
                  <p className="text-[11px] text-slate-500">{L.winDesc}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => downloadTextFile("mhost-preview-ativar.bat", buildWindowsHostsBat(result.hostsBlock, "enable"))}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />{L.dlEnableWin}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTextFile("mhost-preview-reverter.bat", buildWindowsHostsBat(result.hostsBlock, "revert"))}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700"
                    >
                      <Download className="h-3.5 w-3.5" />{L.dlRevertWin}
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <div className="font-bold text-slate-900">{L.unixTitle}</div>
                  <p className="text-[11px] text-slate-500">{L.unixDesc}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => downloadTextFile("mhost-preview-ativar.command", buildUnixHostsCommand(result.hostsBlock, "enable"))}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />{L.dlEnableUnix}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTextFile("mhost-preview-reverter.command", buildUnixHostsCommand(result.hostsBlock, "revert"))}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700"
                    >
                      <Download className="h-3.5 w-3.5" />{L.dlRevertUnix}
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-slate-200">
                <span className="text-[11px] text-slate-500">{L.manualHint}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(result.hostsBlock);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2500);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                >
                  <Copy className="h-3 w-3" />
                  {copied ? L.copied : L.copyHosts}
                </button>
              </div>
            </details>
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
                  src={`/api/panel/migrator/preview?domain=${encodeURIComponent(previewDomain)}&side=origin`}
                  title={`Origin ${previewDomain}`}
                  className="w-full h-[55vh] bg-white"
                  sandbox="allow-scripts allow-same-origin"
                />
              </div>
              <div className="rounded-xl border border-teal-300 overflow-hidden">
                <div className="bg-teal-50 border-b border-teal-200 px-3 py-2 flex items-center justify-between text-xs font-semibold text-teal-800">
                  <span>{L.newDest}</span>
                  <span className="font-mono text-[11px] text-teal-700">{result?.serverIp || "MHost Local"}</span>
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
