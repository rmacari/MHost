"use client";

import { Check, Copy, Plus, Terminal } from "lucide-react";
import { useState } from "react";
import type { InspectResponse } from "./types";

interface Props {
  data: InspectResponse | null;
  onRefresh: () => void;
}

export function HestiaProvisionPanel({ data, onRefresh }: Props) {
  const [copied, setCopied] = useState(false);
  const [domain, setDomain] = useState("");
  const [user, setUser] = useState("admin");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const cmd = data?.hestiaInstallCommand ?? "";
  const isHestiaInstalled =
    data?.server.role === "hestia" && data?.inventory?.installed;

  async function copyInstall() {
    if (!cmd) return;
    await navigator.clipboard.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault();
    if (!data || !domain.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/servers/${data.server.id}/inspect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add-domain",
          payload: { user, domain: domain.trim() },
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setFeedback(`Domínio ${domain.trim()} criado no HestiaCP.`);
        setDomain("");
        onRefresh();
      } else {
        setFeedback(json.stderr || json.error || "Falha ao criar domínio.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#DCE3DF] bg-white p-5">
        <div className="flex items-center gap-2 text-base font-semibold">
          <Terminal className="h-4 w-4 text-[#0E7C66]" />
          Bootstrap do novo VPS (Ubuntu 24.04 LTS + HestiaCP)
        </div>
        <p className="mt-1 text-sm text-[#52605B]">
          Instala Nginx + PHP-FPM multi-versão (8.0–8.4) + MariaDB +
          Exim/Dovecot + Fail2ban + API — sem BIND local (já que o DNS fica na
          Cloudflare) e sem ClamAV pesado.
        </p>

        <div className="mt-4 rounded-md bg-[#111715] p-4 text-[#E6ECE9]">
          <div className="flex items-center justify-between pb-2 border-b border-[#25312D]">
            <span className="font-mono text-xs text-[#9BB0A8]">
              Executar como root em {data?.server.sshHost ?? "seu-vps"}
            </span>
            <button
              type="button"
              onClick={copyInstall}
              className="inline-flex items-center gap-1.5 rounded bg-[#1E2A26] px-2.5 py-1 text-xs hover:bg-[#2A3B35]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#34D399]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? "Copiado" : "Copiar comando"}
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed">
            {cmd || "Selecione um servidor para gerar o comando de instalação."}
          </pre>
        </div>
      </div>

      {isHestiaInstalled && (
        <form
          onSubmit={handleAddDomain}
          className="rounded-lg border border-[#DCE3DF] bg-white p-5 space-y-3"
        >
          <h3 className="text-sm font-semibold">
            Criar domínio rápido no HestiaCP
          </h3>
          <div className="flex flex-wrap gap-2">
            <input
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="Usuário (ex: admin)"
              className="rounded-md border border-[#DCE3DF] px-3 py-1.5 text-sm font-mono w-36"
            />
            <input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="exemplo.com.br"
              className="rounded-md border border-[#DCE3DF] px-3 py-1.5 text-sm font-mono flex-1 min-w-52"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0E7C66] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#0B6654] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {submitting ? "Criando..." : "Criar domínio"}
            </button>
          </div>
          {feedback && (
            <p className="text-xs font-mono text-[#52605B]">{feedback}</p>
          )}
        </form>
      )}
    </div>
  );
}
