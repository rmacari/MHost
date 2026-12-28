"use client";

import { Check, Copy, Download, ExternalLink, Mail, X } from "lucide-react";
import { useState } from "react";

interface Props {
  email: string;
  mailHost: string;
  owner?: string;
  onClose: () => void;
}

export function MailSetupModal({ email, mailHost, owner, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const [protocol, setProtocol] = useState<"imap" | "pop3">("imap");

  const [accountPart, domainPart] = email.split("@");
  const webmailUrl =
    owner && accountPart && domainPart
      ? `/api/panel/webmail-sso?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domainPart)}&account=${encodeURIComponent(accountPart)}`
      : `https://${mailHost}/webmail/?_user=${encodeURIComponent(email)}`;
  const mobileconfigUrl = `/api/panel/mail/autoconfig?email=${encodeURIComponent(email)}&host=${encodeURIComponent(mailHost)}&protocol=${protocol}`;

  const isPop = protocol === "pop3";
  const instructionsText = [
    `Configuração de E-mail (${isPop ? "POP3" : "IMAP"}) — ${email}`,
    `Webmail: https://${mailHost}/webmail/`,
    ``,
    isPop ? `Servidor de Entrada (POP3): ${mailHost}` : `Servidor de Entrada (IMAP): ${mailHost}`,
    isPop ? `Porta POP3: 995 (SSL/TLS) ou 110 (STARTTLS)` : `Porta IMAP: 993 (SSL/TLS obrigatório)`,
    `Servidor de Saída (SMTP): ${mailHost}`,
    `Porta SMTP: 465 (SSL/TLS) ou 587 (STARTTLS)`,
    `Usuário: ${email}`,
    `Autenticação SMTP: Obrigatória (mesma senha da caixa)`,
  ].join("\n");

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(instructionsText);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 text-sm">Configurar e-mail</h3>
              <p className="text-xs font-mono text-slate-500">{email}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="inline-flex w-full rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setProtocol("imap")}
            className={`flex-1 rounded-lg py-1.5 transition ${!isPop ? "bg-white text-teal-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
          >
            IMAP (Recomendado)
          </button>
          <button
            type="button"
            onClick={() => setProtocol("pop3")}
            className={`flex-1 rounded-lg py-1.5 transition ${isPop ? "bg-white text-teal-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
          >
            POP3
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <a href={mobileconfigUrl} download className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 text-xs font-medium">
            <Download className="h-3.5 w-3.5" />Perfil Apple {isPop ? "POP3" : "IMAP"} (.mobileconfig)
          </a>
          <a href={webmailUrl} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 px-4 py-2.5 text-xs font-medium">
            <ExternalLink className="h-3.5 w-3.5" />Abrir Webmail
          </a>
        </div>

        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
          <div className="px-3.5 py-2.5 flex justify-between gap-2">
            <span className="text-slate-500">Servidor {isPop ? "POP3" : "IMAP"} / SMTP</span>
            <span className="font-mono font-medium text-slate-900">{mailHost}</span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between gap-2">
            <span className="text-slate-500">Entrada ({isPop ? "POP3" : "IMAP"})</span>
            <span className="font-mono font-medium text-slate-900">
              {isPop ? "Porta 995 (SSL) ou 110 (STARTTLS)" : "Porta 993 · SSL/TLS"}
            </span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between gap-2">
            <span className="text-slate-500">Saída (SMTP)</span>
            <span className="font-mono font-medium text-slate-900">Porta 465 (SSL) ou 587 (STARTTLS)</span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between gap-2">
            <span className="text-slate-500">Usuário / Login</span>
            <span className="font-mono font-medium text-slate-900">{email}</span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between gap-2">
            <span className="text-slate-500">Autenticação SMTP</span>
            <span className="font-medium text-emerald-700">Obrigatória (mesma senha)</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <p className="text-[11px] text-slate-500">
            Compatível com Apple Mail (macOS/iOS), Outlook, Thunderbird e Gmail.
          </p>
          <button type="button" onClick={copyAll} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0">
            {copied ? <><Check className="h-3.5 w-3.5 text-emerald-600" />Copiado!</> : <><Copy className="h-3.5 w-3.5" />Copiar instruções</>}
          </button>
        </div>
      </div>
    </div>
  );
}
