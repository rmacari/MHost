"use client";

import { BookOpen, ExternalLink, Search } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/context";
import type { LocaleCode } from "@/i18n";
import { DOCS_EN } from "@/i18n/docs/en";
import { DOCS_ES } from "@/i18n/docs/es";
import { DOCS_PT_BR } from "@/i18n/docs/pt-BR";
import type { DocsBundle } from "@/i18n/docs/types";

const DOCS_BY_LOCALE: Record<LocaleCode, DocsBundle> = {
  "pt-BR": DOCS_PT_BR,
  en: DOCS_EN,
  es: DOCS_ES,
};

export function DocsView() {
  const { locale } = useI18n();
  const bundle = DOCS_BY_LOCALE[locale] ?? DOCS_PT_BR;
  const [tab, setTab] = useState("start");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const visibleCards = q
    ? bundle.sections.flatMap((s) =>
        s.cards
          .filter((c) => `${s.label} ${c.title} ${c.points.join(" ")}`.toLowerCase().includes(q))
          .map((c) => ({ ...c, group: s.label })),
      )
    : (bundle.sections.find((s) => s.id === tab)?.cards ?? []).map((c) => ({ ...c, group: "" }));

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-teal-600" />
              {bundle.title}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{bundle.subtitle}</p>
          </div>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={bundle.searchPlaceholder}
              className="rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs w-60"
            />
          </div>
        </div>

        {!q && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {bundle.sections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setTab(s.id)}
                className={`rounded-xl px-3.5 py-1.5 font-medium ${tab === s.id ? "bg-teal-600 text-white" : "bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleCards.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">{bundle.emptyResult(query)}</p>
          ) : (
            visibleCards.map((c) => (
              <div key={c.title} className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-sm text-teal-700">{c.title}</h3>
                  {c.group && <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] text-slate-600">{c.group}</span>}
                </div>
                <ul className="list-disc pl-4 space-y-1.5 text-slate-600 leading-relaxed">
                  {c.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
                {c.link && (
                  <a href={c.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-600 font-semibold hover:underline pt-1">
                    {c.link.label} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
