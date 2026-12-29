"use client";

import {
  Archive,
  Bug,
  CheckCircle2,
  Filter,
  Forward,
  ImageOff,
  Languages,
  Mail,
  MailOpen,
  Paperclip,
  Printer,
  Reply,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  X,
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
  onAction: (action: string, extra?: { blockTarget?: string; allowTarget?: string; purge?: boolean }) => Promise<void>;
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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildSafeHtmlDoc(html: string, blockExternalImages: boolean) {
  const csp = blockExternalImages
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: cid:; font-src data:;">`
    : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data: cid:; font-src https: data:;">`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="only light">${csp}<base target="_blank"><style>:root,html,body{color-scheme:only light !important;max-width:100%;overflow-x:auto;background:#ffffff;color:#0f172a;}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.6;margin:0;padding:18px 24px;word-wrap:break-word;}img{max-width:100%;height:auto;}table{max-width:100% !important;}a{color:#0d9488;}</style></head><body>${html}</body></html>`;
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
  const [expandedAttUid, setExpandedAttUid] = useState<number | null>(null);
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
  const [inspecting, setInspecting] = useState(false);
  const [inspection, setInspection] = useState<{
    locale?: "pt-BR" | "en" | "es";
    verdict: "safe" | "warning" | "danger";
    riskScore: number;
    impersonatedBrand?: string;
    hint?: string;
    fromEmail: string;
    fromDomain: string;
    returnPath: string;
    returnPathMatches: boolean;
    replyTo: string;
    spf: string;
    dkim: string;
    dmarc: string;
    rspamdScore?: number | null;
    rspamdSymbols?: string[];
    domainAgeDays?: number | null;
    dnsblHits?: string[];
    alerts: string[];
    links: Array<{ domain: string; status: "official" | "external" | "suspicious"; reason: string }>;
  } | null>(null);
  const autoSentReceipts = useRef<Set<number>>(new Set());

  useEffect(() => {
    setShowSpamBox(false);
    setAllowImagesForUid(null);
    setDismissedReceiptUid(null);
    setTranslation(null);
    setTranslateError(null);
    setInspection(null);
  }, [message?.uid]);

  async function runInspectFetch() {
    if (!message) return;
    setInspecting(true);
    try {
      const uiLocale =
        (typeof window !== "undefined" && (localStorage.getItem("mhost_locale") || localStorage.getItem("mhost-locale") || document.documentElement.lang)) ||
        "pt-BR";
      const qs = `owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}${extId ? `&extId=${encodeURIComponent(extId)}` : ""}&folder=${encodeURIComponent(folder)}&uid=${message.uid}&locale=${encodeURIComponent(uiLocale)}`;
      const res = await fetch(`/api/mail/inspect?${qs}`, { cache: "no-store" });
      const j = await res.json();
      if (j.ok) setInspection(j);
    } finally {
      setInspecting(false);
    }
  }

  async function handleInspect() {
    if (!message || inspecting) return;
    if (inspection) {
      setInspection(null);
      return;
    }
    await runInspectFetch();
  }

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

  function handlePrint() {
    if (!message || typeof document === "undefined") return;
    const subj = translation ? translation.subject : message.subject;
    const fromLabel =
      message.fromName && message.fromName !== message.fromAddress
        ? `${message.fromName} <${message.fromAddress}>`
        : message.fromAddress || message.fromName;
    const toLabel = message.to.join(", ") || `${account}@${domain}`;
    const ccLabel = message.cc.join(", ");
    const dateLabel = message.date ? new Date(message.date).toLocaleString("pt-BR") : "";
    const csp = shouldBlockImages
      ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: cid:; font-src data:;">`
      : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data: cid:; font-src https: data:;">`;
    const bodyHtml = translation
      ? `<pre style="white-space:pre-wrap;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;line-height:1.6;">${escapeHtml(translation.text || "")}</pre>`
      : message.html
        ? message.html
        : `<pre style="white-space:pre-wrap;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;line-height:1.6;">${escapeHtml(message.text || "")}</pre>`;
    const attsHtml =
      message.attachments.length > 0
        ? `<div class="p-atts"><b>Anexos (${message.attachments.length}):</b> ${message.attachments
            .map((a) => `${escapeHtml(a.filename)} (${Math.max(1, Math.round(a.size / 1024))} KB)`)
            .join(" · ")}</div>`
        : "";
    const docHtml = `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="only light">${csp}<title>${escapeHtml(subj)}</title><style>@page{margin:16mm;}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;background:#fff;margin:0;padding:0;font-size:13px;line-height:1.6;}.p-head{border-bottom:1px solid #cbd5e1;padding-bottom:12px;margin-bottom:16px;}.p-subj{font-size:18px;font-weight:700;margin:0 0 8px 0;color:#0f172a;}.p-meta{font-size:12px;color:#334155;line-height:1.5;}.p-meta b{color:#0f172a;}.p-body img{max-width:100%;height:auto;}.p-body table{max-width:100% !important;}.p-atts{margin-top:18px;padding-top:10px;border-top:1px dashed #cbd5e1;font-size:11px;color:#475569;}</style></head><body><div class="p-head"><h1 class="p-subj">${escapeHtml(subj)}</h1><div class="p-meta"><div><b>De:</b> ${escapeHtml(fromLabel)}</div><div><b>Para:</b> ${escapeHtml(toLabel)}</div>${ccLabel ? `<div><b>Cc:</b> ${escapeHtml(ccLabel)}</div>` : ""}${dateLabel ? `<div><b>Data:</b> ${escapeHtml(dateLabel)}</div>` : ""}</div></div><div class="p-body">${bodyHtml}</div>${attsHtml}</body></html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    document.body.appendChild(iframe);

    const cleanup = () => {
      try {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      } catch { /* ignore */ }
    };

    iframe.onload = () => {
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          setTimeout(cleanup, 1500);
        }
      }, 150);
    };
    iframe.srcdoc = docHtml;
  }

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
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 p-1.5 font-medium text-slate-700 disabled:opacity-50 shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <span className="h-5 w-px bg-slate-200 mx-0.5 shrink-0" />

          <button
            type="button"
            disabled={translating}
            onClick={handleTranslate}
            title={translation ? "Voltar para o idioma original" : "Traduzir e-mail para Português"}
            className={`inline-flex items-center justify-center rounded-xl border p-1.5 font-semibold transition shrink-0 disabled:opacity-50 ${
              translation
                ? "border-teal-500/60 bg-teal-50 text-teal-700"
                : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
            }`}
          >
            <Languages className={`h-3.5 w-3.5 text-teal-600 ${translating ? "animate-pulse" : ""}`} />
          </button>

          {message.fromAddress && (
            <button
              type="button"
              onClick={() => onCreateRule(message.fromAddress)}
              title="Criar filtro automático para este remetente"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50 p-1.5 font-medium text-slate-700 shrink-0"
            >
              <Filter className="h-3.5 w-3.5 text-teal-600" />
            </button>
          )}

          <button
            type="button"
            onClick={handlePrint}
            title="Imprimir / Salvar em PDF"
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50 p-1.5 font-medium text-slate-700 shrink-0"
          >
            <Printer className="h-3.5 w-3.5 text-teal-600" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={inspecting}
            onClick={handleInspect}
            title="Verificar e-mail contra golpes, phishing, extorsão e falsificação"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-semibold whitespace-nowrap transition shrink-0 disabled:opacity-50 ${
              inspection?.verdict === "danger"
                ? "border-rose-300 bg-rose-50 text-rose-600"
                : inspection?.verdict === "warning"
                  ? "border-amber-300 bg-amber-50 text-amber-600"
                  : inspection?.verdict === "safe"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-600"
                    : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
            }`}
          >
            {inspection?.verdict === "danger" || inspection?.verdict === "warning" ? (
              <ShieldAlert className="h-3.5 w-3.5" />
            ) : inspection?.verdict === "safe" ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <Bug className={`h-3.5 w-3.5 text-rose-500 ${inspecting ? "animate-pulse" : ""}`} />
            )}
            <span>{inspecting ? "Verificando..." : "Verificar"}</span>
          </button>

          {isSpamFolder ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction("mark-ham")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-semibold whitespace-nowrap disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />Não é Spam
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowSpamBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 px-3 py-1.5 font-semibold whitespace-nowrap disabled:opacity-50"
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

        {inspection && (() => {
          const L = inspection.locale || "pt-BR";
          const tr =
            L === "en"
              ? {
                  safe: "Low Risk — Signature Valid",
                  warn: "Attention — Moderate Risk",
                  danger: "High Risk — Likely Phishing / Fraud",
                  risk: "Risk",
                  rspamd: "Rspamd Score",
                  age: "Domain Age",
                  dnsbl: "DNSBL / Blocklist",
                  clean: "Clean",
                  listed: "Listed",
                  unavail: "N/A",
                  days: "days",
                  recent: "New",
                  blockDom: `Block domain ${senderDomain} + Delete`,
                }
              : L === "es"
                ? {
                    safe: "Bajo Riesgo — Firma Válida",
                    warn: "Atención — Riesgo Moderado",
                    danger: "Alto Riesgo — Probable Estafa / Phishing",
                    risk: "Riesgo",
                    rspamd: "Puntuación Rspamd",
                    age: "Antigüedad",
                    dnsbl: "DNSBL / Lista negra",
                    clean: "Limpio",
                    listed: "Listado",
                    unavail: "N/D",
                    days: "días",
                    recent: "Reciente",
                    blockDom: `Bloquear dominio ${senderDomain} + Eliminar`,
                  }
                : {
                    safe: "Baixo Risco — Assinatura Válida",
                    warn: "Atenção — Risco Moderado",
                    danger: "Alto Risco — Provável Golpe / Fraude",
                    risk: "Risco",
                    rspamd: "Score Rspamd",
                    age: "Idade do domínio",
                    dnsbl: "DNSBL / Blacklist",
                    clean: "Limpo",
                    listed: "Listado",
                    unavail: "Indisp.",
                    days: "dias",
                    recent: "Recente",
                    blockDom: `Bloquear domínio ${senderDomain} + Apagar`,
                  };
          const scorePct = Math.min(100, Math.max(0, Number(inspection.riskScore ?? 0)));
          const barColor = scorePct >= 60 ? "bg-rose-500" : scorePct >= 25 ? "bg-amber-500" : "bg-emerald-500";
          const authOk = inspection.spf === "pass" && inspection.dkim === "pass" && inspection.dmarc === "pass";
          const authFail = inspection.spf === "fail" || inspection.dkim === "fail" || inspection.dmarc === "fail";
          return (
            <div
              className={`rounded-xl border bg-slate-50 p-3 space-y-2.5 text-xs ${
                inspection.verdict === "danger"
                  ? "border-rose-300"
                  : inspection.verdict === "warning"
                    ? "border-amber-300"
                    : "border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                    inspection.verdict === "safe"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : inspection.verdict === "warning"
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-rose-50 border-rose-200 text-rose-700"
                  }`}
                >
                  {inspection.verdict === "danger" ? <ShieldAlert className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                  {inspection.verdict === "safe" ? tr.safe : inspection.verdict === "warning" ? tr.warn : tr.danger}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-500 font-mono">{tr.risk}:</span>
                  <div className="w-20 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${scorePct}%` }} />
                  </div>
                  <strong className={`text-[11px] font-mono ${scorePct >= 60 ? "text-rose-600" : scorePct >= 25 ? "text-amber-600" : "text-emerald-600"}`}>
                    {scorePct}/100
                  </strong>
                  <button
                    type="button"
                    onClick={() => setInspection(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                    title="Fechar verificação"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 text-[11px]">
                <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[10px] uppercase font-semibold text-slate-400">SPF · DKIM · DMARC</div>
                  <div className={`font-bold font-mono uppercase ${authFail ? "text-rose-600" : authOk ? "text-emerald-600" : "text-amber-600"}`}>
                    {inspection.spf} · {inspection.dkim} · {inspection.dmarc}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[10px] uppercase font-semibold text-slate-400">{tr.rspamd}</div>
                  <div className={`font-bold font-mono truncate ${inspection.rspamdScore != null && inspection.rspamdScore >= 6 ? "text-rose-600" : "text-slate-700"}`}>
                    {inspection.rspamdScore != null ? `${inspection.rspamdScore.toFixed(1)}${inspection.rspamdSymbols?.length ? ` · ${inspection.rspamdSymbols[0]}` : ""}` : tr.unavail}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[10px] uppercase font-semibold text-slate-400">{tr.age}</div>
                  <div className={`font-bold font-mono ${inspection.domainAgeDays != null && inspection.domainAgeDays < 90 ? "text-rose-600" : "text-slate-700"}`}>
                    {inspection.domainAgeDays != null
                      ? `${inspection.domainAgeDays} ${tr.days}${inspection.domainAgeDays < 90 ? ` (${tr.recent})` : ""}`
                      : tr.unavail}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[10px] uppercase font-semibold text-slate-400">{tr.dnsbl}</div>
                  <div className={`font-bold font-mono ${inspection.dnsblHits?.length ? "text-rose-600" : "text-emerald-600"}`}>
                    {inspection.dnsblHits?.length ? `${tr.listed} (${inspection.dnsblHits.length})` : tr.clean}
                  </div>
                </div>
              </div>

              {inspection.alerts.length > 0 && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1.5 space-y-1 text-[11px] text-rose-700">
                  {inspection.alerts.map((al, i) => (
                    <div key={i}>⚠ {al}</div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 font-mono">
                {inspection.returnPath && (
                  <span>
                    Return-Path: <strong className="text-slate-800">{inspection.returnPath}</strong>
                  </span>
                )}
                {inspection.replyTo && (
                  <span>
                    Reply-To: <strong className="text-slate-800">{inspection.replyTo}</strong>
                  </span>
                )}
              </div>

              {inspection.links.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200/70">
                  <span className="text-[10px] font-semibold text-slate-400 self-center mr-1">Links:</span>
                  {inspection.links.map((l) => (
                    <span
                      key={l.domain}
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                        l.status === "official"
                          ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                          : l.status === "suspicious"
                            ? "bg-rose-50 border-rose-200 text-rose-700"
                            : "bg-white border-slate-200 text-slate-600"
                      }`}
                    >
                      {l.domain} ({l.reason})
                    </span>
                  ))}
                </div>
              )}

              {(inspection.hint || !isSpamFolder) && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                  <span className="text-[11px] text-slate-500">{inspection.hint}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!extId && !isSpamFolder && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await onAction("learn-ham");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {L === "en" ? "Mark as Legitimate" : "Marcar como Legítimo"}
                        </button>
                        {canGlobalBlock && message.fromAddress && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              await onAction("learn-ham", { allowTarget: message.fromAddress });
                              await runInspectFetch();
                            }}
                            title={`Liberar ${message.fromAddress} na Whitelist global`}
                            className="rounded-lg border border-emerald-200 bg-white hover:bg-emerald-50 text-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                          >
                            + Whitelist
                          </button>
                        )}
                      </>
                    )}
                    {inspection.verdict === "danger" && canGlobalBlock && senderDomain && !isSpamFolder && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setInspection(null);
                          await onAction("mark-spam", { blockTarget: senderDomain, purge: true });
                        }}
                        className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                      >
                        {tr.blockDom}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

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
            style={{ colorScheme: "light" }}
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

      {/* Rodapé compacto de anexos (1 linha por padrão; expansível quando > 3) */}
      {message.attachments.length > 0 && (() => {
        const hasMore = message.attachments.length > 3;
        const expanded = expandedAttUid === message.uid;
        const shown = expanded || !hasMore ? message.attachments : message.attachments.slice(0, 3);
        return (
          <div className="px-4 py-2 border-t border-slate-200/80 bg-slate-50 shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
                <span className="text-[11px] font-bold text-slate-600 inline-flex items-center gap-1 shrink-0 mr-1">
                  <Paperclip className="h-3.5 w-3.5 text-teal-600" />
                  Anexos ({message.attachments.length}):
                </span>
                {!expanded &&
                  shown.map((att) => (
                    <a
                      key={att.index}
                      href={`/api/mail/message?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}${extId ? `&extId=${encodeURIComponent(extId)}` : ""}&folder=${encodeURIComponent(folder)}&uid=${message.uid}&download=${att.index}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 shrink-0"
                    >
                      <Paperclip className="h-3 w-3 text-teal-600 shrink-0" />
                      <span className="max-w-[160px] truncate">{att.filename}</span>
                      <span className="text-[10px] text-slate-400">({Math.max(1, Math.round(att.size / 1024))} KB)</span>
                    </a>
                  ))}
              </div>
              {hasMore && (
                <button
                  type="button"
                  onClick={() => setExpandedAttUid(expanded ? null : message.uid)}
                  className="shrink-0 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 px-2.5 py-1 text-[11px] font-semibold text-teal-700"
                >
                  {expanded ? "Recolher ▴" : `Ver todos (${message.attachments.length}) ▾`}
                </button>
              )}
            </div>
            {expanded && (
              <div className="flex flex-wrap items-center gap-1.5 max-h-36 overflow-y-auto pt-1.5 border-t border-slate-200/70">
                {message.attachments.map((att) => (
                  <a
                    key={att.index}
                    href={`/api/mail/message?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}${extId ? `&extId=${encodeURIComponent(extId)}` : ""}&folder=${encodeURIComponent(folder)}&uid=${message.uid}&download=${att.index}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                  >
                    <Paperclip className="h-3 w-3 text-teal-600 shrink-0" />
                    <span className="max-w-[200px] truncate">{att.filename}</span>
                    <span className="text-[10px] text-slate-400">({Math.max(1, Math.round(att.size / 1024))} KB)</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
