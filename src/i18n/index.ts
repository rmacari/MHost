import en from "./locales/en.json";
import es from "./locales/es.json";
import ptBR from "./locales/pt-BR.json";

export type LocaleCode = "pt-BR" | "en" | "es";

export interface LocaleMeta {
  code: LocaleCode;
  label: string;
  shortLabel: string;
}

export const SUPPORTED_LOCALES: LocaleMeta[] = [
  { code: "pt-BR", label: "Português (Brasil)", shortLabel: "PT-BR" },
  { code: "en", label: "English", shortLabel: "EN" },
  { code: "es", label: "Español", shortLabel: "ES" },
];

export const DEFAULT_LOCALE: LocaleCode = "pt-BR";

const DICTS: Record<LocaleCode, Record<string, unknown>> = {
  "pt-BR": ptBR,
  en,
  es,
};

export function normalizeLocale(raw?: string | null): LocaleCode {
  if (!raw) return DEFAULT_LOCALE;
  const v = raw.trim().toLowerCase();
  if (v === "en" || v.startsWith("en-")) return "en";
  if (v === "es" || v.startsWith("es-")) return "es";
  return "pt-BR";
}

function getNested(obj: Record<string, unknown>, path: string): string | undefined {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const p of parts) {
    if (!cur || typeof cur !== "object" || !(p in (cur as Record<string, unknown>))) return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return typeof cur === "string" ? cur : undefined;
}

export function translate(locale: LocaleCode, key: string, fallback?: string): string {
  return getNested(DICTS[locale], key) ?? getNested(DICTS[DEFAULT_LOCALE], key) ?? fallback ?? key;
}
