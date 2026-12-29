"use client";

import { CheckCircle2, Inbox, Loader2, Search, ShieldAlert, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useDialog } from "./DialogProvider";

interface MailboxOpt {
  owner: string;
  domain: string;
  account: string;
  email: string;
}

interface ScanHit {
  id: string;
  owner: string;
  domain: string;
  account: string;
  email: string;
  subdir: "new" | "cur";
  fileName: string;
  from: string;
  subject: string;
  date: string;
  score: number;
  symbols: string[];
}

interface Props {
  defaultThreshold: number;
  onReload?: () => Promise<void>;
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function AntiSpamScannerCard({ defaultThreshold, onReload }: Props) {
  const { confirm } = useDialog();
  const [mailboxes, setMailboxes] = useState<MailboxOpt[]>([]);
  const [scope, setScope] = useState("all");
  const [days, setDays] = useState("30");
  const [minScore, setMinScore] = useState(String(defaultThreshold || 6));
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [blockScope, setBlockScope] = useState<"email" | "domain">("email");
  const [hits, setHits] = useState<ScanHit[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState<{ scannedCount: number; mailboxCount: number; elapsedMs: number } | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/panel/antispam/scan", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j.ok && Array.isArray(j.mailboxes)) setMailboxes(j.mailboxes);
      })
      .catch(() => {});
  }, []);

  async function runScan(e?: React.FormEvent) {
    e?.preventDefault();
    setScanning(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/panel/antispam/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan", scope, days: Number(days), minScore: Number(minScore), query }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setFeedback({ ok: false, text: j.error || "Falha ao executar scan." });
        return;
      }
      const list: ScanHit[] = j.hits || [];
      setHits(list);
      setStats({ scannedCount: j.scannedCount || 0, mailboxCount: j.mailboxCount || 0, elapsedMs: j.elapsedMs || 0 });
      setSelected(new Set(list.filter((h) => h.score >= 10).map((h) => h.id)));
    } finally {
      setScanning(false);
    }
  }

  async function runBulk(mode: "learn-block-delete" | "learn-move-spam" | "delete" | "learn-ham") {
    const items = hits.filter((h) => selected.has(h.id));
    if (items.length === 0) return;
    const title =
      mode === "learn-ham"
        ? `Aprender ${items.length} mensagem(ns) como legítimas?`
        : mode === "learn-block-delete"
          ? `Aprender, bloquear e apagar ${items.length} mensagem(ns)?`
          : mode === "learn-move-spam"
            ? `Aprender e mover ${items.length} mensagem(ns) para Spam?`
            : `Apagar permanentemente ${items.length} mensagem(ns)?`;
    const msg =
      mode === "learn-ham"
        ? "As mensagens selecionadas serão usadas para treinar o filtro de e-mails legítimos (BAYES_HAM) sem mover nem apagar nada."
        : mode === "learn-block-delete"
          ? `O Rspamd aprenderá cada mensagem como Spam, adicionará os ${blockScope === "domain" ? "domínios" : "remetentes"} na lista global de bloqueio e apagará os e-mails das caixas.`
          : mode === "learn-move-spam"
            ? "As mensagens serão usadas para treinar o Rspamd e movidas da Inbox para a pasta Spam."
            : "Esta ação remove os arquivos definitivamente das Inboxes selecionadas.";
    if (!(await confirm({ title, message: msg, confirmLabel: "Executar em massa", tone: mode === "learn-move-spam" || mode === "learn-ham" ? "teal" : "danger" }))) {
      return;
    }

    setBulkBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/panel/antispam/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk", mode, blockScope, items }),
      });
      const j = await res.json();
      setFeedback({ ok: Boolean(j.ok), text: j.message || j.error || "Concluído." });
      if (j.ok) {
        if (mode !== "learn-ham") {
          const doneIds = new Set(items.map((i) => i.id));
          setHits((prev) => prev.filter((h) => !doneIds.has(h.id)));
        }
        setSelected(new Set());
        if (mode === "learn-block-delete") await onReload?.();
      }
    } finally {
      setBulkBusy(false);
    }
  }

  const toggleAll = (checked: boolean) => setSelected(checked ? new Set(hits.map((h) => h.id)) : new Set());
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const uniqueSenders = new Set(hits.filter((h) => selected.has(h.id) && h.from.includes("@")).map((h) => h.from)).size;

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Search className="h-4 w-4 text-teal-600" />
            Scanner de Caixas de Entrada (Anti-Spam / Scam)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Analisa mensagens nas Inboxes do servidor usando os filtros atuais do Rspamd (blacklist, arquivos .cf e Bayes) para aprender, bloquear e limpar em massa.
          </p>
        </div>
        <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700">
          Rspamd Live Scan
        </span>
      </div>

      <form onSubmit={runScan} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
        <label className="md:col-span-3 flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
          Escopo da varredura
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-teal-500"
          >
            <option value="all">Todas as caixas do servidor ({mailboxes.length})</option>
            {mailboxes.map((m) => (
              <option key={m.email} value={m.email}>{m.email}</option>
            ))}
          </select>
        </label>

        <label className="md:col-span-2 flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
          Período
          <select
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-teal-500"
          >
            <option value="7">Últimos 7 dias</option>
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
            <option value="0">Todas (máx. 200/caixa)</option>
          </select>
        </label>

        <label className="md:col-span-2 flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
          Critério de pontuação
          <select
            value={minScore}
            onChange={(e) => setMinScore(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-teal-500"
          >
            <option value={String(defaultThreshold || 6)}>Score ≥ {defaultThreshold || 6} (Padrão)</option>
            <option value="10">Score ≥ 10 (Alto risco)</option>
            <option value="0">Qualquer (busca por termo)</option>
          </select>
        </label>

        <label className="md:col-span-3 flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
          Filtro extra (opcional)
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Remetente, @domínio ou assunto..."
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 outline-none focus:border-teal-500"
          />
        </label>

        <button
          type="submit"
          disabled={scanning || bulkBusy}
          className="md:col-span-2 h-9 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold px-3 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
          {scanning ? "Escaneando..." : "Iniciar Scan"}
        </button>
      </form>

      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {stats && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="text-slate-700">
            <strong>Resultado:</strong> {stats.scannedCount} mensagem(ns) analisadas em {stats.mailboxCount} caixa(s) ({(stats.elapsedMs / 1000).toFixed(1)}s) ·{" "}
            <strong className={hits.length > 0 ? "text-rose-600" : "text-emerald-600"}>
              {hits.length} suspeita(s) encontrada(s)
            </strong>
          </div>
          {hits.length > 0 && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => toggleAll(true)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">
                Selecionar todas ({hits.length})
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set(hits.filter((h) => h.score >= 10).map((h) => h.id)))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Apenas score ≥ 10 ({hits.filter((h) => h.score >= 10).length})
              </button>
            </div>
          )}
        </div>
      )}

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5">
          <div className="text-xs text-rose-900">
            <strong>{selected.size} mensagem(ns) selecionada(s)</strong>
            <span className="text-rose-700/80 ml-1.5">· {uniqueSenders} remetente(s) único(s)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden text-[11px]">
              <button
                type="button"
                onClick={() => setBlockScope("email")}
                className={`px-2.5 py-1 font-semibold ${blockScope === "email" ? "bg-teal-50 text-teal-700" : "text-slate-500"}`}
              >
                Bloquear e-mail
              </button>
              <button
                type="button"
                onClick={() => setBlockScope("domain")}
                className={`px-2.5 py-1 font-semibold ${blockScope === "domain" ? "bg-teal-50 text-teal-700" : "text-slate-500"}`}
              >
                Bloquear domínio
              </button>
            </div>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk("learn-ham")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />Aprender como Legítimo
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk("learn-block-delete")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <ShieldAlert className="h-3.5 w-3.5" />Aprender + Bloquear + Apagar
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk("learn-move-spam")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <Inbox className="h-3.5 w-3.5" />Aprender + Mover p/ Spam
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk("delete")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />Apenas Apagar
            </button>
          </div>
        </div>
      )}

      {hits.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200/80">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] uppercase tracking-wide text-slate-500">
                <th className="p-2.5 w-8">
                  <input
                    type="checkbox"
                    checked={selected.size === hits.length && hits.length > 0}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                </th>
                <th className="p-2.5">Caixa</th>
                <th className="p-2.5">Remetente &amp; Assunto</th>
                <th className="p-2.5">Score &amp; Regras</th>
                <th className="p-2.5 w-28">Data</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {hits.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50/70">
                  <td className="p-2.5">
                    <input type="checkbox" checked={selected.has(h.id)} onChange={() => toggleOne(h.id)} />
                  </td>
                  <td className="p-2.5 whitespace-nowrap">
                    <span className="inline-block rounded-md bg-teal-50 px-2 py-0.5 font-mono text-[11px] text-teal-700">
                      {h.email}
                    </span>
                  </td>
                  <td className="p-2.5 min-w-[220px] max-w-[380px]">
                    <div className="font-semibold text-slate-900 truncate">{h.subject}</div>
                    <div className="font-mono text-[11px] text-slate-500 truncate">{h.from}</div>
                  </td>
                  <td className="p-2.5">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold ${
                        h.score >= 10
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : "border-amber-200 bg-amber-50 text-amber-700"
                      }`}
                    >
                      {h.score.toFixed(1)}
                    </span>
                    {h.symbols.length > 0 && (
                      <div className="font-mono text-[10px] text-slate-400 mt-0.5 truncate max-w-[260px]">
                        {h.symbols.join(", ")}
                      </div>
                    )}
                  </td>
                  <td className="p-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{fmtDate(h.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
