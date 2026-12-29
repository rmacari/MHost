"use client";

import { Cloud, ExternalLink, RefreshCw, Unlink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { InlineNotice } from "./InlineNotice";

interface CfAccountState {
  connected: boolean;
  label?: string;
  serverIp?: string;
  zonesCount: number;
  zones: Array<{ id: string; name: string; status: string }>;
}

export function CloudflareAccountCard({ onChanged }: { onChanged?: () => void }) {
  const [acc, setAcc] = useState<CfAccountState | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/panel/cloudflare/account");
    if (res.ok) setAcc(await res.json());
  }, []);

  useEffect(() => { load(); }, [load]);

  async function callApi(payload: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/cloudflare/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) {
        setToken("");
        await load();
        onChanged?.();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
          <Cloud className="h-4 w-4 text-orange-500" />
          {acc?.connected ? "Conta Cloudflare conectada" : "Integração Cloudflare"}
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${acc?.connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
          {acc?.connected ? `Conectada · ${acc.zonesCount} zona(s)` : "Não conectada"}
        </span>
      </div>

      {acc?.connected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <p className="text-slate-500">
            Todos os domínios da sua conta Cloudflare ficam acessíveis automaticamente neste painel e na virada de DNS da Migração.
          </p>
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy} onClick={load} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
              <RefreshCw className="h-3.5 w-3.5" />Atualizar zonas
            </button>
            <button type="button" disabled={busy} onClick={() => callApi({ action: "disconnect" })} className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-1.5 font-medium text-rose-600 hover:bg-rose-50">
              <Unlink className="h-3.5 w-3.5" />Desconectar
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-500">
            Conecte seu API Token da Cloudflare uma única vez para gerenciar todos os seus domínios e virar o DNS na Migração sem repetir o token.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              autoComplete="new-password"
              name="cf-account-token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Cloudflare Account API Token"
              className="flex-1 min-w-60 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-mono"
            />
            <button
              type="button"
              disabled={busy || !token.trim()}
              onClick={() => callApi({ action: "connect", apiToken: token })}
              className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 text-xs font-medium disabled:opacity-50"
            >
              {busy ? "Validando..." : "Conectar conta Cloudflare"}
            </button>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-[11px] text-slate-600 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">Como gerar seu API Token em 30 segundos:</span>
              <a
                href="https://dash.cloudflare.com/profile/api-tokens"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-orange-500/10 text-orange-600 hover:bg-orange-500/20 px-2.5 py-1 font-semibold"
              >
                Abrir Cloudflare API Tokens <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <ol className="list-decimal pl-4 space-y-0.5 leading-relaxed">
              <li>Clique em <strong>Create Token → Create Custom Token</strong>.</li>
              <li>Em <strong>Permissions</strong>, adicione: <code>Zone → Zone → Read</code>, <code>Zone → DNS → Edit</code>, <code>Zone → Zone Settings → Edit</code> e <code>Zone → Cache Purge → Purge</code>.</li>
              <li>Em <strong>Zone Resources</strong>, escolha <strong>Include → All zones</strong>, clique em <strong>Create Token</strong> e cole o código acima.</li>
            </ol>
          </div>
        </div>
      )}
      <InlineNotice message={msg} onClose={() => setMsg(null)} />
    </div>
  );
}
