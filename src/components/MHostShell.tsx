"use client";

import {
  ArrowRightLeft,
  Database,
  Globe,
  LayoutDashboard,
  LogOut,
  Mail,
  RefreshCw,
  Server,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useState } from "react";
import type { HostingOverview } from "@/lib/panel/local-hestia";
import { DatabasesSection } from "./DatabasesSection";
import { LoginView } from "./LoginView";
import { AntiSpamSection, MailsSection } from "./MailAndSpamSection";
import { OverviewCards } from "./OverviewCards";
import { SitesSection } from "./SitesSection";

type TabId = "home" | "sites" | "mails" | "antispam" | "databases" | "migrate";

interface Props {
  initialUser: string | null;
  initialOverview: HostingOverview | null;
}

export function MHostShell({ initialUser, initialOverview }: Props) {
  const [user, setUser] = useState<string | null>(initialUser);
  const [overview, setOverview] = useState<HostingOverview | null>(initialOverview);
  const [tab, setTab] = useState<TabId>("home");
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/panel/overview");
      if (res.status === 401) {
        setUser(null);
        return;
      }
      const json = await res.json();
      setUser(json.user);
      setOverview(json.overview);
    } finally {
      setRefreshing(false);
    }
  }, []);

  async function runAction(action: string, payload: Record<string, string>) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/panel/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload }),
      });
      const json = await res.json();
      setToast({
        ok: Boolean(json.ok),
        text: json.message || json.error || "Concluído.",
      });
      if (json.ok) {
        await reload();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setOverview(null);
  }

  if (!user) {
    return <LoginView onSuccess={reload} />;
  }

  const nav: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: "home", label: "Início", icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: "sites", label: "Sites", icon: <Globe className="h-4 w-4" />, badge: overview?.sites.length },
    { id: "mails", label: "E-mails", icon: <Mail className="h-4 w-4" />, badge: overview?.mails.length },
    { id: "antispam", label: "Anti-Spam", icon: <ShieldCheck className="h-4 w-4" /> },
    { id: "databases", label: "Bancos de Dados", icon: <Database className="h-4 w-4" />, badge: overview?.databases.length },
    { id: "migrate", label: "Migrar do Plesk", icon: <ArrowRightLeft className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200/80 p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3 pb-6">
            <div className="h-10 w-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-sm">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <div className="font-semibold text-slate-900 leading-tight">MHost</div>
              <div className="text-xs text-slate-500">
                {overview?.system.hostname ?? "Servidor"}
              </div>
            </div>
          </div>

          <nav className="space-y-1">
            {nav.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  tab === item.id
                    ? "bg-teal-50 text-teal-700"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {typeof item.badge === "number" && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="pt-6 mt-6 border-t border-slate-100 flex items-center justify-between">
          <div className="text-xs">
            <p className="font-medium text-slate-800">{user}</p>
            <p className="text-slate-400">Administrador</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sair"
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      <main className="flex-1 p-5 md:p-8 max-w-7xl w-full space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">
              {nav.find((n) => n.id === tab)?.label}
            </h1>
            <p className="text-sm text-slate-500">
              {overview?.system.osName ?? "Carregando informações do servidor..."}
            </p>
          </div>
          <button
            type="button"
            onClick={reload}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </header>

        {toast && (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm ${
              toast.ok
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-800"
            }`}
          >
            {toast.text}
          </div>
        )}

        {!overview ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-8 text-center text-sm text-slate-500">
            Carregando painel do servidor...
          </div>
        ) : (
          <>
            {tab === "home" && (
              <OverviewCards data={overview} onNavigate={(t) => setTab(t)} />
            )}
            {tab === "sites" && (
              <SitesSection data={overview} onAction={runAction} busy={busy} />
            )}
            {tab === "mails" && (
              <MailsSection data={overview} onAction={runAction} busy={busy} />
            )}
            {tab === "antispam" && (
              <AntiSpamSection data={overview} onAction={runAction} busy={busy} />
            )}
            {tab === "databases" && (
              <DatabasesSection data={overview} onAction={runAction} busy={busy} />
            )}
            {tab === "migrate" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-teal-50 text-teal-700 font-semibold text-sm">1</span>
                  <h3 className="mt-3 font-semibold text-slate-900">Origem mapeada</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    Servidor Plesk <span className="font-medium text-slate-700">pike.macari.com.br</span> com 32 domínios, 13 WordPress, ~75 bancos e 85 contas de e-mail.
                  </p>
                </div>
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-teal-50 text-teal-700 font-semibold text-sm">2</span>
                  <h3 className="mt-3 font-semibold text-slate-900">Destino pronto</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    Este VPS já está equipado com Nginx, Apache, PHP 8.0–8.4, MariaDB, Exim/Dovecot e Rspamd + ClamAV.
                  </p>
                </div>
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-teal-50 text-teal-700 font-semibold text-sm">3</span>
                  <h3 className="mt-3 font-semibold text-slate-900">Migração sem downtime</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    Copiamos um site de teste primeiro, validamos no novo IP e só depois viramos o DNS na Cloudflare.
                  </p>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
