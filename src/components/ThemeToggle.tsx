"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const sync = () => setDark(document.documentElement.classList.contains("dark"));
    sync();
    window.addEventListener("mhost-theme-change", sync);
    return () => window.removeEventListener("mhost-theme-change", sync);
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("mhost-theme", next ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new Event("mhost-theme-change"));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={dark ? "Mudar para Modo Diurno" : "Mudar para Modo Noturno"}
      className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
    >
      {dark ? (
        <>
          <Sun className="h-4 w-4 text-amber-400" />
          <span>Diurno</span>
        </>
      ) : (
        <>
          <Moon className="h-4 w-4 text-indigo-500" />
          <span>Noturno</span>
        </>
      )}
    </button>
  );
}
