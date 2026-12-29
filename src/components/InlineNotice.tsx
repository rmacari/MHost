"use client";

import { X } from "lucide-react";

export function InlineNotice({
  message,
  onClose,
  mono = false,
  className = "",
}: {
  message: string | null | undefined;
  onClose: () => void;
  mono?: boolean;
  className?: string;
}) {
  if (!message) return null;
  return (
    <div
      className={`flex items-start justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 ${mono ? "font-mono whitespace-pre-wrap" : ""} ${className}`}
    >
      <span className="flex-1 min-w-0 break-words">{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Fechar aviso"
        className="shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
