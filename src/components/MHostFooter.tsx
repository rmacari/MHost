"use client";

import pkg from "../../package.json";
import { useI18n } from "@/i18n/context";

export function MHostFooter() {
  const { t } = useI18n();
  return (
    <footer className="shrink-0 bg-white border-t border-slate-200/80 px-5 md:px-8 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="rounded-full bg-teal-50 border border-teal-200/80 text-teal-700 px-2.5 py-0.5 font-mono text-[11px] font-semibold">
          MHost v{pkg.version}
        </span>
        <span>
          {t("footer.developedBy")}{" "}
          <a
            href="https://macari.com.br"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-teal-600 hover:underline"
          >
            Ricardo Macari
          </a>
        </span>
      </div>
      <div>
        {t("footer.forkBased")}{" "}
        <a
          href="https://github.com/hestiacp/hestiacp"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-teal-600 hover:underline"
        >
          HestiaCP (GitHub)
        </a>{" "}
        · GPLv3
      </div>
    </footer>
  );
}
