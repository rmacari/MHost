"use client";

import { FolderGit2, Globe, Loader2, Plus, RotateCcw, Save, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n/context";
import type { DomainItem } from "@/lib/panel/types";

interface Props {
  owner: string;
  domain: string;
  ownerDomains: DomainItem[];
  onReload?: () => void;
}

const I18N = {
  "pt-BR": {
    aliasTitle: "Domínios Adicionais (Aliases)",
    aliasDesc: "Adicione outros domínios que devem abrir exatamente o mesmo site (compartilham pasta e SSL).",
    aliasPlaceholder: "ex: outrodominio.com.br",
    addAlias: "Adicionar alias",
    noAliases: "Nenhum alias adicional configurado.",
    docTitle: "Diretório Raiz (Document Root)",
    docDesc: "Aponte este domínio para sua pasta padrão ou para uma subpasta de outro domínio da mesma conta (ex: mcast.com.br → macari.com.br/mcast).",
    targetLabel: "Domínio alvo (mesma conta)",
    subLabel: "Subpasta (opcional)",
    subPlaceholder: "ex: mcast ou public",
    restore: "Restaurar padrão",
    save: "Salvar diretório raiz",
  },
  en: {
    aliasTitle: "Additional Domains (Aliases)",
    aliasDesc: "Add extra domains that should open the exact same website (shared folder & SSL).",
    aliasPlaceholder: "e.g. anotherdomain.com",
    addAlias: "Add alias",
    noAliases: "No additional aliases configured.",
    docTitle: "Document Root Directory",
    docDesc: "Point this domain to its default folder or to a subfolder of another domain in the same account.",
    targetLabel: "Target domain (same account)",
    subLabel: "Subfolder (optional)",
    subPlaceholder: "e.g. mcast or public",
    restore: "Restore default",
    save: "Save document root",
  },
  es: {
    aliasTitle: "Dominios Adicionales (Alias)",
    aliasDesc: "Agrega otros dominios que deben abrir exactamente el mismo sitio (comparten carpeta y SSL).",
    aliasPlaceholder: "ej: otrodominio.com",
    addAlias: "Agregar alias",
    noAliases: "Ningún alias adicional configurado.",
    docTitle: "Directorio Raíz (Document Root)",
    docDesc: "Apunta este dominio a su carpeta estándar o a una subcarpeta de otro dominio de la misma cuenta.",
    targetLabel: "Dominio destino (misma cuenta)",
    subLabel: "Subcarpeta (opcional)",
    subPlaceholder: "ej: mcast o public",
    restore: "Restaurar estándar",
    save: "Guardar directorio raíz",
  },
} as const;

export function DomainRoutingPanel({ owner, domain, ownerDomains, onReload }: Props) {
  const { locale } = useI18n();
  const L = I18N[locale] ?? I18N["pt-BR"];
  const [aliases, setAliases] = useState<string[]>([]);
  const [effectiveDocroot, setEffectiveDocroot] = useState(`/home/${owner}/web/${domain}/public_html`);
  const [newAlias, setNewAlias] = useState("");
  const [targetDomain, setTargetDomain] = useState(domain);
  const [subfolder, setSubfolder] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/panel/domain-routing?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}`, { cache: "no-store" });
      const j = await res.json();
      if (j.ok) {
        setAliases(j.aliases || []);
        setEffectiveDocroot(j.effectiveDocroot || `/home/${owner}/web/${domain}/public_html`);
      }
    } finally {
      setLoading(false);
    }
  }, [owner, domain]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(payload: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/domain-routing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, ...payload }),
      });
      const j = await res.json();
      setMsg({ ok: Boolean(j.ok), text: j.message || j.error || (j.ok ? "OK" : "Erro") });
      if (j.ok) {
        setNewAlias("");
        await load();
        onReload?.();
      }
    } catch {
      setMsg({ ok: false, text: "Erro de comunicação com o servidor." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Globe className="h-4 w-4 text-teal-600" />
              {L.aliasTitle}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{L.aliasDesc}</p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newAlias.trim()) void post({ action: "add-alias", alias: newAlias.trim() });
            }}
            className="flex gap-2"
          >
            <input
              value={newAlias}
              onChange={(e) => setNewAlias(e.target.value)}
              placeholder={L.aliasPlaceholder}
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
            />
            <button
              type="submit"
              disabled={busy || !newAlias.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50 shrink-0"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              {L.addAlias}
            </button>
          </form>
          {loading ? (
            <p className="text-xs text-slate-400">Carregando...</p>
          ) : aliases.length === 0 ? (
            <p className="text-xs text-slate-400">{L.noAliases}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {aliases.map((al) => (
                <span key={al} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 border border-slate-200 px-3 py-1 text-xs font-mono text-slate-700">
                  {al}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void post({ action: "delete-alias", alias: al })}
                    className="text-rose-500 hover:text-rose-700 disabled:opacity-50"
                    title="Remover"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <FolderGit2 className="h-4 w-4 text-teal-600" />
              {L.docTitle}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{L.docDesc}</p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 font-mono text-xs text-teal-700 break-all">
            {effectiveDocroot}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="block space-y-1">
              <span className="text-slate-500 font-medium">{L.targetLabel}</span>
              <select
                value={targetDomain}
                onChange={(e) => setTargetDomain(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono"
              >
                {ownerDomains.map((d) => (
                  <option key={d.domain} value={d.domain}>
                    {d.domain}{d.domain === domain ? " (próprio)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-500 font-medium">{L.subLabel}</span>
              <input
                value={subfolder}
                onChange={(e) => setSubfolder(e.target.value)}
                placeholder={L.subPlaceholder}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void post({ action: "set-docroot", targetDomain: "default" })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {L.restore}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void post({ action: "set-docroot", targetDomain, subfolder })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {L.save}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
