"use client";

import { ArrowDownRight, ArrowUpDown, ArrowUpRight, Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/context";
import type { HostingPackage } from "@/lib/panel/types";

interface Props {
  open: boolean;
  username: string;
  domainLabel?: string;
  domainCount?: number;
  currentPlan: string;
  packages: HostingPackage[];
  busy: boolean;
  onClose: () => void;
  onApply: (packageName: string) => Promise<void>;
}

const I18N = {
  "pt-BR": {
    title: "Alterar Plano (Up / Downgrade)",
    account: "Conta",
    current: "Atual",
    upgrade: "Upgrade",
    downgrade: "Downgrade",
    disk: "disco",
    domains: "dom.",
    dbs: "bancos",
    unlimited: "Ilimitado",
    noticeSingle: "As novas cotas entram em vigor imediatamente sem interromper sites ou e-mails.",
    noticeMulti: (u: string, n: number) => `O plano é aplicado à conta ${u} e suas novas cotas passam a valer para todos os ${n} domínios dela.`,
    cancel: "Cancelar",
    apply: (p: string) => `Aplicar plano ${p}`,
    applying: "Aplicando...",
    noPlans: "Nenhum plano disponível.",
  },
  en: {
    title: "Change Plan (Up / Downgrade)",
    account: "Account",
    current: "Current",
    upgrade: "Upgrade",
    downgrade: "Downgrade",
    disk: "disk",
    domains: "domains",
    dbs: "DBs",
    unlimited: "Unlimited",
    noticeSingle: "New quotas apply immediately without interrupting websites or email.",
    noticeMulti: (u: string, n: number) => `The plan applies to account ${u} and its new quotas cover all ${n} domains under it.`,
    cancel: "Cancel",
    apply: (p: string) => `Apply plan ${p}`,
    applying: "Applying...",
    noPlans: "No plans available.",
  },
  es: {
    title: "Cambiar Plan (Up / Downgrade)",
    account: "Cuenta",
    current: "Actual",
    upgrade: "Upgrade",
    downgrade: "Downgrade",
    disk: "disco",
    domains: "dom.",
    dbs: "BD",
    unlimited: "Ilimitado",
    noticeSingle: "Las nuevas cuotas se aplican de inmediato sin interrumpir sitios ni correos.",
    noticeMulti: (u: string, n: number) => `El plan se aplica a la cuenta ${u} y sus cuotas rigen para todos sus ${n} dominios.`,
    cancel: "Cancelar",
    apply: (p: string) => `Aplicar plan ${p}`,
    applying: "Aplicando...",
    noPlans: "No hay planes disponibles.",
  },
} as const;

function parseDiskMb(val: string): number {
  const s = (val || "").trim().toLowerCase();
  if (!s || s === "unlimited" || s === "∞") return Number.POSITIVE_INFINITY;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function fmtDisk(val: string, unlimitedLabel: string): string {
  const n = parseDiskMb(val);
  if (!Number.isFinite(n)) return unlimitedLabel;
  return n >= 1024 ? `${(n / 1024).toFixed(n % 1024 === 0 ? 0 : 1)} GB` : `${n} MB`;
}

export function ChangePlanModal({ open, username, domainLabel, domainCount = 1, currentPlan, packages, busy, onClose, onApply }: Props) {
  const { locale } = useI18n();
  const L = I18N[locale] ?? I18N["pt-BR"];
  const selectable = packages.filter((p) => p.name !== "system");
  const [selected, setSelected] = useState(currentPlan);

  useEffect(() => {
    if (open) setSelected(currentPlan);
  }, [open, currentPlan]);

  if (!open) return null;

  const curPkg = selectable.find((p) => p.name === currentPlan);
  const curDisk = curPkg ? parseDiskMb(curPkg.diskQuotaMb) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ArrowUpDown className="h-4 w-4 text-teal-600" />
              {L.title}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {domainLabel ? <><strong>{domainLabel}</strong> · </> : null}
              {L.account}: <strong>{username}</strong>
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto space-y-2 pr-0.5">
          {selectable.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">{L.noPlans}</p>
          ) : (
            selectable.map((pkg) => {
              const isCur = pkg.name === currentPlan;
              const isSel = pkg.name === selected;
              const disk = parseDiskMb(pkg.diskQuotaMb);
              const diff = !isCur && curPkg ? (disk > curDisk ? "up" : disk < curDisk ? "down" : null) : null;
              return (
                <button
                  key={pkg.name}
                  type="button"
                  onClick={() => setSelected(pkg.name)}
                  className={`w-full text-left rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                    isSel ? "border-teal-500 bg-teal-50/50 ring-2 ring-teal-500/20" : "border-slate-200 bg-slate-50/60 hover:bg-slate-100/70"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <span className="truncate">{pkg.name}</span>
                      {isCur && <span className="rounded-full bg-teal-50 border border-teal-200 text-teal-700 px-2 py-0.5 text-[10px] font-semibold">{L.current}</span>}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {fmtDisk(pkg.diskQuotaMb, L.unlimited)} {L.disk} · {pkg.webDomains === "unlimited" ? "∞" : pkg.webDomains} {L.domains} · {pkg.mailAccounts === "unlimited" ? "∞" : (pkg.mailAccounts || pkg.mailDomains)} mail{pkg.mailQuotaMb ? ` (${fmtDisk(pkg.mailQuotaMb, L.unlimited)})` : ""} · {pkg.databases === "unlimited" ? "∞" : pkg.databases} {L.dbs}
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    {diff === "up" && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        <ArrowUpRight className="h-3 w-3" />{L.upgrade}
                      </span>
                    )}
                    {diff === "down" && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                        <ArrowDownRight className="h-3 w-3" />{L.downgrade}
                      </span>
                    )}
                    {isSel && <Check className="h-4 w-4 text-teal-600" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          {domainCount > 1 ? L.noticeMulti(username, domainCount) : L.noticeSingle}
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            {L.cancel}
          </button>
          <button
            type="button"
            disabled={busy || !selected || selected === currentPlan}
            onClick={async () => {
              await onApply(selected);
              onClose();
            }}
            className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {busy ? L.applying : L.apply(selected)}
          </button>
        </div>
      </div>
    </div>
  );
}
