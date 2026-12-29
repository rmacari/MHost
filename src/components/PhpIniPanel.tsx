"use client";

import { RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useDialog } from "./DialogProvider";
import { InlineNotice } from "./InlineNotice";

const MEM_OPTIONS = ["128M", "256M", "512M", "1024M", "2048M"];
const SIZE_OPTIONS = ["16M", "32M", "64M", "128M", "256M", "512M", "1024M"];
const TZ_OPTIONS = [
  "America/Sao_Paulo",
  "UTC",
  "America/New_York",
  "America/Fortaleza",
  "America/Manaus",
  "America/Argentina/Buenos_Aires",
  "Europe/Lisbon",
  "Europe/Madrid",
  "Europe/London",
];

export function PhpIniPanel({
  owner,
  domain,
  phpVersion,
  onCancel,
}: {
  owner: string;
  domain: string;
  phpVersion: string;
  onCancel?: () => void;
}) {
  const { confirm } = useDialog();
  const [values, setValues] = useState<Record<string, string>>({
    memory_limit: "256M",
    upload_max_filesize: "64M",
    post_max_size: "64M",
    max_execution_time: "120",
    max_input_time: "120",
    max_input_vars: "3000",
    display_errors: "Off",
    "date.timezone": "America/Sao_Paulo",
  });
  const [extraDirectives, setExtraDirectives] = useState("");
  const [filePath, setFilePath] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/panel/php-ini?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}`,
        { cache: "no-store" }
      );
      const j = await res.json();
      if (res.ok) {
        setValues(j.values || {});
        setExtraDirectives(j.extraDirectives || "");
        setFilePath(j.path || "");
      } else {
        setMsg(j.error || "Erro ao carregar configurações PHP.");
      }
    } finally {
      setBusy(false);
    }
  }, [owner, domain]);

  useEffect(() => { load(); }, [load]);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/php-ini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, phpVersion, action: "save", values, extraDirectives }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) await load();
    } finally {
      setBusy(false);
    }
  }

  async function resetDefaults() {
    const ok = await confirm({
      title: `Restaurar padrão do PHP em ${domain}?`,
      message: "O arquivo .user.ini personalizado deste domínio será removido e os valores padrão do servidor voltarão a valer.",
      confirmLabel: "Restaurar padrão",
      tone: "teal",
    });
    if (!ok) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/php-ini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, phpVersion, action: "reset" }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Restaurado.");
      if (j.ok) await load();
    } finally {
      setBusy(false);
    }
  }

  const memList = MEM_OPTIONS.includes(values.memory_limit) ? MEM_OPTIONS : [values.memory_limit, ...MEM_OPTIONS];
  const uplList = SIZE_OPTIONS.includes(values.upload_max_filesize) ? SIZE_OPTIONS : [values.upload_max_filesize, ...SIZE_OPTIONS];
  const postList = SIZE_OPTIONS.includes(values.post_max_size) ? SIZE_OPTIONS : [values.post_max_size, ...SIZE_OPTIONS];
  const tzList = TZ_OPTIONS.includes(values["date.timezone"]) ? TZ_OPTIONS : [values["date.timezone"], ...TZ_OPTIONS];

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-teal-600" />
            Configurações do PHP (php.ini) — {domain}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Ajuste limites de memória, upload, timeout e diretivas personalizadas isoladas neste domínio.
          </p>
        </div>
        <span className="rounded-full bg-teal-50 border border-teal-200 text-teal-700 px-3 py-1 text-xs font-mono font-semibold">
          PHP {phpVersion} · FPM
        </span>
      </div>

      <InlineNotice message={msg} onClose={() => setMsg(null)} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">memory_limit</span><span className="text-slate-400">Memória máx. por script</span></div>
          <select value={values.memory_limit} onChange={(e) => setValues({ ...values, memory_limit: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono">
            {memList.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>

        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">upload_max_filesize</span><span className="text-slate-400">Tamanho máx. de arquivo</span></div>
          <select value={values.upload_max_filesize} onChange={(e) => setValues({ ...values, upload_max_filesize: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono">
            {uplList.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>

        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">post_max_size</span><span className="text-slate-400">Tamanho máx. do POST</span></div>
          <select value={values.post_max_size} onChange={(e) => setValues({ ...values, post_max_size: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono">
            {postList.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>

        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">max_execution_time</span><span className="text-slate-400">Tempo máx. execução (seg)</span></div>
          <input value={values.max_execution_time} onChange={(e) => setValues({ ...values, max_execution_time: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">max_input_time</span><span className="text-slate-400">Tempo máx. leitura (seg)</span></div>
          <input value={values.max_input_time} onChange={(e) => setValues({ ...values, max_input_time: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">max_input_vars</span><span className="text-slate-400">Máx. campos por formulário</span></div>
          <input value={values.max_input_vars} onChange={(e) => setValues({ ...values, max_input_vars: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">display_errors</span><span className="text-slate-400">Exibir erros PHP na tela</span></div>
          <select value={values.display_errors} onChange={(e) => setValues({ ...values, display_errors: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono">
            <option value="Off">Off (Recomendado em produção)</option>
            <option value="On">On (Modo depuração)</option>
          </select>
        </label>

        <label className="space-y-1">
          <div className="flex justify-between"><span className="font-mono font-semibold text-teal-700">date.timezone</span><span className="text-slate-400">Fuso horário padrão</span></div>
          <select value={values["date.timezone"]} onChange={(e) => setValues({ ...values, "date.timezone": e.target.value })} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono">
            {tzList.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
      </div>

      <label className="block space-y-1 pt-2 border-t border-slate-100 text-xs">
        <div className="flex justify-between">
          <span className="font-semibold text-slate-700">Diretivas adicionais (opcional)</span>
          <span className="text-slate-400">1 diretiva por linha · ex: short_open_tag = On</span>
        </div>
        <textarea
          rows={3}
          value={extraDirectives}
          onChange={(e) => setExtraDirectives(e.target.value)}
          placeholder={"short_open_tag = On\nmax_file_uploads = 50"}
          className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] font-mono text-slate-400 break-all">{filePath}</span>
        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={resetDefaults}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />Restaurar padrão
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={save}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />{busy ? "Salvando..." : "Salvar e aplicar"}
          </button>
        </div>
      </div>
    </div>
  );
}
