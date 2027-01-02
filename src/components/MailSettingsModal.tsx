"use client";

import { Clock, Filter, MailPlus, Monitor, Moon, Palette, Plus, Save, Search, Settings, ShieldCheck, Sun, Trash2, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { applyThemeMode, subscribeSystemTheme, type ThemeMode } from "@/lib/theme";
import type { ExternalAccountSummary } from "./ExternalMailAccountModal";

export type ReadReceiptPolicy = "never" | "ask" | "auto";

export interface MailFilterRule {
  id: string;
  field: "from" | "subject" | "to";
  pattern: string;
  action: "move" | "mark-read" | "star" | "read-and-move" | "discard";
  targetFolder?: string;
  enabled: boolean;
}

export interface MailboxPrefs {
  displayName: string;
  signature: string;
  blockExternalImages: boolean;
  autoMarkRead: boolean;
  readReceiptPolicy: ReadReceiptPolicy;
  trashRetentionDays: number;
  spamRetentionDays: number;
  autoCheckMinutes: number;
  unifiedInbox: boolean;
  unifiedDisplayStyle: "badge" | "color";
  accountColors: Record<string, string>;
  trustedImageSenders: string[];
  filterRules: MailFilterRule[];
}

export const ACCOUNT_COLOR_PALETTE: Array<{
  id: string;
  label: string;
  dot: string;
  pill: string;
  hex: string;
  tint: string;
}> = [
  { id: "teal", label: "Turquesa", dot: "bg-teal-500", pill: "bg-teal-50 border-teal-200/80 text-teal-700", hex: "#14b8a6", tint: "rgba(20, 184, 166, 0.10)" },
  { id: "sky", label: "Azul", dot: "bg-sky-400", pill: "bg-sky-50 border-sky-200 text-sky-900", hex: "#38bdf8", tint: "rgba(56, 189, 248, 0.10)" },
  { id: "amber", label: "Âmbar", dot: "bg-amber-500", pill: "bg-amber-50 border-amber-200 text-amber-900", hex: "#f59e0b", tint: "rgba(245, 158, 11, 0.10)" },
  { id: "violet", label: "Roxo", dot: "bg-violet-500", pill: "bg-violet-50 border-violet-200 text-violet-700", hex: "#a855f7", tint: "rgba(168, 85, 247, 0.10)" },
  { id: "rose", label: "Rosa", dot: "bg-rose-500", pill: "bg-rose-50 border-rose-200 text-rose-700", hex: "#f43f5e", tint: "rgba(244, 63, 94, 0.10)" },
  { id: "emerald", label: "Verde", dot: "bg-emerald-500", pill: "bg-emerald-50 border-emerald-200 text-emerald-800", hex: "#10b981", tint: "rgba(16, 185, 129, 0.10)" },
];

interface Props {
  email: string;
  initial: MailboxPrefs;
  folders: Array<{ path: string; label: string }>;
  externalAccounts?: ExternalAccountSummary[];
  initialTab?: "general" | "trusted" | "rules" | "accounts";
  prefillRulePattern?: string;
  busy: boolean;
  onSave: (prefs: MailboxPrefs) => Promise<void>;
  onRunCleanup: (trashDays: number, spamDays: number) => Promise<void>;
  onConnectExternal?: () => void;
  onDisconnectExternal?: (extId: string) => Promise<void>;
  onClose: () => void;
}

const AUTO_CHECK_OPTIONS = [
  { value: 5, label: "5 min", sub: "Padrão" },
  { value: 10, label: "10 min", sub: "Intervalo" },
  { value: 30, label: "30 min", sub: "Intervalo" },
  { value: 60, label: "60 min", sub: "1 hora" },
  { value: 0, label: "Desligado", sub: "Manual" },
];

const RETENTION_OPTIONS = [
  { value: 0, label: "Nunca apagar" },
  { value: 7, label: "Após 7 dias" },
  { value: 15, label: "Após 15 dias" },
  { value: 30, label: "Após 30 dias" },
  { value: 60, label: "Após 60 dias" },
  { value: 90, label: "Após 90 dias" },
];

export function MailSettingsModal({
  email,
  initial,
  folders,
  externalAccounts = [],
  initialTab = "general",
  prefillRulePattern = "",
  busy,
  onSave,
  onRunCleanup,
  onConnectExternal,
  onDisconnectExternal,
  onClose,
}: Props) {
  const [tab, setTab] = useState<"general" | "trusted" | "rules" | "accounts">(initialTab);
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [signature, setSignature] = useState(initial.signature);
  const [blockExternalImages, setBlockExternalImages] = useState(initial.blockExternalImages);
  const [autoMarkRead, setAutoMarkRead] = useState(initial.autoMarkRead);
  const [readReceiptPolicy, setReadReceiptPolicy] = useState<ReadReceiptPolicy>(initial.readReceiptPolicy || "never");
  const [trashRetentionDays, setTrashRetentionDays] = useState<number>(initial.trashRetentionDays ?? 30);
  const [spamRetentionDays, setSpamRetentionDays] = useState<number>(initial.spamRetentionDays ?? 30);
  const [autoCheckMinutes, setAutoCheckMinutes] = useState<number>(initial.autoCheckMinutes ?? 5);
  const [themeMode, setThemeMode] = useState<ThemeMode>("auto");

  useEffect(() => {
    return subscribeSystemTheme((m) => setThemeMode(m));
  }, []);
  const [unifiedInbox, setUnifiedInbox] = useState<boolean>(Boolean(initial.unifiedInbox));
  const [unifiedDisplayStyle, setUnifiedDisplayStyle] = useState<"badge" | "color">(
    initial.unifiedDisplayStyle === "color" ? "color" : "badge"
  );
  const [accountColors, setAccountColors] = useState<Record<string, string>>(initial.accountColors || {});
  const [trustedImageSenders, setTrustedImageSenders] = useState<string[]>(
    [...(initial.trustedImageSenders || [])].sort((a, b) => a.localeCompare(b))
  );
  const [filterRules, setFilterRules] = useState<MailFilterRule[]>(initial.filterRules || []);
  const [ruleField, setRuleField] = useState<MailFilterRule["field"]>("from");
  const [rulePattern, setRulePattern] = useState(prefillRulePattern);
  const [ruleAction, setRuleAction] = useState<MailFilterRule["action"]>("move");
  const [ruleFolder, setRuleFolder] = useState(
    folders.find((f) => f.path !== "INBOX")?.path || "Archive"
  );
  const [filter, setFilter] = useState("");
  const [newSender, setNewSender] = useState("");

  function addFilterRule() {
    const pat = rulePattern.trim();
    if (!pat) return;
    const needsFolder = ruleAction === "move" || ruleAction === "read-and-move";
    if (needsFolder && !ruleFolder) return;
    setFilterRules((prev) => [
      {
        id: `rule-${Date.now()}`,
        field: ruleField,
        pattern: pat,
        action: ruleAction,
        targetFolder: needsFolder ? ruleFolder : undefined,
        enabled: true,
      },
      ...prev,
    ]);
    setRulePattern("");
  }

  function addTrustedSender() {
    const val = newSender.trim().toLowerCase();
    if (!val || !val.includes("@")) return;
    setTrustedImageSenders((prev) =>
      Array.from(new Set([...prev, val])).sort((a, b) => a.localeCompare(b))
    );
    setNewSender("");
  }

  const filteredSenders = trustedImageSenders.filter((s) =>
    !filter.trim() || s.includes(filter.trim().toLowerCase())
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onSave({
      displayName,
      signature,
      blockExternalImages,
      autoMarkRead,
      readReceiptPolicy,
      trashRetentionDays,
      spamRetentionDays,
      autoCheckMinutes,
      unifiedInbox,
      unifiedDisplayStyle,
      accountColors,
      trustedImageSenders,
      filterRules,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col h-[680px] max-h-[88vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Configurações do MHost Mail</h3>
              <p className="text-[11px] font-mono text-slate-500">{email}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-slate-100 flex gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => setTab("general")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-semibold transition ${
              tab === "general"
                ? "border-teal-600 text-teal-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />Geral &amp; Privacidade
          </button>
          <button
            type="button"
            onClick={() => setTab("trusted")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-semibold transition ${
              tab === "trusted"
                ? "border-teal-600 text-teal-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Users className="h-3.5 w-3.5" />Confiáveis
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
              {trustedImageSenders.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("rules")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-semibold transition ${
              tab === "rules"
                ? "border-teal-600 text-teal-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Filter className="h-3.5 w-3.5" />Filtros
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
              {filterRules.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("accounts")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-semibold transition ${
              tab === "accounts"
                ? "border-teal-600 text-teal-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <MailPlus className="h-3.5 w-3.5" />Contas
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
              {1 + externalAccounts.length}
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 text-xs space-y-4">
          {tab === "general" ? (
            <>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Nome de exibição (Remetente)</span>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex: Ricardo Macari"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-teal-500"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">Assinatura automática</span>
                <textarea
                  rows={3}
                  value={signature}
                  onChange={(e) => setSignature(e.target.value)}
                  placeholder={"Atenciosamente,\nRicardo Macari\nmacari.com.br"}
                  className="w-full rounded-xl border border-slate-200 p-3 font-sans text-xs outline-none focus:border-teal-500"
                />
              </label>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-teal-600" />Privacidade &amp; Comportamento
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blockExternalImages}
                    onChange={(e) => setBlockExternalImages(e.target.checked)}
                    className="mt-0.5 accent-teal-600"
                  />
                  <span>
                    <strong className="text-slate-800">Bloquear imagens externas por padrão</strong>
                    <span className="block text-[11px] text-slate-500">
                      Protege contra pixels de rastreamento em spam/scam. Gerencie exceções na aba Remetentes Confiáveis.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoMarkRead}
                    onChange={(e) => setAutoMarkRead(e.target.checked)}
                    className="mt-0.5 accent-teal-600"
                  />
                  <span>
                    <strong className="text-slate-800">Marcar como lido automaticamente ao abrir</strong>
                    <span className="block text-[11px] text-slate-500">
                      Desmarque se preferir marcar e-mails como lidos manualmente.
                    </span>
                  </span>
                </label>

                <div className="pt-2 border-t border-slate-200/70 space-y-1">
                  <label className="block font-semibold text-slate-800">
                    Recibos de leitura (confirmação automática)
                  </label>
                  <select
                    value={readReceiptPolicy}
                    onChange={(e) => setReadReceiptPolicy(e.target.value as ReadReceiptPolicy)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500"
                  >
                    <option value="never">Nunca enviar recibo de leitura (Recomendado — máxima privacidade)</option>
                    <option value="ask">Perguntar antes de enviar confirmação</option>
                    <option value="auto">Confirmar automaticamente quando solicitado</option>
                  </select>
                  <p className="text-[11px] text-slate-500">
                    Impede que remetentes saibam automaticamente quando você abriu a mensagem.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Palette className="h-4 w-4 text-teal-600" />Aparência (Modo Diurno / Noturno)
                  </div>
                  <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">
                    Padrão: Automático
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "auto", label: "Automático", sub: "Segue o sistema", Icon: Monitor, iconCls: "text-teal-600" },
                      { id: "light", label: "Diurno", sub: "Sempre claro", Icon: Sun, iconCls: "text-amber-500" },
                      { id: "dark", label: "Noturno", sub: "Sempre escuro", Icon: Moon, iconCls: "text-indigo-400" },
                    ] as const
                  ).map(({ id, label, sub, Icon, iconCls }) => {
                    const active = themeMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => { setThemeMode(id); applyThemeMode(id); }}
                        className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-2 text-center transition ${
                          active
                            ? "border-teal-500 bg-teal-50 text-teal-700 shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        <Icon className={`h-3.5 w-3.5 ${iconCls}`} />
                        <span className="text-xs font-bold">{label}</span>
                        <span className="text-[10px] text-slate-500">{sub}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500">
                  Aplicado instantaneamente ao MHost Mail e sincronizado com o botão do topo.
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-teal-600" />Checagem automática de novos e-mails
                  </div>
                  <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">
                    Padrão: 5 min
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Define com que frequência o MHost Mail verifica automaticamente novas mensagens na sua caixa de entrada.
                </p>
                <div className="grid grid-cols-5 gap-1.5">
                  {AUTO_CHECK_OPTIONS.map((opt) => {
                    const active = autoCheckMinutes === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setAutoCheckMinutes(opt.value)}
                        className={`rounded-xl border px-1.5 py-2 text-center transition ${
                          active
                            ? "border-teal-500 bg-teal-50 text-teal-700 shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        <span className={`block text-xs font-bold ${opt.value === 0 && !active ? "text-rose-600" : ""}`}>
                          {opt.label}
                        </span>
                        <span className="block text-[10px] text-slate-500">{opt.sub}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500">
                  A checagem ocorre em segundo plano sem fechar o e-mail aberto e pausa quando a aba está oculta.
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
                <div>
                  <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Trash2 className="h-4 w-4 text-teal-600" />Limpeza Automática da Lixeira e Spam
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Remove automaticamente mensagens antigas todos os dias para economizar espaço em disco.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold text-slate-700">Lixeira (Trash)</span>
                    <select
                      value={trashRetentionDays}
                      onChange={(e) => setTrashRetentionDays(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500"
                    >
                      {RETENTION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold text-slate-700">Spam / Lixo Eletrônico</span>
                    <select
                      value={spamRetentionDays}
                      onChange={(e) => setSpamRetentionDays(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500"
                    >
                      {RETENTION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">Rotina diária automática ativa no servidor.</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRunCleanup(trashRetentionDays, spamRetentionDays)}
                    className="rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-teal-700 px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                  >
                    Limpar antigos agora
                  </button>
                </div>
              </div>
            </>
          ) : tab === "trusted" ? (
            <div className="h-full flex flex-col gap-3">
              <p className="text-[11px] text-slate-500 shrink-0">
                E-mails destes remetentes (ou domínios inteiros com <code className="font-mono">@dominio.com</code>) exibem imagens externas automaticamente.
              </p>

              {/* Add new */}
              <div className="flex gap-2">
                <input
                  value={newSender}
                  onChange={(e) => setNewSender(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTrustedSender(); } }}
                  placeholder="Adicionar e-mail ou @dominio.com.br..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-teal-500"
                />
                <button
                  type="button"
                  onClick={addTrustedSender}
                  className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3 py-2 text-xs font-semibold shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />Adicionar
                </button>
              </div>

              {/* Search + Clear all */}
              {trustedImageSenders.length > 0 && (
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                    <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <input
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      placeholder="Filtrar remetentes confiáveis..."
                      className="w-full bg-transparent outline-none text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setTrustedImageSenders([])}
                    className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-3 py-1.5 text-[11px] font-semibold shrink-0"
                  >
                    Limpar todos
                  </button>
                </div>
              )}

              {/* Clean alphabetical vertical list */}
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 flex-1 min-h-0 overflow-y-auto">
                {filteredSenders.length === 0 ? (
                  <div className="p-6 text-center text-slate-400 text-xs">
                    {trustedImageSenders.length === 0
                      ? "Nenhum remetente confiável cadastrado ainda."
                      : "Nenhum remetente encontrado para esse filtro."}
                  </div>
                ) : (
                  filteredSenders.map((sender) => (
                    <div
                      key={sender}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-50"
                    >
                      <span className="font-mono text-xs text-slate-800 truncate" title={sender}>
                        {sender}
                      </span>
                      <button
                        type="button"
                        title="Remover remetente"
                        onClick={() => setTrustedImageSenders((prev) => prev.filter((s) => s !== sender))}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : tab === "rules" ? (
            <div className="h-full flex flex-col gap-3">
              <p className="text-[11px] text-slate-500 shrink-0">
                Filtros automáticos que organizam seus e-mails assim que chegam, mesmo com o webmail fechado.
              </p>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5 shrink-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={ruleField}
                    onChange={(e) => setRuleField(e.target.value as MailFilterRule["field"])}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500"
                  >
                    <option value="from">Se Remetente contém</option>
                    <option value="subject">Se Assunto contém</option>
                    <option value="to">Se Destinatário contém</option>
                  </select>
                  <input
                    value={rulePattern}
                    onChange={(e) => setRulePattern(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addFilterRule(); } }}
                    placeholder="Ex: @millenniumbcp.pt ou fatura"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-teal-500"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={ruleAction}
                    onChange={(e) => setRuleAction(e.target.value as MailFilterRule["action"])}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500"
                  >
                    <option value="move">Mover para pasta</option>
                    <option value="read-and-move">Marcar como lido e mover</option>
                    <option value="mark-read">Apenas marcar como lido</option>
                    <option value="star">Adicionar aos favoritos (★)</option>
                    <option value="discard">Descartar mensagem</option>
                  </select>
                  {(ruleAction === "move" || ruleAction === "read-and-move") && (
                    <select
                      value={ruleFolder}
                      onChange={(e) => setRuleFolder(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500"
                    >
                      {folders.map((f) => (
                        <option key={f.path} value={f.path}>{f.label}</option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  onClick={addFilterRule}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />Adicionar filtro automático
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 flex-1 min-h-0 overflow-y-auto">
                {filterRules.length === 0 ? (
                  <div className="p-6 text-center text-slate-400 text-xs">
                    Nenhum filtro automático criado ainda. Clique em <strong>Salvar configurações</strong> após adicionar.
                  </div>
                ) : (
                  filterRules.map((rule) => {
                    const fieldLbl = rule.field === "subject" ? "Assunto" : rule.field === "to" ? "Destinatário" : "Remetente";
                    const folderLbl = folders.find((f) => f.path === rule.targetFolder)?.label || rule.targetFolder || "";
                    const actionLbl =
                      rule.action === "move"
                        ? `Mover para ${folderLbl}`
                        : rule.action === "read-and-move"
                          ? `Marcar como lido e mover para ${folderLbl}`
                          : rule.action === "mark-read"
                            ? "Marcar como lido"
                            : rule.action === "star"
                              ? "Favoritar (★)"
                              : "Descartar mensagem";
                    return (
                      <div key={rule.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50">
                        <div className="min-w-0">
                          <div className={`text-xs font-semibold truncate ${rule.enabled ? "text-slate-800" : "text-slate-400 line-through"}`}>
                            Se {fieldLbl} contém <code className="font-mono">{rule.pattern}</code>
                          </div>
                          <div className="text-[11px] text-teal-700 truncate">→ {actionLbl}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            title={rule.enabled ? "Desativar regra" : "Ativar regra"}
                            onChange={(e) =>
                              setFilterRules((prev) =>
                                prev.map((r) => (r.id === rule.id ? { ...r, enabled: e.target.checked } : r))
                              )
                            }
                            className="accent-teal-600"
                          />
                          <button
                            type="button"
                            title="Remover regra"
                            onClick={() => setFilterRules((prev) => prev.filter((r) => r.id !== rule.id))}
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5 shrink-0">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={unifiedInbox}
                    onChange={(e) => setUnifiedInbox(e.target.checked)}
                    className="mt-0.5 accent-teal-600"
                  />
                  <span>
                    <strong className="text-slate-800">Ativar Caixa de Entrada Unificada (Todas as Contas)</strong>
                    <span className="block text-[11px] text-slate-500">
                      Exibe &ldquo;Todas as Caixas&rdquo; na barra lateral mesclando os e-mails de todas as contas por data.
                    </span>
                  </span>
                </label>

                {unifiedInbox && (
                  <div className="pt-2 border-t border-slate-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label
                      className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer transition ${
                        unifiedDisplayStyle === "badge"
                          ? "border-teal-500/70 bg-teal-50/70"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="unifiedDisplayStyle"
                        checked={unifiedDisplayStyle === "badge"}
                        onChange={() => setUnifiedDisplayStyle("badge")}
                        className="mt-0.5 accent-teal-600"
                      />
                      <span>
                        <strong className="block text-[11px] text-slate-800">Mostrar etiqueta da conta</strong>
                        <span className="block text-[10px] text-slate-500">Pílula com o e-mail em cada linha</span>
                      </span>
                    </label>
                    <label
                      className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer transition ${
                        unifiedDisplayStyle === "color"
                          ? "border-teal-500/70 bg-teal-50/70"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="unifiedDisplayStyle"
                        checked={unifiedDisplayStyle === "color"}
                        onChange={() => setUnifiedDisplayStyle("color")}
                        className="mt-0.5 accent-teal-600"
                      />
                      <span>
                        <strong className="block text-[11px] text-slate-800">Apenas destacar por cor</strong>
                        <span className="block text-[10px] text-slate-500">Compacto: faixa lateral + fundo suave</span>
                      </span>
                    </label>
                  </div>
                )}
              </div>

              {onConnectExternal && (
                <button
                  type="button"
                  onClick={onConnectExternal}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2.5 text-xs font-semibold shrink-0"
                >
                  <MailPlus className="h-4 w-4" />+ Adicionar conta de e-mail
                </button>
              )}

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 flex-1 min-h-0 overflow-y-auto">
                {[
                  {
                    key: "primary",
                    id: "",
                    email,
                    subtitle: "Conta principal · Anti-Spam e Filtros ativos",
                    isPrimary: true,
                    defaultColor: "teal",
                  },
                  ...externalAccounts.map((acc, idx) => ({
                    key: acc.id,
                    id: acc.id,
                    email: acc.email,
                    subtitle: `${acc.label || "Conta externa"} · Conectada`,
                    isPrimary: false,
                    defaultColor: ACCOUNT_COLOR_PALETTE[(idx % (ACCOUNT_COLOR_PALETTE.length - 1)) + 1].id,
                  })),
                ].map((item) => {
                  const emailKey = item.email.trim().toLowerCase();
                  const selectedColor = accountColors[emailKey] || item.defaultColor;
                  const dotClass =
                    ACCOUNT_COLOR_PALETTE.find((c) => c.id === selectedColor)?.dot || "bg-teal-500";
                  return (
                    <div key={item.key} className="px-3.5 py-3 space-y-2 hover:bg-slate-50">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-bold text-slate-900 truncate flex items-center gap-2">
                            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${dotClass}`} />
                            <span className="truncate">{item.email}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">{item.subtitle}</div>
                        </div>
                        {item.isPrimary ? (
                          <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-[10px] font-bold text-teal-700 shrink-0">
                            Principal
                          </span>
                        ) : (
                          onDisconnectExternal && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onDisconnectExternal(item.id)}
                              className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-700 shrink-0 disabled:opacity-50"
                            >
                              Desconectar
                            </button>
                          )
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span>Cor da conta:</span>
                        <div className="flex items-center gap-1.5">
                          {ACCOUNT_COLOR_PALETTE.map((c) => {
                            const isSel = selectedColor === c.id;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                title={c.label}
                                onClick={() =>
                                  setAccountColors((prev) => ({ ...prev, [emailKey]: c.id }))
                                }
                                className={`h-4 w-4 rounded-full cursor-pointer transition ${c.dot} ${
                                  isSel ? "ring-2 ring-offset-2 ring-teal-500 scale-110" : "opacity-70 hover:opacity-100"
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2 shrink-0">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50">
            <Save className="h-3.5 w-3.5" />{busy ? "Salvando..." : "Salvar configurações"}
          </button>
        </div>
      </form>
    </div>
  );
}
