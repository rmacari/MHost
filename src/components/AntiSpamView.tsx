"use client";

import { Ban, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileCode2, Loader2, Pencil, Plus, RefreshCw, Save, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { HostingOverview } from "@/lib/panel/types";
import { AntiSpamScannerCard } from "./AntiSpamScannerCard";
import { useDialog } from "./DialogProvider";

interface Props {
  data: HostingOverview;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  onReload?: () => Promise<void>;
  busy: boolean;
}

export function AntiSpamView({ data, onAction, onReload, busy }: Props) {
  const { confirm, prompt } = useDialog();
  const [addHeader, setAddHeader] = useState(String(data.antispamConfig.addHeader));
  const [greylist, setGreylist] = useState(String(data.antispamConfig.greylist));
  const [reject, setReject] = useState(String(data.antispamConfig.reject));
  const [autolearn, setAutolearn] = useState(data.antispamConfig.autolearn);
  const [clamavEnabled, setClamavEnabled] = useState(data.antispamConfig.clamavEnabled);
  const [target, setTarget] = useState("");
  const [ruleType, setRuleType] = useState<"block" | "allow">("block");
  const [ruleFilter, setRuleFilter] = useState<"all" | "block" | "allow">("all");
  const [ruleSearch, setRuleSearch] = useState("");
  const [rulePage, setRulePage] = useState(1);
  const [rulePerPage, setRulePerPage] = useState(18);
  const [listCollapsed, setListCollapsed] = useState(false);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [editingFile, setEditingFile] = useState<{ name: string; content: string } | null>(null);
  const [cfBusy, setCfBusy] = useState(false);
  const [cfMsg, setCfMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function openEditor(name: string) {
    setCfBusy(true);
    setCfMsg(null);
    try {
      const res = await fetch(`/api/panel/antispam/files?name=${encodeURIComponent(name)}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setCfMsg({ ok: false, text: j.error || "Erro ao abrir arquivo." });
      } else {
        setEditingFile({ name: j.name, content: j.content || "" });
      }
    } finally {
      setCfBusy(false);
    }
  }

  async function saveCfFile() {
    if (!editingFile) return;
    setCfBusy(true);
    setCfMsg(null);
    try {
      const res = await fetch("/api/panel/antispam/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", name: editingFile.name, content: editingFile.content }),
      });
      const j = await res.json();
      setCfMsg({ ok: Boolean(j.ok), text: j.message || j.error || "Concluído." });
      if (j.ok) {
        setEditingFile(null);
        await onReload?.();
      }
    } finally {
      setCfBusy(false);
    }
  }

  async function deleteCfFile(name: string) {
    if (!(await confirm({ title: `Remover arquivo ${name}?`, message: "As regras deste arquivo serão desativadas imediatamente no Rspamd.", confirmLabel: "Remover arquivo", tone: "danger" }))) {
      return;
    }
    setCfBusy(true);
    setCfMsg(null);
    try {
      const res = await fetch("/api/panel/antispam/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", name }),
      });
      const j = await res.json();
      setCfMsg({ ok: Boolean(j.ok), text: j.message || j.error || "Removido." });
      if (j.ok) await onReload?.();
    } finally {
      setCfBusy(false);
    }
  }

  async function createNewCf() {
    const raw = await prompt({
      title: "Novo arquivo de regras (.cf)",
      message: "Informe o nome do arquivo (ex: 99-bloqueios-personalizados.cf).",
      placeholder: "99-minhas-regras.cf",
      confirmLabel: "Criar e editar",
    });
    if (!raw) return;
    const fname = raw.trim().endsWith(".cf") ? raw.trim() : `${raw.trim()}.cf`;
    setEditingFile({
      name: fname,
      content: `# Regras customizadas MHost (${fname})\n# Exemplo:\n# header CUSTOM_RULE From:addr =~ /@spam\\.exemplo\\.com$/i\n# describe CUSTOM_RULE Remetente bloqueado\n# score CUSTOM_RULE 10.0\n`,
    });
  }

  const rspamdActive = data.services.find((s) => s.id === "rspamd")?.active;
  const clamavActive = data.services.find((s) => s.id === "clamav-daemon")?.active;
  const f2bActive = data.services.find((s) => s.id === "fail2ban")?.active;

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    await onAction("antispam-config", {
      addHeader,
      greylist,
      reject,
      autolearn: String(autolearn),
      clamavEnabled: String(clamavEnabled),
    });
  }

  async function addRule(e: React.FormEvent) {
    e.preventDefault();
    if (!target.trim()) return;
    await onAction("antispam-rule", { ruleType, target: target.trim().toLowerCase() });
    setTarget("");
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900">Rspamd + Redis Bayes</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${rspamdActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{rspamdActive ? "Ativo" : "Parado"}</span>
          </div>
          <label className="flex items-center justify-between text-xs text-slate-600">
            <span>Aprendizado automático (Autolearn)</span>
            <input type="checkbox" checked={autolearn} onChange={(e) => setAutolearn(e.target.checked)} className="accent-teal-600 h-4 w-4" />
          </label>
          <button type="button" disabled={busy} onClick={() => onAction("restart-service", { unit: "rspamd" })} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <RefreshCw className="h-3.5 w-3.5" />Reiniciar Rspamd
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900">ClamAV Antivírus</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${clamavActive ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{clamavActive ? "Ativo" : "Pendente"}</span>
          </div>
          <label className="flex items-center justify-between text-xs text-slate-600">
            <span>Rejeitar anexos com vírus</span>
            <input type="checkbox" checked={clamavEnabled} onChange={(e) => setClamavEnabled(e.target.checked)} className="accent-teal-600 h-4 w-4" />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-600">
            <span>Auto-atualização diária (freshclam)</span>
            <input type="checkbox" disabled={busy} checked={data.antispamConfig.clamavAutoUpdate} onChange={(e) => onAction("clamav-autoupdate", { enabled: String(e.target.checked) })} className="accent-teal-600 h-4 w-4" />
          </label>
          <div className="text-[11px] font-mono text-slate-500">
            Última atualização: {data.antispamConfig.clamavLastUpdate}
          </div>
          <button type="button" disabled={busy} onClick={() => onAction("clamav-update", {})} className="w-full rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-1.5 text-xs font-medium disabled:opacity-50">
            Atualizar assinaturas agora
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-slate-900">Firewall Fail2ban</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${f2bActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{f2bActive ? "Protegido" : "Parado"}</span>
          </div>
          <p className="text-xs text-slate-500">Multimap: {data.antispamConfig.multimapActive ? "Ativo" : "Clique em Salvar sensibilidade para ativar"}</p>
          <button type="button" disabled={busy} onClick={() => onAction("restart-service", { unit: "fail2ban" })} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <ShieldCheck className="h-3.5 w-3.5" />Reiniciar Fail2ban
          </button>
        </div>
      </div>

      <form onSubmit={saveConfig} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Sensibilidade do Filtro (actions.conf + multimap.conf)</h2>
            <p className="text-xs text-slate-500">Salva diretamente no Rspamd e aplica sem derrubar o servidor de e-mail.</p>
          </div>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-medium disabled:opacity-50">
            <Save className="h-3.5 w-3.5" />Salvar configurações
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <label className="space-y-1.5 block"><span className="text-slate-600">Marcar como Spam (add_header)</span><input type="number" step="0.5" value={addHeader} onChange={(e) => setAddHeader(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <label className="space-y-1.5 block"><span className="text-slate-600">Greylist (atrasar suspeitos)</span><input type="number" step="0.5" value={greylist} onChange={(e) => setGreylist(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <label className="space-y-1.5 block"><span className="text-slate-600">Rejeitar na entrada (reject)</span><input type="number" step="0.5" value={reject} onChange={(e) => setReject(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
        </div>
      </form>

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Lista Negra &amp; Lista Branca (Multimap real)</h2>
          {data.antispamRules.length > 0 && (
            <button
              type="button"
              onClick={() => setListCollapsed((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3 py-1.5 text-xs font-medium"
            >
              {listCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
              {listCollapsed ? `Expandir lista (${data.antispamRules.length})` : `Recolher lista (${data.antispamRules.length})`}
            </button>
          )}
        </div>

        <form onSubmit={addRule} className="flex flex-wrap gap-3">
          <select value={ruleType} onChange={(e) => setRuleType(e.target.value as "block" | "allow")} className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white">
            <option value="block">Bloquear (Lista negra)</option>
            <option value="allow">Liberar (Lista branca)</option>
          </select>
          <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="golpe@dominio.xyz, dominio.xyz ou 185.10.20.30" required className="flex-1 min-w-64 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono" />
          <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 text-sm font-medium disabled:opacity-50">
            {ruleType === "block" ? <Ban className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}Aplicar regra
          </button>
        </form>

        {!listCollapsed && data.antispamRules.length > 0 && (() => {
          const blockCount = data.antispamRules.filter((r) => r.type === "block").length;
          const allowCount = data.antispamRules.filter((r) => r.type === "allow").length;
          const q = ruleSearch.trim().toLowerCase();
          const filtered = data.antispamRules.filter((r) => {
            if (ruleFilter !== "all" && r.type !== ruleFilter) return false;
            if (q && !r.target.toLowerCase().includes(q)) return false;
            return true;
          });
          const totalPages = Math.max(1, Math.ceil(filtered.length / rulePerPage));
          const safePage = Math.min(rulePage, totalPages);
          const startIdx = (safePage - 1) * rulePerPage;
          const pageItems = filtered.slice(startIdx, startIdx + rulePerPage);

          return (
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      { id: "all", label: `Todos (${data.antispamRules.length})` },
                      { id: "block", label: `Bloqueados (${blockCount})` },
                      { id: "allow", label: `Liberados (${allowCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => { setRuleFilter(f.id); setRulePage(1); }}
                      className={`rounded-xl px-3 py-1.5 font-semibold border transition ${
                        ruleFilter === f.id
                          ? "bg-teal-600 border-teal-600 text-white"
                          : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={ruleSearch}
                      onChange={(e) => { setRuleSearch(e.target.value); setRulePage(1); }}
                      placeholder="Filtrar domínio ou e-mail..."
                      className="rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs w-56"
                    />
                  </div>
                  <select
                    value={rulePerPage}
                    onChange={(e) => { setRulePerPage(Number(e.target.value)); setRulePage(1); }}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value={12}>12 / pág</option>
                    <option value={18}>18 / pág</option>
                    <option value={36}>36 / pág</option>
                  </select>
                </div>
              </div>

              {pageItems.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                  Nenhuma regra encontrada para este filtro.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {pageItems.map((r, i) => {
                    const rowKey = `${r.type}:${r.target}`;
                    const isRemoving = removingKey === rowKey;
                    return (
                      <div
                        key={`${rowKey}-${i}`}
                        title={r.target}
                        className={`rounded-xl border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs transition ${isRemoving ? "opacity-50" : ""}`}
                      >
                        <span className="font-mono truncate">{r.target}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${r.type === "block" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
                            {r.type === "block" ? "Bloqueado" : "Liberado"}
                          </span>
                          <button
                            type="button"
                            disabled={busy || isRemoving}
                            title="Remover regra"
                            onClick={async () => {
                              setRemovingKey(rowKey);
                              try {
                                await onAction("antispam-remove", { target: r.target, ruleType: r.type });
                              } finally {
                                setRemovingKey(null);
                              }
                            }}
                            className="text-rose-500 hover:text-rose-700 disabled:opacity-50"
                          >
                            {isRemoving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs text-slate-500">
                <span>
                  Mostrando {filtered.length === 0 ? 0 : startIdx + 1}–{Math.min(startIdx + rulePerPage, filtered.length)} de {filtered.length} regra(s)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setRulePage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-2.5 py-1 font-medium disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />Anterior
                  </button>
                  <span className="font-mono px-2 text-slate-700">{safePage} / {totalPages}</span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setRulePage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-2.5 py-1 font-medium disabled:opacity-40"
                  >
                    Próxima<ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Regras Customizadas Ativas (SpamAssassin .cf no Rspamd)</h2>
            <p className="text-xs text-slate-500">Arquivos de regras importados ou criados manualmente e validados com <code className="font-mono">rspamadm configtest</code>.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-emerald-50 text-emerald-700 px-3 py-1 text-xs font-semibold">
              {(data.antispamCustomFiles ?? []).length} arquivo(s) · {(data.antispamCustomFiles ?? []).reduce((a, f) => a + f.rulesCount, 0)} regra(s)
            </span>
            <button
              type="button"
              disabled={cfBusy}
              onClick={createNewCf}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />Novo arquivo .cf
            </button>
          </div>
        </div>

        {cfMsg && (
          <div className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${cfMsg.ok ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}>
            {cfMsg.text}
          </div>
        )}

        {(data.antispamCustomFiles ?? []).length === 0 ? (
          <p className="text-xs text-slate-500">Nenhum arquivo customizado .cf importado em <code className="font-mono">/etc/rspamd/local.d/sa-migrated/</code> ainda.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(data.antispamCustomFiles ?? []).map((f) => (
              <div key={f.name} className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-slate-900 truncate">{f.name}</div>
                  <div className="text-[11px] text-slate-500">{f.sizeKb} KB · {f.rulesCount} regra(s)</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={cfBusy}
                    onClick={() => openEditor(f.name)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Pencil className="h-3 w-3" />Editar
                  </button>
                  <button
                    type="button"
                    disabled={cfBusy}
                    onClick={() => deleteCfFile(f.name)}
                    title={`Remover ${f.name}`}
                    className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <AntiSpamScannerCard defaultThreshold={data.antispamConfig.addHeader} onReload={onReload} />

      {editingFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          onClick={() => !cfBusy && setEditingFile(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 flex flex-col gap-4 max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileCode2 className="h-5 w-5 text-teal-600 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 font-mono truncate">{editingFile.name}</h3>
                  <p className="text-[11px] text-slate-500">
                    {editingFile.content.split("\n").length} linha(s) · Validado automaticamente com <code className="font-mono">rspamadm configtest</code> (rollback automático em caso de erro).
                  </p>
                </div>
              </div>
              <button type="button" disabled={cfBusy} onClick={() => setEditingFile(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <textarea
              value={editingFile.content}
              onChange={(e) => setEditingFile({ ...editingFile, content: e.target.value })}
              spellCheck={false}
              className="flex-1 min-h-[380px] w-full rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-4 font-mono text-xs leading-relaxed outline-none focus:border-teal-500"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={cfBusy}
                onClick={() => setEditingFile(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={cfBusy}
                onClick={saveCfFile}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />{cfBusy ? "Validando no Rspamd..." : "Salvar e validar no Rspamd"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
