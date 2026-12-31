"use client";

import { ArrowUpDown, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import type { PanelRole } from "@/lib/auth";
import { computeQuotaAlerts } from "@/lib/panel/quota-alerts";
import type { DomainItem, HostingOverview } from "@/lib/panel/types";
import { ChangePlanModal } from "./ChangePlanModal";

interface Props {
  data: HostingOverview;
  effectiveRole?: PanelRole;
  onOpenDomain?: (item: DomainItem) => void;
  onAction?: (action: string, payload: Record<string, string>) => Promise<void>;
  busy?: boolean;
}

export function QuotaAlertsCard({
  data,
  effectiveRole = "admin",
  onOpenDomain,
  onAction,
  busy = false,
}: Props) {
  const [threshold, setThreshold] = useState<number>(80);
  const [upgradeUser, setUpgradeUser] = useState<{ username: string; domainLabel: string; domainCount: number; currentPlan: string } | null>(null);

  const alerts = computeQuotaAlerts(data, threshold);
  const critCount = alerts.filter((a) => a.isCritical).length;
  const warnCount = alerts.length - critCount;
  const clientPackages = data.packages.filter((p) => p.planType !== "reseller");
  const canUpgrade = effectiveRole !== "client" && Boolean(onAction);

  return (
    <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-teal-600">Alertas de Cota &amp; Limites</h3>
          <div className="mt-1.5 h-0.5 w-8 rounded-full bg-teal-600" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {critCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
              {critCount} acima do plano
            </span>
          )}
          {warnCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">
              {warnCount} perto do limite
            </span>
          )}
          <select
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700"
          >
            <option value={75}>Alertar ≥ 75%</option>
            <option value={80}>Alertar ≥ 80%</option>
            <option value={90}>Alertar ≥ 90%</option>
          </select>
        </div>
      </div>

      {alerts.length === 0 ? (
        <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Todas as contas estão abaixo de {threshold}% das cotas do plano.
        </div>
      ) : (
        <div className="space-y-2.5">
          {alerts.map((a) => {
            const topDoms = a.domains.slice(0, 3);
            const extraDoms = Math.max(0, a.domains.length - topDoms.length);
            return (
              <div
                key={a.client.username}
                className={`rounded-xl border bg-slate-50 p-3.5 grid grid-cols-1 lg:grid-cols-[1.15fr_1.6fr_auto] gap-3 items-center ${
                  a.isCritical ? "border-rose-300" : "border-amber-300"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">{a.client.username}</span>
                    <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-700">
                      {a.client.packageName}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500">
                    {topDoms.length === 0 ? (
                      <span>Sem domínios</span>
                    ) : (
                      topDoms.map((d) => (
                        <button
                          key={d.domain}
                          type="button"
                          onClick={() => onOpenDomain?.(d)}
                          className="hover:text-teal-600 hover:underline truncate max-w-[200px]"
                        >
                          {d.domain}
                        </button>
                      ))
                    )}
                    {extraDoms > 0 && <span className="text-slate-400">(+{extraDoms})</span>}
                  </div>
                </div>

                <div className="space-y-2">
                  {a.metrics.map((m) => {
                    const crit = m.pct >= 100;
                    return (
                      <div key={m.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-700">{m.label}</span>
                          <span className={`font-mono font-bold ${crit ? "text-rose-600" : "text-amber-600"}`}>
                            {m.usedLabel} / {m.limitLabel} ({m.pct}%) · {m.extra}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${crit ? "bg-rose-500" : "bg-amber-500"}`}
                            style={{ width: `${Math.min(100, m.pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {canUpgrade && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setUpgradeUser({
                        username: a.client.username,
                        domainLabel: a.domains[0]?.domain || a.client.username,
                        domainCount: Math.max(1, a.domains.length),
                        currentPlan: a.client.packageName,
                      })
                    }
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50 ${
                      a.isCritical ? "bg-rose-600 hover:bg-rose-700" : "bg-amber-600 hover:bg-amber-700"
                    }`}
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                    Fazer Upgrade
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {canUpgrade && upgradeUser && onAction && (
        <ChangePlanModal
          open
          username={upgradeUser.username}
          domainLabel={upgradeUser.domainLabel}
          domainCount={upgradeUser.domainCount}
          currentPlan={upgradeUser.currentPlan}
          packages={clientPackages}
          busy={busy}
          onClose={() => setUpgradeUser(null)}
          onApply={async (pkg) => {
            await onAction("change-plan", { username: upgradeUser.username, packageName: pkg });
            setUpgradeUser(null);
          }}
        />
      )}
    </div>
  );
}
