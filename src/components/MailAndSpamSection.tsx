"use client";

import { Ban, CheckCircle2, Mail, Plus, ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { HostingOverview } from "@/lib/panel/local-hestia";

interface MailProps {
  data: HostingOverview;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  busy: boolean;
}

export function MailsSection({ data, onAction, busy }: MailProps) {
  const [account, setAccount] = useState("");
  const [domain, setDomain] = useState(data.sites[0]?.domain ?? "");
  const [password, setPassword] = useState("");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!account.trim() || !domain.trim() || !password) return;
    await onAction("create-mail", {
      owner: data.hostingUser,
      account: account.trim().toLowerCase(),
      domain: domain.trim().toLowerCase(),
      password,
    });
    setAccount("");
    setPassword("");
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Criar nova conta de e-mail
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Crie caixas IMAP/SMTP com acesso imediato ao Webmail.
        </p>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            placeholder="contato"
            required
            className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
          />
          <input
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="seudominio.com.br"
            required
            className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Senha forte"
            required
            className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 text-sm font-medium disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Criar e-mail
          </button>
        </div>
      </form>

      {data.mails.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-8 text-center">
          <Mail className="h-8 w-8 text-slate-300 mx-auto" />
          <p className="mt-3 font-medium text-slate-700">
            Nenhuma conta de e-mail criada ainda neste servidor
          </p>
          <p className="text-sm text-slate-500 mt-1">
            Crie uma acima ou importe suas caixas do Plesk na aba Migrar do Plesk.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.mails.map((m) => (
            <div
              key={m.address}
              className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 flex items-center gap-3"
            >
              <span className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Mail className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="font-medium text-slate-900 text-sm truncate">
                  {m.address}
                </p>
                <p className="text-xs text-slate-500">Conta: {m.owner}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AntiSpamSection({ data, onAction, busy }: MailProps) {
  const [target, setTarget] = useState("");
  const [ruleType, setRuleType] = useState<"block" | "allow">("block");

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (!target.trim()) return;
    await onAction("antispam-rule", {
      ruleType,
      target: target.trim().toLowerCase(),
    });
    setTarget("");
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { title: "Rspamd + Redis Bayes", desc: "Filtro inteligente com aprendizado automático", active: data.services.find((s) => s.id === "rspamd")?.active },
          { title: "ClamAV Antivírus", desc: "Bloqueia anexos maliciosos e golpes", active: data.services.find((s) => s.id === "clamav")?.active },
          { title: "Firewall Fail2ban", desc: "Bloqueio automático de tentativas de invasão", active: data.services.find((s) => s.id === "firewall")?.active },
        ].map((card) => (
          <div key={card.title} className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5">
            <div className="flex items-center justify-between">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${card.active ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                {card.active ? "Protegido" : "Inativo"}
              </span>
            </div>
            <h3 className="mt-3 font-semibold text-slate-900">{card.title}</h3>
            <p className="mt-1 text-xs text-slate-500">{card.desc}</p>
          </div>
        ))}
      </div>

      <form
        onSubmit={handleAddRule}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Bloquear ou liberar remetente, domínio ou IP
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Adicione rapidamente regras de bloqueio anti-scam ou liberação na lista branca do Rspamd.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <select
            value={ruleType}
            onChange={(e) => setRuleType(e.target.value as "block" | "allow")}
            className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white"
          >
            <option value="block">Bloquear (Lista negra)</option>
            <option value="allow">Liberar (Lista branca)</option>
          </select>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="golpe@dominio.com, dominio.xyz ou 185.10.20.30"
            required
            className="flex-1 min-w-64 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 text-sm font-medium disabled:opacity-50"
          >
            {ruleType === "block" ? <Ban className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            Aplicar regra
          </button>
        </div>

        {data.antispamRules.length > 0 && (
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {data.antispamRules.map((r, i) => (
              <div
                key={`${r.target}-${i}`}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 flex items-center justify-between text-sm"
              >
                <span className="font-mono text-xs truncate">{r.target}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    r.type === "block"
                      ? "bg-rose-50 text-rose-700"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {r.type === "block" ? "Bloqueado" : "Liberado"}
                </span>
              </div>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}
