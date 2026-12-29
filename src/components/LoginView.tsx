"use client";

import { Globe, Lock } from "lucide-react";
import { useState } from "react";
import { SUPPORTED_LOCALES } from "@/i18n";
import { useI18n } from "@/i18n/context";
import { MHostFooter } from "./MHostFooter";
import { MHostLogoMark } from "./MHostLogo";
import { ThemeToggle } from "./ThemeToggle";

interface Props {
  onSuccess: () => void;
}

export function LoginView({ onSuccess }: Props) {
  const { locale, setLocale, t } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (res.ok) {
        onSuccess();
      } else {
        const data = await res.json();
        setError(data.error || "Falha ao entrar.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-4 relative gap-6">
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <div className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-2 py-1 text-xs">
          <Globe className="h-3.5 w-3.5 text-slate-500" />
          {SUPPORTED_LOCALES.map((loc) => (
            <button
              key={loc.code}
              type="button"
              onClick={() => setLocale(loc.code)}
              className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                locale === loc.code ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {loc.shortLabel}
            </button>
          ))}
        </div>
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/80 shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-slate-900/5 border border-slate-200/80 flex items-center justify-center shadow-2xs">
            <MHostLogoMark size={32} />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">MHost</h1>
            <p className="text-sm text-slate-500">
              {t("login.subtitle")}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t("login.username")}
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={t("login.username")}
              required
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t("login.password")}
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoFocus
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-medium py-2.5 px-4 text-sm transition-colors disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {loading ? t("login.signingIn") : t("login.submit")}
          </button>
        </form>
      </div>
      <div className="w-full max-w-md">
        <MHostFooter />
      </div>
    </div>
  );
}
