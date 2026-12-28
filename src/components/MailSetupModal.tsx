"use client";

import { Check, Copy, Download, ExternalLink, Mail, X } from "lucide-react";
import { useState } from "react";

interface Props {
  email: string;
  mailHost: string;
  onClose: () => void;
}

export function MailSetupModal({ email, mailHost, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  const webmailUrl = `https://${mailHost}/webmail/?_user=${encodeURIComponent(email)}`;
  const mobileconfigUrl = `/api/panel/mail/autoconfig?email=${encodeURIComponent(email)}&host=${encodeURIComponent(mailHost)}`;

  const instructionsText = [
    `Configuração de E-mail — ${email}`,
    `Webmail: ${webmailUrl}`,
    ``,
    `Servidor de Entrada (IMAP): ${mailHost}`,
    `Porta IMAP: 993 (SSL/TLS obrigatório)`,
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <a href={mobileconfigUrl} download className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 text-xs font-medium">
            <Download className="h-3.5 w-3.5" />Baixar perfil Apple (.mobileconfig)
          </a>
          <a href={webmailUrl} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 px-4 py-2.5 text-xs font-medium">
            <ExternalLink className="h-3.5 w-3.5" />Abrir Webmail
          </a>
        </div>

        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
          <div className="px-3.5 py-2.5 flex justify-between gap-2">
            <span className="text-slate-500">Servidor IMAP / SMTP</span>
            <span className="font-mono font-medium text-slate-900">{mailHost}</span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between gap-2">
            <span className="text-slate-500">Entrada (IMAP)</span>
            <span className="font-mono font-medium text-slate-900">Porta 993 · SSL/TLS</span>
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
