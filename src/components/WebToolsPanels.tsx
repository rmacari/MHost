"use client";

import { Clock, Database, Download, ExternalLink, HardDrive, KeyRound, Mail, Plus, RotateCcw, Server, SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { HostingOverview } from "@/lib/panel/types";
import { useDialog } from "./DialogProvider";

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
  const list = mails.filter((m) => m.domain === domain);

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
        <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Mail className="h-4 w-4 text-indigo-600" />Contas de E-mail (@{domain})</h3>
        <a href={`https://${hostname}/webmail/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
          <ExternalLink className="h-3.5 w-3.5" />Abrir Webmail
        </a>
      </div>

      <form onSubmit={async (e) => { e.preventDefault(); if (!account.trim() || !password) return; setBusy(true); await onCreateMail(account.trim().toLowerCase(), password); setAccount(""); setPassword(""); setBusy(false); }} className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
        <input name="m-acc" autoComplete="off" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="contato" required className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <input name="m-pwd" autoComplete="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha forte" required className="md:col-span-2 rounded-xl border border-slate-200 px-3 py-2" />
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Criar caixa</button>
      </form>

      {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">{msg}</div>}

      <div className="divide-y divide-slate-100 text-xs">
        {list.length === 0 ? <p className="text-slate-400 py-4">Nenhuma caixa de e-mail criada neste domínio.</p> : list.map((m) => {
          const local = m.address.split("@")[0];
          return (
            <div key={m.address} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono font-semibold text-slate-900">{m.address}</div>
                <div className="text-[11px] text-slate-500">Domínio: {m.domain}</div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <a href={`https://${hostname}/webmail/?_user=${encodeURIComponent(m.address)}`} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">Webmail</a>
                <button type="button" onClick={() => onOpenSetup(m.address)} className="inline-flex items-center gap-1 rounded-lg bg-teal-50 text-teal-700 px-2.5 py-1 font-medium"><SlidersHorizontal className="h-3 w-3" />Configurar</button>
                <button type="button" disabled={busy} onClick={async () => { const p = await prompt({ title: `Alterar senha de ${m.address}`, inputType: "password", placeholder: "Nova senha forte", confirmLabel: "Salvar senha" }); if (p) run({ action: "mail-password", account: local, password: p }); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50"><KeyRound className="h-3 w-3" />Senha</button>
                <button type="button" disabled={busy} onClick={async () => { const f = await prompt({ title: `Encaminhar e-mails de ${m.address}`, placeholder: "destino@seudominio.com", confirmLabel: "Salvar" }); if (f) run({ action: "mail-forward", account: local, forwardTo: f.trim() }); }} className="rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50">Encaminhar</button>
                <button type="button" disabled={busy} onClick={async () => { const q = await prompt({ title: `Alterar cota de ${m.address}`, message: "Informe o tamanho em MB ou unlimited.", defaultValue: "1024", confirmLabel: "Salvar cota" }); if (q) run({ action: "mail-quota", account: local, quota: q.trim() }); }} className="rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50">Cota</button>
                <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Apagar caixa ${m.address}?`, message: "Todas as mensagens desta caixa de e-mail serão apagadas permanentemente.", confirmLabel: "Apagar caixa", tone: "danger" })) run({ action: "mail-delete", account: local }); }} className="rounded-lg border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          );
        })}
      </div>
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
        <a href={`https://${hostname}/phpmyadmin/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-1.5 text-xs font-medium">
          <ExternalLink className="h-3.5 w-3.5" />Abrir phpMyAdmin
        </a>
      </div>

      <form onSubmit={async (e) => { e.preventDefault(); if (!dbName.trim() || !dbUser.trim() || !dbPass) return; setBusy(true); await onCreateDb(dbName.trim(), dbUser.trim(), dbPass); setDbName(""); setDbUser(""); setDbPass(""); setBusy(false); }} className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
        <input name="d-n" autoComplete="off" value={dbName} onChange={(e) => setDbName(e.target.value)} placeholder="nome_banco" required className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <input name="d-u" autoComplete="off" value={dbUser} onChange={(e) => setDbUser(e.target.value)} placeholder="usuario" required className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
        <input name="d-p" autoComplete="new-password" type="password" value={dbPass} onChange={(e) => setDbPass(e.target.value)} placeholder="senha" required className="rounded-xl border border-slate-200 px-3 py-2" />
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 text-white px-4 py-2 font-medium disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Criar banco</button>
      </form>

      {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">{msg}</div>}

      <div className="divide-y divide-slate-100 text-xs">
        {list.length === 0 ? <p className="text-slate-400 py-4">Nenhum banco de dados nesta conta.</p> : list.map((db) => (
          <div key={db.name} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono font-semibold text-slate-900">{db.name}</div>
              <div className="text-[11px] text-slate-500">Usuário: {db.dbUser} · {db.engine}</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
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
  const [accounts, setAccounts] = useState<Array<{ user: string; path: string }>>([]);
  const [ftpUser, setFtpUser] = useState("");
  const [password, setPassword] = useState("");
  const [ftpPath, setFtpPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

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
    } finally {
      setBusy(false);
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
        {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">{msg}</div>}
        <div className="divide-y divide-slate-100 text-xs font-mono">
          {accounts.length === 0 ? <p className="text-slate-400 font-sans py-3">Nenhuma conta FTP adicional criada.</p> : accounts.map((a) => (
            <div key={a.user} className="py-2 flex items-center justify-between gap-2">
              <span><strong>{a.user}</strong> <span className="text-slate-500">· {a.path}</span></span>
              <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Remover conta FTP ${a.user}?`, message: "O acesso FTP deste usuário será revogado imediatamente.", confirmLabel: "Remover FTP", tone: "danger" })) run({ action: "ftp-delete", ftpUser: a.user }); }} className="text-rose-500 hover:text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-3 text-xs">
        <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Server className="h-4 w-4 text-teal-600" />Informações de Conexão</h3>
        <div className="rounded-xl bg-slate-50 border border-slate-200 divide-y divide-slate-200/70">
          <div className="px-3 py-2 flex justify-between"><span className="text-slate-500">Host</span><span className="font-mono font-medium">{hostname}</span></div>
          <div className="px-3 py-2 flex justify-between"><span className="text-slate-500">Porta FTP / FTPS</span><span className="font-mono font-medium">21 (TLS)</span></div>
          <div className="px-3 py-2 flex justify-between"><span className="text-slate-500">Porta SFTP</span><span className="font-mono font-medium">22</span></div>
          <div className="px-3 py-2 flex justify-between"><span className="text-slate-500">Pasta Raiz</span><span className="font-mono font-medium">/public_html</span></div>
        </div>
      </div>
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
      {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">{msg}</div>}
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
      {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">{msg}</div>}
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
