"use client";

import { Send, X } from "lucide-react";
import { useState } from "react";

interface SendAccountOption {
  id: string;
  email: string;
  label: string;
}

interface Props {
  fromEmail: string;
  sendAccounts?: SendAccountOption[];
  defaultExtId?: string;
  initialTo?: string;
  initialSubject?: string;
  initialBody?: string;
  inReplyTo?: string;
  busy: boolean;
  onSend: (payload: { to: string; cc: string; subject: string; text: string; inReplyTo?: string; extId?: string }) => Promise<void>;
  onClose: () => void;
}

export function MailComposeModal({
  fromEmail,
  sendAccounts = [],
  defaultExtId = "",
  initialTo = "",
  initialSubject = "",
  initialBody = "",
  inReplyTo,
  busy,
  onSend,
  onClose,
}: Props) {
  const [selectedExtId, setSelectedExtId] = useState(defaultExtId);
  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState(initialSubject);
  const [text, setText] = useState(initialBody);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!to.trim()) return;
    await onSend({
      to: to.trim(),
      cc: cc.trim(),
      subject: subject.trim(),
      text,
      inReplyTo,
      extId: selectedExtId || undefined,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Nova mensagem</h3>
            <p className="text-[11px] font-mono text-slate-500">De: {fromEmail}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          {sendAccounts.length > 1 && (
            <label className="flex items-center gap-2.5 rounded-xl border border-teal-200/80 bg-teal-50/50 px-3 py-2">
              <span className="font-bold text-teal-700 shrink-0">De:</span>
              <select
                value={selectedExtId}
                onChange={(e) => setSelectedExtId(e.target.value)}
                className="flex-1 bg-transparent font-mono text-xs font-semibold text-slate-900 outline-none"
              >
                {sendAccounts.map((acc) => (
                  <option key={acc.id || "primary"} value={acc.id}>
                    {acc.email} ({acc.label})
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-500 font-medium">Para *</span>
              <input
                type="email"
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="destinatario@dominio.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono outline-none focus:border-teal-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 font-medium">Cc (opcional)</span>
              <input
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                placeholder="copia@dominio.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono outline-none focus:border-teal-500"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-slate-500 font-medium">Assunto</span>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Assunto do e-mail"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-teal-500"
            />
          </label>

          <textarea
            rows={11}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Escreva sua mensagem..."
            className="w-full rounded-xl border border-slate-200 p-3 text-sm leading-relaxed outline-none focus:border-teal-500"
          />
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !to.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {busy ? "Enviando..." : "Enviar e-mail"}
          </button>
        </div>
      </form>
    </div>
  );
}
