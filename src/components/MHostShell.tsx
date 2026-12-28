"use client";

import {
  ArrowRightLeft,
  BookOpen,
  Cloud,
  FileText,
  Flame,
  Globe,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Package,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { PanelRole, SessionContext } from "@/lib/auth";
import type { DomainItem, HostingOverview } from "@/lib/panel/types";
import { AntiSpamView } from "./AntiSpamView";
import { ClientsView } from "./ClientsView";
import { CloudflareAccountCard } from "./CloudflareAccountCard";
import { DnsHubPanel } from "./DnsHubPanel";
import { DocsView } from "./DocsView";
import { DomainsView } from "./DomainsView";
import { DomainWorkspace } from "./DomainWorkspace";
import { FirewallView } from "./FirewallView";
import { LoginView } from "./LoginView";
import { LogsView } from "./LogsView";
import { MHostFooter } from "./MHostFooter";
import { NotificationBell } from "./NotificationBell";
import { OverviewSnapshot } from "./OverviewSnapshot";
import { PlansView, ServerToolsView } from "./PlansAndServicesView";
import { ProfileAndNotificationsView } from "./ProfileAndNotificationsView";
import { ThemeToggle } from "./ThemeToggle";
import { UniversalMigratorView } from "./UniversalMigratorView";

type ViewId =
  | "dashboard"
  | "clients"
  | "domains"
  | "plans"
  | "cloudflare"
  | "firewall"
  | "antispam"
  | "server"
  | "logs"
  | "profile"
  | "docs"
  | "migrate"
  | "bootstrap"
  | "workspace";

interface Props {
  initialUser: string | null;
  initialSession?: SessionContext | null;
  initialOverview: HostingOverview | null;
}

export function MHostShell({ initialUser, initialSession = null, initialOverview }: Props) {
  const [user, setUser] = useState<string | null>(initialUser);
  const [session, setSession] = useState<SessionContext | null>(initialSession);
  const [overview, setOverview] = useState<HostingOverview | null>(initialOverview);
  const effectiveRole: PanelRole = session?.effectiveRole ?? "admin";
  const [view, setView] = useState<ViewId>(
    effectiveRole === "client" ? "domains" : effectiveRole === "reseller" ? "clients" : "dashboard",
  );

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem("mhost_return_view") as ViewId | null;
      if (saved) {
        window.sessionStorage.removeItem("mhost_return_view");
        setView(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);
  const [selectedDomainName, setSelectedDomainName] = useState<string | null>(null);
  const [cfDomain, setCfDomain] = useState<string>(initialOverview?.sites[0]?.domain ?? "");
  const [clientFilter, setClientFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchUnlocked, setSearchUnlocked] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string>("");
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 10000);
    return () => clearTimeout(t);
  }, [toast]);

  const switchView = (next: ViewId) => {
    setView(next);
    setToast(null);
    if (next === "domains") setClientFilter("");
  };

  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/panel/overview");
      if (res.status === 401) { setUser(null); return; }
      const json = await res.json();
      setUser(json.user);
      setSession(json.session ?? null);
      setOverview(json.overview);
      const nextRole: PanelRole = json.session?.effectiveRole ?? "admin";
      if (nextRole === "client") setView((v) => (["domains", "workspace", "cloudflare", "logs", "profile", "docs"].includes(v) ? v : "domains"));
      if (nextRole === "reseller") setView((v) => (["clients", "domains", "workspace", "plans", "cloudflare", "logs", "profile", "docs"].includes(v) ? v : "clients"));
    } finally {
      setRefreshing(false);
    }
  }, []);

  async function handleImpersonate(action: "enter" | "pop" | "reset", targetUser?: string) {
    setBusy(true);
    setBusyLabel(action === "enter" ? `Acessando conta ${targetUser}...` : "Retornando ao nível anterior...");
    try {
      const res = await fetch("/api/auth/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, targetUser }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setToast({ ok: false, text: j.error || "Não foi possível trocar de conta." });
      } else {
        setSelectedDomainName(null);
        await reload();
        if (action === "reset") setView("dashboard");
      }
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }

  async function runAction(action: string, payload: Record<string, string>) {
    setBusy(true);
    setBusyLabel(action === "php-delete" ? `Removendo PHP ${payload.version}...` : action === "php-install" ? `Instalando PHP ${payload.version}...` : action === "clamav-update" ? "Atualizando assinaturas ClamAV..." : action === "fw-preset" ? `Aplicando perfil de firewall...` : "Executando ação no servidor...");
    setToast(null);
    try {
      const res = await fetch("/api/panel/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload }),
      });
      const json = await res.json();
      setToast({ ok: Boolean(json.ok), text: json.message || json.error || "Concluído." });
      if (json.ok) await reload();
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setOverview(null);
  }

  if (!user) return <LoginView onSuccess={reload} />;

  const selectedDomain: DomainItem | undefined = overview?.sites.find((s) => s.domain === selectedDomainName);
  const openDomain = (item: DomainItem) => { setSelectedDomainName(item.domain); setView("workspace"); };

  const adminNav: Array<{ id: ViewId; label: string; icon: React.ReactNode; badge?: number }> =
    effectiveRole === "client"
      ? [{ id: "domains", label: "Meus Domínios", icon: <Globe className="h-4 w-4" />, badge: overview?.sites.length }]
      : effectiveRole === "reseller"
        ? [
            { id: "clients", label: "Meus Clientes", icon: <Users className="h-4 w-4" />, badge: overview?.clients.length },
            { id: "domains", label: "Assinaturas & Domínios", icon: <Globe className="h-4 w-4" />, badge: overview?.sites.length },
            { id: "plans", label: "Planos & Cotas", icon: <Package className="h-4 w-4" />, badge: overview?.packages.length },
          ]
        : [
            { id: "dashboard", label: "Visão Geral", icon: <LayoutDashboard className="h-4 w-4" /> },
            { id: "clients", label: "Clientes & Revendas", icon: <Users className="h-4 w-4" />, badge: overview?.clients.length },
            { id: "domains", label: "Assinaturas & Domínios", icon: <Globe className="h-4 w-4" />, badge: overview?.sites.length },
            { id: "plans", label: "Planos & Cotas", icon: <Package className="h-4 w-4" />, badge: overview?.packages.length },
          ];

  const infraNav: Array<{ id: ViewId; label: string; icon: React.ReactNode; badge?: number }> =
    effectiveRole === "admin"
      ? [
          { id: "cloudflare", label: "DNS & Zonas", icon: <Cloud className="h-4 w-4" /> },
          { id: "firewall", label: "Firewall & Fail2ban", icon: <Flame className="h-4 w-4" />, badge: overview?.fail2banBans.length },
          { id: "antispam", label: "Anti-Spam (Rspamd)", icon: <ShieldCheck className="h-4 w-4" /> },
          { id: "server", label: "Serviços & PHP", icon: <HardDrive className="h-4 w-4" /> },
          { id: "logs", label: "Logs & Auditoria", icon: <FileText className="h-4 w-4" /> },
          { id: "profile", label: "Perfil & Notificações", icon: <UserCog className="h-4 w-4" /> },
          { id: "migrate", label: "Migração", icon: <ArrowRightLeft className="h-4 w-4" /> },
          { id: "docs", label: "Documentação", icon: <BookOpen className="h-4 w-4" /> },
          { id: "bootstrap", label: "Novo VPS (Bootstrap)", icon: <Terminal className="h-4 w-4" /> },
        ]
      : [
          { id: "cloudflare", label: "DNS & Zonas", icon: <Cloud className="h-4 w-4" /> },
          { id: "logs", label: "Logs & Auditoria", icon: <FileText className="h-4 w-4" /> },
          { id: "profile", label: "Perfil & Notificações", icon: <UserCog className="h-4 w-4" /> },
          { id: "docs", label: "Documentação", icon: <BookOpen className="h-4 w-4" /> },
        ];

  const titles: Record<ViewId, string> = {
    dashboard: "Visão Geral & Telemetria",
    clients: effectiveRole === "reseller" ? "Meus Clientes" : "Clientes & Revendas",
    domains: effectiveRole === "client" ? "Meus Domínios" : "Assinaturas & Domínios",
    plans: "Planos & Cotas",
    cloudflare: "DNS & Zonas (Cloudflare + Local)",
    firewall: "Firewall & Fail2ban",
    antispam: "Anti-Spam Global (Rspamd)",
    server: "Serviços, PHP & Sistema",
    logs: "Logs & Auditoria",
    profile: "Perfil, Sub-Admins & Notificações",
    docs: "Documentação do MHost",
    migrate: "Migração de Servidor → MHost",
    bootstrap: "Provisionar Novo VPS (MHost)",
    workspace: selectedDomain?.domain ?? "Domínio",
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[#F4F6F9] flex flex-col lg:flex-row">
      <aside className="w-full lg:w-68 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200/80 flex flex-col lg:h-screen lg:overflow-hidden">
        <div className="p-4 pb-3 border-b border-slate-100 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between px-1 pt-0.5">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-600 text-white font-bold text-base flex items-center justify-center shadow-sm">
                M
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-900 text-base tracking-tight">MHost</span>
                <span className="rounded-md bg-teal-50 border border-teal-200/80 text-teal-700 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider">
                  {effectiveRole === "admin" ? "Root" : effectiveRole === "reseller" ? "Revenda" : "Cliente"}
                </span>
              </div>
            </div>
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981]" title="Servidor Online" />
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
            <span className="truncate">{overview?.system.hostname}</span>
            <span className="font-sans text-[10px] font-semibold text-emerald-600 shrink-0">Online</span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-5">
          <div className="space-y-1">
            <div className="px-3 text-xs font-medium text-slate-400">Revenda & Assinaturas</div>
            {adminNav.map((item) => (
              <button key={item.id} type="button" onClick={() => switchView(item.id)}
                className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors ${view === item.id || (view === "workspace" && item.id === "domains") ? "bg-teal-50 text-teal-700" : "text-slate-600 hover:bg-slate-50"}`}>
                <span className="flex items-center gap-2.5">{item.icon}{item.label}</span>
                {typeof item.badge === "number" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{item.badge}</span>}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <div className="px-3 text-xs font-medium text-slate-400">Infraestrutura & Segurança</div>
            {infraNav.map((item) => (
              <button key={item.id} type="button" onClick={() => switchView(item.id)}
                className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors ${view === item.id ? "bg-teal-50 text-teal-700" : "text-slate-600 hover:bg-slate-50"}`}>
                <span className="flex items-center gap-2.5">{item.icon}{item.label}</span>
                {typeof item.badge === "number" && item.badge > 0 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-700">{item.badge}</span>}
              </button>
            ))}
          </div>
        </nav>

        <div className="p-3 border-t border-slate-100 shrink-0">
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2.5 flex items-center justify-between gap-2">
            <button type="button" onClick={() => switchView("profile")} className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85" title="Abrir Meu Perfil">
              <span className="h-8 w-8 rounded-full bg-teal-600/15 border border-teal-500/30 text-teal-700 font-semibold text-xs flex items-center justify-center shrink-0 uppercase">
                {(user || "M").slice(0, 1)}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate leading-tight">{user}</p>
                <p className="text-[11px] text-teal-600 truncate">
                  {effectiveRole === "admin" ? "Administrador Root" : effectiveRole === "reseller" ? "Revenda" : "Cliente"}
                </p>
              </div>
            </button>
            <button type="button" onClick={handleLogout} title="Sair" className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition-colors shrink-0">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 lg:h-screen lg:overflow-hidden">
      <main className="flex-1 lg:overflow-y-auto">
        <div className="p-5 md:p-8 max-w-7xl w-full space-y-6 min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {view === "workspace" && selectedDomain && (
              <div className="text-xs font-mono text-slate-500">
                Assinaturas / {selectedDomain.owner} / {selectedDomain.domain}
              </div>
            )}
            <h1 className="text-2xl font-semibold text-slate-900">{titles[view]}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                name="mhost-global-search"
                autoComplete="off"
                readOnly={!searchUnlocked}
                onFocus={() => setSearchUnlocked(true)}
                value={searchQuery}
                onChange={(e) => {
                  if (!searchUnlocked) return;
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim()) setView("domains");
                }}
                placeholder="Buscar cliente ou domínio..."
                className="rounded-xl bg-white border border-slate-200 pl-9 pr-8 py-2 text-sm w-56 outline-none focus:border-teal-600"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <NotificationBell onOpenSettings={() => switchView("profile")} />
            <ThemeToggle />
            <button type="button" onClick={reload} disabled={refreshing} className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              Atualizar
            </button>
          </div>
        </header>

        {session && session.chain.length > 1 && (
          <div className="rounded-2xl border border-amber-400/60 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              Acessando conta:{" "}
              <strong className="font-mono">
                {session.chain.map((h) => `${h.role === "admin" ? "Root" : h.role === "reseller" ? "Revenda" : "Cliente"}: ${h.username}`).join(" → ")}
              </strong>
            </span>
            <div className="flex items-center gap-2">
              {session.chain.length > 2 && (
                <button type="button" disabled={busy} onClick={() => handleImpersonate("pop")} className="rounded-xl border border-amber-400 px-3 py-1 font-medium hover:bg-amber-100">
                  ← Voltar para {session.chain[session.chain.length - 2]?.username}
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => handleImpersonate("reset")} className="rounded-xl bg-amber-500 text-slate-950 px-3 py-1 font-semibold hover:bg-amber-400">
                ← Voltar para {session.actorRole === "admin" ? "Admin" : "Revenda"}
              </button>
            </div>
          </div>
        )}

        {busy && (
          <div className="rounded-2xl border border-teal-500/40 bg-teal-50 px-4 py-3 text-sm text-teal-800 flex items-center gap-2.5">
            <RefreshCw className="h-4 w-4 animate-spin shrink-0" />
            <span>{busyLabel || "Executando ação no servidor... aguarde."}</span>
          </div>
        )}

        {toast && (
          <div className={`rounded-2xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${toast.ok ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}>
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="rounded-lg p-1 hover:bg-black/5 shrink-0" title="Fechar">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {overview && view === "dashboard" && (
          <OverviewSnapshot data={overview} onJump={(v) => switchView(v)} />
        )}

        {overview && view === "clients" && (
          <ClientsView
            data={overview}
            effectiveRole={effectiveRole}
            onAction={runAction}
            onSelectClient={(u) => { setClientFilter(u); setView("domains"); }}
            onImpersonate={(u) => handleImpersonate("enter", u)}
            busy={busy}
          />
        )}
        {overview && view === "domains" && <DomainsView data={overview} clientFilter={clientFilter} searchQuery={searchQuery} onClearFilter={() => { setClientFilter(""); setSearchQuery(""); }} onOpenDomain={openDomain} onAction={runAction} busy={busy} />}
        {overview && view === "workspace" && selectedDomain && <DomainWorkspace domain={selectedDomain} data={overview} effectiveRole={effectiveRole} onBack={() => setView("domains")} onAction={runAction} onReload={reload} busy={busy} />}
        {overview && view === "plans" && <PlansView data={overview} onAction={runAction} busy={busy} />}
        {overview && view === "cloudflare" && (
          <div className="space-y-4">
            <CloudflareAccountCard />
            <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 flex flex-wrap items-end gap-3 text-xs">
              <label className="flex-1 min-w-56 block space-y-1">
                <span className="text-slate-500 font-medium">Selecione ou digite o domínio para gerenciar DNS (Cloudflare ou BIND9 local)</span>
                <input value={cfDomain} onChange={(e) => setCfDomain(e.target.value)} list="mhost-cf-domains" placeholder="seudominio.com.br" className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-mono" />
                <datalist id="mhost-cf-domains">
                  {overview.sites.map((s) => <option key={s.domain} value={s.domain} />)}
                </datalist>
              </label>
            </div>
            {cfDomain.trim() && (
              <DnsHubPanel
                domain={cfDomain.trim()}
                owner={overview.sites.find((s) => s.domain === cfDomain.trim())?.owner || overview.hostingUser}
                effectiveRole={effectiveRole}
              />
            )}
          </div>
        )}
        {overview && view === "firewall" && <FirewallView data={overview} onAction={runAction} busy={busy} />}
        {overview && view === "antispam" && <AntiSpamView data={overview} onAction={runAction} busy={busy} />}
        {overview && view === "server" && <ServerToolsView data={overview} onAction={runAction} busy={busy} />}
        {overview && view === "logs" && <LogsView effectiveRole={effectiveRole} />}
        {overview && view === "profile" && <ProfileAndNotificationsView effectiveRole={effectiveRole} onProfileChanged={reload} />}
        {overview && view === "docs" && <DocsView />}
        {overview && view === "migrate" && <UniversalMigratorView data={overview} onDone={reload} />}
        {overview && view === "bootstrap" && (
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Provisionar novo VPS Ubuntu 24.04 LTS (MHost)</h2>
            <p className="text-sm text-slate-500">Prepare um novo servidor Linux limpo com Nginx + Apache + PHP-FPM + MariaDB + E-mail + Fail2ban pronto para o MHost. O instalador é interativo e perguntará hostname, e-mail, usuário e senha:</p>
            <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 font-mono text-xs overflow-x-auto">{`curl -fsSL https://raw.githubusercontent.com/rmacari/MHost/main/install.sh | sudo bash`}</pre>
          </div>
        )}
        </div>
      </main>
      <MHostFooter />
      </div>
    </div>
  );
}
