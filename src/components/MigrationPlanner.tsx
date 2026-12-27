"use client";

import { Check, Copy, FileCode2 } from "lucide-react";
import { useState } from "react";
import type { PanelInventory } from "@/lib/adapters/types";

interface Props {
  sourceServerId: string;
  targetServerId: string;
  inventory: PanelInventory | null;
}

export function MigrationPlanner({
  sourceServerId,
  targetServerId,
  inventory,
}: Props) {
  const sites = inventory?.sites ?? [];
  const dbs = inventory?.databases ?? [];
  const mails = inventory?.mails ?? [];

  const [selectedDomains, setSelectedDomains] = useState<string[]>(
    sites.map((s) => s.domain)
  );
  const [targetUser, setTargetUser] = useState("ricardo");
  const [script, setScript] = useState<string>("");
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const toggleDomain = (domain: string) => {
    setSelectedDomains((prev) =>
      prev.includes(domain)
        ? prev.filter((d) => d !== domain)
        : [...prev, domain]
    );
  };

  async function handleGenerate() {
    setGenerating(true);
    try {
      const chosenSites = sites.filter((s) =>
        selectedDomains.includes(s.domain)
      );
      const chosenDbs = dbs.filter((d) => selectedDomains.includes(d.domain));
      const chosenMails = mails.filter((m) =>
        selectedDomains.includes(m.domain)
      );

      const res = await fetch("/api/migrations/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceServerId,
          targetServerId,
          targetUser,
          selectedDomains: chosenSites,
          selectedDatabases: chosenDbs,
          selectedMails: chosenMails,
        }),
      });
      const data = await res.json();
      setScript(data.script || "");
    } finally {
      setGenerating(false);
    }
  }

  async function copyScript() {
    if (!script) return;
    await navigator.clipboard.writeText(script);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (!inventory || inventory.panelType !== "plesk") {
    return (
      <div className="rounded-lg border border-[#DCE3DF] bg-white p-6 text-sm text-[#52605B]">
        Selecione o servidor Plesk de origem na barra lateral para carregar os
        domínios, bancos e caixas de e-mail e montar o roteiro de migração para
        o HestiaCP.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#DCE3DF] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DCE3DF]">
          <div>
            <h2 className="text-base font-semibold">
              Planejador de migração Plesk para HestiaCP
            </h2>
            <p className="text-sm text-[#52605B]">
              Escolha quais domínios levar para o novo VPS (bancos e e-mails
              associados acompanham automaticamente).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={targetUser}
              onChange={(e) => setTargetUser(e.target.value)}
              placeholder="Usuário HestiaCP"
              className="rounded-md border border-[#DCE3DF] px-3 py-1.5 text-sm font-mono w-36"
            />
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating || selectedDomains.length === 0}
              className="inline-flex items-center gap-2 rounded-md bg-[#0E7C66] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#0B6654] disabled:opacity-50"
            >
              <FileCode2 className="h-4 w-4" />
              {generating ? "Gerando..." : "Gerar script de migração"}
            </button>
          </div>
        </div>

        <div className="mt-4 flex gap-3 text-xs">
          <button
            type="button"
            onClick={() => setSelectedDomains(sites.map((s) => s.domain))}
            className="text-[#0E7C66] hover:underline"
          >
            Selecionar todos ({sites.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedDomains([])}
            className="text-[#52605B] hover:underline"
          >
            Limpar seleção
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
          {sites.map((site) => {
            const checked = selectedDomains.includes(site.domain);
            return (
              <label
                key={site.domain}
                className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm cursor-pointer ${
                  checked
                    ? "border-[#0E7C66] bg-[#E6F4F0]/50"
                    : "border-[#DCE3DF] bg-white"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDomain(site.domain)}
                    className="accent-[#0E7C66]"
                  />
                  <span className="font-mono text-xs truncate">
                    {site.domain}
                  </span>
                </span>
                <span className="text-xs text-[#52605B] font-mono shrink-0">
                  PHP {site.phpVersion}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {script && (
        <div className="rounded-lg border border-[#DCE3DF] bg-[#111715] text-[#E6ECE9] p-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#25312D]">
            <span className="text-xs font-mono text-[#9BB0A8]">
              migrate-plesk-to-hestia.sh ({selectedDomains.length} domínios)
            </span>
            <button
              type="button"
              onClick={copyScript}
              className="inline-flex items-center gap-1.5 rounded bg-[#1E2A26] px-3 py-1 text-xs hover:bg-[#2A3B35]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#34D399]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? "Copiado" : "Copiar script"}
            </button>
          </div>
          <pre className="mt-3 max-h-96 overflow-auto font-mono text-xs leading-relaxed">
            {script}
          </pre>
        </div>
      )}
    </div>
  );
}
