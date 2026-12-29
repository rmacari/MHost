"use client";

import {
  Archive,
  CheckCircle2,
  Filter,
  Forward,
  ImageOff,
  Languages,
  Mail,
  MailOpen,
  Paperclip,
  Reply,
  ShieldAlert,
  Star,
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
  extId?: string;
  folder: string;
  isSpamFolder: boolean;
  canGlobalBlock: boolean;
  isStarred: boolean;
  isVipSender: boolean;
  blockExternalImages: boolean;
  readReceiptPolicy: ReadReceiptPolicy;
  trustedImageSenders: string[];
  message: FullMailMessage | null;
  loading: boolean;
  busy: boolean;
  onAction: (action: string, extra?: { blockTarget?: string; purge?: boolean }) => Promise<void>;
  onToggleStar: () => Promise<void>;
  onToggleVip: (sender: string) => Promise<void>;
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

function stripHtmlForTranslate(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildSafeHtmlDoc(html: string, blockExternalImages: boolean) {
  const csp = blockExternalImages
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: cid:; font-src data:;">`
    : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data: cid:; font-src https: data:;">`;
  return `<!doctype html><html><head><meta charset="utf-8">${csp}<base target="_blank"><style>html,body{max-width:100%;overflow-x:auto;}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.6;color:#0f172a;margin:0;padding:18px 24px;word-wrap:break-word;background:#ffffff;}img{max-width:100%;height:auto;}table{max-width:100% !important;}a{color:#0d9488;}</style></head><body>${html}</body></html>`;
}

export function MailReaderPane({
  owner,
  domain,
  account,
  extId = "",
  folder,
  isSpamFolder,
  canGlobalBlock,
  isStarred,
  isVipSender,
  blockExternalImages,
  readReceiptPolicy,
  trustedImageSenders,
  message,
  loading,
  busy,
  onAction,
  onToggleStar,
  onToggleVip,
  onTrustSender,
  onSendReadReceipt,
  onCreateRule,
  onReply,
  onForward,
}: Props) {
  const [showSpamBox, setShowSpamBox] = useState(false);
  const [allowImagesForUid, setAllowImagesForUid] = useState<number | null>(null);
  const [dismissedReceiptUid, setDismissedReceiptUid] = useState<number | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translation, setTranslation] = useState<{
    subject: string;
    text: string;
    detectedLang: string;
    targetLang: string;
  } | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const autoSentReceipts = useRef<Set<number>>(new Set());

  useEffect(() => {
    setShowSpamBox(false);
    setAllowImagesForUid(null);
    setDismissedReceiptUid(null);
    setTranslation(null);
    setTranslateError(null);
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

  async function handleTranslate() {
    if (!message || translating) return;
    if (translation) {
      setTranslation(null);
      return;
    }
    setTranslating(true);
    setTranslateError(null);
    try {
      const plain = message.text?.trim() || stripHtmlForTranslate(message.html || "");
      const res = await fetch("/api/mail/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: message.subject, text: plain, targetLang: "pt" }),
      });
      const j = await res.json();
      if (j.ok) {
        setTranslation({
          subject: j.subject || message.subject,
          text: j.text || plain,
          detectedLang: j.detectedLang || "Auto",
          targetLang: j.targetLang || "Português",
        });
      } else {
        setTranslateError(j.error || "Não foi possível traduzir.");
      }
    } catch {
      setTranslateError("Erro de conexão ao traduzir.");
    } finally {
      setTranslating(false);
    }
  }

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
    <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden bg-white">
      {/* Toolbar em 1 linha única (sem quebrar Spam/Scam) */}
      <div className="bg-white border-b border-slate-200/80 px-3.5 py-2 flex items-center justify-between gap-2 text-xs whitespace-nowrap shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => onReply(message)}
            title="Responder"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 shrink-0"
          >
            <Reply className="h-3.5 w-3.5 text-teal-600" />
            <span>Responder</span>
          </button>
          <button
            type="button"
            onClick={() => onForward(message)}
            title="Encaminhar"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1.5 font-medium text-slate-700 shrink-0"
          >
            <Forward className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Encaminhar</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction("archive")}
            title="Arquivar"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1.5 font-medium text-slate-700 disabled:opacity-50 shrink-0"
          >
            <Archive className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Arquivar</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction("mark-unread")}
            title="Marcar como não lida"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1.5 font-medium text-slate-700 disabled:opacity-50 shrink-0"
          >
            <Mail className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Não lida</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction("delete")}
            title="Apagar (Delete)"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 px-2 py-1.5 font-medium text-slate-700 disabled:opacity-50 shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Apagar</span>
          </button>

          <span className="h-5 w-px bg-slate-200 mx-0.5 shrink-0" />

          <button
            type="button"
            disabled={translating}
            onClick={handleTranslate}
            title={translation ? "Voltar para o idioma original" : "Traduzir e-mail para Português"}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-semibold transition shrink-0 disabled:opacity-50 ${
              translation
                ? "border-teal-500/60 bg-teal-50 text-teal-700"
                : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
            }`}
          >
            <Languages className="h-3.5 w-3.5 text-teal-600" />
            <span>{translating ? "Traduzindo..." : translation ? "Original" : "Traduzir"}</span>
          </button>

          {message.fromAddress && (
            <button
              type="button"
              onClick={() => onCreateRule(message.fromAddress)}
              title="Criar filtro automático (Sieve) para este remetente"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1.5 font-medium text-slate-700 shrink-0"
            >
              <Filter className="h-3.5 w-3.5 text-teal-600" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isSpamFolder ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction("mark-ham")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />Não é Spam
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowSpamBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 px-3 py-1.5 font-semibold disabled:opacity-50"
            >
              <ShieldAlert className="h-3.5 w-3.5" />Spam / Scam
            </button>
          )}
        </div>
      </div>

      {/* Cabeçalho compacto fixo no topo (Edge-to-Edge) */}
      <div className="px-5 py-3.5 border-b border-slate-200/80 bg-white space-y-2.5 shrink-0">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 leading-snug break-words min-w-0">
            {translation ? translation.subject : message.subject}
          </h2>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={onToggleStar}
              title={isStarred ? "Remover mensagem dos favoritos" : "Adicionar mensagem aos favoritos"}
              className={`inline-flex items-center justify-center rounded-lg border px-2 py-1 cursor-pointer transition disabled:opacity-50 ${
                isStarred
                  ? "border-amber-300 bg-amber-50 text-amber-500"
                  : "border-slate-200 bg-white text-slate-400 hover:text-amber-500 hover:bg-amber-50/60"
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isStarred ? "fill-amber-400 text-amber-400" : ""}`} />
            </button>
            {message.attachments.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200/80 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
                <Paperclip className="h-3 w-3" />{message.attachments.length}
              </span>
            )}
            <span className="text-[11px] text-slate-400">
              {message.date ? new Date(message.date).toLocaleString("pt-BR") : ""}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-teal-50 border border-teal-200/80 text-teal-700 font-bold text-[11px] flex items-center justify-center shrink-0">
            {initials(message.fromName)}
          </div>
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-xs font-bold text-slate-900 truncate" title={message.fromName}>
              {message.fromName}
            </span>
            {senderEmail.includes("@") && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onToggleVip(senderEmail)}
                title={
                  isVipSender
                    ? "Remetente VIP ativo (clique para remover regra automática)"
                    : "Marcar remetente como VIP (favoritar todos os futuros e-mails automaticamente)"
                }
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold cursor-pointer transition shrink-0 disabled:opacity-50 ${
                  isVipSender
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-slate-50 text-slate-500 hover:border-amber-300 hover:text-amber-700"
                }`}
              >
                <Star className={`h-2.5 w-2.5 ${isVipSender ? "fill-amber-400 text-amber-400" : ""}`} />
                VIP
              </button>
            )}
            <span
              className="text-[11px] font-mono text-slate-500 truncate"
              title={`${message.fromAddress} → ${message.to.join(", ") || `${account}@${domain}`}`}
            >
              {message.fromAddress} → {message.to.join(", ") || `${account}@${domain}`}
            </span>
          </div>
        </div>

        {showSpamBox && !isSpamFolder && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 space-y-2 text-xs">
            <div className="space-y-0.5">
              <div className="font-bold text-rose-800 flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4" />Proteção Anti-Spam / Scam (Rspamd)
              </div>
              <p className="text-[11px] text-rose-700/80">
                Todas as opções treinam a IA do Rspamd (<code>learn_spam</code>):
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {canGlobalBlock && message.fromAddress && (
                <button
                  type="button"
                  disabled={busy}
                  title={`Treinar Rspamd, bloquear ${message.fromAddress} no global e apagar permanentemente`}
                  onClick={async () => {
                    setShowSpamBox(false);
                    await onAction("mark-spam", { blockTarget: message.fromAddress, purge: true });
                  }}
                  className="max-w-full truncate rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  Bloquear {message.fromAddress} + Apagar
                </button>
              )}
              {canGlobalBlock && senderDomain && (
                <button
                  type="button"
                  disabled={busy}
                  title={`Treinar Rspamd, bloquear domínio ${senderDomain} no global e apagar permanentemente`}
                  onClick={async () => {
                    setShowSpamBox(false);
                    await onAction("mark-spam", { blockTarget: senderDomain, purge: true });
                  }}
                  className="max-w-full truncate rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-rose-700 px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  Bloquear domínio {senderDomain} + Apagar
                </button>
              )}
              {!canGlobalBlock && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setShowSpamBox(false);
                    await onAction("mark-spam", { purge: true });
                  }}
                  className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  Spam + Treinar + Apagar
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setShowSpamBox(false);
                  await onAction("mark-spam");
                }}
                className="rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
              >
                Apenas mover p/ Spam
              </button>
            </div>
          </div>
        )}

        {translation && (
          <div className="rounded-xl bg-teal-50 border border-teal-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-teal-800">
            <span className="inline-flex items-center gap-1.5">
              <Languages className="h-3.5 w-3.5 shrink-0" />
              Traduzido automaticamente de <strong>{translation.detectedLang}</strong> para <strong>{translation.targetLang}</strong>.
            </span>
            <button
              type="button"
              onClick={() => setTranslation(null)}
              className="rounded-lg border border-teal-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
            >
              Ver original
            </button>
          </div>
        )}

        {translateError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-1.5 text-[11px] text-rose-700">
            {translateError}
          </div>
        )}

        {readReceiptPolicy === "ask" && message.readReceiptTo && dismissedReceiptUid !== message.uid && (
          <div className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-sky-900">
            <span className="truncate">
              O remetente solicitou confirmação de leitura (<code className="font-mono">{message.readReceiptTo}</code>).
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setDismissedReceiptUid(message.uid)}
                className="rounded-lg border border-sky-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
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
                className="rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-2 py-0.5 text-[11px] font-semibold disabled:opacity-50"
              >
                Enviar confirmação
              </button>
            </div>
          </div>
        )}

        {!translation && message.html && shouldBlockImages && /https?:\/\//i.test(message.html) && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900">
            <span className="inline-flex items-center gap-1.5">
              <ImageOff className="h-3.5 w-3.5 shrink-0" />
              Imagens externas bloqueadas por privacidade.
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAllowImagesForUid(message.uid)}
                className="rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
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
                  className="max-w-full truncate rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-2 py-0.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  Sempre mostrar de {senderEmail}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Corpo Edge-to-Edge ocupando 100% da altura restante (uma única barra de rolagem!) */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white">
        {translation ? (
          <div className="flex-1 overflow-y-auto px-6 py-5 bg-white">
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800 max-w-4xl">
              {translation.text || "(Sem texto traduzível)"}
            </pre>
          </div>
        ) : message.html ? (
          <iframe
            key={`${message.uid}-${shouldBlockImages ? "noimg" : "img"}`}
            title="Conteúdo do e-mail"
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            srcDoc={buildSafeHtmlDoc(message.html, shouldBlockImages)}
            className="flex-1 w-full h-full border-0 bg-white"
          />
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-5 bg-white">
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800 max-w-4xl">
              {message.text || "(Mensagem sem conteúdo)"}
            </pre>
          </div>
        )}
      </div>

      {/* Rodapé compacto de anexos (fixo embaixo quando houver anexos reais) */}
      {message.attachments.length > 0 && (
        <div className="px-5 py-2.5 border-t border-slate-200/80 bg-slate-50 flex flex-wrap items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold text-slate-600 inline-flex items-center gap-1 mr-1">
            <Paperclip className="h-3.5 w-3.5 text-teal-600" />
            Anexos ({message.attachments.length}):
          </span>
          {message.attachments.map((att) => (
            <a
              key={att.index}
              href={`/api/mail/message?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}${extId ? `&extId=${encodeURIComponent(extId)}` : ""}&folder=${encodeURIComponent(folder)}&uid=${message.uid}&download=${att.index}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700"
            >
              <Paperclip className="h-3 w-3 text-teal-600 shrink-0" />
              <span className="max-w-[220px] truncate">{att.filename}</span>
              <span className="text-[10px] text-slate-400">({Math.max(1, Math.round(att.size / 1024))} KB)</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
