"use client";

import { Save, Settings, ShieldCheck, X } from "lucide-react";
import { useState } from "react";

export interface MailboxPrefs {
  displayName: string;
  signature: string;
  blockExternalImages: boolean;
  autoMarkRead: boolean;
  trustedImageSenders: string[];
}

interface Props {
  email: string;
  initial: MailboxPrefs;
  busy: boolean;
  onSave: (prefs: MailboxPrefs) => Promise<void>;
  onClose: () => void;
}

export function MailSettingsModal({ email, initial, busy, onSave, onClose }: Props) {
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [signature, setSignature] = useState(initial.signature);
  const [blockExternalImages, setBlockExternalImages] = useState(initial.blockExternalImages);
  const [autoMarkRead, setAutoMarkRead] = useState(initial.autoMarkRead);
  const [trustedImageSenders, setTrustedImageSenders] = useState<string[]>(initial.trustedImageSenders || []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onSave({ displayName, signature, blockExternalImages, autoMarkRead, trustedImageSenders });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Configurações do MHost Mail</h3>
              <p className="text-[11px] font-mono text-slate-500">{email}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">Nome de exibição (Remetente)</span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Ex: Ricardo Macari"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-teal-500"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">Assinatura automática</span>
            <textarea
              rows={4}
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              placeholder={"Atenciosamente,\nRicardo Macari\nmacari.com.br"}
              className="w-full rounded-xl border border-slate-200 p-3 font-sans text-xs outline-none focus:border-teal-500"
            />
          </label>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
            <div className="font-semibold text-slate-800 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-teal-600" />Privacidade &amp; Comportamento
            </div>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={blockExternalImages}
                onChange={(e) => setBlockExternalImages(e.target.checked)}
                className="mt-0.5 accent-teal-600"
              />
              <span>
                <strong className="text-slate-800">Bloquear imagens externas por padrão</strong>
                <span className="block text-[11px] text-slate-500">
                  Protege contra pixels de rastreamento em spam/scam. Você pode liberar as imagens individualmente em cada e-mail.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoMarkRead}
                onChange={(e) => setAutoMarkRead(e.target.checked)}
                className="mt-0.5 accent-teal-600"
              />
              <span>
                <strong className="text-slate-800">Marcar como lido automaticamente ao abrir</strong>
                <span className="block text-[11px] text-slate-500">
                  Desmarque se preferir marcar e-mails como lidos manualmente.
                </span>
              </span>
            </label>

            {trustedImageSenders.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-700">
                  Remetentes confiáveis para imagens ({trustedImageSenders.length})
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {trustedImageSenders.map((sender) => (
                    <span
                      key={sender}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-mono text-slate-700"
                    >
                      {sender}
                      <button
                        type="button"
                        title="Remover remetente confiável"
                        onClick={() => setTrustedImageSenders((prev) => prev.filter((s) => s !== sender))}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50">
            <Save className="h-3.5 w-3.5" />{busy ? "Salvando..." : "Salvar configurações"}
          </button>
        </div>
      </form>
    </div>
  );
}
