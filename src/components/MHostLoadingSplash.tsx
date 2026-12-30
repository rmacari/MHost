"use client";

import { MHostLogoMark } from "@/components/MHostLogo";
import { useI18n } from "@/i18n/context";

const LABELS = {
  "pt-BR": { panel: "Carregando painel...", mail: "Carregando MHost Mail..." },
  en: { panel: "Loading panel...", mail: "Loading MHost Mail..." },
  es: { panel: "Cargando panel...", mail: "Cargando MHost Mail..." },
} as const;

export function MHostLoadingSplash({ variant = "panel" }: { variant?: "panel" | "mail" }) {
  const { locale } = useI18n();
  const text = (LABELS[locale] ?? LABELS["pt-BR"])[variant];

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center gap-4 px-6 select-none">
      <style>{`
        @keyframes mhost-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.04); } }
        @keyframes mhost-slide { 0% { transform: translateX(-110%); } 100% { transform: translateX(250%); } }
      `}</style>
      <div
        className="w-[72px] h-[72px] rounded-[20px] bg-white border border-slate-200/80 shadow-lg flex items-center justify-center"
        style={{ animation: "mhost-breathe 2.2s ease-in-out infinite", boxShadow: "0 12px 32px rgba(13, 148, 136, 0.16)" }}
      >
        <MHostLogoMark size={42} />
      </div>
      <div className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-slate-900">
        <span>MHost</span>
        {variant === "mail" && (
          <span className="text-[11px] font-bold text-teal-600 bg-teal-500/10 px-2 py-0.5 rounded-full">
            Mail
          </span>
        )}
      </div>
      <div className="w-42 h-1 rounded-full bg-slate-200 overflow-hidden">
        <div
          className="w-[45%] h-full rounded-full"
          style={{
            background: "linear-gradient(90deg, #0d9488, #5eead4)",
            animation: "mhost-slide 1.3s ease-in-out infinite",
          }}
        />
      </div>
      <p className="text-xs font-medium text-slate-500">{text}</p>
    </div>
  );
}
