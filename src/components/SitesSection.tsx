"use client";

import { ExternalLink, Globe, Lock, Plus, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { HostingOverview } from "@/lib/panel/local-hestia";

interface Props {
  data: HostingOverview;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  busy: boolean;
}

const PHP_VERSIONS = ["8.4", "8.3", "8.1", "8.0"];

export function SitesSection({ data, onAction, busy }: Props) {
  const [domain, setDomain] = useState("");
  const [phpVersion, setPhpVersion] = useState("8.3");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!domain.trim()) return;
    await onAction("create-site", {
      owner: data.hostingUser,
      domain: domain.trim().toLowerCase(),
      phpVersion,
    });
    setDomain("");
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Adicionar novo site
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Informe o domínio e escolha a versão do PHP para criar o site pronto
          para receber seus arquivos.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <input
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="meusite.com.br"
            required
            className="flex-1 min-w-56 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
          />
          <select
            value={phpVersion}
            onChange={(e) => setPhpVersion(e.target.value)}
            className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white outline-none focus:border-teal-600"
          >
            {PHP_VERSIONS.map((v) => (
              <option key={v} value={v}>
                PHP {v}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-5 py-2.5 text-sm font-medium transition-colors disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Criar site
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {data.sites.map((site) => (
          <div
            key={site.domain}
            className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-10 w-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                    <Globe className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-900 truncate">
                      {site.domain}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Conta: {site.owner}
                    </p>
                  </div>
                </div>
                {site.ssl ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 shrink-0">
                    <Lock className="h-3 w-3" />
                    SSL ativo
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 shrink-0">
                    <ShieldAlert className="h-3 w-3" />
                    Sem SSL
                  </span>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <span className="text-slate-500">Versão do PHP</span>
                <select
                  value={PHP_VERSIONS.includes(site.phpVersion) ? site.phpVersion : "8.3"}
                  disabled={busy}
                  onChange={(e) =>
                    onAction("change-php", {
                      owner: site.owner,
                      domain: site.domain,
                      phpVersion: e.target.value,
                    })
                  }
                  className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
                >
                  {PHP_VERSIONS.map((v) => (
                    <option key={v} value={v}>
                      PHP {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <a
                href={`https://${site.domain}`}
                target="_blank"
                rel="noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir site
              </a>
              {!site.ssl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onAction("enable-ssl", {
                      owner: site.owner,
                      domain: site.domain,
                    })
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Ativar SSL
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
