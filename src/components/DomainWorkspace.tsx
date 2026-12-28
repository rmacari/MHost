"use client";

import { ArrowLeft, Cloud, Database, ExternalLink, HardDrive, Lock, Mail, Plus, Settings2, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { PanelRole } from "@/lib/auth";
import type { DomainItem, HostingOverview } from "@/lib/panel/types";
import { DnsHubPanel } from "./DnsHubPanel";
import { FileManagerPanel } from "./FileManagerPanel";
import { LaravelPanel } from "./LaravelPanel";
import { LogsView } from "./LogsView";
import { MailSetupModal } from "./MailSetupModal";
import { RuntimePanel } from "./RuntimePanel";
import { BackupsPanel, CronPanel, DatabasesManagerPanel, FtpPanel, MailManagerPanel } from "./WebToolsPanels";

interface Props {
  domain: DomainItem;
  data: HostingOverview;
  effectiveRole?: PanelRole;
  onBack: () => void;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  onReload?: () => void;
  busy: boolean;
}

type WsTab = "core" | "files" | "mail" | "db" | "ftp" | "dns" | "cron" | "backups" | "laravel" | "nodejs" | "docker" | "logs";

export function DomainWorkspace({ domain, data, effectiveRole = "admin", onBack, onAction, onReload, busy }: Props) {
  const [wsTab, setWsTab] = useState<WsTab>("core");
  const [setupMail, setSetupMail] = useState<string | null>(null);
  const [mailUser, setMailUser] = useState("");
  const [mailPass, setMailPass] = useState("");
  const [dbName, setDbName] = useState("");
  const [dbUser, setDbUser] = useState("");
  const [dbPass, setDbPass] = useState("");

  const availablePhp = data.system.phpVersions.length > 0 ? data.system.phpVersions : [data.system.defaultPhp || "8.4"];
  const domainMails = data.mails.filter((m) => m.domain === domain.domain);
  const accountDbs = data.databases.filter((d) => d.owner === domain.owner);

  async function handleCreateMail(e: React.FormEvent) {
    e.preventDefault();
    if (!mailUser.trim() || !mailPass) return;
    await onAction("create-mail", { owner: domain.owner, domain: domain.domain, account: mailUser.trim().toLowerCase(), password: mailPass });
    setMailUser("");
    setMailPass("");
  }

  async function handleCreateDb(e: React.FormEvent) {
    e.preventDefault();
    if (!dbName.trim() || !dbUser.trim() || !dbPass) return;
    await onAction("create-database", { owner: domain.owner, dbName: dbName.trim(), dbUser: dbUser.trim(), dbPass });
    setDbName("");
    setDbUser("");
    setDbPass("");
  }

  const tabs: Array<{ id: WsTab; label: string }> = [
    { id: "core", label: "Visão & PHP/SSL" },
    { id: "files", label: "Arquivos" },
    { id: "mail", label: "E-mails" },
    { id: "db", label: "Bancos & phpMyAdmin" },
    { id: "ftp", label: "FTP & Conexão" },
    { id: "dns", label: "DNS & Zonas" },
    { id: "cron", label: "Tarefas (Cron)" },
    { id: "backups", label: "Backups" },
    { id: "laravel", label: "Laravel" },
    { id: "nodejs", label: "Node.js & PM2" },
    { id: "docker", label: "Docker" },
    { id: "logs", label: "Logs" },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white border border-teal-500/40 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-600 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />Voltar para todas as assinaturas
          </button>
          <h2 className="text-xl font-semibold text-slate-900 mt-1">{domain.domain}</h2>
          <p className="text-xs text-slate-500 font-mono">Cliente: {domain.owner} · PHP {domain.phpVersion} · {domain.docroot}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`https://${domain.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"><ExternalLink className="h-3.5 w-3.5" />Abrir site</a>
          <a href={`https://${data.system.hostname}/webmail/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"><Mail className="h-3.5 w-3.5" />Webmail</a>
          <button type="button" disabled={busy} onClick={() => onAction("backup-client", { username: domain.owner })} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-2 text-xs font-medium disabled:opacity-50"><HardDrive className="h-3.5 w-3.5" />Backup da conta</button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setWsTab(t.id)} className={`whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium transition-colors ${wsTab === t.id ? "bg-teal-600 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {wsTab === "core" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900 text-sm"><Settings2 className="h-4 w-4 text-teal-600" />Hospedagem, PHP & SSL</div>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-600 text-xs">Versão do PHP</span>
              <select value={availablePhp.includes(domain.phpVersion) ? domain.phpVersion : availablePhp[0]} disabled={busy} onChange={(e) => onAction("change-php", { owner: domain.owner, domain: domain.domain, phpVersion: e.target.value })} className="bg-transparent font-semibold text-xs text-slate-900 outline-none">
                {availablePhp.map((v) => <option key={v} value={v}>PHP {v}</option>)}
              </select>
            </div>
            <button type="button" disabled={busy} onClick={() => onAction("enable-ssl", { owner: domain.owner, domain: domain.domain })} className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2 text-xs font-medium disabled:opacity-50">
              <Lock className="h-3.5 w-3.5" />{domain.ssl ? "Renovar SSL Let's Encrypt" : "Ativar SSL grátis"}
            </button>
            <button type="button" onClick={() => setWsTab("dns")} className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 py-2 text-xs font-medium">
              <Cloud className="h-3.5 w-3.5 text-orange-500" />Gerenciar DNS (Cloudflare / Local)
            </button>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-semibold text-slate-900 text-sm"><Mail className="h-4 w-4 text-indigo-600" />E-mails (@{domain.domain})</span><span className="text-xs text-slate-500">{domainMails.length}</span></div>
            <form onSubmit={handleCreateMail} className="space-y-2">
              <div className="flex gap-2">
                <input name="new-mail-account" autoComplete="off" value={mailUser} onChange={(e) => setMailUser(e.target.value)} placeholder="contato" required className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs" />
                <input name="new-mail-pass" autoComplete="new-password" type="password" value={mailPass} onChange={(e) => setMailPass(e.target.value)} placeholder="Senha" required className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs" />
              </div>
              <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-white py-1.5 text-xs font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Criar caixa</button>
            </form>
            <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 text-xs">
              {domainMails.length === 0 ? (
                <p className="text-slate-400 py-2">Nenhuma caixa neste domínio.</p>
              ) : (
                domainMails.map((m) => (
                  <div key={m.address} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-700 truncate">{m.address}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a href={`https://${data.system.hostname}/webmail/?_user=${encodeURIComponent(m.address)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50">Webmail</a>
                      <button type="button" onClick={() => setSetupMail(m.address)} className="inline-flex items-center gap-1 rounded-lg bg-teal-50 text-teal-700 px-2 py-0.5 text-[11px] font-medium hover:bg-teal-100"><SlidersHorizontal className="h-3 w-3" />Configurar</button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-semibold text-slate-900 text-sm"><Database className="h-4 w-4 text-amber-600" />Bancos ({domain.owner})</span><a href={`https://${data.system.hostname}/phpmyadmin/`} target="_blank" rel="noreferrer" className="text-xs text-teal-600 hover:underline">phpMyAdmin</a></div>
            <form onSubmit={handleCreateDb} className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <input name="new-db-name" autoComplete="off" value={dbName} onChange={(e) => setDbName(e.target.value)} placeholder="banco" required className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs" />
                <input name="new-db-user" autoComplete="off" value={dbUser} onChange={(e) => setDbUser(e.target.value)} placeholder="usuário" required className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs" />
                <input name="new-db-pass" autoComplete="new-password" type="password" value={dbPass} onChange={(e) => setDbPass(e.target.value)} placeholder="senha" required className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs" />
              </div>
              <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-white py-1.5 text-xs font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Criar banco</button>
            </form>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 text-xs">
              {accountDbs.length === 0 ? <p className="text-slate-400 py-2">Nenhum banco nesta conta.</p> : accountDbs.map((db) => <div key={db.name} className="py-1.5 flex justify-between font-mono text-slate-700"><span className="truncate">{db.name}</span><span className="text-slate-400">{db.engine}</span></div>)}
            </div>
          </div>
        </div>
      )}

      {wsTab === "files" && <FileManagerPanel owner={domain.owner} domain={domain.domain} />}
      {wsTab === "mail" && (
        <MailManagerPanel
          owner={domain.owner}
          domain={domain.domain}
          hostname={data.system.hostname}
          mails={data.mails}
          onCreateMail={(account, password) => onAction("create-mail", { owner: domain.owner, domain: domain.domain, account, password })}
          onOpenSetup={(addr) => setSetupMail(addr)}
          onReload={onReload}
        />
      )}
      {wsTab === "db" && (
        <DatabasesManagerPanel
          owner={domain.owner}
          hostname={data.system.hostname}
          databases={data.databases}
          onCreateDb={(dbName, dbUser, dbPass) => onAction("create-database", { owner: domain.owner, dbName, dbUser, dbPass })}
          onReload={onReload}
        />
      )}
      {wsTab === "ftp" && <FtpPanel owner={domain.owner} domain={domain.domain} hostname={data.system.hostname} />}
      {wsTab === "dns" && <DnsHubPanel domain={domain.domain} owner={domain.owner} effectiveRole={effectiveRole} />}
      {wsTab === "cron" && <CronPanel owner={domain.owner} />}
      {wsTab === "backups" && <BackupsPanel owner={domain.owner} />}
      {wsTab === "laravel" && <LaravelPanel owner={domain.owner} domain={domain.domain} />}
      {wsTab === "nodejs" && <RuntimePanel mode="pm2" defaultCwd={domain.docroot} effectiveRole={effectiveRole} />}
      {wsTab === "docker" && <RuntimePanel mode="docker" defaultCwd={domain.docroot} effectiveRole={effectiveRole} />}
      {wsTab === "logs" && <LogsView effectiveRole={effectiveRole} domain={domain.domain} owner={domain.owner} />}

      {setupMail && (
        <MailSetupModal email={setupMail} mailHost={data.system.hostname} onClose={() => setSetupMail(null)} />
      )}
    </div>
  );
}
