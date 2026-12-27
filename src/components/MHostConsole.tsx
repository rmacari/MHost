"use client";

import {
  ArrowRightLeft,
  Database,
  Globe,
  HardDrive,
  RefreshCw,
  Server,
  Terminal,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ServerRecord } from "@/lib/db/schema";
import { HestiaProvisionPanel } from "./HestiaProvisionPanel";
import { MigrationPlanner } from "./MigrationPlanner";
import { ServerMetricsStrip } from "./ServerMetricsStrip";
import type { ConsoleTab, InspectResponse } from "./types";

interface Props {
  initialServers: ServerRecord[];
}

export function MHostConsole({ initialServers }: Props) {
  const [serverList] = useState<ServerRecord[]>(initialServers);
  const [selectedId, setSelectedId] = useState<string>(
    initialServers[0]?.id ?? ""
  );
  const [tab, setTab] = useState<ConsoleTab>("overview");
  const [data, setData] = useState<InspectResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchInspect = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/servers/${id}/inspect`);
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInspect(selectedId);
  }, [selectedId, fetchInspect]);

  const targetHestia = serverList.find((s) => s.role === "hestia");
  const inv = data?.inventory;

  const navItems: Array<{ id: ConsoleTab; label: string; icon: React.ReactNode }> =
    [
      { id: "overview", label: "Visão geral", icon: <HardDrive className="h-4 w-4" /> },
      { id: "sites", label: "Sites e PHP", icon: <Globe className="h-4 w-4" /> },
      { id: "data", label: "Bancos e E-mail", icon: <Database className="h-4 w-4" /> },
      { id: "migrator", label: "Migrador Plesk", icon: <ArrowRightLeft className="h-4 w-4" /> },
      { id: "provision", label: "Setup HestiaCP", icon: <Terminal className="h-4 w-4" /> },
    ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[#DCE3DF] bg-white p-4 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-lg font-semibold tracking-tight text-[#111715]">
              MHost
            </div>
            <div className="text-xs text-[#52605B]">
              Hosting & Infra Console
            </div>
          </div>
          <span className="rounded bg-[#E6F4F0] px-2 py-0.5 font-mono text-[11px] font-medium text-[#0E7C66]">
            v0.1
          </span>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#52605B] mb-1.5">
            Servidor ativo
          </label>
          <div className="space-y-1.5">
            {serverList.map((srv) => (
              <button
                key={srv.id}
                type="button"
                onClick={() => setSelectedId(srv.id)}
                className={`w-full text-left rounded-md border px-3 py-2 text-sm transition-colors ${
                  srv.id === selectedId
                    ? "border-[#0E7C66] bg-[#E6F4F0]/60 text-[#111715]"
                    : "border-[#DCE3DF] bg-white text-[#52605B] hover:bg-[#F6F8F7]"
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  <Server className="h-3.5 w-3.5 shrink-0 text-[#0E7C66]" />
                  <span className="truncate">{srv.name}</span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#52605B] truncate">
                  {srv.sshHost}
                </div>
              </button>
            ))}
          </div>
        </div>

        <nav className="space-y-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                tab === item.id
                  ? "bg-[#111715] text-white"
                  : "text-[#52605B] hover:bg-[#F6F8F7] hover:text-[#111715]"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="flex-1 p-5 md:p-8 max-w-6xl w-full space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">
              {data?.server.name ?? "Carregando servidor..."}
            </h1>
            <p className="text-sm text-[#52605B]">
              {inv?.panelVersion
                ? `${inv.panelVersion} — ${inv.sites.length} domínios, ${inv.databases.length} bancos, ${inv.mails.length} e-mails`
                : data?.metrics.error || "Inspecionando servidor via SSH..."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => fetchInspect(selectedId)}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md border border-[#DCE3DF] bg-white px-3.5 py-1.5 text-sm font-medium hover:bg-[#F6F8F7] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Atualizar via SSH
          </button>
        </header>

        <ServerMetricsStrip metrics={data?.metrics ?? null} loading={loading} />

        {tab === "overview" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-lg border border-[#DCE3DF] bg-white p-5">
              <div className="text-xs text-[#52605B]">Domínios / Sites</div>
              <div className="mt-2 text-2xl font-semibold tabular-nums">
                {inv?.sites.length ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#52605B]">
                {inv?.wordpressCount ? `${inv.wordpressCount} WordPress ativos` : "Nginx + PHP-FPM"}
              </div>
            </div>
            <div className="rounded-lg border border-[#DCE3DF] bg-white p-5">
              <div className="text-xs text-[#52605B]">Bancos MariaDB</div>
              <div className="mt-2 text-2xl font-semibold tabular-nums">
                {inv?.databases.length ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#52605B]">
                Prontos para dump seletivo
              </div>
            </div>
            <div className="rounded-lg border border-[#DCE3DF] bg-white p-5">
              <div className="text-xs text-[#52605B]">Caixas e aliases</div>
              <div className="mt-2 text-2xl font-semibold tabular-nums">
                {inv?.mails.length ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#52605B]">
                IMAP/SMTP gerenciado no servidor
              </div>
            </div>
          </div>
        )}

        {tab === "sites" && (
          <div className="rounded-lg border border-[#DCE3DF] bg-white overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#DCE3DF] bg-[#F6F8F7] text-xs text-[#52605B]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Domínio</th>
                  <th className="px-4 py-2.5 font-medium">PHP</th>
                  <th className="px-4 py-2.5 font-medium">Diretório</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0]">
                {(inv?.sites ?? []).map((site) => (
                  <tr key={site.domain} className="hover:bg-[#F6F8F7]/60">
                    <td className="px-4 py-2.5 font-mono text-xs font-medium">
                      {site.domain}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {site.phpVersion}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#52605B] truncate max-w-xs">
                      {site.docroot}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#0E7C66]">
                      {site.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "data" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-lg border border-[#DCE3DF] bg-white p-4">
              <h2 className="text-sm font-semibold mb-3">
                Bancos de dados ({inv?.databases.length ?? 0})
              </h2>
              <div className="max-h-96 overflow-y-auto divide-y divide-[#EEF2F0] font-mono text-xs">
                {(inv?.databases ?? []).map((dbItem) => (
                  <div
                    key={`${dbItem.domain}-${dbItem.name}`}
                    className="py-2 flex justify-between gap-2"
                  >
                    <span>{dbItem.name}</span>
                    <span className="text-[#52605B]">{dbItem.domain}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-[#DCE3DF] bg-white p-4">
              <h2 className="text-sm font-semibold mb-3">
                E-mails ({inv?.mails.length ?? 0})
              </h2>
              <div className="max-h-96 overflow-y-auto divide-y divide-[#EEF2F0] font-mono text-xs">
                {(inv?.mails ?? []).map((m) => (
                  <div
                    key={m.address}
                    className="py-2 flex justify-between gap-2"
                  >
                    <span>{m.address}</span>
                    <span className="text-[#52605B]">{m.type}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "migrator" && (
          <MigrationPlanner
            sourceServerId={selectedId}
            targetServerId={targetHestia?.id ?? ""}
            inventory={inv ?? null}
          />
        )}

        {tab === "provision" && (
          <HestiaProvisionPanel
            data={data}
            onRefresh={() => fetchInspect(selectedId)}
          />
        )}
      </main>
    </div>
  );
}
