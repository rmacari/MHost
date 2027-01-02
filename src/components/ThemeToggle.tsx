"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { applyThemeMode, subscribeSystemTheme, type ThemeMode } from "@/lib/theme";

const NEXT_MODE: Record<ThemeMode, ThemeMode> = {
  auto: "light",
  light: "dark",
  dark: "auto",
};

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("auto");

  useEffect(() => {
    return subscribeSystemTheme((m) => setMode(m));
  }, []);

  function cycle() {
    const next = NEXT_MODE[mode];
    setMode(next);
    applyThemeMode(next);
  }

  const label = mode === "auto" ? "Auto" : mode === "light" ? "Diurno" : "Noturno";
  const title =
    mode === "auto"
      ? "Tema Automático (segue o sistema) — clique para Modo Diurno"
      : mode === "light"
        ? "Modo Diurno — clique para Modo Noturno"
        : "Modo Noturno — clique para Tema Automático";

  return (
    <button
      type="button"
      onClick={cycle}
      title={title}
      className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
    >
      {mode === "auto" ? (
        <Monitor className="h-3.5 w-3.5 text-teal-600" />
      ) : mode === "light" ? (
        <Sun className="h-3.5 w-3.5 text-amber-500" />
      ) : (
        <Moon className="h-3.5 w-3.5 text-indigo-400" />
      )}
      <span>{label}</span>
    </button>
  );
}
