"use client";

import { AlertTriangle, HelpCircle, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "teal" | "dark";
}

export interface PromptOptions {
  title: string;
  message?: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: "text" | "password";
  confirmLabel?: string;
  cancelLabel?: string;
}

interface DialogContextValue {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  prompt: (opts: PromptOptions) => Promise<string | null>;
}

const DialogContext = createContext<DialogContextValue>({
  confirm: async () => false,
  prompt: async () => null,
});

type ActiveDialog =
  | { kind: "confirm"; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: "prompt"; opts: PromptOptions; resolve: (v: string | null) => void };

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<ActiveDialog | null>(null);
  const [inputVal, setInputVal] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setActive({ kind: "confirm", opts, resolve });
    });
  }, []);

  const prompt = useCallback((opts: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      setInputVal(opts.defaultValue ?? "");
      setActive({ kind: "prompt", opts, resolve });
    });
  }, []);

  const closeCancel = useCallback(() => {
    if (!active) return;
    if (active.kind === "confirm") active.resolve(false);
    else active.resolve(null);
    setActive(null);
  }, [active]);

  const submitOk = useCallback(() => {
    if (!active) return;
    if (active.kind === "confirm") {
      active.resolve(true);
    } else {
      const val = inputVal.trim();
      active.resolve(val ? val : null);
    }
    setActive(null);
  }, [active, inputVal]);

  useEffect(() => {
    if (!active) return;
    if (active.kind === "prompt") {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, closeCancel]);

  return (
    <DialogContext.Provider value={{ confirm, prompt }}>
      {children}
      {active && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={closeCancel}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                    active.kind === "confirm" && active.opts.tone === "danger"
                      ? "bg-rose-50 text-rose-600"
                      : "bg-teal-50 text-teal-600"
                  }`}
                >
                  {active.kind === "confirm" && active.opts.tone === "danger" ? (
                    <AlertTriangle className="h-5 w-5" />
                  ) : (
                    <HelpCircle className="h-5 w-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">{active.opts.title}</h3>
                  {active.opts.message && (
                    <p className="text-xs text-slate-600 leading-relaxed mt-1">{active.opts.message}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={closeCancel}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {active.kind === "prompt" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitOk();
                }}
                className="space-y-4"
              >
                <input
                  ref={inputRef}
                  type={active.opts.inputType || "text"}
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                  placeholder={active.opts.placeholder || ""}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono outline-none focus:border-teal-600"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeCancel}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {active.opts.cancelLabel || "Cancelar"}
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold"
                  >
                    {active.opts.confirmLabel || "Confirmar"}
                  </button>
                </div>
              </form>
            )}

            {active.kind === "confirm" && (
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeCancel}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {active.opts.cancelLabel || "Cancelar"}
                </button>
                <button
                  type="button"
                  onClick={submitOk}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold text-white ${
                    active.opts.tone === "danger"
                      ? "bg-rose-600 hover:bg-rose-700"
                      : active.opts.tone === "dark"
                        ? "bg-slate-900 hover:bg-slate-800"
                        : "bg-teal-600 hover:bg-teal-700"
                  }`}
                >
                  {active.opts.confirmLabel || "Confirmar"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </DialogContext.Provider>
  );
}

export function useDialog() {
  return useContext(DialogContext);
}
