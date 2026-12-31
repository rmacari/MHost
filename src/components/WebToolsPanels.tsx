"use client";

import { Clock, Database, Download, ExternalLink, HardDrive, KeyRound, Mail, Pencil, Plus, RotateCcw, Server, SlidersHorizontal, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { HostingOverview } from "@/lib/panel/types";
import { useDialog } from "./DialogProvider";
import { InlineNotice } from "./InlineNotice";

function fmtMailQuota(q?: string) {
  if (!q || q === "unlimited") return "Ilimitada";
  const n = Number(q);
  if (!Number.isFinite(n) || n <= 0) return "Ilimitada";
  if (n >= 1024 && n % 1024 === 0) return `${n / 1024} GB`;
  return `${n} MB`;
}

async function postWebtool(payload: Record<string, string>) {
  const res = await fetch("/api/panel/webtools", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  return res.json();
}

export function MailManagerPanel({ owner, domain, hostname, mails, onCreateMail, onOpenSetup, onReload }: {
  owner: string;
  domain: string;
  hostname: string;
  mails: HostingOverview["mails"];
  onCreateMail: (account: string, password: string) => Promise<void>;
  onOpenSetup: (address: string) => void;
  onReload?: () => void;
}) {
  const { confirm, prompt } = useDialog();
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [webmailClient, setWebmailClient] = useState<"mhost" | "roundcube">("mhost");
  const [quotaModal, setQuotaModal] = useState<{ address: string; local: string; value: string; unit: "MB" | "GB"; unlimited: boolean } | null>(null);
  const list = mails.filter((m) => m.domain === domain);

  useEffect(() => {
    fetch(`/api/panel/webtools?kind=webmail-mode&owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.mode === "roundcube") setWebmailClient("roundcube");
        else setWebmailClient("mhost");
      })
      .catch(() => {});
  }, [owner, domain]);

  async function selectWebmail(next: "mhost" | "roundcube") {
    if (busy || next === webmailClient) return;
    setBusy(true);
    setMsg(null);
    try {
      const j = await postWebtool({ owner, domain, action: "webmail-mode", mode: next });
      if (j?.ok) {
        setWebmailClient(next);
        setMsg(j.message || `Webmail de ${domain} alterado para ${next === "mhost" ? "MHost Mail" : "Roundcube"}.`);
      } else {
        setMsg(j?.message || j?.error || "Erro ao alterar webmail do domínio.");
      }
    } finally {
      setBusy(false);
    }
  }

  function openQuotaModal(m: HostingOverview["mails"][number]) {
    const local = m.address.split("@")[0];
    const raw = m.quota || "unlimited";
    const num = Number(raw);
    if (!raw || raw === "unlimited" || !Number.isFinite(num) || num <= 0) {
      setQuotaModal({ address: m.address, local, value: "1", unit: "GB", unlimited: true });
    } else if (num >= 1024 && num % 1024 === 0) {
      setQuotaModal({ address: m.address, local, value: String(num / 1024), unit: "GB", unlimited: false });
    } else {
      setQuotaModal({ address: m.address, local, value: String(num), unit: "MB", unlimited: false });
    }
  }

  async function saveQuotaModal() {
    if (!quotaModal) return;
    let finalQuota = "unlimited";
    if (!quotaModal.unlimited) {
      const n = Number(quotaModal.value);
      if (!Number.isFinite(n) || n <= 0) {
        setMsg("Informe um tamanho válido maior que zero.");
        return;
      }
      finalQuota = String(Math.round(quotaModal.unit === "GB" ? n * 1024 : n));
    }
    const local = quotaModal.local;
    setQuotaModal(null);
    await run({ action: "mail-quota", account: local, quota: finalQuota });
  }

  async function run(payload: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const j = await postWebtool({ owner, domain, ...payload });
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) onReload?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Mail className="h-4 w-4 text-indigo-600" />Contas de E-mail (@{domain})</h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span>Webmail do domínio:</span>
            <a href={`https://webmail.${domain}${webmailClient === "mhost" ? "/mail" : "/"}`} target="_blank" rel="noreferrer" className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-teal-700 hover:underline">
              https://webmail.{domain}
            </a>
            <a href={`https://${domain}/mail`} target="_blank" rel="noreferrer" className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-teal-700 hover:underline">
              https://{domain}/mail
            </a>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] font-semibold" title="Define qual webmail abre em webmail.<domínio> e <domínio>/mail">
            <button
              type="button"
              disabled={busy}
              onClick={() => selectWebmail("mhost")}
              className={`rounded-lg px-2.5 py-1 transition disabled:opacity-50 ${webmailClient === "mhost" ? "bg-white text-teal-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
            >
              MHost Mail
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => selectWebmail("roundcube")}
              className={`rounded-lg px-2.5 py-1 transition disabled:opacity-50 ${webmailClient === "roundcube" ? "bg-white text-teal-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
            >
              Roundcube
            </button>
          </div>
          <a
            href={list.length > 0
              ? `/api/panel/webmail-sso?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(list[0].address.split("@")[0])}&client=${webmailClient}`
              : `https://webmail.${domain}${webmailClient === "mhost" ? "/mail" : "/"}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />Abrir Webmail
          </a>
        </div>
      </div>

      <form onSubmit={async (e) => { e.preventDefault(); if (!account.trim() || !password) return; setBusy(true); await onCreateMail(account.trim().toLowerCase(), password); setAccount(""); setPassword(""); setBusy(false); }} className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
        <input name="m-acc" autoComplete="off" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="contato" required className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <input name="m-pwd" autoComplete="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha forte" required className="md:col-span-2 rounded-xl border border-slate-200 px-3 py-2" />
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Criar caixa</button>
      </form>

      <InlineNotice message={msg} onClose={() => setMsg(null)} />

      <div className="divide-y divide-slate-100 text-xs">
        {list.length === 0 ? <p className="text-slate-400 py-4">Nenhuma caixa de e-mail criada neste domínio.</p> : list.map((m) => {
          const local = m.address.split("@")[0];
          const forwards = m.forwards ?? [];
          const aliases = m.aliases ?? [];
          return (
            <div key={m.address} className="py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{m.address}</span>
                    {m.fwdOnly && (
                      <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                        Só encaminhamento
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Cota: <strong className="text-slate-700">{fmtMailQuota(m.quota)}</strong>
                    {typeof m.diskUsedMb === "number" ? ` · Uso: ${m.diskUsedMb} MB` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <a href={`/api/panel/webmail-sso?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(local)}&client=${webmailClient}`} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">Webmail</a>
                  <button type="button" onClick={() => onOpenSetup(m.address)} className="inline-flex items-center gap-1 rounded-lg bg-teal-50 text-teal-700 px-2.5 py-1 font-medium"><SlidersHorizontal className="h-3 w-3" />Configurar</button>
                  <button type="button" disabled={busy} onClick={async () => { const p = await prompt({ title: `Alterar senha de ${m.address}`, inputType: "password", placeholder: "Nova senha forte", confirmLabel: "Salvar senha" }); if (p) run({ action: "mail-password", account: local, password: p }); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50"><KeyRound className="h-3 w-3" />Senha</button>
                  <button type="button" disabled={busy} onClick={async () => { const f = await prompt({ title: `Encaminhar e-mails de ${m.address}`, placeholder: "destino@seudominio.com", confirmLabel: "Salvar" }); if (f) run({ action: "mail-forward", account: local, forwardTo: f.trim() }); }} className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-medium text-sky-700 hover:bg-sky-100">↪ Encaminhar</button>
                  <button type="button" disabled={busy} onClick={async () => { const a = await prompt({ title: `Adicionar alias para ${m.address}`, placeholder: `ex: comercial (vira comercial@${domain})`, confirmLabel: "Adicionar alias" }); if (a) run({ action: "mail-alias-add", account: local, alias: a.trim().toLowerCase() }); }} className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 font-medium text-violet-700 hover:bg-violet-100">+ Alias</button>
                  <button type="button" disabled={busy} onClick={() => openQuotaModal(m)} className="rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50">Cota</button>
                  <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Apagar caixa ${m.address}?`, message: "Todas as mensagens desta caixa de e-mail serão apagadas permanentemente.", confirmLabel: "Apagar caixa", tone: "danger" })) run({ action: "mail-delete", account: local }); }} className="rounded-lg border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
              {(aliases.length > 0 || forwards.length > 0) && (
                <div className="pt-2 border-t border-dashed border-slate-200 space-y-1.5 text-[11px]">
                  {aliases.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-500 min-w-[74px]">Aliases:</span>
                      {aliases.map((al) => {
                        const display = al.includes("@") ? al : `${al}@${domain}`;
                        return (
                          <span key={al} className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 font-mono font-semibold text-violet-700">
                            @ {display}
                            <button
                              type="button"
                              disabled={busy}
                              title={`Remover alias ${display}`}
                              onClick={async () => {
                                if (await confirm({ title: `Remover alias ${display}?`, confirmLabel: "Remover", tone: "danger" })) {
                                  run({ action: "mail-alias-delete", account: local, alias: al });
                                }
                              }}
                              className="font-bold opacity-75 hover:opacity-100"
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {forwards.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-500 min-w-[74px]">Forwarders:</span>
                      {forwards.map((fw) => (
                        <span key={fw} className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-mono font-semibold text-sky-700">
                          ↪ {fw}
                          <button
                            type="button"
                            disabled={busy}
                            title={`Remover encaminhamento para ${fw}`}
                            onClick={async () => {
                              if (await confirm({ title: `Remover encaminhamento para ${fw}?`, confirmLabel: "Remover", tone: "danger" })) {
                                run({ action: "mail-forward-delete", account: local, forwardTo: fw });
                              }
                            }}
                            className="font-bold opacity-75 hover:opacity-100"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {quotaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="font-semibold text-sm text-slate-900">Alterar cota de {quotaModal.address}</h4>
                <p className="text-xs text-slate-500 mt-0.5">Escolha o limite em MB, GB ou ilimitado.</p>
              </div>
              <button type="button" onClick={() => setQuotaModal(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={quotaModal.unlimited}
                onChange={(e) => setQuotaModal({ ...quotaModal, unlimited: e.target.checked })}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              Cota ilimitada (unlimited)
            </label>

            {!quotaModal.unlimited && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={quotaModal.value}
                  onChange={(e) => setQuotaModal({ ...quotaModal, value: e.target.value })}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono outline-none focus:border-teal-500"
                />
                <select
                  value={quotaModal.unit}
                  onChange={(e) => setQuotaModal({ ...quotaModal, unit: e.target.value as "MB" | "GB" })}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-teal-700 outline-none focus:border-teal-500"
                >
                  <option value="MB">MB</option>
                  <option value="GB">GB</option>
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setQuotaModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
              <button type="button" disabled={busy} onClick={saveQuotaModal} className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50">Salvar cota</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function DatabasesManagerPanel({ owner, hostname, databases, onCreateDb, onReload }: {
  owner: string;
  hostname: string;
  databases: HostingOverview["databases"];
  onCreateDb: (dbName: string, dbUser: string, dbPass: string) => Promise<void>;
  onReload?: () => void;
}) {
  const { confirm, prompt } = useDialog();
  const [dbName, setDbName] = useState("");
  const [dbUser, setDbUser] = useState("");
  const [dbPass, setDbPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = databases.filter((d) => d.owner === owner);

  async function run(payload: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const j = await postWebtool({ owner, ...payload });
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) onReload?.();
    } finally {
      setBusy(false);
    }
  }

  async function importSql(targetDb: string, file?: File) {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.set("owner", owner);
      fd.set("dbName", targetDb);
      fd.set("file", file);
      const res = await fetch("/api/panel/webtools", { method: "POST", body: fd });
      const j = await res.json();
      setMsg(j.message || j.error || "Importação concluída.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Database className="h-4 w-4 text-amber-600" />Bancos de Dados MariaDB ({owner})</h3>
        <a href={`/api/panel/pma-sso?owner=${encodeURIComponent(owner)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 text-xs font-medium">
          <ExternalLink className="h-3.5 w-3.5" />Abrir phpMyAdmin
        </a>
      </div>

      <form onSubmit={async (e) => { e.preventDefault(); if (!dbName.trim() || !dbUser.trim() || !dbPass) return; setBusy(true); await onCreateDb(dbName.trim(), dbUser.trim(), dbPass); setDbName(""); setDbUser(""); setDbPass(""); setBusy(false); }} className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
        <input name="d-n" autoComplete="off" value={dbName} onChange={(e) => setDbName(e.target.value)} placeholder="nome_banco" required className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <input name="d-u" autoComplete="off" value={dbUser} onChange={(e) => setDbUser(e.target.value)} placeholder="usuario" required className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <input name="d-p" autoComplete="new-password" type="password" value={dbPass} onChange={(e) => setDbPass(e.target.value)} placeholder="senha" required className="rounded-xl border border-slate-200 px-3 py-2" />
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 text-white px-4 py-2 font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Criar banco</button>
      </form>

      <InlineNotice message={msg} onClose={() => setMsg(null)} />

      <div className="divide-y divide-slate-100 text-xs">
        {list.length === 0 ? <p className="text-slate-400 py-4">Nenhum banco de dados nesta conta.</p> : list.map((db) => (
          <div key={db.name} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono font-semibold text-slate-900">{db.name}</div>
              <div className="text-[11px] text-slate-500">Usuário: {db.dbUser} · {db.engine}</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <a href={`/api/panel/pma-sso?owner=${encodeURIComponent(owner)}&db=${encodeURIComponent(db.name)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-teal-50 text-teal-700 px-2.5 py-1 font-medium hover:bg-teal-100"><ExternalLink className="h-3 w-3" />phpMyAdmin</a>
              <a href={`/api/panel/webtools?kind=db-export&owner=${encodeURIComponent(owner)}&db=${encodeURIComponent(db.name)}`} download className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"><Download className="h-3 w-3" />Exportar .sql</a>
              <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3 w-3" />Importar .sql
                <input type="file" accept=".sql" onChange={(e) => { importSql(db.name, e.target.files?.[0]); e.target.value = ""; }} className="hidden" />
              </label>
              <button type="button" disabled={busy} onClick={async () => { const p = await prompt({ title: `Alterar senha do banco ${db.name}`, inputType: "password", placeholder: "Nova senha forte", confirmLabel: "Salvar senha" }); if (p) run({ action: "db-password", dbName: db.name, password: p }); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50"><KeyRound className="h-3 w-3" />Senha</button>
              <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Apagar banco ${db.name}?`, message: "Todos os dados deste banco MariaDB serão apagados permanentemente.", confirmLabel: "Apagar banco", tone: "danger" })) run({ action: "db-delete", dbName: db.name }); }} className="rounded-lg border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FtpPanel({ owner, domain, hostname }: { owner: string; domain: string; hostname: string }) {
  const { confirm } = useDialog();
  const [accounts, setAccounts] = useState<Array<{ user: string; subpath?: string; path: string }>>([]);
  const [ftpUser, setFtpUser] = useState("");
  const [password, setPassword] = useState("");
  const [ftpPath, setFtpPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ origUser: string; shortUser: string; subpath: string; password: string } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const prefix = `${owner}_`;

  const load = useCallback(async () => {
    const res = await fetch(`/api/panel/webtools?kind=ftp&owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}`, { cache: "no-store" });
    if (res.ok) setAccounts((await res.json()).accounts || []);
  }, [owner, domain]);

  useEffect(() => { load(); }, [load]);

  async function run(payload: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const j = await postWebtool({ owner, domain, ...payload });
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) await load();
      return j;
    } finally {
      setBusy(false);
    }
  }

  function openEdit(a: { user: string; subpath?: string; path: string }) {
    const short = a.user.startsWith(prefix) ? a.user.slice(prefix.length) : a.user;
    setEditError(null);
    setEditing({
      origUser: a.user,
      shortUser: short,
      subpath: (a.subpath || "public_html").replace(/^\/+/, ""),
      password: "",
    });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const shortClean = editing.shortUser.trim();
    if (!shortClean) {
      setEditError("Informe o nome do usuário FTP.");
      return;
    }
    setEditError(null);
    const j = await run({
      action: "ftp-update",
      ftpUser: editing.origUser,
      newFtpUser: shortClean,
      ftpPath: editing.subpath.trim(),
      password: editing.password,
    });
    if (j?.ok) {
      setEditing(null);
    } else {
      setEditError(j?.error || j?.message || "Erro ao salvar alterações.");
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
        <h3 className="font-semibold text-sm text-slate-900">Contas FTP adicionais ({domain})</h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <input name="f-u" autoComplete="off" value={ftpUser} onChange={(e) => setFtpUser(e.target.value)} placeholder="usuario_ftp" className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
          <input name="f-p" autoComplete="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha forte" className="rounded-xl border border-slate-200 px-3 py-2" />
          <input value={ftpPath} onChange={(e) => setFtpPath(e.target.value)} placeholder="subpasta (opcional)" className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
          <button type="button" disabled={busy || !ftpUser.trim() || !password} onClick={() => { run({ action: "ftp-add", ftpUser: ftpUser.trim(), password, ftpPath }); setFtpUser(""); setPassword(""); setFtpPath(""); }} className="inline-flex items-center justify-center gap-1 rounded-xl bg-teal-600 text-white px-3 py-2 font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Criar FTP</button>
        </div>
        <InlineNotice message={msg} onClose={() => setMsg(null)} />
        <div className="divide-y divide-slate-100 text-xs">
          {accounts.length === 0 ? <p className="text-slate-400 font-sans py-3">Nenhuma conta FTP adicional criada.</p> : accounts.map((a) => (
            <div key={a.user} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 font-mono">
                <div className="font-semibold text-slate-900">{a.user}</div>
                <div className="text-[11px] text-slate-500 break-all">{a.path}</div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-sans">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openEdit(a)}
                  className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 font-medium text-teal-700 hover:bg-teal-100 disabled:opacity-50"
                >
                  <Pencil className="h-3 w-3" />Editar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (await confirm({ title: `Remover conta FTP ${a.user}?`, message: "O acesso FTP deste usuário será revogado imediatamente.", confirmLabel: "Remover FTP", tone: "danger" })) {
                      run({ action: "ftp-delete", ftpUser: a.user });
                    }
                  }}
                  className="rounded-lg border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  title="Remover conta FTP"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3 text-xs">
        <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Server className="h-4 w-4 text-teal-600" />Informações de Conexão</h3>
        <div className="rounded-xl bg-slate-50 border border-slate-200 divide-y divide-slate-200/70">
          <div className="px-3 py-2 flex justify-between"><span className="text-slate-500">Host</span><span className="font-mono font-medium">{hostname}</span></div>
          <div className="px-3 py-2 flex justify-between"><span className="text-slate-500">Porta FTP / FTPS</span><span className="font-mono font-medium">21 (TLS)</span></div>
          <div className="px-3 py-2 flex justify-between gap-2"><span className="text-slate-500">Porta SFTP</span><span className="font-mono font-medium">22</span></div>
          <div className="px-3 py-2 flex justify-between gap-2"><span className="text-slate-500">Raiz do Usuário (SFTP)</span><span className="font-mono font-medium">/home/{owner}</span></div>
          <div className="px-3 py-2 flex flex-col gap-0.5"><span className="text-slate-500">Pasta Pública do Site</span><span className="font-mono font-medium break-all text-slate-800">/home/{owner}/web/{domain}/public_html</span></div>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={saveEdit} className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="font-semibold text-sm text-slate-900">Editar conta FTP</h3>
              <button type="button" disabled={busy} onClick={() => setEditing(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Usuário FTP</label>
                <div className="flex items-stretch rounded-xl border border-slate-200 overflow-hidden focus-within:border-teal-500">
                  <span className="bg-slate-100 border-r border-slate-200 px-3 py-2 font-mono text-slate-500 select-none">{prefix}</span>
                  <input
                    type="text"
                    autoComplete="off"
                    value={editing.shortUser}
                    onChange={(e) => setEditing({ ...editing, shortUser: e.target.value })}
                    placeholder="nome_usuario"
                    className="flex-1 px-3 py-2 font-mono outline-none bg-white text-slate-900"
                    required
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Login final no FTP: <strong className="font-mono text-teal-700">{prefix}{editing.shortUser.trim() || "..."}</strong>
                </p>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Pasta de acesso</label>
                <div className="flex items-stretch rounded-xl border border-slate-200 overflow-hidden focus-within:border-teal-500">
                  <span className="bg-slate-100 border-r border-slate-200 px-2.5 py-2 font-mono text-[11px] text-slate-500 select-none truncate max-w-[55%]" title={`/home/${owner}/web/${domain}/`}>
                    /home/{owner}/web/{domain}/
                  </span>
                  <input
                    type="text"
                    autoComplete="off"
                    value={editing.subpath}
                    onChange={(e) => setEditing({ ...editing, subpath: e.target.value })}
                    placeholder="public_html"
                    className="flex-1 px-3 py-2 font-mono outline-none bg-white text-slate-900"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">Ex.: <span className="font-mono">public_html</span> ou <span className="font-mono">public_html/subpasta</span></p>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Nova senha (opcional)</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={editing.password}
                  onChange={(e) => setEditing({ ...editing, password: e.target.value })}
                  placeholder="Deixe em branco para manter a senha atual"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-teal-500 bg-white text-slate-900"
                />
                <p className="mt-1 text-[11px] text-slate-500">Mesmo alterando o nome do usuário, a senha atual é preservada se este campo ficar vazio.</p>
              </div>

              {`${prefix}${editing.shortUser.trim()}` !== editing.origUser && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  Ao renomear o usuário, o MHost cria primeiro <strong>{prefix}{editing.shortUser.trim()}</strong> com a senha/pasta preservadas e só remove <strong>{editing.origUser}</strong> após confirmar sucesso.
                </div>
              )}

              {editError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700 font-medium">
                  {editError}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50 text-xs">
              <button type="button" disabled={busy} onClick={() => setEditing(null)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                Cancelar
              </button>
              <button type="submit" disabled={busy} className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 font-semibold disabled:opacity-50">
                {busy ? "Salvando..." : "Salvar alterações"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function CronPanel({ owner }: { owner: string }) {
  const [jobs, setJobs] = useState<Array<{ id: string; schedule: string; cmd: string }>>([]);
  const [schedule, setSchedule] = useState("*/5 * * * *");
  const [cmd, setCmd] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/panel/webtools?kind=cron&owner=${encodeURIComponent(owner)}`, { cache: "no-store" });
    if (res.ok) setJobs((await res.json()).jobs || []);
  }, [owner]);

  useEffect(() => { load(); }, [load]);

  async function run(payload: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const j = await postWebtool({ owner, ...payload });
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
      <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Clock className="h-4 w-4 text-teal-600" />Tarefas Agendadas (Cron Jobs · {owner})</h3>
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {[{ l: "A cada 5 min", v: "*/5 * * * *" }, { l: "A cada hora", v: "0 * * * *" }, { l: "Diário 03:00", v: "0 3 * * *" }, { l: "Semanal (Dom)", v: "0 4 * * 0" }].map((p) => (
          <button key={p.v} type="button" onClick={() => setSchedule(p.v)} className={`rounded-lg px-2.5 py-1 border ${schedule === p.v ? "bg-teal-600 text-white border-teal-600" : "border-slate-200 text-slate-600"}`}>{p.l}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-5 gap-2 text-xs">
        <input value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="*/5 * * * *" className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="php /home/.../artisan schedule:run" className="md:col-span-3 rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <button type="button" disabled={busy || !cmd.trim()} onClick={() => { run({ action: "cron-add", schedule, cmd }); setCmd(""); }} className="inline-flex items-center justify-center gap-1 rounded-xl bg-teal-600 text-white px-3 py-2 font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Agendar</button>
      </div>
      <InlineNotice message={msg} onClose={() => setMsg(null)} />
      <div className="divide-y divide-slate-100 text-xs font-mono">
        {jobs.length === 0 ? <p className="text-slate-400 font-sans py-3">Nenhuma tarefa agendada para esta conta.</p> : jobs.map((j) => (
          <div key={j.id} className="py-2 flex items-center justify-between gap-2">
            <span className="truncate"><strong className="text-teal-600">{j.schedule}</strong> · {j.cmd}</span>
            <button type="button" disabled={busy} onClick={() => run({ action: "cron-delete", jobId: j.id })} className="text-rose-500 hover:text-rose-700 shrink-0"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BackupsPanel({ owner }: { owner: string }) {
  const { confirm } = useDialog();
  const [backups, setBackups] = useState<Array<{ name: string; sizeMb: number; date: string; time: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/panel/webtools?kind=backups&owner=${encodeURIComponent(owner)}`, { cache: "no-store" });
    if (res.ok) setBackups((await res.json()).backups || []);
  }, [owner]);

  useEffect(() => { load(); }, [load]);

  async function run(payload: Record<string, string>) {
    setBusy(true);
    setMsg(null);
    try {
      const j = await postWebtool({ owner, ...payload });
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><HardDrive className="h-4 w-4 text-teal-600" />Backups & Restauração ({owner})</h3>
        <button type="button" disabled={busy} onClick={() => run({ action: "backup-create" })} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-1.5 text-xs font-medium disabled:opacity-50">
          <Plus className="h-3.5 w-3.5" />{busy ? "Processando..." : "Gerar Backup Agora"}
        </button>
      </div>
      <InlineNotice message={msg} onClose={() => setMsg(null)} />
      <div className="divide-y divide-slate-100 text-xs font-mono">
        {backups.length === 0 ? <p className="text-slate-400 font-sans py-4">Nenhum backup encontrado. Clique em "Gerar Backup Agora".</p> : backups.map((b) => (
          <div key={b.name} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-slate-900">{b.name}</div>
              <div className="text-[11px] text-slate-500 font-sans">{b.date} {b.time} · {b.sizeMb} MB</div>
            </div>
            <div className="flex items-center gap-2 font-sans">
              <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Restaurar backup ${b.name}?`, message: "Isso sobrescreve os arquivos e bancos atuais da conta com o conteúdo deste backup.", confirmLabel: "Restaurar agora", tone: "teal" })) run({ action: "backup-restore", backup: b.name }); }} className="inline-flex items-center gap-1 rounded-lg bg-teal-50 text-teal-700 px-2.5 py-1 font-medium hover:bg-teal-100"><RotateCcw className="h-3 w-3" />Restaurar</button>
              <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Apagar backup ${b.name}?`, message: "Este arquivo de backup será removido permanentemente do servidor.", confirmLabel: "Apagar backup", tone: "danger" })) run({ action: "backup-delete", backup: b.name }); }} className="rounded-lg border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
