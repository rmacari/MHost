"use client";

import {
  ArrowLeft,
  ArrowUpDown,
  Box,
  Clock,
  Cloud,
  Code2,
  Database,
  ExternalLink,
  FileText,
  FolderGit2,
  FolderOpen,
  Globe,
  HardDrive,
  Lock,
  Mail,
  Plug,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/context";
import type { PanelRole } from "@/lib/auth";
import type { DomainItem, HostingOverview } from "@/lib/panel/types";
import { ChangePlanModal } from "./ChangePlanModal";
import { DnsHubPanel } from "./DnsHubPanel";
import { DomainRoutingPanel } from "./DomainRoutingPanel";
import { FileManagerPanel } from "./FileManagerPanel";
import { LaravelPanel } from "./LaravelPanel";
import { LogsView } from "./LogsView";
import { MailSetupModal } from "./MailSetupModal";
import { PhpIniPanel } from "./PhpIniPanel";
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

type WsTab = "core" | "files" | "mail" | "db" | "ftp" | "dns" | "aliases" | "cron" | "backups" | "phpini" | "laravel" | "nodejs" | "docker" | "logs";

const TOOL_LABELS: Record<Exclude<WsTab, "core">, string> = {
  files: "Gerenciador de Arquivos",
  mail: "Contas de E-mail",
  db: "Bancos de Dados & phpMyAdmin",
  ftp: "FTP & Dados de Conexão",
  dns: "DNS & Zonas (Cloudflare / Local)",
  aliases: "Aliases & Diretório Raiz",
  cron: "Tarefas Agendadas (Cron)",
  backups: "Backups & Restauração",
  phpini: "Configurações do PHP (php.ini)",
  laravel: "Laravel & Artisan",
  nodejs: "Node.js & PM2",
  docker: "Docker Local",
  logs: "Logs de Acesso & Erro",
};

export function DomainWorkspace({ domain, data, effectiveRole = "admin", onBack, onAction, onReload, busy }: Props) {
  const { locale } = useI18n();
  const autoRenewLabel =
    locale === "en" ? "Auto-renew SSL" : locale === "es" ? "Auto renovar SSL" : "Auto renovar SSL";
  const autoRenewTip =
    locale === "en"
      ? "Automatically renews 1 day before expiration via daily cron"
      : locale === "es"
        ? "Renueva automáticamente 1 día antes del vencimiento vía cron diario"
        : "Renova automaticamente 1 dia antes do vencimento via cron diário";
  const [wsTab, setWsTab] = useState<WsTab>("core");
  const [setupMail, setSetupMail] = useState<string | null>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [sslAutoRenew, setSslAutoRenew] = useState<boolean>(domain.sslAutoRenew !== false);

  const account = data.clients.find((c) => c.username === domain.owner);
  const ownerDomainCount = data.sites.filter((s) => s.owner === domain.owner).length;
  const clientPackages = data.packages.filter((p) => p.planType !== "reseller");
  const canChangePlan =
    effectiveRole !== "client" &&
    domain.owner !== "root" &&
    !(effectiveRole === "reseller" && (domain.owner === "mhostadmin" || domain.owner === "admin"));
  const upgradeBtnLabel =
    locale === "en"
      ? "Upgrade / Downgrade Plan"
      : locale === "es"
        ? "Upgrade / Downgrade de Plan"
        : "Upgrade / Downgrade de Plano";

  const availablePhp = data.system.phpVersions.length > 0 ? data.system.phpVersions : [data.system.defaultPhp || "8.4"];
  const domainMails = data.mails.filter((m) => m.domain === domain.domain);
  const accountDbs = data.databases.filter((d) => d.owner === domain.owner);

  const groups: Array<{
    title: string;
    items: Array<{ id?: Exclude<WsTab, "core">; label: string; sub: string; icon: React.ReactNode; onClick?: () => void }>;
  }> = [
    {
      title: "Arquivos & Bancos de Dados",
      items: [
        { id: "files", label: "Arquivos", sub: "Editor & Upload ZIP", icon: <FolderOpen className="h-4 w-4 text-teal-600" /> },
        { id: "db", label: "Bancos & phpMyAdmin", sub: `${accountDbs.length} banco(s) MariaDB`, icon: <Database className="h-4 w-4 text-amber-600" /> },
        { id: "ftp", label: "FTP & Conexão", sub: "Contas e credenciais", icon: <Plug className="h-4 w-4 text-indigo-600" /> },
        { id: "backups", label: "Backups", sub: "Gerar e restaurar", icon: <HardDrive className="h-4 w-4 text-emerald-600" /> },
      ],
    },
    {
      title: "E-mail, Domínio & Segurança",
      items: [
        { id: "mail", label: "Contas de E-mail", sub: `${domainMails.length} caixa(s) · Apple/Outlook`, icon: <Mail className="h-4 w-4 text-indigo-600" /> },
        { id: "dns", label: "DNS & Zonas", sub: "Cloudflare ou Local", icon: <Cloud className="h-4 w-4 text-orange-500" /> },
        {
          label: domain.ssl ? "Renovar SSL" : "Ativar SSL Grátis",
          sub: domain.ssl ? "HTTPS ativo (Let's Encrypt)" : "Let's Encrypt gratuito",
          icon: <Lock className="h-4 w-4 text-emerald-600" />,
          onClick: () => onAction("enable-ssl", { owner: domain.owner, domain: domain.domain }),
        },
        { id: "logs", label: "Logs do Site", sub: "Acesso & Erros PHP", icon: <FileText className="h-4 w-4 text-slate-600" /> },
      ],
    },
    {
      title: "Ferramentas de Desenvolvedor",
      items: [
        { id: "phpini", label: "Configurações do PHP", sub: "php.ini, memória & upload", icon: <SlidersHorizontal className="h-4 w-4 text-teal-600" /> },
        { id: "cron", label: "Tarefas (Cron)", sub: "Agendamentos Linux", icon: <Clock className="h-4 w-4 text-teal-600" /> },
        { id: "laravel", label: "Laravel", sub: "Deploy & Artisan", icon: <Code2 className="h-4 w-4 text-rose-600" /> },
        { id: "nodejs", label: "Node.js / PM2", sub: "Apps & Proxy Reverso", icon: <Server className="h-4 w-4 text-emerald-600" /> },
        { id: "docker", label: "Docker", sub: "Containers locais", icon: <Box className="h-4 w-4 text-sky-600" /> },
      ],
    },
  ];

  return (
    <div className="space-y-5">
      {/* Hero limpo do domínio */}
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Globe className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="mb-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition"
            >
              <ArrowLeft className="h-3 w-3" />Voltar para Meus Domínios
            </button>
            <h2 className="text-xl font-bold text-slate-900 truncate leading-tight">{domain.domain}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className={`rounded-full px-2 py-0.5 font-semibold ${domain.suspended ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
                ● {domain.suspended ? "Suspenso" : "Ativo"}
              </span>
              {domain.ssl ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 font-semibold"><ShieldCheck className="h-3 w-3" />SSL Ativo</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-700 px-2 py-0.5 font-semibold"><ShieldAlert className="h-3 w-3" />Sem SSL</span>
              )}
              <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 font-mono">PHP {domain.phpVersion}</span>
              <span className="rounded-full bg-slate-100 text-slate-500 px-2 py-0.5 font-mono hidden sm:inline">{domain.docroot}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`https://${domain.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <ExternalLink className="h-3.5 w-3.5" />Abrir site
          </a>
          {domainMails.length > 0 ? (
            <a
              href={`/api/panel/webmail-sso?owner=${encodeURIComponent(domain.owner)}&domain=${encodeURIComponent(domain.domain)}&account=${encodeURIComponent(domainMails[0].address.split("@")[0])}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Mail className="h-3.5 w-3.5" />Webmail
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setWsTab("mail")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Mail className="h-3.5 w-3.5" />Webmail
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction("enable-ssl", { owner: domain.owner, domain: domain.domain })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Lock className="h-3.5 w-3.5" />{domain.ssl ? "Renovar SSL" : "Ativar SSL Grátis"}
          </button>
          <label
            title={autoRenewTip}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-700 cursor-pointer select-none"
          >
            <input
              type="checkbox"
              disabled={busy}
              checked={sslAutoRenew}
              onChange={(e) => {
                const next = e.target.checked;
                setSslAutoRenew(next);
                void onAction("ssl-autorenew", { owner: domain.owner, domain: domain.domain, enabled: next ? "true" : "false" });
              }}
              className="accent-teal-600 h-3.5 w-3.5"
            />
            {autoRenewLabel}
          </label>
        </div>
      </div>

      {/* Barra de retorno quando uma ferramenta está aberta */}
      {wsTab !== "core" && (
        <div className="rounded-xl bg-white border border-slate-200/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <button
            type="button"
            onClick={() => setWsTab("core")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100 px-3 py-1.5 font-semibold text-teal-700 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />Voltar ao painel de {domain.domain}
          </button>
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Ferramenta ativa:</span>
            <select
              value={wsTab}
              onChange={(e) => setWsTab(e.target.value as WsTab)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-800"
            >
              {(Object.keys(TOOL_LABELS) as Array<Exclude<WsTab, "core">>).map((k) => (
                <option key={k} value={k}>{TOOL_LABELS[k]}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Cockpit inicial em 2 colunas (zero barra horizontal cortada!) */}
      {wsTab === "core" && (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
          {/* Coluna esquerda: Resumo & Configurações rápidas */}
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Resumo da Hospedagem</h3>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500">Conta</span>
                <span className="font-mono font-semibold text-slate-900">{domain.owner}</span>
              </div>
              {account?.packageName && (
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500">Plano</span>
                  <span className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-teal-700">
                    {account.packageName}
                  </span>
                </div>
              )}
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500">Versão PHP</span>
                <select
                  value={availablePhp.includes(domain.phpVersion) ? domain.phpVersion : availablePhp[0]}
                  disabled={busy}
                  onChange={(e) => onAction("change-php", { owner: domain.owner, domain: domain.domain, phpVersion: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono font-semibold text-teal-700 outline-none"
                >
                  {availablePhp.map((v) => <option key={v} value={v}>PHP {v}</option>)}
                </select>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500">Contas de E-mail</span>
                <span className="font-semibold text-slate-900">{domainMails.length} caixa(s)</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500">Bancos MariaDB</span>
                <span className="font-semibold text-slate-900">{accountDbs.length} banco(s)</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500">SSL / HTTPS</span>
                <span className={`font-semibold ${domain.ssl ? "text-emerald-600" : "text-amber-600"}`}>{domain.ssl ? "Ativo" : "Desativado"}</span>
              </div>
            </div>

            {(() => {
              const acc = account;
              const webMb = acc?.diskWebMb ?? 0;
              const mailMb = acc?.diskMailMb ?? 0;
              const dbMb = acc?.diskDbMb ?? 0;
              const totalMb = acc?.diskUsedMb ?? (webMb + mailMb + dbMb);
              const quotaRaw = acc?.diskQuotaMb || "unlimited";
              const quotaNum = quotaRaw !== "unlimited" ? Number(quotaRaw) || 0 : 0;
              const fmtMb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(2).replace(".", ",")} GB` : `${Math.round(mb)} MB`);
              const base = quotaNum > 0 ? quotaNum : Math.max(totalMb, 1);
              const pctTotal = quotaNum > 0 ? Math.min(100, Math.round((totalMb / quotaNum) * 100)) : null;
              const overQuota = quotaNum > 0 && totalMb >= quotaNum;
              const wPct = Math.min(100, (webMb / base) * 100);
              const mPct = Math.min(100 - wPct, (mailMb / base) * 100);
              const dPct = Math.min(100 - wPct - mPct, (dbMb / base) * 100);
              return (
                <>
                  <div className={`rounded-xl bg-slate-50 border p-3 space-y-2 ${overQuota ? "border-amber-400" : "border-slate-200"}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700">Espaço em Disco</span>
                      <span className="text-[11px] font-mono">
                        <strong className={overQuota ? "text-amber-600" : "text-teal-600"}>{fmtMb(totalMb)}</strong>
                        <span className="text-slate-400">
                          {" / "}
                          {quotaNum > 0 ? `${fmtMb(quotaNum)} (${pctTotal}%)` : "Ilimitado"}
                        </span>
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden flex gap-px"
                      title={`Web: ${fmtMb(webMb)} · E-mails: ${fmtMb(mailMb)} · Bancos MariaDB: ${fmtMb(dbMb)}`}
                    >
                      {wPct > 0 && <div className={`${overQuota ? "bg-amber-500" : "bg-teal-500"} h-full`} style={{ width: `${wPct}%` }} />}
                      {mPct > 0 && <div className="bg-sky-400 h-full" style={{ width: `${mPct}%` }} />}
                      {dPct > 0 && <div className="bg-amber-500 h-full" style={{ width: `${dPct}%` }} />}
                    </div>
                    <div className="space-y-1 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <span className="h-2 w-2 rounded-full bg-teal-500" />Arquivos Web
                        </span>
                        <span className="font-mono font-semibold text-slate-800">{fmtMb(webMb)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <span className="h-2 w-2 rounded-full bg-sky-400" />E-mails
                        </span>
                        <span className="font-mono font-semibold text-slate-800">{fmtMb(mailMb)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <span className="h-2 w-2 rounded-full bg-amber-500" />Bancos MariaDB
                        </span>
                        <span className="font-mono font-semibold text-slate-800">{fmtMb(dbMb)}</span>
                      </div>
                    </div>
                  </div>
                  {canChangePlan && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPlanModalOpen(true)}
                      className={`w-full inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-white transition-colors ${
                        overQuota ? "bg-amber-600 hover:bg-amber-700" : "bg-teal-600 hover:bg-teal-700"
                      }`}
                    >
                      <ArrowUpDown className="h-3.5 w-3.5" />
                      {upgradeBtnLabel}
                    </button>
                  )}
                </>
              );
            })()}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setWsTab("aliases")}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 py-2 text-xs font-semibold text-teal-700"
              >
                <FolderGit2 className="h-3.5 w-3.5 text-teal-600" />Aliases &amp; Diretório Raiz
              </button>
              <button
                type="button"
                onClick={() => setWsTab("phpini")}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />Configurar PHP (php.ini)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onAction("backup-client", { username: domain.owner })}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
              >
                <HardDrive className="h-3.5 w-3.5 text-teal-600" />Gerar Backup agora
              </button>
              <a
                href={`/api/panel/pma-sso?owner=${encodeURIComponent(domain.owner)}`}
                target="_blank"
                rel="noreferrer"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700"
              >
                <Database className="h-3.5 w-3.5 text-amber-600" />Abrir phpMyAdmin
              </a>
            </div>
          </div>

          {/* Coluna direita: Grade de Ferramentas organizadas por categoria */}
          <div className="space-y-4">
            {groups.map((grp) => (
              <div key={grp.title} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{grp.title}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {grp.items.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={busy}
                      onClick={() => (item.onClick ? item.onClick() : item.id && setWsTab(item.id))}
                      className="text-left rounded-xl border border-slate-200 bg-slate-50/70 hover:border-teal-500 hover:bg-teal-50/50 p-3.5 flex items-center gap-3.5 transition-all disabled:opacity-50"
                    >
                      <span className="h-10 w-10 rounded-xl bg-white border border-slate-200/90 flex items-center justify-center shrink-0 shadow-2xs">
                        {item.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-slate-900 leading-snug">{item.label}</div>
                        <div className="text-xs text-slate-500 leading-snug mt-0.5">{item.sub}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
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
      {wsTab === "aliases" && (
        <DomainRoutingPanel
          owner={domain.owner}
          domain={domain.domain}
          ownerDomains={data.sites.filter((s) => s.owner === domain.owner)}
          onReload={onReload}
        />
      )}
      {wsTab === "cron" && <CronPanel owner={domain.owner} />}
      {wsTab === "backups" && <BackupsPanel owner={domain.owner} />}
      {wsTab === "phpini" && <PhpIniPanel owner={domain.owner} domain={domain.domain} phpVersion={domain.phpVersion} onCancel={() => setWsTab("core")} />}
      {wsTab === "laravel" && <LaravelPanel owner={domain.owner} domain={domain.domain} />}
      {wsTab === "nodejs" && <RuntimePanel mode="pm2" defaultCwd={domain.docroot} effectiveRole={effectiveRole} />}
      {wsTab === "docker" && <RuntimePanel mode="docker" defaultCwd={domain.docroot} effectiveRole={effectiveRole} />}
      {wsTab === "logs" && <LogsView effectiveRole={effectiveRole} domain={domain.domain} owner={domain.owner} />}

      {setupMail && (
        <MailSetupModal email={setupMail} mailHost={data.system.hostname} owner={domain.owner} onClose={() => setSetupMail(null)} />
      )}
      {canChangePlan && (
        <ChangePlanModal
          open={planModalOpen}
          username={domain.owner}
          domainLabel={domain.domain}
          domainCount={ownerDomainCount}
          currentPlan={account?.packageName || "default"}
          packages={clientPackages}
          busy={busy}
          onClose={() => setPlanModalOpen(false)}
          onApply={async (pkg) => {
            await onAction("change-plan", { username: domain.owner, packageName: pkg });
            setPlanModalOpen(false);
          }}
        />
      )}
    </div>
  );
}
