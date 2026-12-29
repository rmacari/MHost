"use client";

import {
  Archive,
  CheckCircle2,
  Filter,
  Forward,
  ImageOff,
  MailOpen,
  Paperclip,
  Reply,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReadReceiptPolicy } from "./MailSettingsModal";

export interface FullMailMessage {
  uid: number;
  messageId: string;
  subject: string;
  fromName: string;
  fromAddress: string;
  readReceiptTo?: string;
  to: string[];
  cc: string[];
  date: string;
  html: string;
  text: string;
  attachments: Array<{ index: number; filename: string; contentType: string; size: number }>;
}

interface Props {
  owner: string;
  domain: string;
  account: string;
  folder: string;
  isSpamFolder: boolean;
  canGlobalBlock: boolean;
  blockExternalImages: boolean;
  readReceiptPolicy: ReadReceiptPolicy;
  trustedImageSenders: string[];
  message: FullMailMessage | null;
  loading: boolean;
  busy: boolean;
  onAction: (action: string, extra?: { blockTarget?: string }) => Promise<void>;
  onTrustSender: (sender: string) => Promise<void>;
  onSendReadReceipt: (msg: FullMailMessage) => Promise<void>;
  onCreateRule: (sender: string) => void;
  onReply: (msg: FullMailMessage) => void;
  onForward: (msg: FullMailMessage) => void;
}

function initials(name: string) {
  const parts = name.replace(/[^a-zA-Z0-9\s]/g, "").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "M";
}

function buildSafeHtmlDoc(html: string, blockExternalImages: boolean) {
  const csp = blockExternalImages
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: cid:; font-src data:;">`
    : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data: cid:; font-src https: data:;">`;
  return `<!doctype html><html><head><meta charset="utf-8">${csp}<base target="_blank"><style>html,body{max-width:100%;overflow-x:auto;}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.6;color:#0f172a;margin:0;padding:4px;word-wrap:break-word;}img{max-width:100%;height:auto;}table{max-width:100% !important;}a{color:#0d9488;}</style></head><body>${html}</body></html>`;
}

export function MailReaderPane({
  owner,
  domain,
  account,
  folder,
  isSpamFolder,
  canGlobalBlock,
  blockExternalImages,
  readReceiptPolicy,
  trustedImageSenders,
  message,
  loading,
  busy,
  onAction,
  onTrustSender,
  onSendReadReceipt,
  onCreateRule,
  onReply,
  onForward,
}: Props) {
  const [showSpamBox, setShowSpamBox] = useState(false);
  const [allowImagesForUid, setAllowImagesForUid] = useState<number | null>(null);
  const [dismissedReceiptUid, setDismissedReceiptUid] = useState<number | null>(null);
  const autoSentReceipts = useRef<Set<number>>(new Set());

  useEffect(() => {
    setShowSpamBox(false);
    setAllowImagesForUid(null);
    setDismissedReceiptUid(null);
  }, [message?.uid]);

  useEffect(() => {
    if (
      readReceiptPolicy === "auto" &&
      message?.uid &&
      message.readReceiptTo &&
      !autoSentReceipts.current.has(message.uid)
    ) {
      autoSentReceipts.current.add(message.uid);
      onSendReadReceipt(message).catch(() => {});
    }
  }, [readReceiptPolicy, message, onSendReadReceipt]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
        Carregando mensagem...
      </div>
    );
  }

  if (!message) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-400">
        <MailOpen className="h-10 w-10 mb-3 opacity-40" />
        <p className="text-sm font-semibold text-slate-600">Selecione um e-mail para ler</p>
        <p className="text-xs mt-1">Use o botão 🛡️ Spam / Scam para treinar o Rspamd e bloquear remetentes.</p>
      </div>
    );
  }

  const senderEmail = message.fromAddress.trim().toLowerCase();
  const senderDomain = senderEmail.includes("@") ? senderEmail.split("@")[1] : "";
  const isTrustedSender = Boolean(
    senderEmail &&
      (trustedImageSenders.includes(senderEmail) ||
        (senderDomain && trustedImageSenders.includes(`@${senderDomain}`)))
  );
  const shouldBlockImages = blockExternalImages && !isTrustedSender && allowImagesForUid !== message.uid;

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden bg-[#F4F6F9]">
      {/* Toolbar */}
      <div className="bg-white border-b border-slate-200/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => onReply(message)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-semibold text-slate-700">
            <Reply className="h-3.5 w-3.5 text-teal-600" />Responder
          </button>
          <button type="button" onClick={() => onForward(message)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-medium text-slate-700">
            <Forward className="h-3.5 w-3.5" />Encaminhar
          </button>
          <button type="button" disabled={busy} onClick={() => onAction("archive")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-medium text-slate-700 disabled:opacity-50">
            <Archive className="h-3.5 w-3.5" />Arquivar
          </button>
          <button type="button" disabled={busy} onClick={() => onAction("mark-unread")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-medium text-slate-700 disabled:opacity-50">
            Não lida
          </button>
          <button type="button" disabled={busy} onClick={() => onAction("delete")} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 px-3 py-1.5 font-medium text-slate-700 disabled:opacity-50">
            <Trash2 className="h-3.5 w-3.5" />Apagar
          </button>
          {message.fromAddress && (
            <button
              type="button"
              onClick={() => onCreateRule(message.fromAddress)}
              title="Criar regra automática (Sieve) para este remetente"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-medium text-slate-700"
            >
              <Filter className="h-3.5 w-3.5 text-teal-600" />Criar filtro
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isSpamFolder ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction("mark-ham")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />Não é Spam
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowSpamBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 px-3.5 py-1.5 font-semibold disabled:opacity-50"
            >
              <ShieldAlert className="h-3.5 w-3.5" />Spam / Scam
            </button>
          )}
        </div>
      </div>

      {/* Message card */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 lg:p-6">
        <div className="max-w-5xl mx-auto w-full min-w-0 rounded-2xl bg-white border border-slate-200/80 shadow-xs p-5 lg:p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 leading-snug break-words">{message.subject}</h2>

          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="h-10 w-10 rounded-xl bg-teal-50 border border-teal-200/80 text-teal-700 font-bold text-xs flex items-center justify-center shrink-0">
                {initials(message.fromName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-900 truncate" title={message.fromName}>{message.fromName}</div>
                <div
                  className="text-xs font-mono text-slate-500 truncate"
                  title={`${message.fromAddress} → ${message.to.join(", ") || `${account}@${domain}`}`}
                >
                  {message.fromAddress} → {message.to.join(", ") || `${account}@${domain}`}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {message.attachments.length > 0 && (
                <a
                  href="#mhost-mail-attachments"
                  className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-100"
                >
                  <Paperclip className="h-3 w-3" />{message.attachments.length} anexo{message.attachments.length > 1 ? "s" : ""} ↓
                </a>
              )}
              <span className="text-xs text-slate-400">
                {message.date ? new Date(message.date).toLocaleString("pt-BR") : ""}
              </span>
            </div>
          </div>

          {showSpamBox && !isSpamFolder && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-bold text-rose-800 flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4" />Proteção Anti-Spam / Scam (Rspamd)
                </div>
                <p className="text-rose-700/80">
                  Move para Spam, treina a IA do Rspamd (<code>learn_spam</code>) e permite bloqueio imediato:
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => { setShowSpamBox(false); await onAction("mark-spam"); }}
                  className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 font-semibold disabled:opacity-50"
                >
                  Spam + Treinar Rspamd
                </button>
                {canGlobalBlock && message.fromAddress && (
                  <button
                    type="button"
                    disabled={busy}
                    title={`Bloquear ${message.fromAddress}`}
                    onClick={async () => { setShowSpamBox(false); await onAction("mark-spam", { blockTarget: message.fromAddress }); }}
                    className="max-w-full truncate rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-rose-700 px-3 py-1.5 font-semibold disabled:opacity-50"
                  >
                    Bloquear {message.fromAddress}
                  </button>
                )}
                {canGlobalBlock && senderDomain && (
                  <button
                    type="button"
                    disabled={busy}
                    title={`Bloquear domínio ${senderDomain}`}
                    onClick={async () => { setShowSpamBox(false); await onAction("mark-spam", { blockTarget: senderDomain }); }}
                    className="max-w-full truncate rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-rose-700 px-3 py-1.5 font-semibold disabled:opacity-50"
                  >
                    Bloquear domínio {senderDomain}
                  </button>
                )}
              </div>
            </div>
          )}

          {readReceiptPolicy === "ask" && message.readReceiptTo && dismissedReceiptUid !== message.uid && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
              <span className="truncate">
                O remetente solicitou confirmação de leitura (<code className="font-mono">{message.readReceiptTo}</code>).
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDismissedReceiptUid(message.uid)}
                  className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
                >
                  Ignorar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setDismissedReceiptUid(message.uid);
                    await onSendReadReceipt(message);
                  }}
                  className="rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                >
                  Enviar confirmação
                </button>
              </div>
            </div>
          )}

          {message.html && shouldBlockImages && /https?:\/\//i.test(message.html) && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span className="inline-flex items-center gap-1.5">
                <ImageOff className="h-3.5 w-3.5 shrink-0" />
                Imagens externas bloqueadas por privacidade e segurança.
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAllowImagesForUid(message.uid)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Mostrar neste e-mail
                </button>
                {senderEmail.includes("@") && (
                  <button
                    type="button"
                    disabled={busy}
                    title={`Sempre mostrar imagens de ${senderEmail}`}
                    onClick={async () => {
                      setAllowImagesForUid(message.uid);
                      await onTrustSender(senderEmail);
                    }}
                    className="max-w-full truncate rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                  >
                    Sempre mostrar de {senderEmail}
                  </button>
                )}
              </div>
            </div>
          )}

          {message.html ? (
            <iframe
              key={`${message.uid}-${shouldBlockImages ? "noimg" : "img"}`}
              title="Conteúdo do e-mail"
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              srcDoc={buildSafeHtmlDoc(message.html, shouldBlockImages)}
              className="w-full min-h-[480px] border-0 rounded-xl bg-white"
            />
          ) : (
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
              {message.text || "(Mensagem sem conteúdo)"}
            </pre>
          )}

          {message.attachments.length > 0 && (
            <div id="mhost-mail-attachments" className="pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Paperclip className="h-3.5 w-3.5 text-teal-600" />
                Anexos ({message.attachments.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {message.attachments.map((att) => (
                  <a
                    key={att.index}
                    href={`/api/mail/message?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}&folder=${encodeURIComponent(folder)}&uid=${message.uid}&download=${att.index}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-teal-600" />
                    <span className="max-w-[240px] truncate">{att.filename}</span>
                    <span className="text-[10px] text-slate-400">({Math.max(1, Math.round(att.size / 1024))} KB)</span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
